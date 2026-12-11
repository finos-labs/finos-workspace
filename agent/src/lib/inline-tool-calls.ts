import type {
  LanguageModelV3,
  LanguageModelV3Content,
  LanguageModelV3FinishReason,
  LanguageModelV3Middleware,
  LanguageModelV3StreamPart,
} from "@ai-sdk/provider";
import { wrapLanguageModel } from "ai";
import { getLogger } from "./logger.ts";

const logger = getLogger(["app", "inline-tool-calls"]);

export const UNNAMED_TOOL_CALL = "unnamed_tool_call";

interface InlineCall {
  name: string;
  input: string;
}

export type InlineSegment = { type: "text"; text: string } | ({ type: "call" } & InlineCall);

interface MarkerFormat {
  open: RegExp;
  close: (open: RegExpExecArray) => { key: string; pattern: RegExp } | null;
  framed: (text: string, from: number, closed: boolean) => boolean;
  read: (body: string, open: RegExpExecArray) => InlineCall[];
}

const FORMATS: MarkerFormat[] = [
  {
    open: /<(tool_calls?|toolcalls?|function_calls?)>/i,
    close: (open) => ({ key: `tag:${open[1].toLowerCase()}`, pattern: new RegExp(`</${open[1]}>`, "i") }),
    framed: (text, from) => startsWithJson(text, from),
    read: (body) => callsIn(body),
  },
  {
    open: /<function=([\w.:-]+)>/i,
    close: () => ({ key: "function", pattern: /<\/function>/i }),
    framed: (text, from, closed) => closed || startsWithJson(text, from),
    read: (body, open) => [callNamed(open[1], body)],
  },
  {
    open: /\[TOOL_CALLS\]/,
    close: () => null,
    framed: (text, from) => startsWithJson(text, from),
    read: (body) => callsIn(body),
  },
];

const FENCE_INFO_CHARS = 32;
const NAME_SEARCH_CHARS = 2_000;
const NAME_IN_BODY = /"(?:name|tool|tool_name)"\s*:\s*"([^"\\]{1,200})"/;

function isSpace(char: string | undefined): boolean {
  return char === " " || char === "\t" || char === "\n" || char === "\r";
}

function startsWithJson(text: string, from: number): boolean {
  let i = from;
  while (isSpace(text[i])) i++;
  if (text.startsWith("```", i)) {
    let newline = -1;
    for (let j = i + 3; j < Math.min(text.length, i + 3 + FENCE_INFO_CHARS); j++) {
      if (text[j] === "\n") {
        newline = j;
        break;
      }
    }
    if (newline === -1) return false;
    i = newline + 1;
    while (isSpace(text[i])) i++;
  }
  return text[i] === "{" || text[i] === "[";
}

function parseJson(text: string): unknown {
  let body = text.trim();
  if (body.startsWith("```")) {
    const newline = body.indexOf("\n");
    body = newline === -1 ? "" : body.slice(newline + 1);
    if (body.trimEnd().endsWith("```")) body = body.trimEnd().slice(0, -3);
  }
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function inputOf(args: unknown): string {
  if (typeof args !== "string") return JSON.stringify(args) ?? "";
  const parsed = parseJson(args);
  return parsed === undefined ? args : JSON.stringify(parsed);
}

function callFrom(raw: unknown): InlineCall {
  if (!isRecord(raw)) return { name: UNNAMED_TOOL_CALL, input: JSON.stringify(raw) ?? "" };
  const inner = isRecord(raw.function) ? raw.function : raw;
  const name = inner.name ?? inner.tool ?? inner.tool_name;
  return {
    name: typeof name === "string" && name.trim() ? name.trim() : UNNAMED_TOOL_CALL,
    input: inputOf(inner.arguments ?? inner.parameters ?? inner.input ?? inner.args ?? {}),
  };
}

function callsIn(body: string): InlineCall[] {
  const value = parseJson(body);
  if (value === undefined) {
    return [{ name: NAME_IN_BODY.exec(body.slice(0, NAME_SEARCH_CHARS))?.[1] ?? UNNAMED_TOOL_CALL, input: body.trim() }];
  }
  return (Array.isArray(value) ? value : [value]).map(callFrom);
}

function callNamed(name: string, body: string): InlineCall {
  const args = parseJson(body);
  return { name, input: args === undefined ? body.trim() : inputOf(args) };
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const QUOTE = /^ {0,3}>/;

function codeSpans(line: string, offset: number, ranges: Array<[number, number]>): void {
  const runs: Array<{ at: number; size: number }> = [];
  for (let i = line.indexOf("`"); i !== -1; ) {
    let j = i;
    while (line[j] === "`") j++;
    runs.push({ at: i, size: j - i });
    i = line.indexOf("`", j);
  }
  const nextOfSize = new Array<number>(runs.length);
  const seen = new Map<number, number>();
  for (let k = runs.length - 1; k >= 0; k--) {
    nextOfSize[k] = seen.get(runs[k].size) ?? -1;
    seen.set(runs[k].size, k);
  }
  for (let k = 0; k < runs.length; ) {
    const close = nextOfSize[k];
    if (close === -1) {
      k++;
      continue;
    }
    ranges.push([offset + runs[k].at, offset + runs[close].at + runs[close].size]);
    k = close + 1;
  }
}

function inertRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let fence: { mark: string; size: number; start: number } | null = null;
  let start = 0;
  for (;;) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline;
    const line = text.slice(start, end);
    const opener = FENCE.exec(line);
    if (fence) {
      if (opener && opener[1][0] === fence.mark && opener[1].length >= fence.size && !line.slice(opener[0].length).trim()) {
        ranges.push([fence.start, end]);
        fence = null;
      }
    } else if (opener) {
      fence = { mark: opener[1][0], size: opener[1].length, start };
    } else if (QUOTE.test(line)) {
      ranges.push([start, end]);
    } else {
      codeSpans(line, start, ranges);
    }
    if (newline === -1) break;
    start = newline + 1;
  }
  if (fence) ranges.push([fence.start, text.length]);
  return ranges;
}

export function extractInlineToolCalls(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  const ranges = inertRanges(text);
  let range = 0;
  let pos = 0;
  let cursor = 0;
  const next: (RegExpExecArray | null | undefined)[] = FORMATS.map(() => undefined);
  const globals = FORMATS.map((format) => new RegExp(format.open.source, `${format.open.flags.replace("g", "")}g`));
  const closes = new Map<string, RegExpExecArray | null>();

  const nextMarker = (): { index: number; open: RegExpExecArray } | null => {
    let best: { index: number; open: RegExpExecArray } | null = null;
    for (let i = 0; i < FORMATS.length; i++) {
      let found = next[i];
      if (found === undefined || (found !== null && found.index < cursor)) {
        globals[i].lastIndex = cursor;
        found = globals[i].exec(text);
        next[i] = found;
      }
      if (found && (best === null || found.index < best.open.index)) best = { index: i, open: found };
    }
    return best;
  };

  const inert = (index: number): boolean => {
    while (range < ranges.length && ranges[range][1] <= index) range++;
    return range < ranges.length && ranges[range][0] <= index && ranges[range][0] >= pos;
  };

  const closeAfter = (close: { key: string; pattern: RegExp }, from: number): RegExpExecArray | null => {
    if (closes.has(close.key)) {
      const known = closes.get(close.key)!;
      if (known === null || known.index >= from) return known;
    }
    const global = new RegExp(close.pattern.source, `${close.pattern.flags.replace("g", "")}g`);
    global.lastIndex = from;
    const found = global.exec(text);
    closes.set(close.key, found);
    return found;
  };

  for (;;) {
    const marker = nextMarker();
    if (marker === null) break;
    const format = FORMATS[marker.index];
    const open = marker.open;
    const bodyStart = open.index + open[0].length;
    if (inert(open.index)) {
      cursor = bodyStart;
      continue;
    }
    const closePattern = format.close(open);
    const close = closePattern ? closeAfter(closePattern, bodyStart) : null;
    if (!format.framed(text, bodyStart, close !== null)) {
      cursor = bodyStart;
      continue;
    }
    const before = text.slice(pos, open.index);
    if (before.trim()) segments.push({ type: "text", text: before });
    for (const call of format.read(text.slice(bodyStart, close ? close.index : text.length), open)) {
      segments.push({ type: "call", ...call });
    }
    pos = close ? close.index + close[0].length : text.length;
    cursor = pos;
  }

  const rest = text.slice(pos);
  if (rest.trim()) segments.push({ type: "text", text: rest });
  return segments;
}

type ModelTool = { type: string };

function offersTools(tools: readonly ModelTool[] | undefined): boolean {
  return (tools ?? []).some((tool) => tool.type === "function");
}

const MARKER_HINT = /<(?:tool_?calls?|function_calls?|function=)|\[TOOL_CALLS\]/i;

let nextId = 0;

function inlineCallId(): string {
  return `inline-${++nextId}`;
}

function finishWithToolCalls(finish: LanguageModelV3FinishReason): LanguageModelV3FinishReason {
  return finish.unified === "stop" ? { ...finish, unified: "tool-calls" } : finish;
}

function logRead(calls: InlineCall[]): void {
  if (calls.length === 0) return;
  logger.info("Read {count} tool call(s) written in the text", {
    count: calls.length,
    unnamed: calls.filter((call) => call.name === UNNAMED_TOOL_CALL).length,
  });
}

interface HeldText {
  id: string;
  start: LanguageModelV3StreamPart;
  text: string;
  ended: boolean;
  hint: boolean;
}

const inlineToolCallsMiddleware: LanguageModelV3Middleware = {
  specificationVersion: "v3",

  async wrapGenerate({ doGenerate, params }) {
    const result = await doGenerate();
    if (!offersTools(params.tools as ModelTool[] | undefined)) return result;
    if (result.content.some((part) => part.type === "tool-call")) return result;

    const read: InlineCall[] = [];
    const content: LanguageModelV3Content[] = [];
    for (const part of result.content) {
      if (part.type !== "text" || !MARKER_HINT.test(part.text)) {
        content.push(part);
        continue;
      }
      for (const segment of extractInlineToolCalls(part.text)) {
        if (segment.type === "text") {
          content.push({ ...part, text: segment.text });
        } else {
          read.push(segment);
          content.push({ type: "tool-call", toolCallId: inlineCallId(), toolName: segment.name, input: segment.input });
        }
      }
    }
    logRead(read);
    return read.length > 0 ? { ...result, content, finishReason: finishWithToolCalls(result.finishReason) } : { ...result, content };
  },

  async wrapStream({ doStream, params }) {
    const result = await doStream();
    if (!offersTools(params.tools as ModelTool[] | undefined)) return result;

    const out: Array<{ part: LanguageModelV3StreamPart } | { held: HeldText }> = [];
    const open = new Map<string, HeldText>();
    const read: InlineCall[] = [];
    let nativeCalls = false;

    function release(held: HeldText, controller: TransformStreamDefaultController<LanguageModelV3StreamPart>): void {
      open.delete(held.id);
      const providerMetadata = (held.start as { providerMetadata?: unknown }).providerMetadata;
      const emitText = (text: string, id: string) => {
        controller.enqueue({ type: "text-start", id, ...(providerMetadata ? { providerMetadata } : {}) } as LanguageModelV3StreamPart);
        controller.enqueue({ type: "text-delta", id, delta: text });
        controller.enqueue({ type: "text-end", id });
      };
      if (nativeCalls || !held.hint) {
        if (held.text) emitText(held.text, held.id);
        return;
      }
      for (const segment of extractInlineToolCalls(held.text)) {
        if (segment.type === "text") {
          emitText(segment.text, `${held.id}-${++nextId}`);
        } else {
          read.push(segment);
          controller.enqueue({ type: "tool-call", toolCallId: inlineCallId(), toolName: segment.name, input: segment.input });
        }
      }
    }

    function drain(controller: TransformStreamDefaultController<LanguageModelV3StreamPart>, final: boolean): void {
      while (out.length > 0) {
        const head = out[0];
        if ("part" in head) {
          out.shift();
          controller.enqueue(head.part);
          continue;
        }
        if (!final && (!head.held.ended || (head.held.hint && !nativeCalls))) return;
        out.shift();
        release(head.held, controller);
      }
    }

    const transform = new TransformStream<LanguageModelV3StreamPart, LanguageModelV3StreamPart>({
      transform(part, controller) {
        switch (part.type) {
          case "text-start": {
            const held: HeldText = { id: part.id, start: part, text: "", ended: false, hint: false };
            open.set(part.id, held);
            out.push({ held });
            break;
          }
          case "text-delta": {
            const held = open.get(part.id);
            if (held) held.text += part.delta;
            else out.push({ part });
            break;
          }
          case "text-end": {
            const held = open.get(part.id);
            if (held) {
              held.ended = true;
              held.hint = MARKER_HINT.test(held.text);
            } else {
              out.push({ part });
            }
            break;
          }
          case "tool-call":
            nativeCalls = true;
            out.push({ part });
            break;
          case "finish":
            for (const held of open.values()) held.hint = MARKER_HINT.test(held.text);
            drain(controller, true);
            logRead(read);
            controller.enqueue(read.length > 0 && !nativeCalls ? { ...part, finishReason: finishWithToolCalls(part.finishReason) } : part);
            return;
          default:
            out.push({ part });
        }
        drain(controller, false);
      },
      flush(controller) {
        for (const held of open.values()) held.hint = MARKER_HINT.test(held.text);
        drain(controller, true);
      },
    });

    return { ...result, stream: result.stream.pipeThrough(transform) };
  },
};

export function withInlineToolCalls(model: LanguageModelV3): LanguageModelV3 {
  return wrapLanguageModel({ model, middleware: inlineToolCallsMiddleware });
}

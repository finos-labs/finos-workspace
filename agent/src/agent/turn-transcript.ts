import { randomUUID } from "node:crypto";
import { modelMessageSchema, type AssistantContent, type ModelMessage, type ToolResultPart, type UserContent } from "ai";
import { z } from "zod";
import { getLogger } from "../lib/logger.ts";
import { chatDataStore } from "./row-cache.ts";

const logger = getLogger(["app", "agent", "turn-transcript"]);

export const TURN_TRANSCRIPT_TTL_SECONDS = 60 * 60;
const MAX_TRANSCRIPT_BYTES = 512 * 1024;
const MAX_KEPT_CHARS = 16_000;
const MEDIA_NOT_KEPT = "[An image or file was shown here; it is not kept between requests.]";
export const CALL_NOT_RUN = "This call was not run.";

const keyOf = (conversationId: string) => `turn-transcript:${conversationId}`;

const storedSchema = z.object({
  id: z.string().max(100),
  model: z.string().max(500),
  messages: z.array(modelMessageSchema).max(2_000),
});

export interface OpenCall {
  toolCallId: string;
  toolName: string;
}

function clip(text: string): string {
  return text.length > MAX_KEPT_CHARS ? `${text.slice(0, MAX_KEPT_CHARS)}… [${text.length - MAX_KEPT_CHARS} more characters are not kept]` : text;
}

function keptResult(part: ToolResultPart): ToolResultPart {
  const { output } = part;
  switch (output.type) {
    case "text":
    case "error-text":
      return { ...part, output: { ...output, value: clip(output.value) } };
    case "json":
    case "error-json": {
      const text = JSON.stringify(output.value);
      if (text.length <= MAX_KEPT_CHARS) return part;
      return { ...part, output: { type: output.type === "json" ? "text" : "error-text", value: clip(text) } };
    }
    case "content":
      return {
        ...part,
        output: {
          type: "text",
          value: clip(output.value.map((item) => (item.type === "text" ? item.text : MEDIA_NOT_KEPT)).join("\n\n")),
        },
      };
    default:
      return part;
  }
}

function kept(message: ModelMessage): ModelMessage {
  switch (message.role) {
    case "user":
      if (typeof message.content === "string") return { ...message, content: clip(message.content) };
      return {
        ...message,
        content: message.content.map((part) => (part.type === "text" ? { ...part, text: clip(part.text) } : { type: "text", text: MEDIA_NOT_KEPT })),
      };
    case "assistant":
      if (typeof message.content === "string") return { ...message, content: clip(message.content) };
      return {
        ...message,
        content: message.content.flatMap((part): Exclude<AssistantContent, string> => {
          if (part.type === "text") return [{ ...part, text: clip(part.text) }];
          if (part.type === "file") return [];
          if (part.type === "tool-result") return [keptResult(part)];
          return [part];
        }),
      };
    case "tool":
      return { ...message, content: message.content.map((part) => (part.type === "tool-result" ? keptResult(part) : part)) };
    default:
      return message;
  }
}

export async function keepTurnTranscript(conversationId: string, model: string, messages: readonly ModelMessage[]): Promise<string | null> {
  const store = chatDataStore();
  if (!store || !conversationId) return null;
  const id = randomUUID();
  const value = JSON.stringify({ id, model, messages: messages.map(kept) });
  if (Buffer.byteLength(value) > MAX_TRANSCRIPT_BYTES) {
    logger.warn("The turn's model exchange is too large to keep between requests", { conversationId, messages: messages.length });
    return null;
  }
  try {
    await store.set(keyOf(conversationId), value, TURN_TRANSCRIPT_TTL_SECONDS);
    return id;
  } catch (error) {
    logger.warn("Could not keep the turn's model exchange", { conversationId, error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export async function turnTranscript(conversationId: string, id: string, model: string): Promise<ModelMessage[] | null> {
  const store = chatDataStore();
  if (!store || !conversationId) return null;
  try {
    const raw = await store.get(keyOf(conversationId));
    if (!raw) return null;
    const parsed = storedSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.id !== id || parsed.data.model !== model) return null;
    return parsed.data.messages;
  } catch (error) {
    logger.warn("Could not read the turn's model exchange", { conversationId, error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export function callsIn(messages: readonly ModelMessage[]): Set<string> {
  const ids = new Set<string>();
  for (const message of messages) {
    if (message.role !== "assistant" || typeof message.content === "string") continue;
    for (const part of message.content) if (part.type === "tool-call") ids.add(part.toolCallId);
  }
  return ids;
}

export function openCalls(messages: readonly ModelMessage[]): OpenCall[] {
  const answered = new Set<string>();
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role === "tool") {
      for (const part of message.content) if (part.type === "tool-result") answered.add(part.toolCallId);
      continue;
    }
    if (message.role !== "assistant") continue;
    if (typeof message.content === "string") return [];
    for (const part of message.content) if (part.type === "tool-result") answered.add(part.toolCallId);
    return message.content.flatMap((part) =>
      part.type === "tool-call" && !answered.has(part.toolCallId) ? [{ toolCallId: part.toolCallId, toolName: part.toolName }] : [],
    );
  }
  return [];
}

export function answerCall(call: OpenCall, content: readonly ModelMessage[]): { result: ModelMessage; media: ModelMessage | null } {
  const texts: string[] = [];
  const media: UserContent = [];
  for (const message of content) {
    if (typeof message.content === "string") {
      if (message.content.trim()) texts.push(message.content);
      continue;
    }
    for (const part of message.content) {
      if (part.type === "text") {
        if (part.text.trim()) texts.push(part.text);
      } else if (message.role === "user" && (part.type === "image" || part.type === "file")) {
        media.push(part);
      }
    }
  }
  return {
    result: {
      role: "tool",
      content: [{ type: "tool-result", toolCallId: call.toolCallId, toolName: call.toolName, output: { type: "text", value: texts.join("\n\n") || "The call returned nothing." } }],
    },
    media: media.length > 0 ? { role: "user", content: [{ type: "text", text: `Shown with the result of ${call.toolName}:` }, ...media] } : null,
  };
}

export function insertResult(messages: ModelMessage[], from: number, result: ModelMessage): void {
  let at = messages.length;
  while (at > from && messages[at - 1].role !== "assistant") at--;
  if (at === from) {
    messages.push(result);
    return;
  }
  while (at < messages.length && messages[at].role === "tool") at++;
  messages.splice(at, 0, result);
}

export function notRun(calls: readonly OpenCall[]): ModelMessage {
  return {
    role: "tool",
    content: calls.map((call) => ({ type: "tool-result", toolCallId: call.toolCallId, toolName: call.toolName, output: { type: "text", value: CALL_NOT_RUN } })),
  };
}

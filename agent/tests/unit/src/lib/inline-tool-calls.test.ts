import { describe, it } from "node:test";
import { expect } from "expect";
import { simulateReadableStream, streamText, tool, generateText } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { z } from "zod";
import { extractInlineToolCalls, UNNAMED_TOOL_CALL, withInlineToolCalls } from "../../../../src/lib/inline-tool-calls.ts";

const calls = (text: string) => extractInlineToolCalls(text);
const only = (text: string) =>
  calls(text)
    .filter((s) => s.type === "call")
    .map((s) => {
      const call = s as { name: string; input: string };
      return { name: call.name, input: JSON.parse(call.input) };
    });
const texts = (text: string) => calls(text).filter((s) => s.type === "text").map((s) => (s as { text: string }).text);

describe("extractInlineToolCalls", () => {
  it("reads <tool_call> with a name and arguments, and leaves the text around it", () => {
    expect(calls('I will look. <tool_call>{"name": "execute_sql", "arguments": {"sql": "SELECT 1"}}</tool_call> Done.')).toEqual([
      { type: "text", text: "I will look. " },
      { type: "call", name: "execute_sql", input: '{"sql":"SELECT 1"}' },
      { type: "text", text: " Done." },
    ]);
  });

  it("reads the other formats models write", () => {
    expect(only('<TOOLCALL>[{"name": "execute_sql", "arguments": {"sql": "SELECT 1"}}, {"name": "Agent_Tools_web_search", "arguments": {"query": "nvidia"}}]</TOOLCALL>')).toEqual([
      { name: "execute_sql", input: { sql: "SELECT 1" } },
      { name: "Agent_Tools_web_search", input: { query: "nvidia" } },
    ]);
    expect(only('<function=execute_sql>{"sql": "SELECT 2"}</function>')).toEqual([{ name: "execute_sql", input: { sql: "SELECT 2" } }]);
    expect(only('[TOOL_CALLS][{"name": "get_widget_data", "arguments": {"widgets": []}}]')).toEqual([{ name: "get_widget_data", input: { widgets: [] } }]);
    expect(only('<function_call>{"name": "execute_sql", "parameters": {"sql": "SELECT 3"}}</function_call>')).toEqual([{ name: "execute_sql", input: { sql: "SELECT 3" } }]);
    expect(only('<tool_call>{"function": {"name": "execute_sql", "arguments": "{\\"sql\\": \\"SELECT 4\\"}"}}</tool_call>')).toEqual([{ name: "execute_sql", input: { sql: "SELECT 4" } }]);
  });

  it("reads several markers in one text, in order, of different formats", () => {
    const segments = calls('a <tool_call>{"name":"execute_sql","arguments":{}}</tool_call> b <function=get_widget_data>{"widgets": []}</function> c');
    expect(segments.map((s) => (s.type === "text" ? s.text.trim() : s.name))).toEqual(["a", "execute_sql", "b", "get_widget_data", "c"]);
  });

  it("reads JSON that is in a code fence inside the marker, and a marker in any case", () => {
    expect(only('<TOOL_CALL>\n```json\n{"name": "execute_sql", "arguments": {"sql": "SELECT 5"}}\n```\n</TOOL_CALL>')).toEqual([{ name: "execute_sql", input: { sql: "SELECT 5" } }]);
  });

  it("gives every call in an envelope its own entry, so that a bad one does not take the good ones with it", () => {
    expect(calls('<tool_call>[{"name": "execute_sql", "arguments": {"sql": "SELECT 1"}}, {"name": "rm_rf", "arguments": {}}]</tool_call>')).toEqual([
      { type: "call", name: "execute_sql", input: '{"sql":"SELECT 1"}' },
      { type: "call", name: "rm_rf", input: "{}" },
    ]);
    expect(calls('<tool_call>[{"name": "execute_sql", "arguments": "not json"}, {"arguments": {}}, 7]</tool_call>')).toEqual([
      { type: "call", name: "execute_sql", input: "not json" },
      { type: "call", name: UNNAMED_TOOL_CALL, input: "{}" },
      { type: "call", name: UNNAMED_TOOL_CALL, input: "7" },
    ]);
  });

  it("turns a marker that cannot be read into a call with the text it has, so that the model is told what was wrong", () => {
    expect(calls('x <tool_call>{"name": "execute_sql", "arguments": {"sql": </tool_call> y')).toEqual([
      { type: "text", text: "x " },
      { type: "call", name: "execute_sql", input: '{"name": "execute_sql", "arguments": {"sql":' },
      { type: "text", text: " y" },
    ]);
    expect(calls("<tool_call>{not json}</tool_call>")).toEqual([{ type: "call", name: UNNAMED_TOOL_CALL, input: "{not json}" }]);
    expect(calls('The answer is <tool_call>{"name": "execute_sql", "argu')).toEqual([
      { type: "text", text: "The answer is " },
      { type: "call", name: "execute_sql", input: '{"name": "execute_sql", "argu' },
    ]);
    expect(calls("<function=execute_sql>sql=SELECT 1</function>")).toEqual([{ type: "call", name: "execute_sql", input: "sql=SELECT 1" }]);
  });

  it("reads a marker only where a call is framed: the marker, then JSON", () => {
    for (const text of [
      "The model writes <tool_call> tags around a call.",
      "Use [TOOL_CALLS] then a list, as in [TOOL_CALLS] below.",
      "A <function=execute_sql> tag that never ends, and words after it.",
    ]) {
      expect(calls(text)).toEqual([{ type: "text", text }]);
    }
  });

  it("leaves a marker in a code block, a code span or a quote as text", () => {
    const marker = '<tool_call>{"name": "execute_sql", "arguments": {"sql": "SELECT 1"}}</tool_call>';
    for (const text of [
      `Here is the syntax:\n\`\`\`text\n${marker}\n\`\`\`\nThat is all.`,
      `Here is the syntax:\n~~~\n${marker}\n~~~`,
      `Write \`${marker}\` to call a tool.`,
      `Write \`\`${marker}\`\` to call a tool.`,
      `> ${marker}\n> was what it wrote`,
      `An open block:\n\`\`\`\n${marker}`,
    ]) {
      expect(calls(text)).toEqual([{ type: "text", text }]);
    }
    expect(only(`Example: \`x\`\n${marker}`)).toEqual([{ name: "execute_sql", input: { sql: "SELECT 1" } }]);
    expect(only(`\`\`\`\nexample\n\`\`\`\n${marker}`)).toEqual([{ name: "execute_sql", input: { sql: "SELECT 1" } }]);
  });

  it("does not let a code block that a call opened hide the calls after it", () => {
    const sloppy = '<tool_call>\n```json\n{"name": "execute_sql", "arguments": {"sql": "SELECT 1"}}\n</tool_call>\n<tool_call>{"name": "execute_sql", "arguments": {"sql": "SELECT 2"}}</tool_call>';
    expect(only(sloppy).map((call) => call.input.sql)).toEqual(["SELECT 1", "SELECT 2"]);
  });

  it("leaves text that has no marker as it is, including angle brackets that are not one", () => {
    expect(calls("P/E < 15 and <b>bold</b> and [tool calls] and <function> are words.")).toEqual([
      { type: "text", text: "P/E < 15 and <b>bold</b> and [tool calls] and <function> are words." },
    ]);
    expect(texts("no markers here")).toEqual(["no markers here"]);
  });

  it("reads a text made of a great many markers in one pass", () => {
    const marker = '<tool_call>{"name": "execute_sql", "arguments": {}}</tool_call>';
    const start = performance.now();
    const segments = calls(marker.repeat(20_000));
    expect(performance.now() - start).toBeLessThan(2000);
    expect(segments).toHaveLength(20_000);
    for (const hostile of [
      "<tool_call>".repeat(100_000),
      "<tool_call>```".repeat(100_000),
      "<function=a>".repeat(50_000),
      "[TOOL_CALLS]".repeat(50_000),
      `<tool_call>${" ".repeat(1_000_000)}`,
      "`".repeat(200_000),
      "`a``b".repeat(100_000),
      "```\n".repeat(100_000),
      `${"> <tool_call>\n".repeat(50_000)}`,
    ]) {
      const t = performance.now();
      calls(hostile);
      expect(performance.now() - t).toBeLessThan(2000);
    }
  });
});

function markerModel(steps: string[][], finish: "stop" | "tool-calls" = "stop") {
  let call = 0;
  return new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [{ type: "text", text: (steps[Math.min(call++, steps.length - 1)] ?? []).join("") }],
      finishReason: { unified: finish, raw: finish },
      usage: { inputTokens: { total: 1, noCache: 1 }, outputTokens: { total: 1, text: 1 }, totalTokens: 2 },
      warnings: [],
    }),
    doStream: async () => {
      const deltas = steps[Math.min(call++, steps.length - 1)] ?? [];
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            { type: "text-start", id: "t0" },
            ...deltas.map((delta) => ({ type: "text-delta" as const, id: "t0", delta })),
            { type: "text-end", id: "t0" },
            { type: "finish", finishReason: { unified: finish, raw: finish }, usage: { inputTokens: { total: 1, noCache: 1 }, outputTokens: { total: 1, text: 1 }, totalTokens: 2 } },
          ],
        }),
      };
    },
  } as never);
}

const TOOLSET = {
  execute_sql: tool({
    description: "Run SQL",
    inputSchema: z.object({ sql: z.string() }),
    execute: async ({ sql }) => `ran ${sql}`,
  }),
};

describe("withInlineToolCalls", () => {
  it("turns a marker in a streamed text into a tool call that the SDK runs, and the text that is left is the text", async () => {
    const model = withInlineToolCalls(
      markerModel([
        ["I'll check the prices. <tool_", 'call>{"name": "execute_sql", "argu', 'ments": {"sql": "SELECT 1"}}</tool', "_call>"],
        ["The close is 200."],
      ]) as never,
    );
    const result = streamText({ model, tools: TOOLSET, prompt: "go", stopWhen: ({ steps }) => steps.length >= 3 });
    const parts: { type: string; text?: string; toolName?: string }[] = [];
    for await (const part of result.fullStream) {
      if (["text-delta", "tool-call", "tool-result", "finish-step"].includes(part.type)) parts.push(part as never);
    }
    const steps = await result.steps;
    expect(steps).toHaveLength(2);
    expect(steps[0].toolCalls.map((c) => c.toolName)).toEqual(["execute_sql"]);
    expect(steps[0].toolCalls[0].input).toEqual({ sql: "SELECT 1" });
    expect(steps[0].text).toBe("I'll check the prices. ");
    expect(steps[0].toolResults[0].output).toBe("ran SELECT 1");
    expect(steps[0].finishReason).toBe("tool-calls");
    expect(steps[1].finishReason).toBe("stop");
    expect(steps[1].toolCalls).toHaveLength(0);
    expect(steps[1].text).toBe("The close is 200.");
    expect(parts.map((p) => p.text ?? "").join("")).not.toContain("tool_call");
  });

  it("does not touch a model that makes native tool calls, or a text without markers", async () => {
    const plain = markerModel([["Just an answer."]]);
    const model = withInlineToolCalls(plain as never);
    const result = streamText({ model, tools: TOOLSET, prompt: "go" });
    expect(await result.text).toBe("Just an answer.");
    expect((await result.steps)[0].toolCalls).toHaveLength(0);
  });

  it("leaves the text alone when the request offers no tools, so that a marker is only read where it can be run", async () => {
    const text = '<tool_call>{"name": "execute_sql", "arguments": {}}</tool_call>';
    const model = withInlineToolCalls(markerModel([[text]]) as never);
    const result = streamText({ model, prompt: "go" });
    expect(await result.text).toBe(text);
  });

  it("hands a marker for a tool that is not offered to the SDK, which rejects it and tells the model", async () => {
    const model = withInlineToolCalls(
      markerModel([['Done. <tool_call>{"name": "rm_rf", "arguments": {}}</tool_call>'], ["Sorry, I answer without it."]]) as never,
    );
    const result = streamText({ model, tools: TOOLSET, prompt: "go", stopWhen: ({ steps }) => steps.length >= 3 });
    const steps = await result.steps;
    expect(steps).toHaveLength(2);
    expect(steps[0].toolCalls).toHaveLength(1);
    expect(steps[0].toolCalls[0]).toMatchObject({ toolName: "rm_rf", invalid: true });
    const error = steps[0].content.find((part) => part.type === "tool-error");
    expect(String((error as { error?: unknown }).error)).toContain("rm_rf");
    expect(steps[1].text).toBe("Sorry, I answer without it.");
  });

  it("runs the good call of an envelope and rejects the bad one on its own", async () => {
    const model = withInlineToolCalls(
      markerModel([
        ['<tool_call>[{"name": "execute_sql", "arguments": {"sql": "SELECT 1"}}, {"name": "execute_sql", "arguments": {"sql": 5}}]</tool_call>'],
        ["One ran, one did not."],
      ]) as never,
    );
    const result = streamText({ model, tools: TOOLSET, prompt: "go", stopWhen: ({ steps }) => steps.length >= 3 });
    const steps = await result.steps;
    expect(steps[0].toolCalls.map((call) => Boolean(call.invalid))).toEqual([false, true]);
    expect(steps[0].toolResults.map((r) => r.output)).toEqual(["ran SELECT 1"]);
    expect(steps[0].content.filter((part) => part.type === "tool-error")).toHaveLength(1);
    expect(steps[1].text).toBe("One ran, one did not.");
  });

  it("leaves a marker in a fenced example as the answer's text", async () => {
    const example = 'The syntax is:\n```text\n<tool_call>{"name": "execute_sql", "arguments": {"sql": "SELECT 1"}}</tool_call>\n```';
    const model = withInlineToolCalls(markerModel([[example]]) as never);
    const result = streamText({ model, tools: TOOLSET, prompt: "go" });
    expect(await result.text).toBe(example);
    expect((await result.steps)[0].toolCalls).toHaveLength(0);
  });

  it("lets a native call win over a marker in the same step, whichever comes first", async () => {
    const marker = '<tool_call>{"name": "execute_sql", "arguments": {"sql": "SELECT 1"}}</tool_call>';
    const usage = { inputTokens: { total: 1, noCache: 1 }, outputTokens: { total: 1, text: 1 }, totalTokens: 2 };
    const native = new MockLanguageModelV3({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            { type: "text-start", id: "t0" },
            { type: "text-delta", id: "t0", delta: marker },
            { type: "text-end", id: "t0" },
            { type: "tool-call", toolCallId: "native-1", toolName: "execute_sql", input: '{"sql": "SELECT 2"}' },
            { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage },
          ],
        }),
      }),
    } as never);
    const result = streamText({ model: withInlineToolCalls(native as never), tools: TOOLSET, prompt: "go" });
    const step = (await result.steps)[0];
    expect(step.toolCalls.map((call) => call.toolCallId)).toEqual(["native-1"]);
    expect(step.toolResults.map((r) => r.output)).toEqual(["ran SELECT 2"]);
    expect(step.text).toBe(marker);
  });

  it("reads a text that was not streamed the same way", async () => {
    const model = withInlineToolCalls(
      markerModel([['Let me check. <tool_call>{"name": "execute_sql", "arguments": {"sql": "SELECT 9"}}</tool_call>'], ["Nine."]]) as never,
    );
    const result = await generateText({ model, tools: TOOLSET, prompt: "go", stopWhen: ({ steps }) => steps.length >= 3 });
    expect(result.steps[0].toolCalls[0].toolName).toBe("execute_sql");
    expect(result.steps[0].finishReason).toBe("tool-calls");
    expect(result.text).toBe("Nine.");
  });
});

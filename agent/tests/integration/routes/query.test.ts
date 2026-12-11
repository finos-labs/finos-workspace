import { describe, it, beforeEach, afterEach, mock } from "node:test";
import { expect } from "expect";

import { makeMockLlm, makeSpyMockLlm, llmEmitsText } from "../../helpers/mock-llm.ts";

const answering = () => makeMockLlm(llmEmitsText("ok from mock"));
let nextModel = answering;
const resolveCalls: unknown[][] = [];
const realProviders = await import("../../../src/lib/providers.ts");
mock.module("../../../src/lib/providers.ts", { exports: {
  ...realProviders,
  resolveModel: (...args: unknown[]) => {
    resolveCalls.push(args);
    return nextModel();
  },
} });

const { Hono } = await import("hono");
const { queryRouter } = await import("../../../src/routes/query.ts");
const { readSse } = await import("../../helpers/sse-reader.ts");
const { clearAllModuleState } = await import("../../helpers/clear-state.ts");
const { bodyBudget } = await import("../../../src/lib/body-budget.ts");
const { renderMetrics } = await import("../../../src/lib/metrics.ts");

function app() {
  const a = new Hono();
  a.route("/", queryRouter);
  return a;
}

const savedDefaultModel = process.env.DEFAULT_MODEL;
beforeEach(() => {
  nextModel = answering;
  resolveCalls.length = 0;
  clearAllModuleState();
  process.env.DEFAULT_MODEL = "test-provider:test-model";
});
afterEach(() => {
  if (savedDefaultModel === undefined) delete process.env.DEFAULT_MODEL;
  else process.env.DEFAULT_MODEL = savedDefaultModel;
});

describe("POST /v1/query — no model configured", () => {
  it("says so in the chat instead of guessing a model or returning a 500", async () => {
    delete process.env.DEFAULT_MODEL;
    const res = await app().request("/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Trace-Id": "no-model" },
      body: JSON.stringify({ messages: [{ role: "human", content: "hello" }] }),
    });
    expect(res.status).toBe(200);
    const blocks = await readSse(res);
    const chunk = blocks.find((b) => b.event === "copilotMessageChunk");
    expect((chunk!.data as { delta: string }).delta).toContain("No model is configured");
  });
});

describe("POST /v1/query — happy path", () => {
  it("returns text/event-stream and a decodable SSE body", async () => {
    const res = await app().request("/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Trace-Id": "test-conv-1" },
      body: JSON.stringify({
        messages: [{ role: "human", content: "hello" }],
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/event-stream");
    const blocks = await readSse(res);
    const chunk = blocks.find((b) => b.event === "copilotMessageChunk");
    expect(chunk).toBeDefined();
    expect((chunk!.data as { delta: string }).delta).toBe("ok from mock");
  });

  it("fetches a returned widget URL once for both caching and the model", async (t) => {
    const fetched = t.mock.method(globalThis, "fetch", async () => new Response("Widget text"));
    const res = await app().request("/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Trace-Id": "widget-single-fetch" },
      body: JSON.stringify({
        widgets: { primary: [{ widget_id: "brief", uuid: "w1", origin: "files", name: "Brief", description: "", params: [] }] },
        messages: [
          { role: "human", content: "Read the brief" },
          { role: "tool", function: "get_widget_data", input_arguments: { data_sources: [{ widget_uuid: "w1" }] },
            data: [{ items: [{ url: "https://files.example.com/brief", data_format: { data_type: "text" } }] }] },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const events = await readSse(res);
    expect(events.some((event) => event.event === "copilotMessageChunk")).toBe(true);
    expect(fetched.mock.callCount()).toBe(1);
  });

  it("accepts X-Trace-Id case-insensitively", async () => {
    const res = await app().request("/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-trace-id": "lower-case" },
      body: JSON.stringify({
        messages: [{ role: "human", content: "hello" }],
      }),
    });
    expect(res.status).toBe(200);
  });
});

describe("POST /v1/query — how the query ended", () => {
  const count = (outcome: string): number =>
    Number(renderMetrics().match(new RegExp(`agent_queries_total\\{outcome="${outcome}"\\} (\\d+)`))?.[1] ?? 0);

  async function query(chat: string): Promise<void> {
    const res = await app().request("/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Trace-Id": chat },
      body: JSON.stringify({ messages: [{ role: "human", content: "hello" }] }),
    });
    await readSse(res);
  }

  it("is completed when the model answered", async () => {
    const before = count("completed");
    await query("outcome-completed");
    expect(count("completed")).toBe(before + 1);
  });

  it("is failed, not completed, when the user was told the model stopped without an answer", async () => {
    nextModel = () => makeMockLlm({ finishReason: "stop" });
    const [completed, failed] = [count("completed"), count("failed")];
    await query("outcome-failed");
    expect(count("failed")).toBe(failed + 1);
    expect(count("completed")).toBe(completed);
  });
});

describe("POST /v1/query — validation", () => {
  it("400 on missing messages array", async () => {
    const res = await app().request("/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("Invalid request");
  });

  it("400 on empty messages array", async () => {
    const res = await app().request("/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [] }),
    });
    expect(res.status).toBe(400);
  });

  it("keeps the definitions that a tool's arguments refer to with $ref", async () => {
    const { QueryRequestSchema } = await import("../../../src/routes/query.ts");
    const input_schema = {
      properties: { ui_args: { anyOf: [{ $ref: "#/$defs/UiArgs" }, { type: "null" }] }, point: { $ref: "#/definitions/Point" } },
      $defs: { UiArgs: { type: "object", additionalProperties: true } },
      definitions: { Point: { type: "object", properties: { x: { type: "number" } } } },
    };
    const parsed = QueryRequestSchema.parse({
      messages: [{ role: "human", content: "hello" }],
      tools: [{ name: "Workspace_update_widget", server_id: "workspace", url: "http://api/mcp", input_schema }],
    });
    expect(parsed.tools?.[0].input_schema).toEqual(input_schema);
  });
});

describe("POST /v1/query — memory held by requests", () => {
  const post = (headers: Record<string, string> = {}) =>
    app().request("/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Trace-Id": "budget", ...headers },
      body: JSON.stringify({ messages: [{ role: "human", content: "hello" }] }),
    });

  it("turns a request away with 503 and Retry-After when the requests already held leave no room", async () => {
    const held = bodyBudget.reserve(Math.floor(bodyBudget.capacity / 3));
    try {
      const res = await post({ "Content-Length": String(Math.floor(bodyBudget.capacity / 3)) });
      expect(res.status).toBe(503);
      expect(res.headers.get("Retry-After")).toBe("5");
      expect(((await res.json()) as { error: string }).error).toContain("busy");
    } finally {
      held?.();
    }
  });

  it("holds the room for the life of the answer and gives it back when the answer ends", async () => {
    const res = await post({ "Content-Length": "1000" });
    expect(res.status).toBe(200);
    expect(bodyBudget.held).toBe(3000);
    await readSse(res);
    expect(bodyBudget.held).toBe(0);
  });

  it("gives the room back when the request is refused before an answer starts", async () => {
    const res = await app().request("/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": "2" },
      body: "{}",
    });
    expect(res.status).toBe(400);
    expect(bodyBudget.held).toBe(0);
  });

  it("counts a request without a declared size as the largest body that may be sent", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(bodyBudget.held).toBeGreaterThanOrEqual(64 * 1024 * 1024 * 3);
    await readSse(res);
    expect(bodyBudget.held).toBe(0);
  });
});

describe("POST /v1/query — model settings", () => {
  const NEMOTRON = "nvidia:nvidia/nemotron-3.5-super-vl-120b-a12b";
  const ask = (traceId: string, model_settings: Record<string, number | string>) =>
    app().request("/v1/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Trace-Id": traceId },
      body: JSON.stringify({ messages: [{ role: "human", content: "hello" }], model_settings }),
    });

  it("gives the model the values the user set, in its provider's terms", async () => {
    process.env.DEFAULT_MODEL = NEMOTRON;
    const spy = makeSpyMockLlm(llmEmitsText("ok from mock"));
    nextModel = () => spy.model;
    const blocks = await readSse(await ask("settings-ok", { temperature: 0.2, max_output_tokens: 4096, reasoning_effort: "low", thinking: "off" }));
    expect(blocks.find((b) => b.event === "copilotMessageChunk")?.data).toMatchObject({ delta: "ok from mock" });
    expect(resolveCalls[0]?.[2]).toEqual({ chat_template_kwargs: { enable_thinking: false } });
    expect(spy.calls[0]?.settings).toMatchObject({
      temperature: 0.2,
      maxOutputTokens: 4096,
      providerOptions: { openai: { reasoningEffort: "low", store: false } },
    });
  });

  it("leaves the model's own defaults alone when the user set nothing", async () => {
    process.env.DEFAULT_MODEL = NEMOTRON;
    const spy = makeSpyMockLlm(llmEmitsText("ok from mock"));
    nextModel = () => spy.model;
    await readSse(await ask("settings-none", {}));
    expect(resolveCalls[0]?.[2]).toBeUndefined();
    expect(spy.calls[0]?.settings).toMatchObject({ temperature: undefined, topP: undefined, maxOutputTokens: undefined });
  });

  it("refuses a value outside the model's bounds in the chat, without calling the model", async () => {
    process.env.DEFAULT_MODEL = NEMOTRON;
    const blocks = await readSse(await ask("settings-bad", { temperature: 5 }));
    const chunk = blocks.find((b) => b.event === "copilotMessageChunk");
    expect((chunk!.data as { delta: string }).delta).toContain(`Temperature must be at most 2 for the model ${NEMOTRON}.`);
    expect(resolveCalls).toEqual([]);
  });

  it("checks an Ollama model's values against what Ollama says the model takes, and sends them as Ollama options", async () => {
    const { QWEN3_SHOW, startFakeOllama } = await import("../../helpers/fake-ollama.ts");
    const ollama = await startFakeOllama({ "qwen3:0.6b": QWEN3_SHOW });
    const savedOllama = process.env.OLLAMA_BASE_URL;
    process.env.OLLAMA_BASE_URL = ollama.baseUrl;
    process.env.DEFAULT_MODEL = "ollama:qwen3:0.6b";
    try {
      const spy = makeSpyMockLlm(llmEmitsText("ok from mock"));
      nextModel = () => spy.model;
      await readSse(await ask("settings-ollama", { temperature: 0.2, num_ctx: 8192, top_k: 20, thinking: "off" }));
      expect(resolveCalls[0]?.[2]).toEqual({ options: { num_ctx: 8192, top_k: 20 }, think: false });
      expect(spy.calls[0]?.settings).toMatchObject({ temperature: 0.2 });

      resolveCalls.length = 0;
      const blocks = await readSse(await ask("settings-ollama-too-long", { num_ctx: 65536 }));
      const chunk = blocks.find((b) => b.event === "copilotMessageChunk");
      expect((chunk!.data as { delta: string }).delta).toContain("Context length must be at most 40960 for the model ollama:qwen3:0.6b.");
      expect(resolveCalls).toEqual([]);
    } finally {
      await ollama.close();
      if (savedOllama === undefined) delete process.env.OLLAMA_BASE_URL;
      else process.env.OLLAMA_BASE_URL = savedOllama;
    }
  });
});

import { afterEach, describe, it } from "node:test";
import { expect } from "expect";
import { generateText } from "ai";

process.env.NVIDIA_API_KEY = "test-only";
const { resolveModel } = await import("../../../../src/lib/providers.ts");
const { modelCallSettings } = await import("../../../../src/lib/model-settings.ts");

const NEMOTRON = "nvidia:nvidia/nemotron-3.5-super-vl-120b-a12b";
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function answer(bodies: Record<string, unknown>[]): typeof fetch {
  return (async (_input: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({
      id: "c1",
      object: "chat.completion",
      created: 0,
      model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
      choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  }) as typeof fetch;
}

describe("an NVIDIA model with the user's settings", () => {
  it("sends the thinking switch in chat_template_kwargs and the effort as reasoning_effort", async () => {
    const bodies: Record<string, unknown>[] = [];
    globalThis.fetch = answer(bodies);
    const call = modelCallSettings(NEMOTRON, { thinking: "off", reasoning_effort: "low", temperature: 0.3 });
    await generateText({
      model: resolveModel(NEMOTRON, undefined, call.extraBody),
      prompt: "hi",
      temperature: call.temperature,
      providerOptions: call.providerOptions,
    });
    expect(bodies[0]).toMatchObject({
      model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
      temperature: 0.3,
      reasoning_effort: "low",
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it("sends neither when the user set nothing", async () => {
    const bodies: Record<string, unknown>[] = [];
    globalThis.fetch = answer(bodies);
    await generateText({ model: resolveModel(NEMOTRON), prompt: "hi" });
    expect(bodies[0]).not.toHaveProperty("chat_template_kwargs");
    expect(bodies[0]).not.toHaveProperty("reasoning_effort");
    expect(bodies[0]).not.toHaveProperty("temperature");
  });
});

function ollamaAnswer(sent: { url: string; body: Record<string, unknown> }[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return Response.json({
      model: "qwen3:0.6b",
      created_at: "2026-12-11T00:00:00Z",
      done: true,
      done_reason: "stop",
      message: { role: "assistant", content: "ok" },
      prompt_eval_count: 1,
      eval_count: 1,
    });
  }) as typeof fetch;
}

describe("an Ollama model with the user's settings", () => {
  it("sends every setting inside options, where Ollama reads them, and the think value the user chose", async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    globalThis.fetch = ollamaAnswer(sent);
    const call = modelCallSettings("ollama:qwen3:0.6b", { temperature: 0.2, max_output_tokens: 512, top_k: 20, num_ctx: 8192, thinking: "off" });
    await generateText({
      model: resolveModel("ollama:qwen3:0.6b", undefined, call.extraBody),
      prompt: "hi",
      temperature: call.temperature,
      maxOutputTokens: call.maxOutputTokens,
      providerOptions: call.providerOptions,
    });
    expect(sent[0]?.url).toMatch(/\/api\/chat$/);
    expect(sent[0]?.body).toMatchObject({
      model: "qwen3:0.6b",
      think: false,
      options: { temperature: 0.2, num_predict: 512, top_k: 20, num_ctx: 8192 },
    });
    expect(sent[0]?.body).not.toHaveProperty("temperature");
    expect(sent[0]?.body).not.toHaveProperty("max_output_tokens");
  });

  it("sends no think and no options when the user set nothing, so the model keeps its own defaults", async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    globalThis.fetch = ollamaAnswer(sent);
    await generateText({ model: resolveModel("ollama:qwen3:0.6b"), prompt: "hi" });
    expect(sent[0]?.body).not.toHaveProperty("think");
    expect(sent[0]?.body).not.toHaveProperty("options");
  });
});

describe("a helper call with the chat's Ollama settings", () => {
  it("sends the chat's context length and think value with the helper's own temperature and output cap", async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    globalThis.fetch = ollamaAnswer(sent);
    const { singleShotLlm } = await import("../../../../src/lib/llm.ts");
    const call = modelCallSettings("ollama:qwen3:0.6b", { num_ctx: 16384, thinking: "off" });
    expect(await singleShotLlm("Name this chat", { model: "ollama:qwen3:0.6b", call })).toBe("ok");
    expect(sent[0]?.body).toMatchObject({ think: false, options: { num_ctx: 16384, temperature: 0.1, num_predict: 1024 } });
  });

  it("puts the user's temperature and output cap in place of the helper's", async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    globalThis.fetch = ollamaAnswer(sent);
    const { singleShotLlm } = await import("../../../../src/lib/llm.ts");
    const call = modelCallSettings("ollama:qwen3:0.6b", { temperature: 0.7, max_output_tokens: 300 });
    await singleShotLlm("Name this chat", { model: "ollama:qwen3:0.6b", call });
    expect(sent[0]?.body).toMatchObject({ options: { temperature: 0.7, num_predict: 300 } });
    expect(sent[0]?.body).not.toHaveProperty("think");
  });
});

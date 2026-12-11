import { after, before, describe, it } from "node:test";
import { expect } from "expect";
import {
  describeModelSettings,
  mergeProviderOptions,
  modelCallSettings,
  modelParametersProblem,
  modelSettingsFor,
  parseModelSettings,
} from "../../../../src/lib/model-settings.ts";
import {
  type FakeOllama,
  GEMMA3_SHOW,
  LEVELS_SHOW,
  OLDER_OLLAMA_SHOW,
  QWEN3_SHOW,
  startFakeOllama,
} from "../../../helpers/fake-ollama.ts";

const NEMOTRON = "nvidia:nvidia/nemotron-3.5-super-vl-120b-a12b";
const OLLAMA_KEYS = [
  "temperature",
  "top_p",
  "top_k",
  "min_p",
  "max_output_tokens",
  "num_ctx",
  "thinking",
  "repeat_penalty",
  "repeat_last_n",
  "presence_penalty",
  "frequency_penalty",
  "seed",
];

let ollama: FakeOllama;
let env: Record<string, string>;
before(async () => {
  ollama = await startFakeOllama({
    "qwen3:0.6b": QWEN3_SHOW,
    "gemma3:270m": GEMMA3_SHOW,
    "gpt-oss:20b": LEVELS_SHOW,
    "deepseek-r1:7b": OLDER_OLLAMA_SHOW,
  });
  env = { OLLAMA_BASE_URL: ollama.baseUrl };
});
after(() => ollama.close());

function choices(setting: unknown): string[] {
  const select = setting as { type?: string; options?: { value: string }[] } | undefined;
  return select?.type === "select" ? (select.options ?? []).map((option) => option.value) : [];
}

describe("the parameters each model offers", () => {
  it("are those its provider takes", async () => {
    expect(Object.keys(await modelSettingsFor("openai:gpt-5", {}))).toEqual(["temperature", "top_p", "max_output_tokens", "reasoning_effort"]);
    expect(Object.keys(await modelSettingsFor("openrouter:anthropic/claude-sonnet-4.5", {}))).toEqual([
      "temperature",
      "top_p",
      "max_output_tokens",
      "reasoning_effort",
      "thinking_budget",
    ]);
    expect(Object.keys(await modelSettingsFor(NEMOTRON, {}))).toEqual(["temperature", "top_p", "max_output_tokens", "reasoning_effort", "thinking"]);
    expect(await modelSettingsFor("unknown:model", {})).toEqual({});
  });

  it("offer each provider's own reasoning efforts", async () => {
    const efforts = async (model: string) => choices((await modelSettingsFor(model, {})).reasoning_effort);
    expect(await efforts(NEMOTRON)).toEqual(["low", "medium", "high"]);
    expect(await efforts("groq:openai/gpt-oss-20b")).toEqual(["low", "medium", "high"]);
    expect(await efforts("openai:gpt-5")).toEqual(["none", "minimal", "low", "medium", "high", "xhigh"]);
  });

  it("are narrowed by AGENT_MODEL_PARAMETERS for a listed model only", async () => {
    const narrowed = { ...env, AGENT_MODEL_PARAMETERS: JSON.stringify({ "groq:qwen/qwen3.8-27b": ["temperature", "max_output_tokens"], "ollama:qwen3:0.6b": ["num_ctx", "thinking"] }) };
    expect(Object.keys(await modelSettingsFor("groq:qwen/qwen3.8-27b", narrowed))).toEqual(["temperature", "max_output_tokens"]);
    expect(Object.keys(await modelSettingsFor("groq:openai/gpt-oss-20b", narrowed))).toContain("reasoning_effort");
    expect(Object.keys(await modelSettingsFor("ollama:qwen3:0.6b", narrowed))).toEqual(["num_ctx", "thinking"]);
    expect(Object.keys(await describeModelSettings(["groq:qwen/qwen3.8-27b", "unknown:model"], narrowed))).toEqual(["groq:qwen/qwen3.8-27b"]);
  });

  it("refuse an AGENT_MODEL_PARAMETERS that is not JSON or names what the provider does not take", async () => {
    expect(modelParametersProblem({})).toBeNull();
    expect(modelParametersProblem({ AGENT_MODEL_PARAMETERS: "temperature" })).toMatch(/must be JSON/);
    expect(modelParametersProblem({ AGENT_MODEL_PARAMETERS: '{"groq:x":["warmth"]}' })).toMatch(/lists of parameter names/);
    expect(modelParametersProblem({ AGENT_MODEL_PARAMETERS: '{"ollama:qwen3":["reasoning_effort"]}' })).toMatch(/does not take/);
    expect(modelParametersProblem({ AGENT_MODEL_PARAMETERS: '{"groq:x":["top_k"]}' })).toMatch(/does not take/);
    expect(modelParametersProblem({ AGENT_MODEL_PARAMETERS: '{"ollama:qwen3":["top_k","num_ctx","seed","thinking"]}' })).toBeNull();
    expect(modelParametersProblem({ AGENT_MODEL_PARAMETERS: '{"acme:x":["temperature"]}' })).toMatch(/has no parameters/);
    expect(await modelSettingsFor("ollama:qwen3:0.6b", { ...env, AGENT_MODEL_PARAMETERS: "temperature" })).toHaveProperty("thinking");
  });
});

describe("an Ollama model", () => {
  it("offers Ollama's options, Thinking as the model accepts it and a context length up to the model's own", async () => {
    const settings = await modelSettingsFor("ollama:qwen3:0.6b", env);
    expect(Object.keys(settings)).toEqual(OLLAMA_KEYS);
    expect(choices(settings.thinking)).toEqual(["off", "on"]);
    expect(settings.thinking?.description).toBe("Whether the model thinks before it answers. This model thinks unless told not to.");
    expect(settings.num_ctx).toMatchObject({ type: "number", min: 2048, max: 40960, integer: true });
    expect(settings.max_output_tokens).toMatchObject({ max: 40960 });
    expect(ollama.asked).toContain("/api/show qwen3:0.6b");
  });

  it("names the model's own defaults", async () => {
    const settings = await modelSettingsFor("ollama:qwen3:0.6b", env);
    expect(settings.temperature?.description).toMatch(/ This model's default is 0\.6\.$/);
    expect(settings.top_k?.description).toMatch(/ This model's default is 20\.$/);
    expect(settings.min_p?.description).not.toMatch(/default is/);
  });

  it("offers no Thinking for a model that does not think", async () => {
    const settings = await modelSettingsFor("ollama:gemma3:270m", env);
    expect(settings).not.toHaveProperty("thinking");
    expect(settings.num_ctx).toMatchObject({ max: 32768 });
    expect(settings.top_k?.description).toMatch(/default is 64\.$/);
  });

  it("offers the thinking levels a model names, and On and Off from an Ollama without thinking levels", async () => {
    const levels = (await modelSettingsFor("ollama:gpt-oss:20b", env)).thinking;
    expect(choices(levels)).toEqual(["low", "medium", "high"]);
    expect(levels?.description).toBe("Whether the model thinks before it answers, and how much. This model's default is Medium.");
    expect(choices((await modelSettingsFor("ollama:deepseek-r1:7b", env)).thinking)).toEqual(["on", "off"]);
  });

  it("offers the options every Ollama model takes, and no Thinking, when Ollama cannot describe it", async () => {
    const missing = await modelSettingsFor("ollama:not-pulled", env);
    expect(Object.keys(missing)).toEqual(OLLAMA_KEYS.filter((key) => key !== "thinking"));
    expect(missing.num_ctx).toMatchObject({ max: 131072 });
    const unreachable = await modelSettingsFor("ollama:qwen3:0.6b", { OLLAMA_BASE_URL: "http://127.0.0.1:9/api" });
    expect(unreachable).not.toHaveProperty("thinking");
  });
});

describe("the values a user sends", () => {
  it("are kept when they fit the model", async () => {
    expect(await parseModelSettings(NEMOTRON, { temperature: 0.3, reasoning_effort: "low", thinking: "off" }, {})).toEqual({
      ok: true,
      values: { temperature: 0.3, reasoning_effort: "low", thinking: "off" },
    });
    expect(await parseModelSettings("ollama:qwen3:0.6b", { num_ctx: 8192, top_k: 20, thinking: "off", presence_penalty: -0.5 }, env)).toEqual({
      ok: true,
      values: { num_ctx: 8192, top_k: 20, thinking: "off", presence_penalty: -0.5 },
    });
  });

  it("do not ask Ollama about the model when there are none", async () => {
    const before = ollama.asked.length;
    expect(await parseModelSettings("ollama:qwen3:0.6b", undefined, env)).toEqual({ ok: true, values: {} });
    expect(await parseModelSettings("ollama:qwen3:0.6b", {}, env)).toEqual({ ok: true, values: {} });
    expect(ollama.asked.length).toBe(before);
  });

  it("are refused with a reason when the model does not take them or they are out of bounds", async () => {
    const message = async (model: string, raw: Record<string, number | string>) => {
      const result = await parseModelSettings(model, raw, env);
      return result.ok ? null : result.message;
    };
    expect(await message("ollama:qwen3:0.6b", { reasoning_effort: "low" })).toBe('The model ollama:qwen3:0.6b has no setting "reasoning_effort".');
    expect(await message("ollama:gemma3:270m", { thinking: "on" })).toBe('The model ollama:gemma3:270m has no setting "thinking".');
    expect(await message("ollama:qwen3:0.6b", { thinking: "high" })).toBe("Thinking must be one of off, on for the model ollama:qwen3:0.6b.");
    expect(await message("ollama:qwen3:0.6b", { num_ctx: 65536 })).toBe("Context length must be at most 40960 for the model ollama:qwen3:0.6b.");
    expect(await message(NEMOTRON, { temperature: 3 })).toBe(`Temperature must be at most 2 for the model ${NEMOTRON}.`);
    expect(await message(NEMOTRON, { max_output_tokens: 1000.5 })).toBe(`Max output tokens must be a whole number for the model ${NEMOTRON}.`);
    expect(await message(NEMOTRON, { reasoning_effort: "none" })).toBe(`Reasoning effort must be one of low, medium, high for the model ${NEMOTRON}.`);
    expect(await message(NEMOTRON, { temperature: "0.3" })).toMatch(/^Temperature /);
    expect(await message("openrouter:x/y", { reasoning_effort: "low", thinking_budget: 2048 })).toMatch(/not both/);
  });
});

describe("the call a model gets", () => {
  it("carries the common parameters as they are", () => {
    expect(modelCallSettings("groq:x", { temperature: 0.2, top_p: 0.9, max_output_tokens: 1024 })).toEqual({
      temperature: 0.2,
      topP: 0.9,
      maxOutputTokens: 1024,
      providerOptions: {},
    });
  });

  it("carries reasoning in each provider's own option", () => {
    expect(modelCallSettings("openai:gpt-5", { reasoning_effort: "low" }).providerOptions).toEqual({ openai: { reasoningEffort: "low" } });
    expect(modelCallSettings("groq:x", { reasoning_effort: "low" }).providerOptions).toEqual({ groq: { reasoningEffort: "low" } });
    expect(modelCallSettings("openrouter:x/y", { reasoning_effort: "high" }).providerOptions).toEqual({
      openrouter: { reasoning: { effort: "high" } },
    });
    expect(modelCallSettings("openrouter:x/y", { thinking_budget: 4096 }).providerOptions).toEqual({
      openrouter: { reasoning: { max_tokens: 4096 } },
    });
    expect(modelCallSettings(NEMOTRON, { reasoning_effort: "medium", thinking: "on" })).toEqual({
      providerOptions: { openai: { reasoningEffort: "medium" } },
      extraBody: { chat_template_kwargs: { enable_thinking: true } },
    });
  });

  it("gives Ollama its own options and think value, and nothing extra when the user set nothing", () => {
    expect(modelCallSettings("ollama:qwen3:0.6b", { temperature: 0.2, top_k: 20, num_ctx: 8192, seed: 7, thinking: "off" })).toEqual({
      temperature: 0.2,
      providerOptions: {},
      extraBody: { options: { top_k: 20, num_ctx: 8192, seed: 7 }, think: false },
    });
    expect(modelCallSettings("ollama:gpt-oss:20b", { thinking: "high" }).extraBody).toEqual({ think: "high" });
    expect(modelCallSettings("ollama:qwen3:0.6b", {})).toEqual({ providerOptions: {} });
  });

  it("keeps the agent's own provider options next to the user's", () => {
    expect(
      mergeProviderOptions({ openai: { store: false, promptCacheKey: "k" } }, { openai: { reasoningEffort: "low" }, groq: { reasoningEffort: "none" } }),
    ).toEqual({ openai: { store: false, promptCacheKey: "k", reasoningEffort: "low" }, groq: { reasoningEffort: "none" } });
  });
});

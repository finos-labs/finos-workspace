import { describe, it } from "node:test";
import { expect } from "expect";
import { ollamaBaseUrl, ollamaChatBody, parseOllamaShow } from "../../../../src/lib/ollama.ts";
import { GEMMA3_SHOW, LEVELS_SHOW, QWEN3_SHOW } from "../../../helpers/fake-ollama.ts";

describe("what Ollama says about a model", () => {
  it("is read into its thinking values, capabilities, numeric defaults and context length", () => {
    expect(parseOllamaShow(QWEN3_SHOW)).toEqual({
      capabilities: ["completion", "tools", "thinking"],
      thinking: { values: [false, true], default: true },
      defaults: { repeat_penalty: 1, temperature: 0.6, top_k: 20, top_p: 0.95 },
      contextLength: 40960,
    });
    expect(parseOllamaShow(GEMMA3_SHOW)).toMatchObject({ thinking: null, defaults: { top_k: 64, top_p: 0.95 }, contextLength: 32768 });
    expect(parseOllamaShow(LEVELS_SHOW)).toMatchObject({ thinking: { values: ["low", "medium", "high"], default: "medium" }, defaults: {} });
  });

  it("drops a thinking description it cannot read and refuses what is not a description", () => {
    expect(parseOllamaShow({ ...QWEN3_SHOW, thinking: { values: [{ level: 1 }] } })).toMatchObject({ thinking: null });
    expect(parseOllamaShow({ capabilities: "completion" })).toBeNull();
    expect(parseOllamaShow("not json")).toBeNull();
  });
});

describe("the chat body sent to Ollama", () => {
  it("moves the settings the package puts at the top into options, where Ollama reads them", () => {
    const body = ollamaChatBody(
      { model: "qwen3:0.6b", messages: [], temperature: 0.2, top_p: 0.9, max_output_tokens: 300, think: false },
      { options: { top_k: 20, num_ctx: 8192 }, think: "high" },
    );
    expect(body).toEqual({
      model: "qwen3:0.6b",
      messages: [],
      options: { temperature: 0.2, top_p: 0.9, num_predict: 300, top_k: 20, num_ctx: 8192 },
      think: "high",
    });
  });

  it("leaves think out unless the user set it, so the model's own default applies", () => {
    expect(ollamaChatBody({ model: "qwen3:0.6b", messages: [], think: false })).toEqual({ model: "qwen3:0.6b", messages: [] });
    expect(ollamaChatBody({ model: "m", messages: [], think: false }, { think: false })).toMatchObject({ think: false });
  });
});

describe("the Ollama address", () => {
  it("defaults to the local API and loses a trailing slash", () => {
    expect(ollamaBaseUrl({})).toBe("http://localhost:11434/api");
    expect(ollamaBaseUrl({ OLLAMA_BASE_URL: "http://host.docker.internal:11434/api/" })).toBe("http://host.docker.internal:11434/api");
  });
});

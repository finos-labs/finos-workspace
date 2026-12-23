import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { expect } from "expect";
import type { LanguageModel } from "ai";
import { MockLanguageModelV3 } from "ai/test";

const prompts: string[] = [];
let reply: (prompt: string) => string = () => "";
let resolved: string[] = [];

function model(): LanguageModel {
  return new MockLanguageModelV3({
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt);
      prompts.push(prompt);
      return {
        content: [{ type: "text", text: reply(prompt) }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      };
    },
  }) as unknown as LanguageModel;
}

const realProviders = await import("../../../../../../src/lib/providers.ts");
mock.module("../../../../../../src/lib/providers.ts", {
  exports: {
    ...realProviders,
    resolveModel: (id: string) => {
      if (id.startsWith("missing:")) throw new Error(`No provider for model "${id}".`);
      resolved.push(id);
      return model();
    },
  },
});

const { translateTextHandler } = await import("../../../../../../mcp-server/src/tools/backend/language/translate-text.ts");
const { classifyTextHandler, matchLabel } = await import("../../../../../../mcp-server/src/tools/backend/language/classify-text.ts");
const { TOOLS, isToolEnabled } = await import("../../../../../../mcp-server/src/app.ts");

const saved = { translate: process.env.AGENT_TRANSLATE_MODEL, classify: process.env.AGENT_CLASSIFY_MODEL };
beforeEach(() => {
  prompts.length = 0;
  resolved = [];
  reply = () => "";
});
afterEach(() => {
  for (const [key, value] of [["AGENT_TRANSLATE_MODEL", saved.translate], ["AGENT_CLASSIFY_MODEL", saved.classify]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const text = (result: { content: { text: string }[] }) => result.content.map((item) => item.text).join("\n");

describe("translate_text", () => {
  it("asks the translation model for the target language and returns only the translation", async () => {
    process.env.AGENT_TRANSLATE_MODEL = "nvidia:nvidia/riva-translate-4b-instruct-v2";
    reply = () => "  Bonjour le monde  ";
    const result = await translateTextHandler({ text: "Hello world", target_language: "French", source_language: "English" });
    expect(text(result)).toBe("Bonjour le monde");
    expect(resolved).toEqual(["nvidia:nvidia/riva-translate-4b-instruct-v2"]);
    expect(prompts[0]).toContain("from English into French");
    expect(prompts[0]).toContain("Hello world");
  });

  it("reports a missing or unusable model as an error, not a translation", async () => {
    delete process.env.AGENT_TRANSLATE_MODEL;
    expect(text(await translateTextHandler({ text: "Hello", target_language: "fr" }))).toContain("TRANSLATION_UNAVAILABLE");
    process.env.AGENT_TRANSLATE_MODEL = "missing:model";
    expect(text(await translateTextHandler({ text: "Hello", target_language: "fr" }))).toContain("No provider for model");
  });
});

describe("classify_text", () => {
  it("labels each item with one of the labels, in the order given", async () => {
    process.env.AGENT_CLASSIFY_MODEL = "groq:openai/gpt-oss-20b";
    reply = (prompt) => (prompt.includes("refund") ? "Billing." : prompt.includes("crash") ? '"bug"' : "I am not sure");
    const result = await classifyTextHandler({
      items: ["I want a refund", "The app crashes on start", "Nice weather"],
      labels: ["billing", "bug", "feature request"],
    });
    expect(JSON.parse(text(result))).toEqual({
      labels: ["billing", "bug", "feature request"],
      results: [
        { item: 1, label: "billing" },
        { item: 2, label: "bug" },
        { item: 3, label: "unclassified" },
      ],
    });
  });

  it("matches a reply to a label exactly, or by the one label it names", () => {
    const labels = ["positive", "negative", "very negative"];
    expect(matchLabel("Positive", labels)).toBe("positive");
    expect(matchLabel("**very negative**", labels)).toBe("very negative");
    expect(matchLabel("The answer is positive.", labels)).toBe("positive");
    expect(matchLabel("positive or negative", labels)).toBe("unclassified");
    expect(matchLabel("unclassified", labels)).toBe("unclassified");
  });
});

describe("the language tools", () => {
  it("are offered only when their model is set up", () => {
    const tool = (name: string) => TOOLS.find((entry) => entry.name === name)!;
    const base = { documents: false, companion: false, webSearch: false };
    expect(isToolEnabled(tool("translate_text"), base)).toBe(false);
    expect(isToolEnabled(tool("classify_text"), base)).toBe(false);
    expect(isToolEnabled(tool("translate_text"), { ...base, translate: true })).toBe(true);
    expect(isToolEnabled(tool("classify_text"), { ...base, classify: true })).toBe(true);
  });
});

import { describe, it, beforeEach } from "node:test";
import { expect } from "expect";
import { runAgentLoop } from "../../../src/agent/loop.ts";
import { modelCallSettings } from "../../../src/lib/model-settings.ts";
import type { QueryRequest } from "../../../src/protocol/types.ts";
import { llmEmitsText, makeSpyMockLlm } from "../../helpers/mock-llm.ts";
import { collectGenerator } from "../../helpers/sse-reader.ts";
import { clearAllModuleState } from "../../helpers/clear-state.ts";

beforeEach(() => clearAllModuleState());

describe("the user's model settings", () => {
  it("reach every model call of the turn, with the agent's own provider options kept", async () => {
    const spy = makeSpyMockLlm(llmEmitsText("Done."));
    await collectGenerator(
      runAgentLoop({
        request: { messages: [{ role: "human", content: "hi" }] } as QueryRequest,
        rawModelId: "groq:openai/gpt-oss-20b",
        model: spy.model,
        callSettings: modelCallSettings("groq:openai/gpt-oss-20b", { temperature: 0.4, top_p: 0.8, reasoning_effort: "low" }),
        allWidgets: [],
        workspaceState: null,
        conversationId: "settings-chat",
      }),
    );
    expect(spy.calls.length).toBeGreaterThan(0);
    for (const call of spy.calls) {
      expect(call.settings).toMatchObject({
        temperature: 0.4,
        topP: 0.8,
        providerOptions: { groq: { reasoningEffort: "low" }, openai: { store: false } },
      });
    }
  });
});

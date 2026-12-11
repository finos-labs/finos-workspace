import { describe, it, beforeEach } from "node:test";
import { expect } from "expect";
import { runAgentLoop, type TurnEnd } from "../../../src/agent/loop.ts";
import type { QueryRequest, SSEEvent } from "../../../src/protocol/types.ts";
import { llmCallsToolWithText, llmEmitsText, makeSequencedSpyMockLlm } from "../../helpers/mock-llm.ts";
import { clearAllModuleState } from "../../helpers/clear-state.ts";
import { rememberRows } from "../../../src/agent/row-cache.ts";

beforeEach(() => clearAllModuleState());

const SQL = { display_summary: "Checking the top close", sql: "SELECT MAX(close) AS m FROM prices" };

async function ask(chat: string, steps: Parameters<typeof makeSequencedSpyMockLlm>[0]) {
  await rememberRows(chat, "prices", [
    { symbol: "NVDA", close: 100 },
    { symbol: "AAPL", close: 200 },
  ]);
  const spy = makeSequencedSpyMockLlm(steps);
  const run = runAgentLoop({
    request: { messages: [{ role: "human", content: "what is the top close?" }] } as QueryRequest,
    rawModelId: "openai:gpt-4o-mini",
    model: spy.model,
    allWidgets: [],
    workspaceState: null,
    promptSuggestionsEnabled: false,
    conversationId: chat,
  });
  const events: SSEEvent[] = [];
  let end: TurnEnd | undefined;
  for (;;) {
    const next = await run.next();
    if (next.done) {
      end = next.value;
      break;
    }
    events.push(next.value);
  }
  return { events, end, calls: spy.calls };
}

const chunks = (events: SSEEvent[]): string[] =>
  events.filter((e) => e.event === "copilotMessageChunk").map((e) => (e.data as { delta: string }).delta);

const statuses = (events: SSEEvent[], eventType: string): string[] =>
  events
    .filter((e) => e.event === "copilotStatusUpdate" && (e.data as { eventType?: string }).eventType === eventType)
    .map((e) => (e.data as { message: string }).message);

const ASKED_TO_FINISH = "The model stopped without writing an answer. Asking it to finish.";

describe("a model that stops without writing an answer", () => {
  it("is asked once more, with what it did, and the answer it writes then is shown", async () => {
    const { events, end, calls } = await ask("te-recover", [
      llmCallsToolWithText("execute_sql", SQL, "Looking at the top close."),
      { finishReason: "stop" },
      llmEmitsText("The top close is 200."),
    ]);
    expect(chunks(events)).toEqual(["The top close is 200."]);
    expect(statuses(events, "INFO")).toContain(ASKED_TO_FINISH);
    expect(statuses(events, "WARNING")).toEqual([]);
    expect(end).toBe("answered");
    const prompt = JSON.stringify(calls.at(-1)!.messages);
    expect(prompt).toContain('"type":"tool-call"');
    expect(prompt).toContain('"type":"tool-result"');
    expect(prompt).toContain("You stopped without writing an answer for the user.");
  });

  it("is told so in the chat, with what was run, when it writes nothing again", async () => {
    const { events, end } = await ask("te-no-answer", [llmCallsToolWithText("execute_sql", SQL, "Looking at the top close."), { finishReason: "stop" }]);
    expect(chunks(events)).toEqual(["I ran `execute_sql`, but the model stopped before composing a final answer."]);
    expect(statuses(events, "WARNING")).toEqual(["Model stopped after tool output without a follow-up action."]);
    expect(end).toBe("failed");
  });

  it("is asked again with the call it was writing named when the stream ended in the middle of it", async () => {
    const { events, end, calls } = await ask("te-eof", [
      { cutOffToolCall: { toolName: "execute_sql", partialInput: '{"sql": "SELE' }, finishReason: "other", rawFinishReason: null },
      llmEmitsText("The top close is 200."),
    ]);
    expect(chunks(events)).toEqual(["The top close is 200."]);
    expect(statuses(events, "INFO")).toContain(ASKED_TO_FINISH);
    expect(end).toBe("answered");
    expect(JSON.stringify(calls.at(-1)!.messages)).toContain("Your call to `execute_sql` was cut off before its arguments were complete.");
  });

  it("says why when the stream keeps ending early", async () => {
    const { events, end } = await ask("te-eof-again", [{ finishReason: "other", rawFinishReason: null }]);
    expect(chunks(events)).toEqual(["The model stopped before composing a final answer. The response ended unexpectedly. Try asking again."]);
    expect(end).toBe("failed");
  });

  it("is not asked again when the provider's content filter stopped it", async () => {
    const { events, end, calls } = await ask("te-filter", [{ finishReason: "content-filter" }]);
    expect(calls).toHaveLength(1);
    expect(statuses(events, "INFO")).not.toContain(ASKED_TO_FINISH);
    expect(chunks(events)).toEqual([
      "The model stopped before composing a final answer. The provider's content filter stopped the response. Try asking again.",
    ]);
    expect(end).toBe("failed");
  });
});

describe("an answer that was cut short", () => {
  it("says it reached the model's output limit", async () => {
    const { events, end } = await ask("te-length", [{ text: "The top close", finishReason: "length" }]);
    expect(chunks(events)).toEqual(["The top close", "\n\n_The answer was cut off at the model's output limit._"]);
    expect(statuses(events, "WARNING")).toEqual(["The answer was cut off at the model's output limit."]);
    expect(end).toBe("answered");
  });

  it("says the response ended before the answer was finished", async () => {
    const { events } = await ask("te-cut", [{ text: "The top close", finishReason: "other", rawFinishReason: null }]);
    expect(chunks(events).at(-1)).toBe("\n\n_The response ended before the model finished the answer._");
  });

  it("adds nothing to an answer the model finished", async () => {
    const { events } = await ask("te-whole", [llmEmitsText("The top close is 200.")]);
    expect(chunks(events)).toEqual(["The top close is 200."]);
    expect(statuses(events, "WARNING")).toEqual([]);
  });
});

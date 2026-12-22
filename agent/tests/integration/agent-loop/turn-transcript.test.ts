import { describe, it, beforeEach } from "node:test";
import { expect } from "expect";
import { runAgentLoop } from "../../../src/agent/loop.ts";
import type { AgentTool, QueryRequest, SSEEvent, ToolMessage } from "../../../src/protocol/types.ts";
import { llmEmitsText, makeMockLlm, makeSpyMockLlm } from "../../helpers/mock-llm.ts";
import { collectGenerator } from "../../helpers/sse-reader.ts";
import { clearAllModuleState } from "../../helpers/clear-state.ts";

beforeEach(() => clearAllModuleState());

const TOOLS: AgentTool[] = [
  {
    name: "Workspace_update_widget",
    server_id: "workspace",
    url: "http://api:8000/app/workspace-tools",
    description: "Update one existing widget.",
    input_schema: { properties: { widget_uuid: { type: "string" }, data_args: { type: "object" } } },
  },
];

const HUMAN = { role: "human" as const, content: "set the symbol to MSFT everywhere" };

function ask(messages: QueryRequest["messages"], model: ReturnType<typeof makeMockLlm>, chat: string): Promise<SSEEvent[]> {
  return collectGenerator(
    runAgentLoop({
      request: { messages, tools: TOOLS } as unknown as QueryRequest,
      rawModelId: "openai:gpt-4o-mini",
      model,
      allWidgets: [],
      workspaceState: null,
      promptSuggestionsEnabled: false,
      conversationId: chat,
    }),
  );
}

const updates = (...uuids: string[]) => ({
  toolCalls: uuids.map((uuid) => ({
    toolName: "Workspace_update_widget",
    input: { widget_uuid: uuid, data_args: { symbol: "MSFT" } },
  })),
  finishReason: "tool-calls" as const,
});

type Emitted = { input_arguments: { parameters: Record<string, unknown> }; extra_state: Record<string, unknown> };

function emitted(events: SSEEvent[]): Emitted {
  const calls = events.filter((e) => e.event === "copilotFunctionCall");
  expect(calls).toHaveLength(1);
  return calls[0].data as unknown as Emitted;
}

function result(of: Emitted, message: string): ToolMessage {
  return {
    role: "tool",
    function: "execute_agent_tool",
    input_arguments: { server_id: "workspace", tool_name: "Workspace_update_widget", parameters: of.input_arguments.parameters },
    data: [{ items: [{ content: JSON.stringify({ ok: true, command: "update_widget", message }) }] }],
    extra_state: of.extra_state,
  } as unknown as ToolMessage;
}

type PromptPart = { type: string; toolCallId?: string; toolName?: string; output?: { value?: unknown } };
type PromptMessage = { role: string; content: string | PromptPart[] };

function parts(prompt: unknown, role: string, type: string): PromptPart[] {
  return (prompt as PromptMessage[])
    .filter((message) => message.role === role && Array.isArray(message.content))
    .flatMap((message) => (message.content as PromptPart[]).filter((part) => part.type === type));
}

function userText(prompt: unknown): string {
  return JSON.stringify((prompt as PromptMessage[]).filter((message) => message.role === "user"));
}

describe("a turn that waits for the FINOS Workspace", () => {
  it("gives the model its own call back with the result of it, not a note", async () => {
    const first = emitted(await ask([HUMAN], makeMockLlm(updates("w-1")), "tt-one"));
    expect(first.extra_state.tool_call_id).toBe("c1");
    expect(first.extra_state.transcript_id).toEqual(expect.any(String));

    const spy = makeSpyMockLlm(llmEmitsText("Updated."));
    await ask([HUMAN, result(first, "Widget w-1 updated.")], spy.model, "tt-one");

    const prompt = spy.calls[0].messages;
    expect(parts(prompt, "assistant", "tool-call").map((p) => [p.toolCallId, p.toolName])).toEqual([["c1", "Workspace_update_widget"]]);
    const results = parts(prompt, "tool", "tool-result");
    expect(results.map((p) => p.toolCallId)).toEqual(["c1"]);
    expect(JSON.stringify(results[0].output)).toContain("Widget w-1 updated.");
    expect(userText(prompt)).not.toContain("Widget w-1 updated.");
  });

  it("answers every call of the step in order when they were made one per round trip", async () => {
    const first = emitted(await ask([HUMAN], makeMockLlm(updates("w-1", "w-2")), "tt-two"));
    const firstResult = result(first, "Widget w-1 updated.");
    const second = emitted(await ask([HUMAN, firstResult], makeMockLlm(llmEmitsText("MODEL SHOULD NOT RUN")), "tt-two"));
    expect(second.input_arguments.parameters.widget_uuid).toBe("w-2");
    expect(second.extra_state.tool_call_id).toBe("c2");

    const spy = makeSpyMockLlm(llmEmitsText("Both are updated."));
    await ask([HUMAN, firstResult, result(second, "Widget w-2 updated.")], spy.model, "tt-two");

    const prompt = spy.calls[0].messages;
    expect(parts(prompt, "assistant", "tool-call").map((p) => p.toolCallId)).toEqual(["c1", "c2"]);
    const results = parts(prompt, "tool", "tool-result");
    expect(results.map((p) => p.toolCallId)).toEqual(["c1", "c2"]);
    expect(JSON.stringify(results[0].output)).toContain("Widget w-1 updated.");
    expect(JSON.stringify(results[1].output)).toContain("Widget w-2 updated.");
  });

  it("tells the model a call of its step was not run when its turn never came", async () => {
    const first = emitted(await ask([HUMAN], makeMockLlm(updates("w-1", "w-2")), "tt-lost"));
    const { pending_tool_calls: _dropped, ...echoed } = first.extra_state;
    const spy = makeSpyMockLlm(llmEmitsText("w-1 is updated."));
    await ask([HUMAN, result({ ...first, extra_state: echoed }, "Widget w-1 updated.")], spy.model, "tt-lost");

    const results = parts(spy.calls[0].messages, "tool", "tool-result");
    expect(results.map((p) => p.toolCallId)).toEqual(["c1", "c2"]);
    expect(JSON.stringify(results[1].output)).toContain("This call was not run.");
  });

  it("gives the result as a note when the exchange is no longer kept", async () => {
    const first = emitted(await ask([HUMAN], makeMockLlm(updates("w-1")), "tt-gone"));
    const spy = makeSpyMockLlm(llmEmitsText("Updated."));
    const echoed = { ...first.extra_state, transcript_id: "00000000-0000-4000-8000-000000000000" };
    await ask([HUMAN, result({ ...first, extra_state: echoed }, "Widget w-1 updated.")], spy.model, "tt-gone");

    const prompt = spy.calls[0].messages;
    expect(parts(prompt, "assistant", "tool-call")).toEqual([]);
    expect(userText(prompt)).toContain("Widget w-1 updated.");
  });

  it("does not give one chat the exchange kept for another", async () => {
    const first = emitted(await ask([HUMAN], makeMockLlm(updates("w-1")), "tt-mine"));
    const spy = makeSpyMockLlm(llmEmitsText("Updated."));
    await ask([HUMAN, result(first, "Widget w-1 updated.")], spy.model, "tt-someone-else");

    expect(parts(spy.calls[0].messages, "assistant", "tool-call")).toEqual([]);
  });
});

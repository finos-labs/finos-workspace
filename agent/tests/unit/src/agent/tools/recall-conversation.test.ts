import { describe, it } from "node:test";
import { expect } from "expect";
import type { Message } from "../../../../../src/protocol/types.ts";
import { earlierEntries } from "../../../../../src/agent/history.ts";
import { makeRecallConversationTool } from "../../../../../src/agent/tools/recall-conversation.ts";
import { renderMetrics } from "../../../../../src/lib/metrics.ts";

const human = (content: string): Message => ({ role: "human", content });
const ai = (content: string): Message => ({ role: "ai", content });

function chat(pairs: number): Message[] {
  const messages: Message[] = [];
  for (let k = 1; k <= pairs; k++) {
    messages.push(
      human(`Question ${k}: what is the project code for workstream ${k}?`),
      ai(`The project code for workstream ${k} is ZK-${k * 7}. The review covered revenue, margins and supplier risk.`),
    );
  }
  messages.push(human("the current question"));
  return messages;
}

async function recall(messages: Message[], args: Record<string, unknown> = {}): Promise<string> {
  const tool = makeRecallConversationTool(earlierEntries(messages));
  return (await tool.execute!(args as never, { toolCallId: "t", messages: [] })) as string;
}

describe("recall_conversation — the latest messages", () => {
  it("reads the previous question and its answer by default", async () => {
    const text = await recall(chat(5));
    expect(text).toContain("10 earlier messages (numbered 1-10)");
    expect(text).toContain("#9 user: Question 5");
    expect(text).toContain("#10 assistant: The project code for workstream 5 is ZK-35");
    expect(text).not.toContain("#8 ");
  });

  it("reads as many of the latest as asked for", async () => {
    const text = await recall(chat(5), { last: 4 });
    for (const n of [7, 8, 9, 10]) expect(text).toContain(`#${n} `);
    expect(text).not.toContain("#6 ");
  });

  it("never reads the current question: the model has it", async () => {
    expect(await recall(chat(2), { last: 10 })).not.toContain("the current question");
  });
});

describe("recall_conversation — search by words", () => {
  it("finds the earlier message that has the words, far back in a long chat", async () => {
    const text = await recall(chat(300), { query: "project code workstream 3" });
    const first = text.split("\n\n")[1];
    expect(first.startsWith("#5 user") || first.startsWith("#6 assistant")).toBe(true);
    expect(text).toContain("ZK-21");
  });

  it("ranks by the words that few messages have, so common words do not drown the match", async () => {
    const text = await recall(chat(50), { query: "what is the project code for workstream 42" });
    const numbers = [...text.matchAll(/^#(\d+) /gm)].map((m) => Number(m[1]));
    expect(numbers.slice(0, 2).sort()).toEqual([83, 84]);
  });

  it("returns a handful of results, with a snippet of a long message around the words", async () => {
    const long = `${"filler ".repeat(500)}the codename is Peregrine ${"filler ".repeat(500)}`;
    const text = await recall([human("a"), ai(long), human("now")], { query: "peregrine" });
    expect(text).toContain("Peregrine");
    expect(text.length).toBeLessThan(1500);
    expect((await recall(chat(30), { query: "workstream" })).match(/^#\d+ /gm)!.length).toBeLessThanOrEqual(6);
  });

  it("says when nothing matches", async () => {
    expect(await recall(chat(3), { query: "zebra" })).toContain("None of them contains those words");
  });

  it("is case-insensitive and finds a number", async () => {
    const text = await recall(chat(30), { query: "ZK-196" });
    expect(text).toContain("workstream 28");
  });
});

describe("recall_conversation — by number", () => {
  it("reads the messages from one to another", async () => {
    const text = await recall(chat(10), { from: 3, to: 5 });
    expect(text).toContain("#3 user: Question 2");
    expect(text).toContain("#5 user: Question 3");
    expect(text).not.toContain("#6 ");
  });

  it("reads one message when only a number is given", async () => {
    const text = await recall(chat(10), { from: 8 });
    expect(text).toContain("#8 assistant");
    expect(text).not.toContain("#9 ");
  });

  it("reads a few at a time, not a whole chat", async () => {
    const text = await recall(chat(100), { from: 1, to: 200 });
    expect(text.match(/^#\d+ /gm)).toHaveLength(6);
  });

  it("says when there is no such message", async () => {
    expect(await recall(chat(2), { from: 50 })).toContain("There is no message 50");
  });
});

describe("recall_conversation — limits", () => {
  it("cuts one very long message and a long result", async () => {
    const huge = "word ".repeat(20_000);
    const text = await recall([human("a"), ai(huge), human("b"), ai(huge), human("now")], { last: 4 });
    expect(text.length).toBeLessThan(21_000);
    expect(text).toContain("more characters of #");
  });

  it("keeps the newest messages when the latest do not all fit, and says older ones were left out", async () => {
    const long = (n: number) => `answer ${n} ${"word ".repeat(1_400)}`;
    const messages: Message[] = [];
    for (let k = 1; k <= 5; k++) messages.push(human(`question ${k}`), ai(long(k)));
    messages.push(human("now"));
    const text = await recall(messages, { last: 10 });
    expect(text).toContain("#10 assistant: answer 5");
    expect(text).toContain("#9 user: question 5");
    expect(text).not.toContain("#1 user");
    expect(text.indexOf("[More messages were left out")).toBeLessThan(text.indexOf("#"));
  });

  it("reads one long message whole up to the limit of a call, and the rest from where it was cut", async () => {
    const answer = `${"a".repeat(15_000)}${"b".repeat(10_000)}END`;
    const messages = [human("q"), ai(answer), human("now")];
    const first = await recall(messages, { last: 1 });
    expect(first).toContain("a".repeat(15_000));
    expect(first).toContain("read on with from 2 and start 20000");
    expect(first).not.toContain("END");
    const rest = await recall(messages, { from: 2, start: 20_000 });
    expect(rest).toContain("[from character 20000]");
    expect(rest).toContain("END");
    expect(await recall(messages, { from: 2, start: 30_000 })).toContain("there is nothing from character 30000 on");
  });

  it("finds what an earlier tool returned", async () => {
    const messages: Message[] = [
      human("search the filings"),
      {
        role: "tool",
        function: "execute_agent_tool",
        input_arguments: { tool_name: "web_search", parameters: { query: "filings" } },
        data: [{ items: [{ content: "The 10-K lists the codename Kestrel." }] }],
      } as unknown as Message,
      ai("I found the filing."),
      human("now"),
    ];
    const text = await recall(messages, { query: "Kestrel" });
    expect(text).toContain("#2 tool: Result of web_search");
    expect(text).toContain("Kestrel");
  });

  it("says so in the first question of a conversation", async () => {
    expect(await recall([human("first")])).toContain("no earlier messages");
  });

  it("is counted, by how the model looked", async () => {
    await recall(chat(3), { query: "workstream" });
    await recall(chat(3), { from: 1 });
    await recall(chat(3));
    const text = renderMetrics();
    for (const mode of ["words", "numbers", "latest"]) {
      expect(text).toMatch(new RegExp(`agent_conversation_recalls_total\\{mode="${mode}"\\} \\d+`));
    }
  });
});

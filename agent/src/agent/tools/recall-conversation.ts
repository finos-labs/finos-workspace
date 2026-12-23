import { tool } from "ai";
import { z } from "zod";
import { metrics } from "../../lib/metrics.ts";
import { searchPassages } from "../../lib/page-text.ts";
import { canRankCandidates, rankCandidates } from "../../lib/semantic-ranking.ts";
import type { TranscriptEntry } from "../history.ts";
import { displaySummarySchema } from "./progress.ts";

const MAX_LAST = 10;
const MAX_RESULTS = 6;
const MAX_ENTRY_CHARS = 6_000;
const MAX_TOTAL_CHARS = 20_000;
const SNIPPET_BEFORE = 300;
const SNIPPET_AFTER = 500;

const recallConversationSchema = z.object({
  display_summary: displaySummarySchema,
  last: z
    .number()
    .int()
    .min(1)
    .max(MAX_LAST)
    .optional()
    .describe("Read the latest earlier messages: 2 is the previous question and its answer."),
  query: z
    .string()
    .max(500)
    .optional()
    .describe("Search earlier messages for a topic, question, name or number. Returns relevant passages with message numbers."),
  from: z.number().int().min(1).optional().describe("Read earlier messages by number, from this one."),
  to: z.number().int().min(1).optional().describe("…up to and including this one (default: the same as from)."),
  start: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("With from alone: read that message from this character on, as a note that it was cut off says."),
});

const recallConversationDescription =
  "Read the earlier part of this conversation, which you are not shown (you see only the current question and this turn). " +
  "Use it before answering anything that refers back to what was said or done earlier. " +
  "Earlier tool results are messages too. " +
  "`last`: the latest earlier messages; `query`: search their contents; `from`/`to`: numbered messages; `start`: the rest of a long message. A call returns a limited amount: narrow it down.";

function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function search(entries: TranscriptEntry[], query: string): TranscriptEntry[] {
  const terms = new Set(words(query));
  const documentFrequency = new Map<string, number>();
  const matches = entries.map(entry => {
    const found = new Set<string>();
    for (const [word] of entry.text.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) {
      if (terms.has(word)) found.add(word);
    }
    for (const word of found) documentFrequency.set(word, (documentFrequency.get(word) ?? 0) + 1);
    return { entry, found };
  });
  return matches
    .filter(match => match.found.size)
    .map(({ entry, found }) => ({
      entry,
      score: [...found].reduce((sum, term) => sum + Math.log(1 + entries.length / documentFrequency.get(term)!), 0),
    }))
    .sort((a, b) => b.score - a.score || b.entry.number - a.entry.number)
    .slice(0, MAX_RESULTS)
    .map((match) => match.entry);
}

function snippet(text: string, query: string): string {
  if (text.length <= SNIPPET_BEFORE + SNIPPET_AFTER) return text;
  const lower = text.toLowerCase();
  const phrase = lower.indexOf(query.toLowerCase());
  const at = phrase >= 0 ? phrase : words(query)
    .map((term) => lower.indexOf(term))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)[0];
  const start = Math.max(0, (at ?? 0) - SNIPPET_BEFORE);
  const end = Math.min(text.length, start + SNIPPET_BEFORE + SNIPPET_AFTER);
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

async function searchMessages(entries: TranscriptEntry[], query: string, scope?: string, signal?: AbortSignal): Promise<TranscriptEntry[]> {
  const lexical = search(entries, query);
  const literal = lexical.map(entry => ({ ...entry, text: snippet(entry.text, query) }));
  if (!canRankCandidates()) return literal;
  const normalized = query.toLowerCase();
  const exact = literal.filter(entry => entry.text.toLowerCase().includes(normalized));
  if (exact.length === MAX_RESULTS) return exact;
  const selected = new Set(exact.map(entry => entry.number));
  const matched = new Set(lexical.map(entry => entry.number));
  const candidates = [...lexical, ...entries.filter(entry => !matched.has(entry.number)).reverse()]
    .filter(entry => !selected.has(entry.number))
    .flatMap(entry => searchPassages(entry.text).map(passage => ({ ...entry, text: passage.text })));
  const ranking = await rankCandidates(query, candidates.map(entry => entry.text), { signal, scope, rerankLimit: MAX_RESULTS * 4 });
  if (!ranking.ranked) return literal;
  const results = [...exact];
  for (const index of ranking.indexes) {
    const entry = candidates[index];
    if (selected.has(entry.number)) continue;
    selected.add(entry.number);
    results.push(entry);
    if (results.length === MAX_RESULTS) break;
  }
  return results;
}

interface RenderOptions {
  newestFirst?: boolean;
  start?: number;
}

function render(entries: TranscriptEntry[], textOf: (entry: TranscriptEntry) => string, options: RenderOptions = {}): string {
  const entryChars = Math.max(MAX_ENTRY_CHARS, Math.floor(MAX_TOTAL_CHARS / Math.max(1, entries.length)));
  const order = options.newestFirst ? [...entries].reverse() : entries;
  const parts: Array<{ entry: TranscriptEntry; text: string }> = [];
  let total = 0;
  let left = false;
  for (const entry of order) {
    const start = options.start ?? 0;
    const full = textOf(entry);
    let text = full.slice(start);
    if (text.length > entryChars) {
      const end = start + entryChars;
      text = `${text.slice(0, entryChars)}… [${full.length - end} more characters of #${entry.number}: read on with from ${entry.number} and start ${end}]`;
    }
    if (start > 0) text = `[from character ${start}] ${text}`;
    if (total + text.length > MAX_TOTAL_CHARS && parts.length > 0) {
      left = true;
      break;
    }
    total += text.length;
    parts.push({ entry, text });
  }
  if (options.newestFirst) parts.reverse();
  const shown = parts.map(({ entry, text }) => `#${entry.number} ${entry.role}: ${text}`);
  if (left) {
    const note = "[More messages were left out to keep this short. Ask for fewer, or for particular numbers.]";
    if (options.newestFirst) shown.unshift(note);
    else shown.push(note);
  }
  return shown.join("\n\n");
}

export function makeRecallConversationTool(earlier: TranscriptEntry[], scope?: string) {
  const count = earlier.length;
  return tool({
    description: recallConversationDescription,
    inputSchema: recallConversationSchema,
    execute: async (args, { abortSignal }) => {
      if (count === 0) return "There are no earlier messages: this is the first question of the conversation.";
      const header = `The conversation has ${count} earlier messages (numbered 1-${count}).`;

      if (args.query?.trim()) {
        metrics.recalls.inc({ mode: "words" });
        const found = await searchMessages(earlier, args.query.trim(), scope, abortSignal);
        if (found.length === 0) {
          return `${header} None of them contains those words. Try other words, or read by number or with last.`;
        }
        return `${header} Matching messages, best first:\n\n${render(found, (entry) => entry.text)}`;
      }

      if (args.from !== undefined || args.to !== undefined) {
        metrics.recalls.inc({ mode: "numbers" });
        const from = args.from ?? args.to!;
        const to = args.start !== undefined ? from : Math.min(args.to ?? from, from + MAX_RESULTS - 1);
        if (from > count) return `${header} There is no message ${from}.`;
        const picked = earlier.filter((entry) => entry.number >= from && entry.number <= to);
        const single = picked.length === 1;
        if (single && args.start !== undefined && args.start >= picked[0].text.length) {
          return `${header} Message ${from} has ${picked[0].text.length} characters; there is nothing from character ${args.start} on.`;
        }
        return `${header}\n\n${render(picked, (entry) => entry.text, { start: single ? args.start : undefined })}`;
      }

      metrics.recalls.inc({ mode: "latest" });
      const picked = earlier.slice(-(args.last ?? 2));
      return `${header} The latest ${picked.length}:\n\n${render(picked, (entry) => entry.text, { newestFirst: true })}`;
    },
  });
}

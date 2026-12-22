import { z } from "zod";
import { rerankModelId } from "./retrieval-models.ts";

export interface RankedPassage {
  index: number;
  score?: number;
}

interface RerankResult {
  rankings: RankedPassage[];
  warning?: string;
}

const nvidiaResponseSchema = z.object({
  rankings: z.array(z.object({ index: z.number().int().nonnegative(), logit: z.number().finite() })),
});

const openrouterResponseSchema = z.object({
  results: z.array(z.object({ index: z.number().int().nonnegative(), relevance_score: z.number().finite() })),
});

export const RERANK_PROVIDER_NAMES = ["nvidia", "openrouter"];

export function rerankCandidateCount(topK: number): number {
  return rerankModelId() ? Math.min(512, topK * 4) : topK;
}

const nvidiaReranker = /^nvidia:([a-zA-Z0-9][a-zA-Z0-9_-]*\/[a-zA-Z0-9][a-zA-Z0-9_.-]*)$/;
const openrouterReranker = /^openrouter:([a-zA-Z0-9][a-zA-Z0-9_.-]*\/[a-zA-Z0-9][a-zA-Z0-9_.:-]*)$/;

interface Reranker {
  provider: "nvidia" | "openrouter";
  model: string;
  apiKey: string;
}

function reranker(): Reranker | null {
  const configured = rerankModelId();
  const nvidia = nvidiaReranker.exec(configured);
  if (nvidia && process.env.NVIDIA_API_KEY) return { provider: "nvidia", model: nvidia[1], apiKey: process.env.NVIDIA_API_KEY };
  const openrouter = openrouterReranker.exec(configured);
  if (openrouter && process.env.OPENROUTER_API_KEY) return { provider: "openrouter", model: openrouter[1], apiKey: process.env.OPENROUTER_API_KEY };
  return null;
}

export function hasReranker(): boolean {
  return reranker() !== null;
}

function rerankRequest(target: Reranker, query: string, passages: string[]): { url: string; body: unknown } {
  if (target.provider === "openrouter") {
    return {
      url: "https://openrouter.ai/api/v1/rerank",
      body: { model: target.model, query, documents: passages, top_n: passages.length },
    };
  }
  return {
    url: `https://ai.api.nvidia.com/v1/retrieval/${target.model}/reranking`,
    body: { model: target.model, query: { text: query }, passages: passages.map(text => ({ text })) },
  };
}

function rerankScores(target: Reranker, json: unknown): { index: number; logit: number }[] {
  if (target.provider === "openrouter") {
    return openrouterResponseSchema.parse(json).results.map(({ index, relevance_score }) => ({ index, logit: relevance_score }));
  }
  return nvidiaResponseSchema.parse(json).rankings;
}

async function rerankBatch(query: string, passages: string[], signal?: AbortSignal): Promise<RerankResult> {
  signal?.throwIfAborted();
  const fallback = passages.map((_, index) => ({ index }));
  const configured = rerankModelId();
  if (!configured || !passages.length) return { rankings: fallback };
  const target = reranker();
  if (!target) {
    return { rankings: fallback, warning: "Reranking needs a reranking model written nvidia:<model> or openrouter:<model> and the API key of its provider. Results use the original retrieval order." };
  }
  try {
    const deadline = AbortSignal.timeout(90_000);
    const request = rerankRequest(target, query, passages);
    const response = await fetch(request.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${target.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(request.body),
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { rankings: fallback, warning: `The reranker returned HTTP ${response.status}. Results use the original retrieval order.` };
    }
    const rankings = rerankScores(target, await response.json());
    const unique = new Set(rankings.map(item => item.index));
    if (rankings.length !== passages.length || unique.size !== passages.length || rankings.some(item => item.index >= passages.length)) {
      return { rankings: fallback, warning: "The reranker returned an incomplete ranking. Results use the original retrieval order." };
    }
    rankings.sort((a, b) => b.logit - a.logit || a.index - b.index);
    return { rankings: rankings.map(({ index, logit }) => ({ index, score: logit })) };
  } catch {
    signal?.throwIfAborted();
    return { rankings: fallback, warning: "The reranker could not score the candidates. Results use the original retrieval order." };
  }
}

export async function rerankPassages(query: string, passages: string[], signal?: AbortSignal): Promise<RerankResult> {
  if (passages.length <= 128 || !rerankModelId()) return rerankBatch(query, passages, signal);
  const rankings: RankedPassage[] = [];
  for (let offset = 0; offset < passages.length; offset += 128) {
    const batch = await rerankBatch(query, passages.slice(offset, offset + 128), signal);
    if (batch.warning) return { rankings: passages.map((_, index) => ({ index })), warning: batch.warning };
    for (const item of batch.rankings) rankings.push({ ...item, index: item.index + offset });
  }
  rankings.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.index - b.index);
  return { rankings };
}

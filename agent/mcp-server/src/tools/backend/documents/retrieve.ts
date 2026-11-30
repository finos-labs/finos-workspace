import { APICallError, embed, embedMany, cosineSimilarity, type EmbeddingModel } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createOllama } from "ollama-ai-provider-v2";
import type { DocChunk } from "./chunk.ts";
import { embeddingProfile, modelProfile, textEmbeddingModelId, type DocumentCheckpoint } from "./document-index.ts";
import { listDocuments, type StoredDocument } from "./store.ts";
import { embedImageQuery, imageEmbeddingModelId } from "./image-embeddings.ts";
import { rerankCandidateCount, rerankDocuments } from "./rerank.ts";
import { runInChild } from "../../../../../src/lib/isolate.ts";
import { INGEST_TIMEOUT_MS } from "./limits.ts";
import { getLogger } from "../../../lib/logger.ts";

const logger = getLogger(["mcp", "documents", "retrieve"]);

type EmbedKind = "query" | "passage";

const EMBED_BATCH_SIZE = 256;

function withInputType(kind: EmbedKind): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    return fetch(input, {
      ...init,
      body: JSON.stringify({ ...body, input_type: kind, truncate: "NONE" }),
    });
  }) as typeof fetch;
}

interface EmbeddingProvider {
  keyEnv?: string;
  model: (modelId: string, kind: EmbedKind, apiKey: string) => EmbeddingModel;
}

const EMBEDDING_PROVIDERS: Record<string, EmbeddingProvider> = {
  openai: {
    keyEnv: "OPENAI_API_KEY",
    model: (id, _kind, apiKey) => createOpenAI({ apiKey }).textEmbeddingModel(id),
  },
  openrouter: {
    keyEnv: "OPENROUTER_API_KEY",
    model: (id, _kind, apiKey) => createOpenRouter({ apiKey }).textEmbeddingModel(id),
  },
  nvidia: {
    keyEnv: "NVIDIA_API_KEY",
    model: (id, kind, apiKey) =>
      createOpenAI({
        apiKey,
        baseURL: "https://integrate.api.nvidia.com/v1",
        fetch: withInputType(kind),
      }).textEmbeddingModel(id),
  },
  ollama: {
    model: (id) =>
      createOllama({ baseURL: process.env.OLLAMA_BASE_URL || "http://localhost:11434/api" }).textEmbeddingModel(id),
  },
};

export const EMBEDDING_PROVIDER_NAMES = Object.keys(EMBEDDING_PROVIDERS);

function splitModelId(raw: string): { provider: string; modelId: string } | null {
  const colon = raw.indexOf(":");
  if (colon <= 0 || colon === raw.length - 1) return null;
  return { provider: raw.slice(0, colon), modelId: raw.slice(colon + 1) };
}

export function embeddingProblem(): string | null {
  const raw = textEmbeddingModelId();
  if (!raw) return "AGENT_EMBED_MODEL is not set: document search needs an embedding model, written <provider>:<model>.";
  const parsed = splitModelId(raw);
  const provider = parsed && EMBEDDING_PROVIDERS[parsed.provider];
  if (!parsed || !provider) {
    return `AGENT_EMBED_MODEL "${raw}" must be <provider>:<model> with a provider that embeds (${Object.keys(EMBEDDING_PROVIDERS).join(", ")}).`;
  }
  if (provider.keyEnv && !process.env[provider.keyEnv]) {
    return `AGENT_EMBED_MODEL names ${parsed.provider}, which needs ${provider.keyEnv}.`;
  }
  return null;
}

const _embedModels: Partial<Record<EmbedKind, EmbeddingModel>> = {};
let cachedEmbeddingProfile: string | undefined;

export function getEmbeddingModel(kind: EmbedKind): EmbeddingModel {
  const profile = embeddingProfile();
  if (profile !== cachedEmbeddingProfile) {
    _resetEmbeddingModel();
    cachedEmbeddingProfile = profile;
  }
  const memoized = _embedModels[kind];
  if (memoized) return memoized;
  const problem = embeddingProblem();
  if (problem) throw new Error(problem);
  const { provider, modelId } = splitModelId(textEmbeddingModelId())!;
  const { keyEnv, model } = EMBEDDING_PROVIDERS[provider];
  return (_embedModels[kind] = model(modelId, kind, keyEnv ? process.env[keyEnv]! : ""));
}

export function _resetEmbeddingModel(): void {
  delete _embedModels.query;
  delete _embedModels.passage;
}

export function _setEmbeddingModelForTest(model: EmbeddingModel): void {
  cachedEmbeddingProfile = embeddingProfile();
  _embedModels.query = model;
  _embedModels.passage = model;
}

interface EmbedOptions {
  checkpoint?: DocumentCheckpoint;
  beforeRequest?: (count: number) => void;
  signal?: AbortSignal;
}

export async function embedChunks(chunks: DocChunk[], options: EmbedOptions = {}): Promise<number[][]> {
  if (chunks.length === 0) return [];
  const model = getEmbeddingModel("passage");
  const startedAt = Date.now();
  const embeddings: number[][] = [];
  for (let i = 0; i < chunks.length; i += EMBED_BATCH_SIZE) {
    options.signal?.throwIfAborted();
    const values = chunks.slice(i, i + EMBED_BATCH_SIZE).map((c) => c.text);
    const build = async () => {
      options.beforeRequest?.(values.length);
      const batch = await embedMany({ model, values, abortSignal: options.signal, providerOptions: { ollama: { truncate: false } } });
      return batch.embeddings;
    };
    const vectors = options.checkpoint ? await options.checkpoint.embedBatch(values, build) : await build();
    embeddings.push(...vectors);
  }
  logger.info("Embedded chunks", {
    count: chunks.length,
    ms: Date.now() - startedAt,
    dim: embeddings[0]?.length ?? 0,
  });
  return embeddings;
}

function inputTooLong(error: unknown): boolean {
  return APICallError.isInstance(error) && (error.statusCode === 413 ||
    ([400, 422].includes(error.statusCode ?? 0) && /context.length|input.{0,60}(?:too long|exceeds|length limit)|too many tokens|maximum.{0,40}tokens/i.test(error.message)));
}

export async function embedDocumentPassages(chunks: DocChunk[], options: EmbedOptions) {
  const indexed: DocChunk[] = [];
  const embeddings: number[][] = [];
  async function add(batch: DocChunk[]): Promise<void> {
    try {
      const vectors = await embedChunks(batch, options);
      for (const chunk of batch) {
        const index = indexed.length;
        indexed.push({ ...chunk, index, id: `${chunk.docId}:${index}` });
      }
      embeddings.push(...vectors);
    } catch (error) {
      if (!inputTooLong(error)) throw error;
      if (batch.length > 1) {
        const mid = Math.ceil(batch.length / 2);
        await add(batch.slice(0, mid));
        await add(batch.slice(mid));
        return;
      }
      const [chunk] = batch;
      const limit = Math.max(1, Math.floor(chunk.tokens / 2));
      const input = { id: chunk.docId, pages: [{ text: chunk.text, page: chunk.page }], startIndex: 0,
        options: { targetTokens: limit, maxTokens: limit, overlapTokens: 0 } };
      const parts = await runInChild<typeof input, DocChunk[]>(new URL("./chunk.ts", import.meta.url).pathname, input,
        { timeoutMs: INGEST_TIMEOUT_MS, label: "split embedding passage", logger });
      if (parts.length < 2) throw error;
      for (const part of parts) part.kind = chunk.kind;
      await add(parts);
    }
  }
  for (let i = 0; i < chunks.length; i += EMBED_BATCH_SIZE) await add(chunks.slice(i, i + EMBED_BATCH_SIZE));
  return { chunks: indexed, embeddings };
}

interface RetrievedChunk {
  chunk: DocChunk;
  doc: StoredDocument;
  score: number;
  imageOnly?: boolean;
}

function pageKey(id: string, page: number): string {
  return JSON.stringify([id, page]);
}

function combineRanks(text: RetrievedChunk[], image: RetrievedChunk[]): RetrievedChunk[] {
  if (!text.length) return image;
  if (!image.length) return text;
  const fused = new Map<DocChunk, RetrievedChunk>();
  for (const ranking of [text, image]) {
    for (const [i, hit] of ranking.entries()) {
      const weight = 1 / (61 + i);
      const previous = fused.get(hit.chunk);
      if (previous) previous.score += weight;
      else fused.set(hit.chunk, { ...hit, score: weight });
    }
  }
  return [...fused.values()].sort((a, b) => b.score - a.score);
}

export async function retrieve(
  conversationId: string,
  query: string,
  options: { topK: number; docIds?: string[]; signal?: AbortSignal; onWarning?: (warning: string) => void },
): Promise<RetrievedChunk[]> {
  const startedAt = Date.now();
  const ids = new Set(options.docIds);
  const docs = listDocuments(conversationId).filter(doc => !ids.size || ids.has(doc.id));
  const imageModel = imageEmbeddingModelId();
  const hasText = docs.some(doc => doc.chunks.length);
  const hasImages = !!imageModel && docs.some(doc => doc.pageEmbeddings?.length);
  if (!hasText && !hasImages) return [];

  const textVector = hasText ? (await embed({
    model: getEmbeddingModel("query"), value: query, abortSignal: options.signal,
    providerOptions: { ollama: { truncate: false } },
  })).embedding : undefined;
  let imageVector: number[] | undefined;
  if (hasImages) {
    try {
      imageVector = textVector && imageModel === textEmbeddingModelId()
        ? textVector : await embedImageQuery(query, options.signal);
    } catch (error) {
      options.signal?.throwIfAborted();
      if (!textVector) throw error;
      options.onWarning?.("Page-image retrieval was unavailable. Results cover searchable text and transcriptions.");
    }
  }
  const text: RetrievedChunk[] = [];
  const image: RetrievedChunk[] = [];
  const profile = embeddingProfile();
  for (const doc of docs) {
    if (textVector && doc.chunks.length) {
      if (doc.embeddingProfile && doc.embeddingProfile !== profile) throw new Error("Reload the document to use the current embedding model.");
      for (const [i, chunk] of doc.chunks.entries()) {
        if (doc.embeddings[i].length !== textVector.length) throw new Error("Reload the document to rebuild its incompatible passage vectors.");
        text.push({ chunk, doc, score: cosineSimilarity(textVector, doc.embeddings[i]) });
      }
    }
  }
  text.sort((a, b) => b.score - a.score);
  if (imageVector) {
    const evidence = new Map<string, DocChunk>();
    for (const { chunk, doc } of text) {
      if (chunk.page === undefined) continue;
      const key = pageKey(doc.id, chunk.page);
      const best = evidence.get(key);
      if (!best || (chunk.kind === "visual" && best.kind !== "visual")) evidence.set(key, chunk);
    }
    for (const doc of docs) {
      for (const item of doc.pageEmbeddings ?? []) {
        if (doc.imageEmbeddingProfile !== modelProfile(imageModel) || item.embedding.length !== imageVector.length) {
          throw new Error("Reload the document to rebuild its incompatible page-image vectors.");
        }
        const passage = evidence.get(pageKey(doc.id, item.page));
        const chunk = passage ?? {
          id: `${doc.id}:image:${item.page}`, docId: doc.id, index: item.page - 1, page: item.page, tokens: 0,
          text: `Page image matched on page ${item.page}. ${item.context || "No transcribed text is available for this page."}`,
        };
        image.push({ doc, chunk, score: cosineSimilarity(imageVector, item.embedding), imageOnly: !passage && !item.context.trim() });
      }
    }
    image.sort((a, b) => b.score - a.score);
  }
  const candidates = combineRanks(text, image).slice(0, rerankCandidateCount(options.topK));
  const passages = candidates.filter(hit => !hit.imageOnly);
  const { rankings, warning } = await rerankDocuments(query, passages.map(hit => hit.chunk.text), options.signal);
  if (warning) options.onWarning?.(warning);
  let next = 0;
  const hasUnscoredImages = passages.length !== candidates.length && rankings.some(item => item.score !== undefined);
  const hits = candidates.slice(0, options.topK).map((candidate, position) => {
    const rank = candidate.imageOnly ? undefined : rankings[next++];
    const hit = rank ? passages[rank.index] : candidate;
    const score = hasUnscoredImages ? 1 / (position + 1) : rank?.score ?? hit.score;
    return { ...hit, score };
  });
  logger.info("Retrieved", {
    conversationId, passages: text.length, images: image.length, returned: hits.length, ms: Date.now() - startedAt,
  });
  return hits;
}

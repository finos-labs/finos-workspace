import { z } from "zod";
import {
  textItem,
  documentCitationItem,
  errorItem,
  type ContentItem,
} from "../../../lib/typed.ts";
import type { RequestHandlerExtra } from "@modelcontextprotocol/sdk/shared/protocol.js";
import type { ServerNotification, ServerRequest } from "@modelcontextprotocol/sdk/types.js";
import { documentExtractionProfile, documentVisionProfile, readAndChunkIsolated } from "./ingest.ts";
import { embedDocumentPassages, retrieve } from "./retrieve.ts";
import { assertRoom, chargeIngest, documentProfileMatches, ensureHydrated, indexDocument, listDocuments, removeDocument } from "./store.ts";
import { getLogger } from "../../../lib/logger.ts";
import { conversationIdSchema, scopeSigSchema } from "../../../lib/scope-check.ts";
import { documentBytes, shippedDocumentsSchema, type ShippedDocument } from "./payload.ts";

const logger = getLogger(["mcp", "documents", "query"]);

const DEFAULT_TOP_K = 5;
const MAX_TOP_K = 12;

export const queryDocumentsSchema = {
  query: z
    .string()
    .min(1)
    .describe(
      "Natural-language question to search the uploaded documents for. " +
        "The tool returns the top-K most relevant chunks plus citations.",
    ),
  doc_ids: z
    .array(z.string())
    .optional()
    .describe(
      "Restrict the search to specific document ids. Omit to search every uploaded doc in this chat.",
    ),
  top_k: z
    .number()
    .int()
    .min(1)
    .max(MAX_TOP_K)
    .optional()
    .describe(`How many chunks to return (default ${DEFAULT_TOP_K}, max ${MAX_TOP_K}).`),
  "x-agent-conversation-id": conversationIdSchema,
  "x-agent-scope-sig": scopeSigSchema,
  "x-agent-documents": shippedDocumentsSchema,
};

export const queryDocumentsDescription =
  "Search this chat's documents for passages and PDF visual evidence with citations. Use doc_ids for a particular file. " +
  "Search uploads and previously indexed files directly, including on follow-up questions. " +
  "For a file widget being read for the first time, load it with get_widget_data first.";

type NewDocPayload = ShippedDocument;
type ToolContext = Pick<RequestHandlerExtra<ServerRequest, ServerNotification>, "signal" | "_meta" | "sendNotification">;

async function ingestDocument(
  conversationId: string,
  payload: NewDocPayload,
  progress: (message: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const startedAt = Date.now();
  signal?.throwIfAborted();
  const bytes = await documentBytes(payload, signal);
  const { id, name, format } = payload;
  const doc = await indexDocument(conversationId, { id, name, format }, bytes, documentExtractionProfile(format), async (checkpoint) => {
    progress("Reading document pages");
    const { chunks, warnings, retryable, pageEmbeddings, imageEmbeddingProfile } = await readAndChunkIsolated(
      { id, format, base64: Buffer.from(bytes).toString("base64") },
      (pages, nativeChunks) => {
        assertRoom(conversationId, id, nativeChunks);
        chargeIngest(conversationId, pages);
        progress("Indexing PDF page images");
      },
      checkpoint,
      signal,
    );
    const imageCount = pageEmbeddings?.length ?? 0;
    assertRoom(conversationId, id, chunks.length + imageCount);
    const indexed = await embedDocumentPassages(chunks, { signal, checkpoint, beforeRequest(count) {
      chargeIngest(conversationId, count);
      progress("Embedding document passages");
    } });
    assertRoom(conversationId, id, indexed.chunks.length + imageCount);
    return { ...indexed, warnings, retryable, pageEmbeddings, imageEmbeddingProfile };
  }, signal, format === "pdf" ? documentVisionProfile() : documentExtractionProfile(format));
  logger.info("Document indexed for chat", {
    conversationId,
    docId: payload.id,
    chunks: doc.chunks.length,
    ms: Date.now() - startedAt,
  });
}

async function ingestNewDocs(
  conversationId: string,
  payloads: NewDocPayload[],
  progress: (message: string) => void,
  signal?: AbortSignal,
): Promise<string[]> {
  const errors: string[] = [];
  for (const p of payloads) {
    const previous = listDocuments(conversationId).find((doc) => doc.id === p.id);
    try {
      await ingestDocument(conversationId, p, progress, signal);
    } catch (err) {
      signal?.throwIfAborted();
      await removeDocument(conversationId, previous);
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn("Document indexing failed", {
        conversationId,
        docId: p.id,
      });
      errors.push(`${p.name}: ${msg}`);
    }
  }
  return errors;
}

function formatRetrievedChunks(
  hits: Awaited<ReturnType<typeof retrieve>>,
): string {
  if (hits.length === 0) return "No matching chunks found.";
  const lines: string[] = [];
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const pageRef = h.chunk.page != null ? ` p.${h.chunk.page}` : "";
    lines.push(
      `### Hit ${i + 1} — ${h.doc.name}${pageRef} (score=${h.score.toFixed(3)})\n${h.chunk.text}`,
    );
  }
  return lines.join("\n\n---\n\n");
}

export async function queryDocumentsHandler(args: {
  query: string;
  doc_ids?: string[];
  top_k?: number;
  "x-agent-conversation-id"?: string;
  "x-agent-documents"?: NewDocPayload[];
}, context?: ToolContext): Promise<{ content: ContentItem[] }> {
  const conversationId = args["x-agent-conversation-id"];
  const newDocs = args["x-agent-documents"] ?? [];
  const topK = args.top_k ?? DEFAULT_TOP_K;
  const startedAt = Date.now();

  if (!conversationId) {
    logger.warn("query_documents missing conversation id");
    return {
      content: [
        errorItem({
          code: "MISSING_CONVERSATION_ID",
          message:
            "Document query requires a conversation id (X-Trace-Id). Documents cannot be retrieved without it.",
        }),
      ],
    };
  }

  const signal = context?.signal;
  signal?.throwIfAborted();
  const progressToken = context?._meta?.progressToken;
  let step = 0;
  const progress = (message: string) => {
    if (context && progressToken !== undefined && !signal?.aborted) {
      void context.sendNotification({ method: "notifications/progress", params: { progressToken, progress: ++step, message } })
        .catch(() => logger.debug("Document progress notification could not be delivered", { conversationId }));
    }
  };
  progress("Opening the document index");
  await ensureHydrated(conversationId);
  const ingestErrors = await ingestNewDocs(conversationId, newDocs, progress, signal);

  const loaded = listDocuments(conversationId);
  if (loaded.length === 0) {
    return {
      content: [
        errorItem({
          code: "NO_DOCUMENTS_LOADED",
          message:
            "No documents are loaded for this conversation." +
            (ingestErrors.length > 0
              ? ` These could not be read: ${ingestErrors.join("; ")}.`
              : " The user must upload one before this tool can answer."),
        }),
      ],
    };
  }

  const requestedIds = new Set(args.doc_ids);
  const searchable: string[] = [];
  const items: ContentItem[] = [];
  for (const doc of loaded) {
    if (requestedIds.size && !requestedIds.has(doc.id)) continue;
    if (!documentProfileMatches(doc, documentExtractionProfile(doc.format))) {
      items.push(textItem(`Reload ${doc.name}: this document was indexed with a different configuration.`));
      continue;
    }
    searchable.push(doc.id);
    if (doc.warnings?.length) {
      items.push(textItem(`Extraction coverage for ${doc.name}: ${doc.warnings.join(" ")}`));
    }
  }
  if (ingestErrors.length > 0) {
    items.push(
      textItem(
        `[${ingestErrors.length} document${ingestErrors.length === 1 ? "" : "s"} could not be ingested]\n` +
          ingestErrors.map((e) => `- ${e}`).join("\n"),
      ),
    );
  }
  progress("Searching the document index");
  const hits = searchable.length ? await retrieve(conversationId, args.query, {
    topK, docIds: searchable, signal, onWarning: warning => items.push(textItem(warning)),
  }) : [];
  items.push(textItem(formatRetrievedChunks(hits)));

  const seen = new Map<string, number>();
  for (const h of hits) {
    const key = `${h.doc.id}\u0000${h.chunk.page ?? ""}`;
    if (seen.has(key)) continue;
    seen.set(key, h.score);
    items.push(
      documentCitationItem({
        id: h.doc.id,
        uri: `agent-doc://${conversationId}/${h.doc.id}`,
        title: h.doc.name,
        ...(h.chunk.page != null ? { page: h.chunk.page } : {}),
        score: h.score,
      }),
    );
  }

  logger.info("query_documents complete", {
    conversationId,
    topK,
    docCount: loaded.length,
    hitCount: hits.length,
    pagesReturned: seen.size,
    totalMs: Date.now() - startedAt,
  });
  return { content: items };
}

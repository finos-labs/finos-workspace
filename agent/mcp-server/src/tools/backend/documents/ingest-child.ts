import { readFile } from "node:fs/promises";
import { serveOnce } from "../../../../../src/lib/isolate-child.ts";
import { chunkDocument, type DocChunk } from "./chunk.ts";
import { extractDocument } from "./extract.ts";
import { MAX_CHUNKS_PER_DOC } from "./limits.ts";
import { renderPdfPages, type PdfVisuals, type VisualCandidate } from "./pdf-visuals.ts";
import type { UploadedDocumentFormat } from "../../../../../src/protocol/types.ts";

export interface IngestChildInput {
  id: string;
  format: UploadedDocumentFormat;
  base64: string;
  skipVisualInspection?: boolean;
}

export interface IngestChildOutput extends Partial<PdfVisuals> {
  chunks: DocChunk[];
  totalChars: number;
}

export interface RenderBatchInput {
  filePath: string;
  renderPages: VisualCandidate[];
}

export type { RenderBatchOutput } from "./pdf-visuals.ts";

async function readAndChunk(input: IngestChildInput): Promise<IngestChildOutput> {
  const { pages, totalChars, ...visuals } = await extractDocument(
    input.format, Buffer.from(input.base64, "base64"), input,
  );
  if (totalChars === 0 && !visuals.visualCandidates?.length && !visuals.failedVisualPages?.length) {
    throw new Error("it has no text to search");
  }
  const chunks = chunkDocument(input.id, pages);
  if (chunks.length > MAX_CHUNKS_PER_DOC) {
    throw new Error(`it is too long to search: ${chunks.length} passages, and the most for one document is ${MAX_CHUNKS_PER_DOC}`);
  }
  return { chunks, totalChars, ...visuals };
}

if (import.meta.main) await serveOnce(async (input: IngestChildInput | RenderBatchInput) =>
  "renderPages" in input ? renderPdfPages(await readFile(input.filePath), input.renderPages) : readAndChunk(input),
);

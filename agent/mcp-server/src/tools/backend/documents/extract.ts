import { getDocumentProxy } from "unpdf";
import mammoth from "mammoth";
import * as cheerio from "cheerio";
import type { UploadedDocumentFormat } from "../../../../../src/protocol/types.ts";
import { assertSafeZip } from "../../../../../src/lib/zip-guard.ts";
import { getLogger } from "../../../lib/logger.ts";
import { MAX_EXTRACTED_CHARS } from "./limits.ts";
import { inspectPdfVisuals, type PdfVisuals } from "./pdf-visuals.ts";

const logger = getLogger(["mcp", "documents", "extract"]);

export interface ExtractedPage {
  page?: number;
  text: string;
}

interface ExtractResult extends Partial<PdfVisuals> {
  pages: ExtractedPage[];
  totalChars: number;
}

export async function extractDocument(
  format: UploadedDocumentFormat,
  bytes: Uint8Array,
  options: { skipVisualInspection?: boolean } = {},
): Promise<ExtractResult> {
  const result = await extractByFormat(format, bytes);
  checkTextLength(result.totalChars);
  if (format === "pdf" && !options.skipVisualInspection) {
    return { ...result, ...await inspectPdfVisuals(bytes, result.pages) };
  }
  return result;
}

function checkTextLength(chars: number): void {
  if (chars > MAX_EXTRACTED_CHARS) {
    throw new Error(`The document exceeds the limit of ${MAX_EXTRACTED_CHARS} characters of text.`);
  }
}

async function extractByFormat(
  format: UploadedDocumentFormat,
  bytes: Uint8Array,
): Promise<ExtractResult> {
  switch (format) {
    case "pdf":
      return extractPdf(Uint8Array.from(bytes));
    case "docx":
      return extractDocx(bytes);
    case "html":
      return extractHtml(bytes);
    case "txt":
    case "md":
      return extractText_(bytes);
    default: {
      const exhaustive: never = format;
      throw new Error(`Unsupported document format: ${exhaustive as string}`);
    }
  }
}

async function extractPdf(bytes: Uint8Array): Promise<ExtractResult> {
  const pdf = await getDocumentProxy(bytes);
  try {
    const pages: ExtractedPage[] = [];
    let totalChars = 0;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      const parts: string[] = [];
      for (const item of items) {
        if (!("str" in item)) continue;
        const part = item.hasEOL ? item.str + "\n" : item.str;
        totalChars += part.length;
        checkTextLength(totalChars);
        parts.push(part);
      }
      pages.push({ page: number, text: parts.join("") });
      page.cleanup();
    }
    logger.debug("PDF extracted", { pages: pages.length, totalChars });
    return { pages, totalChars };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

async function extractDocx(bytes: Uint8Array): Promise<ExtractResult> {
  assertSafeZip(bytes);
  const buf = Buffer.from(bytes);
  const result = await mammoth.extractRawText({ buffer: buf });
  const text = result.value;
  logger.debug("DOCX extracted", { totalChars: text.length });
  return { pages: [{ text }], totalChars: text.length };
}

function extractHtml(bytes: Uint8Array): ExtractResult {
  const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const $ = cheerio.load(html);
  $("script, style, noscript").remove();
  const text =
    $("body").text().trim() || $.root().text().trim();
  logger.debug("HTML extracted", { totalChars: text.length });
  return { pages: [{ text }], totalChars: text.length };
}

function extractText_(bytes: Uint8Array): ExtractResult {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return { pages: [{ text }], totalChars: text.length };
}

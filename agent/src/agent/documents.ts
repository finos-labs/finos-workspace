import type { UploadedDocument } from "../protocol/types.ts";

export const MAX_DOC_BYTES = 25 * 1024 * 1024;

export function loadUploadedDocuments(documents: UploadedDocument[] = []): Map<string, UploadedDocument> {
  const pending = new Map<string, UploadedDocument>();
  for (const { id, name, format, url, content_b64 } of documents) {
    if (content_b64) {
      if (Buffer.byteLength(content_b64, "base64") <= MAX_DOC_BYTES) pending.set(id, { id, name, format, content_b64 });
    } else if (url) {
      pending.set(id, { id, name, format, url });
    }
  }
  return pending;
}

export function buildDocumentsDecoration(
  pending: ReadonlyMap<string, UploadedDocument>,
  shippedIds: ReadonlySet<string>,
): UploadedDocument[] | null {
  const delta = [...pending.values()].filter((doc) => !shippedIds.has(doc.id));
  return delta.length ? delta : null;
}

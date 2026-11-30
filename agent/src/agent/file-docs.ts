import type {
  Message,
  ToolMessage,
  UploadedDocument,
  UploadedDocumentFormat,
  Widget,
} from "../protocol/types.ts";
import { asWidgetDataMessage, isWidgetDataMcpResult } from "./workspace-widget-data.ts";
import { currentTurnStart } from "./history.ts";
import { MAX_DOC_BYTES } from "./documents.ts";
import { getLogger } from "../lib/logger.ts";

const logger = getLogger(["app", "agent", "file-docs"]);

export function fileWidgetExtension(widget: Widget): string | undefined {
  const metadata = widget.metadata?.extension ?? widget.metadata?.fileType;
  const extension = typeof metadata === "string" ? /^\.?([a-z0-9]{1,12})(?:[?#]|$)/i.exec(metadata)?.[1] : undefined;
  const fromName = widget.widget_id?.startsWith("file-") ? /\.([a-z0-9]{1,12})$/i.exec(widget.name)?.[1] : undefined;
  const format = (extension ?? fromName)?.toLowerCase();
  if (format === "markdown") return "md";
  if (format === "htm") return "html";
  return format;
}

export function attachmentMetadata(primary: Widget[], loaded: Iterable<UploadedDocument>) {
  const files = new Map<string, { id: string; name: string; format: string }>();
  for (const widget of primary) {
    if (!widget.widget_id?.startsWith("file-")) continue;
    const id = widget.uuid ?? widget.widget_id;
    files.set(id, { id, name: widget.name || id, format: fileWidgetExtension(widget) ?? "unknown" });
  }
  for (const { id, name, format } of loaded) files.set(id, { id, name, format });
  return [...files.values()];
}

function detectFormat(
  dataType: string | undefined,
  url: string | undefined,
): UploadedDocumentFormat | null {
  const dt = dataType?.toLowerCase();
  if (dt === "pdf") return "pdf";
  if (dt === "docx") return "docx";
  if (dt === "txt") return "txt";
  if (dt === "md" || dt === "markdown") return "md";
  if (dt === "html" || dt === "htm") return "html";
  if (url) {
    let lower = url.toLowerCase();
    try {
      lower = new URL(url).pathname.toLowerCase();
    } catch {
    }
    if (lower.endsWith(".pdf")) return "pdf";
    if (lower.endsWith(".docx")) return "docx";
    if (lower.endsWith(".txt")) return "txt";
    if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "md";
    if (lower.endsWith(".html") || lower.endsWith(".htm")) return "html";
  }
  return null;
}

export function extractFileTierDocs(
  toolMsg: ToolMessage,
  allWidgets: Widget[],
): UploadedDocument[] {
  const queries =
    (toolMsg.input_arguments?.data_sources as Array<{ widget_uuid: string }>) ??
    [];
  if (!toolMsg.data || toolMsg.data.length === 0) return [];

  const out: UploadedDocument[] = [];
  for (let i = 0; i < toolMsg.data.length; i++) {
    const uuid = queries[i]?.widget_uuid;
    if (!uuid) continue;
    const widget = allWidgets.find((w) => w.uuid === uuid);
    if (!widget) continue;
    if (!widget.widget_id.startsWith("file-")) continue;

    for (const rawItem of toolMsg.data[i].items ?? []) {
      const item = rawItem as Record<string, unknown>;
      const dataFormat = item.data_format as Record<string, string> | undefined;
      const url = typeof item.url === "string" ? item.url : undefined;
      const format = detectFormat(dataFormat?.data_type, url);
      if (!format) continue;

      if (typeof item.content === "string" && item.content) {
        const bytes = Buffer.byteLength(item.content, "base64");
        if (bytes > MAX_DOC_BYTES) {
          logger.warn(`File-tier doc ${widget.uuid} oversize — skipping`, { bytes });
          continue;
        }
        out.push({ id: widget.uuid!, name: widget.name, format, content_b64: item.content });
        logger.debug("File-tier doc captured", { widgetUuid: widget.uuid, format, bytes });
      } else if (url) {
        out.push({ id: widget.uuid!, name: widget.name, format, url });
        logger.debug("File-tier doc referenced", { widgetUuid: widget.uuid, format });
      }
    }
  }
  return out;
}

export function restoreFileDocuments(
  messages: Message[],
  allWidgets: Widget[],
  pending: Map<string, UploadedDocument>,
): void {
  const fileWidgets = allWidgets.filter((widget) => widget.widget_id.startsWith("file-"));
  if (!fileWidgets.length) return;
  const start = currentTurnStart(messages);
  for (let i = messages.length - 2; i >= start; i--) {
    const message = messages[i];
    if (message.role !== "tool") continue;
    const result = isWidgetDataMcpResult(message) ? asWidgetDataMessage(message, fileWidgets) : message;
    if (result?.function !== "get_widget_data") continue;
    for (const doc of extractFileTierDocs(result, fileWidgets)) {
      if (!pending.has(doc.id)) pending.set(doc.id, doc);
    }
  }
}

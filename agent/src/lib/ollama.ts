import type { JSONValue } from "ai";
import { z } from "zod";
import { getLogger } from "./logger.ts";

type Env = Record<string, string | undefined>;

const logger = getLogger(["app", "ollama"]);

export const OLLAMA_DEFAULT_BASE_URL = "http://localhost:11434/api";
const SHOW_TIMEOUT_MS = 3_000;
const MAX_PARAMETER_LINES = 200;

export function ollamaBaseUrl(env: Env = process.env): string {
  let url = env.OLLAMA_BASE_URL || OLLAMA_DEFAULT_BASE_URL;
  while (url.endsWith("/")) url = url.slice(0, -1);
  return url;
}

export type ThinkValue = boolean | string;

export interface OllamaModelInfo {
  capabilities: string[];
  thinking: { values: ThinkValue[]; default?: ThinkValue } | null;
  defaults: Record<string, number>;
  contextLength: number | null;
}

const thinkValueSchema = z.union([z.boolean(), z.string().min(1).max(32)]);

const showSchema = z.object({
  capabilities: z.array(z.string()).optional(),
  thinking: z
    .object({ values: z.array(thinkValueSchema).min(1).max(16), default: thinkValueSchema.nullish() })
    .nullish()
    .catch(null),
  parameters: z.string().optional(),
  model_info: z.record(z.string(), z.unknown()).nullish(),
});

function numericDefaults(parameters: string | undefined): Record<string, number> {
  const defaults: Record<string, number> = {};
  for (const line of (parameters ?? "").split("\n").slice(0, MAX_PARAMETER_LINES)) {
    const trimmed = line.trim();
    const gap = trimmed.search(/\s/);
    if (gap <= 0) continue;
    const value = Number(trimmed.slice(gap).trim());
    if (Number.isFinite(value)) defaults[trimmed.slice(0, gap)] = value;
  }
  return defaults;
}

function contextLengthOf(modelInfo: Record<string, unknown> | null | undefined): number | null {
  for (const [key, value] of Object.entries(modelInfo ?? {})) {
    if (key.endsWith(".context_length") && typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  }
  return null;
}

export function parseOllamaShow(raw: unknown): OllamaModelInfo | null {
  const parsed = showSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { capabilities, thinking, parameters, model_info } = parsed.data;
  return {
    capabilities: capabilities ?? [],
    thinking: thinking ? { values: thinking.values, ...(thinking.default != null && { default: thinking.default }) } : null,
    defaults: numericDefaults(parameters),
    contextLength: contextLengthOf(model_info),
  };
}

export async function ollamaModelInfo(model: string, env: Env = process.env): Promise<OllamaModelInfo | null> {
  try {
    const response = await fetch(`${ollamaBaseUrl(env)}/show`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(SHOW_TIMEOUT_MS),
    });
    if (!response.ok) {
      logger.warn("Ollama did not describe the model {model} ({status}); offering the options every Ollama model takes", {
        model,
        status: response.status,
      });
      return null;
    }
    const info = parseOllamaShow(await response.json());
    if (!info) logger.warn("Ollama's description of the model {model} could not be read", { model });
    return info;
  } catch (err) {
    logger.warn("Could not ask Ollama about the model {model}: {error}", { model, error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function ollamaChatBody(body: Record<string, unknown>, extra: Record<string, JSONValue> = {}): Record<string, unknown> {
  const { think: _packageDefault, temperature, top_p, max_output_tokens, options, ...rest } = body;
  const merged: Record<string, unknown> = {
    ...(typeof temperature === "number" && { temperature }),
    ...(typeof top_p === "number" && { top_p }),
    ...(typeof max_output_tokens === "number" && { num_predict: max_output_tokens }),
    ...(isRecord(options) ? options : {}),
    ...(isRecord(extra.options) ? extra.options : {}),
  };
  return {
    ...rest,
    ...(Object.keys(merged).length > 0 && { options: merged }),
    ...((typeof extra.think === "boolean" || typeof extra.think === "string") && { think: extra.think }),
  };
}

function requestUrl(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

export function withOllamaChatBody(extra?: Record<string, JSONValue>): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    if (typeof init?.body !== "string" || !requestUrl(input).endsWith("/chat")) return fetch(input, init);
    const body: unknown = JSON.parse(init.body);
    if (!isRecord(body)) return fetch(input, init);
    return fetch(input, { ...init, body: JSON.stringify(ollamaChatBody(body, extra)) });
  }) as typeof fetch;
}

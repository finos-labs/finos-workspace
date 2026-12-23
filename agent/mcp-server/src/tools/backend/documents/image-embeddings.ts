import { z } from "zod";
import type { VisualPage } from "./pdf-visuals.ts";

import { imageEmbeddingModelId } from "../../../../../src/lib/retrieval-models.ts";
export { imageEmbeddingModelId } from "../../../../../src/lib/retrieval-models.ts";
const responseSchema = z.object({
  data: z.tuple([z.object({ embedding: z.array(z.number()).nonempty().refine(vector => vector.some(value => value !== 0)) })]),
});

const IMAGE_EMBEDDING_PROVIDERS: Record<string, { keyEnv: string; url: string }> = {
  nvidia: { keyEnv: "NVIDIA_API_KEY", url: "https://integrate.api.nvidia.com/v1/embeddings" },
  openrouter: { keyEnv: "OPENROUTER_API_KEY", url: "https://openrouter.ai/api/v1/embeddings" },
};

export const IMAGE_EMBEDDING_PROVIDER_NAMES = Object.keys(IMAGE_EMBEDDING_PROVIDERS);

function configuredImageModel(): { provider: string; model: string } | null {
  const raw = imageEmbeddingModelId();
  const colon = raw.indexOf(":");
  const provider = raw.slice(0, colon);
  const model = raw.slice(colon + 1).trim();
  return colon > 0 && model && IMAGE_EMBEDDING_PROVIDERS[provider] ? { provider, model } : null;
}

export function imageEmbeddingProblem(): string | undefined {
  const configured = configuredImageModel();
  if (!configured) {
    return `AGENT_IMAGE_EMBED_MODEL requires an image-capable embedding model written <provider>:<model> with a provider that embeds images (${IMAGE_EMBEDDING_PROVIDER_NAMES.join(", ")}).`;
  }
  const { keyEnv } = IMAGE_EMBEDDING_PROVIDERS[configured.provider];
  if (!process.env[keyEnv]) return `The configured image embedding model requires ${keyEnv}.`;
}

function requestBody(provider: string, model: string, input: string, image: boolean): unknown {
  if (provider === "openrouter") {
    return {
      model,
      input: [image ? { content: [{ type: "image_url", image_url: { url: input } }] } : input],
      input_type: image ? "document" : "query",
      encoding_format: "float",
    };
  }
  return {
    model,
    input: [input],
    input_type: image ? "passage" : "query",
    modality: image ? "image" : "text",
    encoding_format: "float",
    truncate: "NONE",
  };
}

async function embedInput(input: string, image: boolean, signal?: AbortSignal): Promise<number[]> {
  const problem = imageEmbeddingProblem();
  if (problem) throw new Error(problem);
  const { provider, model } = configuredImageModel()!;
  const { keyEnv, url } = IMAGE_EMBEDDING_PROVIDERS[provider];
  const timeout = AbortSignal.timeout(90_000);
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env[keyEnv]}`, "Content-Type": "application/json" },
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body: JSON.stringify(requestBody(provider, model, input, image)),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`The image embedding provider returned HTTP ${response.status}.`);
  }
  const parsed = responseSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error("The image embedding provider returned an invalid vector.");
  return parsed.data.data[0].embedding;
}

export function embedPageImage(page: VisualPage, signal?: AbortSignal): Promise<number[]> {
  return embedInput(`data:${page.mediaType};base64,${page.imageBase64}`, true, signal);
}

export function embedImageQuery(query: string, signal?: AbortSignal): Promise<number[]> {
  return embedInput(query, false, signal);
}

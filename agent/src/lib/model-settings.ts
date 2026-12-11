import type { JSONValue } from "ai";
import { z } from "zod";
import { type OllamaModelInfo, ollamaModelInfo, type ThinkValue } from "./ollama.ts";

export const MODEL_PARAMETER_KEYS = [
  "temperature",
  "top_p",
  "max_output_tokens",
  "reasoning_effort",
  "thinking",
  "thinking_budget",
  "top_k",
  "min_p",
  "num_ctx",
  "repeat_penalty",
  "repeat_last_n",
  "presence_penalty",
  "frequency_penalty",
  "seed",
] as const;

export type ModelParameterKey = (typeof MODEL_PARAMETER_KEYS)[number];

interface ParameterBase {
  label: string;
  description: string;
}

export interface NumberParameter extends ParameterBase {
  type: "number";
  min: number;
  max: number;
  step: number;
  integer?: boolean;
}

export interface SelectParameter extends ParameterBase {
  type: "select";
  options: { label: string; value: string }[];
}

export type ModelParameter = NumberParameter | SelectParameter;
export type ModelSettings = Partial<Record<ModelParameterKey, ModelParameter>>;
export type ModelSettingValues = Partial<Record<ModelParameterKey, number | string>>;

const TEMPERATURE: NumberParameter = {
  label: "Temperature",
  type: "number",
  min: 0,
  max: 2,
  step: 0.1,
  description: "How varied the wording is: lower is more focused, higher more creative.",
};

const TOP_P: NumberParameter = {
  label: "Top P",
  type: "number",
  min: 0,
  max: 1,
  step: 0.05,
  description: "The model picks only among the likeliest words whose chances add up to this share.",
};

const MAX_OUTPUT_TOKENS: NumberParameter = {
  label: "Max output tokens",
  type: "number",
  min: 256,
  max: 131072,
  step: 256,
  integer: true,
  description: "The most tokens one reply may use, thinking included.",
};

const THINKING_BUDGET: NumberParameter = {
  label: "Thinking budget",
  type: "number",
  min: 1024,
  max: 131072,
  step: 1024,
  integer: true,
  description: "The most tokens the model may spend thinking before it answers. Set this or the reasoning effort, not both.",
};

const THINKING: SelectParameter = {
  label: "Thinking",
  type: "select",
  options: [
    { label: "On", value: "on" },
    { label: "Off", value: "off" },
  ],
  description: "Whether the model thinks before it answers.",
};

const TOP_K: NumberParameter = {
  label: "Top K",
  type: "number",
  min: 1,
  max: 200,
  step: 1,
  integer: true,
  description: "The model picks only among this many likeliest words.",
};

const MIN_P: NumberParameter = {
  label: "Min P",
  type: "number",
  min: 0,
  max: 1,
  step: 0.01,
  description: "The model leaves out words less likely than this share of the likeliest one.",
};

const REPEAT_PENALTY: NumberParameter = {
  label: "Repeat penalty",
  type: "number",
  min: 0,
  max: 2,
  step: 0.05,
  description: "How strongly the model avoids repeating itself: 1 is no penalty, higher avoids repeats more.",
};

const REPEAT_LAST_N: NumberParameter = {
  label: "Repeat window",
  type: "number",
  min: 0,
  max: 4096,
  step: 64,
  integer: true,
  description: "How many of the latest tokens the repeat penalty looks back over. 0 turns it off.",
};

const PRESENCE_PENALTY: NumberParameter = {
  label: "Presence penalty",
  type: "number",
  min: -2,
  max: 2,
  step: 0.1,
  description: "Higher values push the model toward words it has not used yet.",
};

const FREQUENCY_PENALTY: NumberParameter = {
  label: "Frequency penalty",
  type: "number",
  min: -2,
  max: 2,
  step: 0.1,
  description: "Higher values make the model less likely to use the same words again and again.",
};

const SEED: NumberParameter = {
  label: "Seed",
  type: "number",
  min: 0,
  max: 2147483647,
  step: 1,
  integer: true,
  description: "The same seed, question and settings give the same reply.",
};

const OLLAMA_CONTEXT_FALLBACK = 131072;

function contextLength(max: number): NumberParameter {
  return {
    label: "Context length",
    type: "number",
    min: Math.min(2048, max),
    max,
    step: 1024,
    integer: true,
    description: `How many tokens of the chat, its tools and the reply the model reads at once, at most ${max.toLocaleString("en-US")}. More needs more memory, and a change reloads the model on the Ollama server.`,
  };
}

const EFFORT_LABELS: Record<string, string> = {
  none: "None",
  minimal: "Minimal",
  default: "Model default",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

function reasoningEffort(values: readonly string[]): SelectParameter {
  return {
    label: "Reasoning effort",
    type: "select",
    options: values.map((value) => ({ label: EFFORT_LABELS[value] ?? value, value })),
    description: "How much the model reasons before it answers. More effort is slower and uses more tokens.",
  };
}

const PROVIDER_SETTINGS: Record<string, ModelSettings> = {
  openai: {
    temperature: TEMPERATURE,
    top_p: TOP_P,
    max_output_tokens: MAX_OUTPUT_TOKENS,
    reasoning_effort: reasoningEffort(["none", "minimal", "low", "medium", "high", "xhigh"]),
  },
  openrouter: {
    temperature: TEMPERATURE,
    top_p: TOP_P,
    max_output_tokens: MAX_OUTPUT_TOKENS,
    reasoning_effort: reasoningEffort(["none", "minimal", "low", "medium", "high", "xhigh"]),
    thinking_budget: THINKING_BUDGET,
  },
  groq: {
    temperature: TEMPERATURE,
    top_p: TOP_P,
    max_output_tokens: MAX_OUTPUT_TOKENS,
    reasoning_effort: reasoningEffort(["low", "medium", "high"]),
  },
  nvidia: {
    temperature: TEMPERATURE,
    top_p: TOP_P,
    max_output_tokens: MAX_OUTPUT_TOKENS,
    reasoning_effort: reasoningEffort(["low", "medium", "high"]),
    thinking: THINKING,
  },
};

const OLLAMA_OPTION_KEYS = [
  "top_k",
  "min_p",
  "num_ctx",
  "repeat_penalty",
  "repeat_last_n",
  "presence_penalty",
  "frequency_penalty",
  "seed",
] as const satisfies readonly ModelParameterKey[];

const OLLAMA_PARAMETER_KEYS: readonly ModelParameterKey[] = [
  "temperature",
  "top_p",
  "top_k",
  "min_p",
  "max_output_tokens",
  "num_ctx",
  "thinking",
  "repeat_penalty",
  "repeat_last_n",
  "presence_penalty",
  "frequency_penalty",
  "seed",
];

const OLLAMA_DEFAULT_NAMES: Partial<Record<ModelParameterKey, string>> = { max_output_tokens: "num_predict" };

function thinkOption(value: ThinkValue): { label: string; value: string } {
  if (value === true) return { label: "On", value: "on" };
  if (value === false) return { label: "Off", value: "off" };
  return { label: EFFORT_LABELS[value] ?? value, value };
}

function ollamaThinking(info: OllamaModelInfo): SelectParameter | null {
  const values = info.thinking?.values ?? (info.capabilities.includes("thinking") ? [true, false] : []);
  const options: SelectParameter["options"] = [];
  for (const option of values.map(thinkOption)) {
    if (!options.some((known) => known.value === option.value)) options.push(option);
  }
  if (!options.length) return null;
  const fallback = info.thinking?.default;
  const usual =
    fallback === true
      ? " This model thinks unless told not to."
      : fallback === false
        ? " This model does not think unless told to."
        : typeof fallback === "string"
          ? ` This model's default is ${thinkOption(fallback).label}.`
          : "";
  return {
    label: "Thinking",
    type: "select",
    options,
    description: `Whether the model thinks before it answers${options.length > 2 ? ", and how much" : ""}.${usual}`,
  };
}

function withModelDefault(parameter: ModelParameter, value: number | undefined): ModelParameter {
  if (value === undefined || parameter.type !== "number") return parameter;
  return { ...parameter, description: `${parameter.description} This model's default is ${value}.` };
}

function ollamaSettings(info: OllamaModelInfo | null): ModelSettings {
  const contextMax = info?.contextLength ?? OLLAMA_CONTEXT_FALLBACK;
  const thinking = info ? ollamaThinking(info) : null;
  const all: ModelSettings = {
    temperature: TEMPERATURE,
    top_p: TOP_P,
    top_k: TOP_K,
    min_p: MIN_P,
    max_output_tokens: { ...MAX_OUTPUT_TOKENS, max: Math.max(MAX_OUTPUT_TOKENS.min, contextMax) },
    num_ctx: contextLength(contextMax),
    ...(thinking && { thinking }),
    repeat_penalty: REPEAT_PENALTY,
    repeat_last_n: REPEAT_LAST_N,
    presence_penalty: PRESENCE_PENALTY,
    frequency_penalty: FREQUENCY_PENALTY,
    seed: SEED,
  };
  const settings: ModelSettings = {};
  for (const key of OLLAMA_PARAMETER_KEYS) {
    const parameter = all[key];
    if (parameter) settings[key] = withModelDefault(parameter, info?.defaults[OLLAMA_DEFAULT_NAMES[key] ?? key]);
  }
  return settings;
}

export const MODEL_SETTING_PROVIDERS = [...Object.keys(PROVIDER_SETTINGS), "ollama"];

function providerKeys(provider: string): readonly ModelParameterKey[] | undefined {
  if (provider === "ollama") return OLLAMA_PARAMETER_KEYS;
  const settings = PROVIDER_SETTINGS[provider];
  return settings ? MODEL_PARAMETER_KEYS.filter((key) => settings[key]) : undefined;
}

type Env = Record<string, string | undefined>;

function providerOf(modelId: string): string {
  return modelId.slice(0, Math.max(0, modelId.indexOf(":")));
}

const parameterListsSchema = z.record(z.string(), z.array(z.enum(MODEL_PARAMETER_KEYS)));

export function modelParameterLists(env: Env = process.env): Record<string, ModelParameterKey[]> {
  const raw = env.AGENT_MODEL_PARAMETERS?.trim();
  if (!raw || modelParametersProblem(env)) return {};
  return parameterListsSchema.parse(JSON.parse(raw));
}

export function modelParametersProblem(env: Env = process.env): string | null {
  const raw = env.AGENT_MODEL_PARAMETERS?.trim();
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return "AGENT_MODEL_PARAMETERS must be JSON: an object of model ids to lists of parameter names.";
  }
  const parsed = parameterListsSchema.safeParse(value);
  if (!parsed.success) {
    return `AGENT_MODEL_PARAMETERS must be an object of model ids to lists of parameter names (${MODEL_PARAMETER_KEYS.join(", ")}).`;
  }
  for (const [modelId, keys] of Object.entries(parsed.data)) {
    const offered = providerKeys(providerOf(modelId));
    if (!offered) return `AGENT_MODEL_PARAMETERS names "${modelId}", whose provider has no parameters (${MODEL_SETTING_PROVIDERS.join(", ")}).`;
    const unknown = keys.filter((key) => !offered.includes(key));
    if (unknown.length) return `AGENT_MODEL_PARAMETERS gives "${modelId}" ${unknown.join(", ")}, which its provider does not take.`;
  }
  return null;
}

export async function modelSettingsFor(modelId: string, env: Env = process.env): Promise<ModelSettings> {
  const provider = providerOf(modelId);
  const offered =
    provider === "ollama" ? ollamaSettings(await ollamaModelInfo(modelId.slice("ollama:".length), env)) : (PROVIDER_SETTINGS[provider] ?? {});
  const listed = modelParameterLists(env)[modelId];
  if (!listed) return offered;
  return Object.fromEntries(listed.flatMap((key) => (offered[key] ? [[key, offered[key]]] : [])));
}

export async function describeModelSettings(models: readonly string[], env: Env = process.env): Promise<Record<string, ModelSettings>> {
  const described = await Promise.all(models.map(async (model) => [model, await modelSettingsFor(model, env)] as const));
  return Object.fromEntries(described.filter(([, settings]) => Object.keys(settings).length > 0));
}

export const modelSettingsRequestSchema = z
  .record(z.string().max(64), z.union([z.number(), z.string().max(64)]))
  .refine((values) => Object.keys(values).length <= MODEL_PARAMETER_KEYS.length, "Too many model settings");

function valueSchema(parameter: ModelParameter): z.ZodType<number | string> {
  if (parameter.type === "select") {
    const values = parameter.options.map((option) => option.value);
    return z.string().refine((value) => values.includes(value), `must be one of ${values.join(", ")}`);
  }
  const number = z.number().min(parameter.min, `must be at least ${parameter.min}`).max(parameter.max, `must be at most ${parameter.max}`);
  return parameter.integer ? number.int("must be a whole number") : number;
}

export type ModelSettingsResult = { ok: true; values: ModelSettingValues } | { ok: false; message: string };

export async function parseModelSettings(
  modelId: string,
  raw: Record<string, number | string> | undefined,
  env: Env = process.env,
): Promise<ModelSettingsResult> {
  if (!raw || Object.keys(raw).length === 0) return { ok: true, values: {} };
  const settings = await modelSettingsFor(modelId, env);
  const values: ModelSettingValues = {};
  for (const [key, value] of Object.entries(raw)) {
    const parameter = settings[key as ModelParameterKey];
    if (!parameter) return { ok: false, message: `The model ${modelId} has no setting "${key}".` };
    const parsed = valueSchema(parameter).safeParse(value);
    if (!parsed.success) {
      return { ok: false, message: `${parameter.label} ${parsed.error.issues[0]?.message ?? "is not valid"} for the model ${modelId}.` };
    }
    values[key as ModelParameterKey] = parsed.data;
  }
  if (values.reasoning_effort !== undefined && values.thinking_budget !== undefined) {
    return { ok: false, message: `Set either Reasoning effort or Thinking budget for the model ${modelId}, not both.` };
  }
  return { ok: true, values };
}

export interface ModelCallSettings {
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  providerOptions: Record<string, Record<string, JSONValue>>;
  extraBody?: Record<string, JSONValue>;
}

export function modelCallSettings(modelId: string, values: ModelSettingValues): ModelCallSettings {
  const provider = providerOf(modelId);
  const call: ModelCallSettings = { providerOptions: {} };
  if (typeof values.temperature === "number") call.temperature = values.temperature;
  if (typeof values.top_p === "number") call.topP = values.top_p;
  if (typeof values.max_output_tokens === "number") call.maxOutputTokens = values.max_output_tokens;
  const effort = typeof values.reasoning_effort === "string" ? values.reasoning_effort : undefined;
  const thinking = values.thinking === "on" ? true : values.thinking === "off" ? false : undefined;
  if (provider === "ollama") {
    const options = Object.fromEntries(OLLAMA_OPTION_KEYS.flatMap((key) => (typeof values[key] === "number" ? [[key, values[key]]] : [])));
    const think = thinking ?? (typeof values.thinking === "string" ? values.thinking : undefined);
    const extraBody: Record<string, JSONValue> = {
      ...(Object.keys(options).length > 0 && { options }),
      ...(think !== undefined && { think }),
    };
    if (Object.keys(extraBody).length > 0) call.extraBody = extraBody;
    return call;
  }
  if (provider === "openai" || provider === "nvidia") {
    if (effort) call.providerOptions.openai = { reasoningEffort: effort };
  } else if (provider === "groq") {
    if (effort) call.providerOptions.groq = { reasoningEffort: effort };
  } else if (provider === "openrouter") {
    if (effort) call.providerOptions.openrouter = { reasoning: { effort } };
    else if (typeof values.thinking_budget === "number") call.providerOptions.openrouter = { reasoning: { max_tokens: values.thinking_budget } };
  }
  if (provider === "nvidia" && thinking !== undefined) {
    call.extraBody = { chat_template_kwargs: { enable_thinking: thinking } };
  }
  return call;
}

export function mergeProviderOptions(
  base: Record<string, Record<string, JSONValue>>,
  extra: Record<string, Record<string, JSONValue>>,
): Record<string, Record<string, JSONValue>> {
  const merged = { ...base };
  for (const [provider, options] of Object.entries(extra)) merged[provider] = { ...base[provider], ...options };
  return merged;
}

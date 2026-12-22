import type { LanguageModel } from "ai";
import { resolveModel } from "../../../../../src/lib/providers.ts";

export type LanguageModelSetup = { model: LanguageModel; id: string } | { problem: string };

export function languageModelSetup(envName: string, id: string): LanguageModelSetup {
  if (!id) return { problem: `${envName} is not set.` };
  try {
    return { model: resolveModel(id), id };
  } catch (error) {
    return { problem: `${envName}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

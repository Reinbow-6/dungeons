import {
  createOpenRouter,
  type OpenRouterChatSettings,
} from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";

import {
  DEFAULT_MODEL,
  findModelOption,
  MODELS,
  normalizeReasoningEffort,
  type LLMProviderId,
  type ReasoningEffort,
} from "@/lib/models";

export type ProviderErrorCode =
  | "MISSING_API_KEY"
  | "INVALID_PROVIDER"
  | "MODEL_NOT_ALLOWED"
  | "PROVIDER_UNAVAILABLE";

export class ProviderConfigError extends Error {
  readonly code: ProviderErrorCode;

  constructor(code: ProviderErrorCode, message: string) {
    super(message);
    this.name = "ProviderConfigError";
    this.code = code;
  }
}

export interface ModelConfig {
  provider: LLMProviderId;
  modelId: string;
  selectionId: string;
  mechanicsModel: string;
  narrativeModel: string;
}

function parseProviderEnv(raw?: string): LLMProviderId {
  if (!raw || raw.trim() === "") {
    return "openrouter";
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "openrouter") {
    return normalized;
  }
  throw new ProviderConfigError(
    "INVALID_PROVIDER",
    `Proveedor LLM inválido "${raw}". Solo está habilitado "openrouter".`,
  );
}

const DEFAULT_OPENROUTER_MODEL_ID = "deepseek/deepseek-v4.1-flash-1017";

/**
 * Reads runtime LLM settings. Uses OpenRouter with a single model by default.
 */
export function getModelConfig(
  env: Record<string, string | undefined> = process.env,
): ModelConfig {
  const provider = parseProviderEnv(env.LLM_PROVIDER);
  const modelId = env.LLM_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL_ID;
  const selectionId = `${provider}:${modelId}`;

  return {
    provider,
    modelId,
    selectionId,
    mechanicsModel: env.MECHANICS_MODEL?.trim() || modelId,
    narrativeModel: env.NARRATIVE_MODEL?.trim() || modelId,
  };
}

export interface ResolvedLanguageModel {
  model: LanguageModel;
  provider: LLMProviderId;
  modelId: string;
  selectionId: string;
  reasoningEffort: ReasoningEffort;
  providerOptions?: Record<string, Record<string, string | number | boolean>>;
}

export interface ResolveLanguageModelOptions {
  reasoningEffort?: ReasoningEffort;
}

/**
 * Resolves a concrete AI SDK LanguageModel at request time.
 * Never throws at module import or `next build` time when API keys are unset.
 */
export function resolveLanguageModel(
  requestedSelectionId?: string,
  env: Record<string, string | undefined> = process.env,
  options?: ResolveLanguageModelOptions,
): ResolvedLanguageModel {
  const reasoningEffort = normalizeReasoningEffort(options?.reasoningEffort);
  const config = getModelConfig(env);
  const effectiveSelection =
    requestedSelectionId && requestedSelectionId.trim().length > 0
      ? requestedSelectionId
      : findModelOption(config.selectionId)?.id ??
        MODELS.find((m) => m.provider === config.provider)?.id ??
        DEFAULT_MODEL;

  const option = findModelOption(effectiveSelection);
  if (!option) {
    throw new ProviderConfigError(
      "MODEL_NOT_ALLOWED",
      `El modelo "${effectiveSelection}" no está habilitado.`,
    );
  }

  const useEnvModelId =
    !requestedSelectionId &&
    option.provider === config.provider &&
    findModelOption(`${config.provider}:${config.modelId}`)?.modelId;
  const modelId = useEnvModelId || option.modelId;

  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new ProviderConfigError(
      "MISSING_API_KEY",
      "Falta OPENROUTER_API_KEY en el entorno para usar OpenRouter.",
    );
  }
  const openrouter = createOpenRouter({ apiKey });
  const modelSupportsReasoning = option.supportsReasoning !== false;
  const effectiveReasoningEffort: ReasoningEffort = modelSupportsReasoning
    ? reasoningEffort
    : "none";
  const reasoning = !modelSupportsReasoning
    ? undefined
    : effectiveReasoningEffort === "none"
      ? // También para `openrouter/free`: sin este flag el router elige
        // modelos con thinking que consumen el presupuesto de salida y dejan
        // turnos vacíos (solo `reasoning`, sin narración).
        ({ enabled: false, exclude: true, effort: "none" } as const)
      : ({ enabled: true, effort: effectiveReasoningEffort } as const);
  const settings: OpenRouterChatSettings = {
    ...(reasoning ? { reasoning } : {}),
    usage: { include: true },
    ...(modelId === "deepseek/deepseek-v4.1-flash-1017"
      ? { provider: { require_parameters: true } }
      : {}),
  };
  return {
    model: openrouter.chat(modelId, settings),
    provider: "openrouter",
    modelId,
    selectionId: option.id,
    reasoningEffort: effectiveReasoningEffort,
  };
}

import {
  createOpenRouter,
  type OpenRouterChatSettings,
} from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";

import {
  DEFAULT_MODEL,
  DICE_ENGINE_MODEL_ID,
  DICE_PASS1_MODEL_ID,
  DICE_PASS2_MODEL_ID,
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

const DEFAULT_OPENROUTER_MODEL_ID = "deepseek/deepseek-v4.1-flash-1214";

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
  sessionId?: string;
  providerOptions?: Record<string, Record<string, string | number | boolean>>;
}

export interface ResolveLanguageModelOptions {
  reasoningEffort?: ReasoningEffort;
  /** OpenRouter `session_id` affinity key for prompt-cache stickiness (max 256 chars). */
  sessionId?: string;
}

export type CacheAffinityScope = "v1" | "dice-p1" | "dice-p2";

export function buildOpenRouterSessionId(
  campaignId: string,
  sessionId: string,
  scope: CacheAffinityScope = "v1",
): string {
  const cleanCampaign = campaignId.trim().slice(0, 64);
  const cleanSession = sessionId.trim().slice(0, 64);
  return `dungeons:${cleanCampaign}:${cleanSession}:${scope}`.slice(0, 256);
}

function buildOpenRouterChatModel(params: {
  apiKey: string;
  modelId: string;
  reasoningEffort: ReasoningEffort;
  supportsReasoning: boolean;
  sessionId?: string;
}): LanguageModel {
  const openrouter = createOpenRouter({ apiKey: params.apiKey });
  const reasoning = !params.supportsReasoning
    ? undefined
    : params.reasoningEffort === "none"
      ? // También para `openrouter/free`: sin este flag el router elige
        // modelos con thinking que consumen el presupuesto de salida y dejan
        // turnos vacíos (solo `reasoning`, sin narración).
        ({ enabled: false, exclude: true, effort: "none" } as const)
      : ({ enabled: true, effort: params.reasoningEffort } as const);
  const normalizedSessionId = params.sessionId?.trim().slice(0, 256);
  const settings: OpenRouterChatSettings = {
    ...(reasoning ? { reasoning } : {}),
    usage: { include: true },
    ...(params.modelId === "deepseek/deepseek-v4.1-flash-1214"
      ? { provider: { require_parameters: true } }
      : {}),
    ...(normalizedSessionId
      ? { extraBody: { session_id: normalizedSessionId } }
      : {}),
  };
  return openrouter.chat(params.modelId, settings);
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
  const modelSupportsReasoning = option.supportsReasoning !== false;
  const effectiveReasoningEffort: ReasoningEffort = modelSupportsReasoning
    ? reasoningEffort
    : "none";
  const normalizedSessionId = options?.sessionId?.trim().slice(0, 256);

  return {
    model: buildOpenRouterChatModel({
      apiKey,
      modelId,
      reasoningEffort: effectiveReasoningEffort,
      supportsReasoning: modelSupportsReasoning,
      sessionId: normalizedSessionId,
    }),
    provider: "openrouter",
    modelId,
    selectionId: option.id,
    reasoningEffort: effectiveReasoningEffort,
    ...(normalizedSessionId ? { sessionId: normalizedSessionId } : {}),
  };
}

export interface ResolvedDiceEngineModels {
  pass1: ResolvedLanguageModel;
  pass2: ResolvedLanguageModel;
}

/**
 * Server-locked two-pass model bundle for the "Dice" v2 engine.
 * Client-provided pass1/pass2 overrides are ignored; both passes are pinned to
 * `deepseek/deepseek-v4.1-flash-1214` with separate OpenRouter `session_id`
 * affinity keys so Pass 1 and Pass 2 maintain independent prompt-cache prefixes.
 */
export function resolveDiceEngineModels(
  params: {
    campaignId: string;
    sessionId: string;
    reasoningEffort?: ReasoningEffort;
  },
  env: Record<string, string | undefined> = process.env,
): ResolvedDiceEngineModels {
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new ProviderConfigError(
      "MISSING_API_KEY",
      "Falta OPENROUTER_API_KEY en el entorno para usar el motor Dice.",
    );
  }

  const pass2Effort = normalizeReasoningEffort(params.reasoningEffort);
  const pass1SessionId = buildOpenRouterSessionId(
    params.campaignId,
    params.sessionId,
    "dice-p1",
  );
  const pass2SessionId = buildOpenRouterSessionId(
    params.campaignId,
    params.sessionId,
    "dice-p2",
  );

  return {
    pass1: {
      model: buildOpenRouterChatModel({
        apiKey,
        modelId: DICE_PASS1_MODEL_ID,
        reasoningEffort: "none",
        supportsReasoning: true,
        sessionId: pass1SessionId,
      }),
      provider: "openrouter",
      modelId: DICE_PASS1_MODEL_ID,
      selectionId: DICE_ENGINE_MODEL_ID,
      reasoningEffort: "none",
      sessionId: pass1SessionId,
    },
    pass2: {
      model: buildOpenRouterChatModel({
        apiKey,
        modelId: DICE_PASS2_MODEL_ID,
        reasoningEffort: pass2Effort,
        supportsReasoning: true,
        sessionId: pass2SessionId,
      }),
      provider: "openrouter",
      modelId: DICE_PASS2_MODEL_ID,
      selectionId: DICE_ENGINE_MODEL_ID,
      reasoningEffort: pass2Effort,
      sessionId: pass2SessionId,
    },
  };
}

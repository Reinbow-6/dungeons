export type LLMProviderId = "openrouter";

export type ModelAccessTier = "free" | "whitelisted";

export type CampaignEngine = "v1" | "v2";

export type ReasoningEffort = "none" | "low" | "medium" | "high";

export const DICE_ENGINE_MODEL_ID = "dice:v2";
export const DICE_PASS1_MODEL_ID = "deepseek/deepseek-v4.1-flash-1214";
export const DICE_PASS2_MODEL_ID = "deepseek/deepseek-v4.1-flash-1214";

export interface ModelOption {
  id: string;
  name: string;
  provider: LLMProviderId;
  modelId: string;
  accessTier: ModelAccessTier;
  engine?: CampaignEngine;
  badge?: string;
  supportsReasoning?: boolean;
}

/** Alias retained for template UI components (ModelSelect, Chat). */
export type GatewayModel = ModelOption;

export const MODELS: ModelOption[] = [
  {
    id: "openrouter:deepseek/deepseek-v4.1-flash-1214",
    name: "Whale",
    provider: "openrouter",
    modelId: "deepseek/deepseek-v4.1-flash-1214",
    accessTier: "whitelisted",
    engine: "v1",
    supportsReasoning: true,
  },
  {
    id: DICE_ENGINE_MODEL_ID,
    name: "Dice v2 · Beta",
    provider: "openrouter",
    modelId: DICE_PASS2_MODEL_ID,
    accessTier: "whitelisted",
    engine: "v2",
    badge: "Beta",
    supportsReasoning: true,
  },
  {
    id: "openrouter:openrouter/free",
    name: "Free",
    provider: "openrouter",
    modelId: "openrouter/free",
    accessTier: "free",
    engine: "v1",
    supportsReasoning: true,
  },
];

export const DEFAULT_MODEL = MODELS[0]!.id;

export const GUEST_DEFAULT_MODEL = "openrouter:openrouter/free";

export function isDiceEngineModel(id: string): boolean {
  return id === DICE_ENGINE_MODEL_ID;
}

export function normalizeCampaignEngine(raw: unknown): CampaignEngine {
  return raw === "v2" ? "v2" : "v1";
}

export function findModelOption(id: string): ModelOption | undefined {
  return MODELS.find((model) => model.id === id);
}

export function isModelAllowed(id: string): boolean {
  return MODELS.some((model) => model.id === id);
}

export function isModelAllowedForTier(
  id: string,
  tier: "guest" | "whitelisted",
): boolean {
  const option = findModelOption(id);
  if (!option) {
    return false;
  }
  if (tier === "whitelisted") {
    return true;
  }
  return option.accessTier === "free";
}

export function normalizeReasoningEffort(raw: unknown): ReasoningEffort {
  if (typeof raw !== "string") {
    return "none";
  }
  const normalized = raw.trim().toLowerCase();
  if (
    normalized === "none" ||
    normalized === "low" ||
    normalized === "medium" ||
    normalized === "high"
  ) {
    return normalized;
  }
  return "none";
}

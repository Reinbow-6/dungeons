import {
  AGUAS_QUIETAS_PACK,
  BUILTIN_ADVENTURE_PACKS,
  type AdventurePack,
  type RulesetProfile,
} from "@dungeons/rules";

export interface AdventurePackSummary {
  id: string;
  titleEs: string;
  subtitleEs?: string;
  recommendedRuleset: RulesetProfile;
  recommendedLevels?: { min: number; max: number };
  sceneCount: number;
  clueCount: number;
  creatureCount: number;
  builtin: boolean;
  updatedAt?: string;
}

/**
 * El `AdventurePack` es la única fuente del bestiario (PACK-03): el built-in de
 * Aguas Quietas trae sus criaturas y no se rellenan desde `packages/srd`.
 */
const RESOLVED_BUILTINS: Record<string, AdventurePack> = {
  ...BUILTIN_ADVENTURE_PACKS,
};

export function getBuiltinAdventurePack(id: string): AdventurePack | null {
  return RESOLVED_BUILTINS[id] ?? null;
}

export function isBuiltinAdventurePack(id: string): boolean {
  return Boolean(RESOLVED_BUILTINS[id]);
}

export function summarizeAdventurePack(
  pack: AdventurePack,
  options: { builtin: boolean; updatedAt?: string },
): AdventurePackSummary {
  const scenes = Object.values(pack.scenes);
  const clueCount = scenes.reduce((sum, s) => sum + s.clues.length, 0);
  return {
    id: pack.id,
    titleEs: pack.titleEs,
    ...(pack.subtitleEs ? { subtitleEs: pack.subtitleEs } : {}),
    recommendedRuleset: pack.recommendedRuleset,
    ...(pack.recommendedLevels
      ? { recommendedLevels: pack.recommendedLevels }
      : {}),
    sceneCount: scenes.length,
    clueCount,
    creatureCount: pack.bestiary.length,
    builtin: options.builtin,
    ...(options.updatedAt ? { updatedAt: options.updatedAt } : {}),
  };
}

export function listBuiltinAdventurePackSummaries(): AdventurePackSummary[] {
  return Object.values(RESOLVED_BUILTINS).map((pack) =>
    summarizeAdventurePack(pack, { builtin: true }),
  );
}

const PACK_CACHE_MAX_ENTRIES = 64;
const PACK_CACHE_TTL_MS = 5 * 60_000;

interface CachedPackEntry {
  pack: AdventurePack;
  expiresAt: number;
}

const serverPackCache = new Map<string, CachedPackEntry>();

/**
 * Caché acotada en memoria (TTL 5 min, máx. 64 entradas) para evitar releer y
 * deserializar `AdventurePack` en cada poll de sincronización.
 */
export function getCachedAdventurePack(key: string): AdventurePack | null {
  const entry = serverPackCache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    serverPackCache.delete(key);
    return null;
  }
  return entry.pack;
}

export function setCachedAdventurePack(key: string, pack: AdventurePack): void {
  if (serverPackCache.has(key)) {
    serverPackCache.delete(key);
  } else if (serverPackCache.size >= PACK_CACHE_MAX_ENTRIES) {
    const oldestKey = serverPackCache.keys().next().value;
    if (oldestKey !== undefined) {
      serverPackCache.delete(oldestKey);
    }
  }
  serverPackCache.set(key, {
    pack,
    expiresAt: Date.now() + PACK_CACHE_TTL_MS,
  });
}

export function invalidateCachedAdventurePack(key: string): void {
  serverPackCache.delete(key);
}

export function getFallbackAdventurePack(): AdventurePack {
  return RESOLVED_BUILTINS["aguas-quietas"] ?? AGUAS_QUIETAS_PACK;
}

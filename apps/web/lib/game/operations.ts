import { getFallbackAdventurePack } from "@/lib/game/adventure-packs";
import { CHARACTER_PRESETS } from "@/lib/game/presets";
import {
  getDefaultGameStore,
  type GameStore,
  type LoadedCampaign,
  type StoreRollbackResult,
  type StoredMemoryFact,
  type StoredMessage,
} from "@/lib/game/store";

export type PerformRollbackOutcome =
  | (Extract<StoreRollbackResult, { ok: true }> & {
      messages: StoredMessage[];
      memoryFacts: StoredMemoryFact[];
      logHeadSeq: number;
    })
  | Extract<StoreRollbackResult, { ok: false }>;

/**
 * Handler único del servidor para rollback: la ruta HTTP `/api/game/rollback`
 * y el tool `rollback_to_event` delegan en esta misma función.
 */
export async function performRollback(params: {
  campaignId: string;
  guestId: string;
  targetSeq: number;
  reason?: string;
  store?: GameStore;
}): Promise<PerformRollbackOutcome> {
  const store = params.store ?? getDefaultGameStore();
  const rb = await store.rollbackCampaign(
    params.campaignId,
    params.guestId,
    params.targetSeq,
  );
  if (!rb.ok) {
    return rb;
  }

  const reloaded = await store.loadCampaign(params.campaignId, params.guestId);
  return {
    ...rb,
    messages: reloaded?.messages ?? [],
    memoryFacts: reloaded?.memoryFacts ?? [],
    logHeadSeq: reloaded?.logHeadSeq ?? rb.rollbackEvent.seq,
  };
}

export interface SerializeCampaignOptions {
  /** Cuando es `false`, omite `adventurePack` y `presets` estáticos (sync incremental). */
  includeStatic?: boolean;
  /** Cuando se indica y es `<= logHeadSeq`, devuelve solo eventos con `seq > sinceSeq`. */
  sinceSeq?: number;
}

/**
 * Serializer único de campaña para endpoints REST (`/campaigns`, `/rooms/join`, `/rooms/sync`),
 * garantizando que `engine`, `ruleset` y `adventurePack` viajen siempre completos
 * salvo cuando `/rooms/sync` solicita explícitamente un payload incremental (`sinceSeq`).
 */
export function serializeCampaignPayload(
  loaded: LoadedCampaign,
  options?: SerializeCampaignOptions,
) {
  const includeStatic = options?.includeStatic !== false;
  const rawSinceSeq = options?.sinceSeq;
  const useIncremental =
    typeof rawSinceSeq === "number" &&
    Number.isFinite(rawSinceSeq) &&
    rawSinceSeq >= 0 &&
    rawSinceSeq <= loaded.logHeadSeq;
  const events = useIncremental
    ? loaded.events.filter((e) => e.seq > rawSinceSeq)
    : loaded.events;

  return {
    campaignId: loaded.campaignId,
    sessionId: loaded.sessionId,
    sessionNumber: loaded.sessionNumber,
    title: loaded.title,
    adventureId: loaded.adventureId,
    ...(includeStatic
      ? { adventurePack: loaded.adventurePack ?? getFallbackAdventurePack() }
      : {}),
    ruleset: loaded.ruleset,
    engine: loaded.engine,
    worldSummary: loaded.worldSummary,
    state: loaded.state,
    logHeadSeq: loaded.logHeadSeq,
    events,
    ...(useIncremental ? { incremental: true, sinceSeq: rawSinceSeq } : {}),
    messages: loaded.messages,
    sessionSummaries: loaded.sessionSummaries,
    memoryFacts: loaded.memoryFacts,
    room: loaded.room,
    ...(includeStatic ? { presets: CHARACTER_PRESETS } : {}),
  };
}

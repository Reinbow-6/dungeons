import { z } from 'zod';
import type { AdventurePack } from './adventure-pack.js';
import { applyDelta, type GameEvent, type GameStateDelta } from './events.js';
import type { ResolverContext } from './resolvers.js';
import {
  NpcDispositionSchema,
  NpcProfileStateSchema,
  NpcVoiceArchetypeSchema,
  VisibilitySchema,
  type GameState,
  type NpcDisposition,
  type NpcProfileState,
  type NpcVoiceArchetype,
} from './types.js';

const MAX_NPC_MEMORIES = 12;

export function clampNpcAffinity(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-5, Math.min(5, Math.trunc(value)));
}

export function getNpcAffinityLabelEs(affinity: number): string {
  const clamped = clampNpcAffinity(affinity);
  if (clamped <= -4) return 'Enemigo declarado';
  if (clamped <= -2) return 'Hostil';
  if (clamped === -1) return 'Receloso';
  if (clamped === 0) return 'Neutral';
  if (clamped === 1) return 'Cordial';
  if (clamped <= 3) return 'Amistoso';
  return 'Aliado leal';
}

export function deriveNpcDisposition(
  affinity: number,
  explicit?: NpcDisposition,
): NpcDisposition {
  if (explicit) return explicit;
  const clamped = clampNpcAffinity(affinity);
  if (clamped <= -2) return 'hostile';
  if (clamped >= 2) return 'friendly';
  return 'neutral';
}

export function normalizeNpcSlug(raw: string): string {
  const slug = raw
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'npc';
}

export function inferNpcVoiceArchetype(roleOrNameEs: string): NpcVoiceArchetype {
  const normalized = roleOrNameEs.toLowerCase();
  if (
    /comandante|capit[aá]n|guardia|oficial|jefe|alguacil|teniente|centinela/.test(
      normalized,
    )
  ) {
    return 'authority';
  }
  if (
    /ancian|sabio|erudit|maestr|druida|sacerdot|ermitañ|viejo|vieja/.test(
      normalized,
    )
  ) {
    return 'elder';
  }
  if (
    /explorador|ladr[oó]n|brib[oó]n|sombra|esp[ií]a|p[ií]car|bandid|cazador|batidor/.test(
      normalized,
    )
  ) {
    return 'rogue';
  }
  if (
    /lobo|goblin|orco|bestia|espectro|criatura|trasgo|oso|araña|drag[oó]n|monstru/.test(
      normalized,
    )
  ) {
    return 'creature';
  }
  return 'merchant';
}

function inferInitialAffinityFromAttitudeEs(attitudeEs: string): number {
  const text = attitudeEs.toLowerCase();
  if (/hostil|agresiv|enemig/.test(text)) return -2;
  if (/cautel|desconfi|recelo|tenso|alerta/.test(text)) return -1;
  if (/aliad|amist|leal|cálid/.test(text)) return 2;
  if (/cordial|agradec/.test(text)) return 1;
  return 0;
}

export function isNpcPresentInCurrentScene(
  npc: NpcProfileState,
  state: GameState,
  pack?: AdventurePack | null,
): boolean {
  if (npc.sceneIds.includes(state.sceneId)) {
    return true;
  }

  if (state.combat?.active) {
    const npcNameLower = npc.name.trim().toLowerCase();
    const inActiveCombat = state.combat.combatants.some(
      (c) =>
        !c.defeated &&
        c.kind !== 'pc' &&
        (c.id === npc.id || c.name.trim().toLowerCase() === npcNameLower),
    );
    if (inActiveCombat) {
      return true;
    }
  }

  const mind = pack?.npcMinds.find((entry) => entry.id === npc.id);
  const reveal = mind?.revealInSceneWhenAnyClue;
  if (reveal && reveal.sceneId === state.sceneId) {
    const unlocked = state.unlockedClues[reveal.sceneId] ?? [];
    if (reveal.clueIds.some((clueId) => unlocked.includes(clueId))) {
      return true;
    }
  }

  return false;
}

export function seedNpcsFromAdventurePack(
  pack: AdventurePack,
  initialSceneId?: string,
): Record<string, NpcProfileState> | undefined {
  if (!pack.npcMinds || pack.npcMinds.length === 0) {
    return undefined;
  }

  const activeStartScene = initialSceneId ?? pack.initialSceneId;
  const result: Record<string, NpcProfileState> = {};

  for (const mind of pack.npcMinds) {
    const affinity = inferInitialAffinityFromAttitudeEs(mind.defaultAttitudeEs);
    const sceneIds = [...new Set(mind.activeSceneIds)];
    result[mind.id] = {
      id: mind.id,
      name: mind.nameEs,
      roleEs: mind.roleEs,
      disposition: deriveNpcDisposition(affinity),
      affinity,
      voiceArchetype: inferNpcVoiceArchetype(`${mind.nameEs} ${mind.roleEs}`),
      sceneIds,
      encountered: sceneIds.includes(activeStartScene),
      memories: [],
    };
  }

  return result;
}

export const ResolveNpcUpdateInputSchema = z.object({
  npcId: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  roleEs: z.string().optional(),
  affinity: z.number().int().min(-5).max(5).optional(),
  affinityDelta: z.number().int().min(-10).max(10).optional(),
  disposition: NpcDispositionSchema.optional(),
  voiceArchetype: NpcVoiceArchetypeSchema.optional(),
  voiceId: z.string().optional(),
  addSceneId: z.string().min(1).optional(),
  sceneIds: z.array(z.string().min(1)).optional(),
  addMemory: z.string().min(1).optional(),
  removeMemory: z.string().min(1).optional(),
  memories: z.array(z.string().min(1)).optional(),
  encountered: z.boolean().optional(),
  source: z.enum(['engine', 'player-declared', 'imported']).optional(),
  visibility: VisibilitySchema.optional(),
});
export type ResolveNpcUpdateInput = z.infer<typeof ResolveNpcUpdateInputSchema>;

export type ResolveNpcUpdateResult =
  | {
      ok: true;
      npc: NpcProfileState;
      created: boolean;
      previousAffinity: number;
      stateDelta: GameStateDelta;
      event: GameEvent;
      state: GameState;
    }
  | {
      ok: false;
      code: 'MISSING_NPC_IDENTIFIER';
      messageEs: string;
    };

function findExistingNpc(
  npcs: Record<string, NpcProfileState> | undefined,
  npcId?: string,
  name?: string,
): NpcProfileState | undefined {
  if (!npcs) return undefined;
  if (npcId && npcs[npcId]) return npcs[npcId];

  const baseId = npcId?.replace(/_\d+$/, '');
  if (baseId && npcs[baseId]) return npcs[baseId];

  const normalizedTarget = normalizeNpcSlug(baseId || npcId || name || '');
  const trimmedNameLower = name?.trim().toLowerCase();

  for (const npc of Object.values(npcs)) {
    if (
      (npcId && npc.id.toLowerCase() === npcId.toLowerCase()) ||
      (baseId && npc.id.toLowerCase() === baseId.toLowerCase())
    ) {
      return npc;
    }
    if (trimmedNameLower && npc.name.trim().toLowerCase() === trimmedNameLower) {
      return npc;
    }
    if (
      normalizedTarget !== 'npc' &&
      (normalizeNpcSlug(npc.id) === normalizedTarget ||
        normalizeNpcSlug(npc.name) === normalizedTarget)
    ) {
      return npc;
    }
  }
  return undefined;
}

function mergeNpcMemories(
  existing: string[],
  input: Pick<ResolveNpcUpdateInput, 'memories' | 'removeMemory' | 'addMemory'>,
): string[] {
  let next = input.memories
    ? input.memories.map((m) => m.trim()).filter((m) => m.length > 0)
    : [...existing];

  if (input.removeMemory) {
    const removeKey = input.removeMemory.trim().toLowerCase();
    next = next.filter((m) => m.trim().toLowerCase() !== removeKey);
  }

  if (input.addMemory) {
    const trimmed = input.addMemory.trim();
    if (
      trimmed.length > 0 &&
      !next.some((m) => m.trim().toLowerCase() === trimmed.toLowerCase())
    ) {
      next.push(trimmed);
    }
  }

  if (next.length > MAX_NPC_MEMORIES) {
    next = next.slice(next.length - MAX_NPC_MEMORIES);
  }
  return next;
}

export function resolveNpcUpdate(
  state: GameState,
  rawInput: ResolveNpcUpdateInput,
  ctx: ResolverContext,
): ResolveNpcUpdateResult {
  const input = ResolveNpcUpdateInputSchema.parse(rawInput);
  const existing = findExistingNpc(state.npcs, input.npcId, input.name);

  if (!existing && !input.name?.trim() && !input.npcId?.trim()) {
    return {
      ok: false,
      code: 'MISSING_NPC_IDENTIFIER',
      messageEs: 'Indicá al menos el nombre o ID del NPC a registrar o actualizar.',
    };
  }

  const created = !existing;
  const resolvedId =
    existing?.id ??
    normalizeNpcSlug(input.npcId ?? input.name ?? 'npc');
  const resolvedName =
    input.name?.trim() || existing?.name || resolvedId;
  const previousAffinity = existing?.affinity ?? 0;

  let nextAffinity = previousAffinity;
  if (typeof input.affinity === 'number') {
    nextAffinity = clampNpcAffinity(input.affinity);
  } else if (typeof input.affinityDelta === 'number') {
    nextAffinity = clampNpcAffinity(previousAffinity + input.affinityDelta);
  }

  const nextDisposition = deriveNpcDisposition(
    nextAffinity,
    input.disposition ??
      (nextAffinity !== previousAffinity || created
        ? undefined
        : existing?.disposition),
  );

  const baseScenes = input.sceneIds
    ? [...new Set(input.sceneIds.map((s) => s.trim()).filter(Boolean))]
    : existing
      ? [...existing.sceneIds]
      : input.addSceneId
        ? []
        : state.sceneId
          ? [state.sceneId]
          : [];
  if (input.addSceneId && !baseScenes.includes(input.addSceneId)) {
    baseScenes.push(input.addSceneId);
  }

  const nextRole =
    input.roleEs !== undefined ? input.roleEs.trim() : (existing?.roleEs ?? '');
  const nextVoiceArchetype =
    input.voiceArchetype ??
    existing?.voiceArchetype ??
    inferNpcVoiceArchetype(`${resolvedName} ${nextRole}`);
  const nextVoiceId =
    input.voiceId !== undefined
      ? input.voiceId.trim() || undefined
      : existing?.voiceId;
  const nextMemories = mergeNpcMemories(existing?.memories ?? [], input);
  const nextSeq = state.lastSeq + 1;

  const updatedNpc = NpcProfileStateSchema.parse({
    id: resolvedId,
    name: resolvedName,
    roleEs: nextRole,
    disposition: nextDisposition,
    affinity: nextAffinity,
    voiceArchetype: nextVoiceArchetype,
    ...(nextVoiceId ? { voiceId: nextVoiceId } : {}),
    sceneIds: baseScenes,
    encountered:
      input.encountered ??
      (existing?.encountered ||
        baseScenes.includes(state.sceneId) ||
        nextMemories.length > 0),
    memories: nextMemories,
    lastUpdatedSeq: nextSeq,
  });

  const stateDelta: GameStateDelta = {
    npcChanges: [updatedNpc],
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'NPC_UPDATED',
    source: input.source ?? 'engine',
    visibility: input.visibility ?? 'public',
    actor: updatedNpc.id,
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      npcId: updatedNpc.id,
      name: updatedNpc.name,
      created,
      previousAffinity,
      affinity: updatedNpc.affinity,
      affinityDelta: updatedNpc.affinity - previousAffinity,
      disposition: updatedNpc.disposition,
      addedMemory: input.addMemory ?? null,
      sceneId: state.sceneId,
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    npc: nextState.npcs?.[updatedNpc.id] ?? updatedNpc,
    created,
    previousAffinity,
    stateDelta,
    event,
    state: nextState,
  };
}

export function buildNpcCombatDispositionChange(
  state: GameState,
  params: {
    combatantId: string;
    combatantName: string;
    disposition: 'ally' | 'enemy' | 'neutral';
    reasonEs?: string | null;
    sceneId: string;
    nextSeq: number;
  },
): NpcProfileState {
  const existing = findExistingNpc(
    state.npcs,
    params.combatantId,
    params.combatantName,
  );
  const currentAffinity = existing?.affinity ?? 0;
  let nextAffinity = currentAffinity;
  let nextDisposition: NpcDisposition = existing?.disposition ?? 'neutral';

  if (params.disposition === 'ally') {
    nextAffinity = clampNpcAffinity(Math.max(2, currentAffinity + 2));
    nextDisposition = 'friendly';
  } else if (params.disposition === 'neutral') {
    nextAffinity = clampNpcAffinity(
      currentAffinity < 0 ? currentAffinity + 2 : currentAffinity + 1,
    );
    nextDisposition = 'neutral';
  } else {
    nextAffinity = clampNpcAffinity(Math.min(-2, currentAffinity - 2));
    nextDisposition = 'hostile';
  }

  const label =
    params.disposition === 'ally'
      ? 'aliado'
      : params.disposition === 'neutral'
        ? 'neutral'
        : 'hostil';
  const sceneName = state.scenes[params.sceneId]?.titleEs ?? params.sceneId;
  const memoryLine = `En ${sceneName} pasó a ${label}${
    params.reasonEs ? `: ${params.reasonEs}` : ''
  }.`;

  const resolvedId = existing?.id ?? normalizeNpcSlug(params.combatantId);
  const sceneIds = existing
    ? existing.sceneIds.includes(params.sceneId)
      ? [...existing.sceneIds]
      : [...existing.sceneIds, params.sceneId]
    : [params.sceneId];

  const memories = mergeNpcMemories(existing?.memories ?? [], {
    addMemory: memoryLine,
  });

  return {
    id: resolvedId,
    name: existing?.name ?? params.combatantName,
    roleEs: existing?.roleEs ?? 'Combatiente',
    disposition: nextDisposition,
    affinity: nextAffinity,
    voiceArchetype:
      existing?.voiceArchetype ??
      inferNpcVoiceArchetype(`${params.combatantName} ${existing?.roleEs ?? ''}`),
    ...(existing?.voiceId ? { voiceId: existing.voiceId } : {}),
    sceneIds,
    encountered: true,
    memories,
    lastUpdatedSeq: params.nextSeq,
  };
}

import { z } from 'zod';
import {
  AbilitiesBlockSchema,
  AbilitySchema,
  ActiveEffectSchema,
  CharacterFeatureSchema,
  CharacterSchema,
  CombatStateSchema,
  Condition5eSchema,
  createDefaultAuthority,
  DeathSavesSchema,
  HitDieTypeSchema,
  HitDicePoolSchema,
  InventoryItemSchema,
  NpcProfileStateSchema,
  ProficiencyTierSchema,
  SkillSchema,
  SpellSlotPoolSchema,
  VisibilitySchema,
  type ActiveEffect,
  type Character,
  type CombatState,
  type Condition5e,
  type GameState,
  type NpcProfileState,
} from './types.js';

export const EventSourceSchema = z.enum([
  'engine',
  'player-declared',
  'imported',
]);
export type EventSource = z.infer<typeof EventSourceSchema>;

export const EventTypeSchema = z.enum([
  'CHECK_RESOLVED',
  'SAVE_RESOLVED',
  'CLUES_UNLOCKED',
  'SCENE_TRANSITION',
  'DAMAGE_APPLIED',
  'CONDITION_CHANGED',
  'INVENTORY_CHANGED',
  'COMBAT_STARTED',
  'COMBAT_ATTACK',
  'COMBAT_ACTION_TAKEN',
  'COMBAT_TURN_ADVANCED',
  'COMBAT_DISPOSITION_CHANGED',
  'COMBAT_ENDED',
  'BOARD_TOKEN_MOVED',
  'BOARD_UPDATED',
  'SPELL_CAST',
  'REST_TAKEN',
  'DEATH_SAVE_RESOLVED',
  'HEALING_APPLIED',
  'PARTY_MEMBER_ADDED',
  'PARTY_MEMBER_REMOVED',
  'NPC_UPDATED',
  'XP_AWARDED',
  'CHARACTER_LEVELED_UP',
  'CURRENCY_CHANGED',
  'TRADE_COMPLETED',
  'EQUIPMENT_CHANGED',
  'FEATURE_USED',
  'ROLLBACK',
]);
export type EventType = z.infer<typeof EventTypeSchema>;

export const CharacterUpdateDeltaSchema = z.object({
  actorId: z.string().min(1),
  level: z.number().int().min(1).max(20).optional(),
  xp: z.number().int().min(0).optional(),
  gold: z.number().int().min(0).optional(),
  abilities: AbilitiesBlockSchema.optional(),
  hpMax: z.number().int().min(1).optional(),
  ac: z.number().int().min(1).max(40).optional(),
  speed: z.number().int().min(0).optional(),
  skillProficiencies: z.record(SkillSchema, ProficiencyTierSchema).optional(),
  savingThrowProficiencies: z.array(AbilitySchema).optional(),
  spellSlots: z.record(z.string(), SpellSlotPoolSchema).optional(),
  knownSpells: z.array(z.string().min(1)).optional(),
  hitDice: HitDicePoolSchema.optional(),
  features: z.array(CharacterFeatureSchema).optional(),
  subclassId: z.string().min(1).optional(),
  resistances: z.array(z.string().min(1)).optional(),
  equippedArmorId: z.string().min(1).nullable().optional(),
  shieldEquipped: z.boolean().optional(),
  inventory: z.array(InventoryItemSchema).optional(),
});
export type CharacterUpdateDelta = z.infer<typeof CharacterUpdateDeltaSchema>;

export const GameStateDeltaSchema = z.object({
  sceneId: z.string().min(1).optional(),
  flagsSet: z
    .record(z.union([z.boolean(), z.string(), z.number()]))
    .optional(),
  hpChanges: z
    .array(
      z.object({
        actorId: z.string().min(1),
        before: z.number().int().min(0),
        after: z.number().int().min(0),
      }),
    )
    .optional(),
  tempHpChanges: z
    .array(
      z.object({
        actorId: z.string().min(1),
        before: z.number().int().min(0),
        after: z.number().int().min(0),
      }),
    )
    .optional(),
  conditionsAdded: z
    .array(
      z.object({
        actorId: z.string().min(1),
        condition: Condition5eSchema,
      }),
    )
    .optional(),
  conditionsRemoved: z
    .array(
      z.object({
        actorId: z.string().min(1),
        condition: Condition5eSchema,
      }),
    )
    .optional(),
  exhaustionChanges: z
    .array(
      z.object({
        actorId: z.string().min(1),
        before: z.number().int().min(0).max(6),
        after: z.number().int().min(0).max(6),
      }),
    )
    .optional(),
  concentrationChanges: z
    .array(
      z.object({
        actorId: z.string().min(1),
        before: z.string().nullable(),
        after: z.string().nullable(),
      }),
    )
    .optional(),
  inventoryDelta: z
    .array(
      z.object({
        actorId: z.string().min(1),
        itemId: z.string().min(1),
        name: z.string().min(1).optional(),
        qtyDelta: z.number().int(),
        equipped: z.boolean().optional(),
      }),
    )
    .optional(),
  xpChanges: z
    .array(
      z.object({
        actorId: z.string().min(1),
        before: z.number().int().min(0),
        after: z.number().int().min(0),
      }),
    )
    .optional(),
  goldChanges: z
    .array(
      z.object({
        actorId: z.string().min(1),
        before: z.number().int().min(0),
        after: z.number().int().min(0),
      }),
    )
    .optional(),
  characterUpdates: z.array(CharacterUpdateDeltaSchema).optional(),
  spellSlotChanges: z
    .array(
      z.object({
        actorId: z.string().min(1),
        level: z.string().min(1),
        before: z.number().int().min(0),
        after: z.number().int().min(0),
      }),
    )
    .optional(),
  featureUseChanges: z
    .array(
      z.object({
        actorId: z.string().min(1),
        featureId: z.string().min(1),
        before: z.number().int().min(0),
        after: z.number().int().min(0),
        max: z.number().int().min(1).optional(),
        recharge: z.enum(['short', 'long']).optional(),
      }),
    )
    .optional(),
  hitDiceChanges: z
    .array(
      z.object({
        actorId: z.string().min(1),
        before: z.number().int().min(0),
        after: z.number().int().min(0),
        die: HitDieTypeSchema.optional(),
        max: z.number().int().min(1).optional(),
      }),
    )
    .optional(),
  deathSaveChanges: z
    .array(
      z.object({
        actorId: z.string().min(1),
        before: DeathSavesSchema,
        after: DeathSavesSchema,
      }),
    )
    .optional(),
  cluesUnlocked: z.array(z.string().min(1)).optional(),
  effectsAdded: z
    .array(
      z.object({
        targetId: z.string().min(1),
        effect: ActiveEffectSchema,
      }),
    )
    .optional(),
  effectsRemoved: z
    .array(
      z.object({
        targetId: z.string().min(1),
        effectId: z.string().min(1),
      }),
    )
    .optional(),
  effectsUpdated: z
    .array(
      z.object({
        targetId: z.string().min(1),
        effectId: z.string().min(1),
        remainingRounds: z.number().int().min(0).nullable(),
      }),
    )
    .optional(),
  charactersAdded: z.array(CharacterSchema).optional(),
  charactersRemoved: z.array(z.string().min(1)).optional(),
  combat: CombatStateSchema.nullable().optional(),
  npcChanges: z.array(NpcProfileStateSchema).optional(),
  npcRemovedIds: z.array(z.string().min(1)).optional(),
});
export type GameStateDelta = z.infer<typeof GameStateDeltaSchema>;

export const GameEventSchema = z.object({
  id: z.string().min(1),
  campaignId: z.string().min(1),
  sessionId: z.string().min(1),
  seq: z.number().int().positive(),
  type: EventTypeSchema,
  source: EventSourceSchema,
  visibility: VisibilitySchema,
  actor: z.string().min(1),
  checkId: z.string().nullable(),
  declaredTotal: z.number().int().nullable(),
  dieResults: z.array(z.number().int().min(1).max(20)).nullable(),
  payload: z.record(z.unknown()),
  stateDelta: GameStateDeltaSchema,
  revertedByEventId: z.string().nullable(),
  createdAt: z.string().min(1),
});
export type GameEvent = z.infer<typeof GameEventSchema>;

function cloneEffect(ef: ActiveEffect): ActiveEffect {
  return {
    ...ef,
    ...(ef.repeatSave ? { repeatSave: { ...ef.repeatSave } } : {}),
    modifiers: ef.modifiers.map((m) => ({
      ...m,
      ...(m.predicate ? { predicate: [...m.predicate] } : {}),
    })),
  };
}

function cloneCharacter(char: Character): Character {
  return {
    ...char,
    abilities: { ...char.abilities },
    skillProficiencies: { ...char.skillProficiencies },
    savingThrowProficiencies: [...char.savingThrowProficiencies],
    hp: { ...char.hp },
    conditions: [...char.conditions],
    inventory: char.inventory.map((item) => ({ ...item })),
    spellSlots: Object.fromEntries(
      Object.entries(char.spellSlots).map(([lvl, pool]) => [lvl, { ...pool }]),
    ),
    ...(char.knownSpells ? { knownSpells: [...char.knownSpells] } : {}),
    ...(char.hitDice ? { hitDice: { ...char.hitDice } } : {}),
    ...(char.deathSaves ? { deathSaves: { ...char.deathSaves } } : {}),
    ...(char.resistances ? { resistances: [...char.resistances] } : {}),
    ...(char.features ? { features: char.features.map((f) => ({ ...f })) } : {}),
    ...(char.activeEffects
      ? { activeEffects: char.activeEffects.map(cloneEffect) }
      : {}),
    authority: { ...char.authority },
  };
}

export function cloneCombatState(combat: CombatState): CombatState {
  return {
    active: combat.active,
    round: combat.round,
    turnIndex: combat.turnIndex,
    combatants: combat.combatants.map((c) => ({
      ...c,
      hp: { ...c.hp },
      attacks: c.attacks.map((a) => ({ ...a })),
      vulnerabilities: [...c.vulnerabilities],
      immunities: [...c.immunities],
      ...(c.resistances ? { resistances: [...c.resistances] } : {}),
      ...(c.conditions ? { conditions: [...c.conditions] } : {}),
      ...(c.activeEffects
        ? { activeEffects: c.activeEffects.map(cloneEffect) }
        : {}),
      ...(c.position ? { position: { ...c.position } } : {}),
      ...(c.savingThrows ? { savingThrows: { ...c.savingThrows } } : {}),
      ...(c.skills ? { skills: { ...c.skills } } : {}),
      ...(c.conditionImmunities
        ? { conditionImmunities: [...c.conditionImmunities] }
        : {}),
      ...(c.traitsEs ? { traitsEs: [...c.traitsEs] } : {}),
    })),
    ...(combat.board
      ? {
          board: {
            cols: combat.board.cols,
            rows: combat.board.rows,
            cellFeet: combat.board.cellFeet,
            ...(combat.board.tiles
              ? { tiles: { ...combat.board.tiles } }
              : {}),
            ...(combat.board.enforceRange !== undefined
              ? { enforceRange: combat.board.enforceRange }
              : {}),
            ...(combat.board.lastAoeOverlay
              ? {
                  lastAoeOverlay: {
                    ...combat.board.lastAoeOverlay,
                    cells: combat.board.lastAoeOverlay.cells.map((c) => ({ ...c })),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(combat.pendingOpportunityAttacks
      ? {
          pendingOpportunityAttacks: combat.pendingOpportunityAttacks.map(
            (p) => ({ ...p }),
          ),
        }
      : {}),
  };
}

const INCAPACITATING_CONDITIONS = new Set<Condition5e>([
  'incapacitated',
  'paralyzed',
  'petrified',
  'stunned',
  'unconscious',
]);

function upsertEffectList(
  list: readonly ActiveEffect[] | undefined,
  nextEffect: ActiveEffect,
): ActiveEffect[] {
  const nextSource = nextEffect.sourceActorId ?? null;
  const base = (list ?? []).filter(
    (ef) =>
      !(
        ef.id === nextEffect.id ||
        (ef.slug === nextEffect.slug && (ef.sourceActorId ?? null) === nextSource)
      ),
  );
  return [...base.map(cloneEffect), cloneEffect(nextEffect)];
}

function updateEffectList(
  list: readonly ActiveEffect[] | undefined,
  effectId: string,
  remainingRounds: number | null,
): ActiveEffect[] | undefined {
  if (!list || list.length === 0) return list ? [] : undefined;
  return list.map((ef) =>
    ef.id === effectId ? { ...cloneEffect(ef), remainingRounds } : cloneEffect(ef),
  );
}

function removeEffectList(
  list: readonly ActiveEffect[] | undefined,
  effectId: string,
): { nextEffects: ActiveEffect[] | undefined; removedEffect?: ActiveEffect } {
  if (!list || list.length === 0) {
    return { nextEffects: list ? [] : undefined };
  }
  const removedEffect = list.find((ef) => ef.id === effectId);
  const nextEffects = list
    .filter((ef) => ef.id !== effectId)
    .map(cloneEffect);
  return { nextEffects, removedEffect };
}

/**
 * Pure, immutable state transition applying a deterministic `GameStateDelta`.
 */
export function applyDelta(
  state: GameState,
  delta: GameStateDelta,
  seq: number,
): GameState {
  const nextSceneId = delta.sceneId ?? state.sceneId;
  const nextFlags = delta.flagsSet
    ? { ...state.flags, ...delta.flagsSet }
    : { ...state.flags };

  let nextCharacters = state.characters;
  const hasEffectMutations =
    (delta.effectsAdded && delta.effectsAdded.length > 0) ||
    (delta.effectsUpdated && delta.effectsUpdated.length > 0) ||
    (delta.effectsRemoved && delta.effectsRemoved.length > 0);
  const needsCharacterCopy =
    (delta.hpChanges && delta.hpChanges.length > 0) ||
    (delta.tempHpChanges && delta.tempHpChanges.length > 0) ||
    (delta.conditionsAdded && delta.conditionsAdded.length > 0) ||
    (delta.conditionsRemoved && delta.conditionsRemoved.length > 0) ||
    (delta.exhaustionChanges && delta.exhaustionChanges.length > 0) ||
    (delta.concentrationChanges && delta.concentrationChanges.length > 0) ||
    (delta.inventoryDelta && delta.inventoryDelta.length > 0) ||
    (delta.spellSlotChanges && delta.spellSlotChanges.length > 0) ||
    (delta.featureUseChanges && delta.featureUseChanges.length > 0) ||
    (delta.hitDiceChanges && delta.hitDiceChanges.length > 0) ||
    (delta.deathSaveChanges && delta.deathSaveChanges.length > 0) ||
    (delta.xpChanges && delta.xpChanges.length > 0) ||
    (delta.goldChanges && delta.goldChanges.length > 0) ||
    (delta.characterUpdates && delta.characterUpdates.length > 0) ||
    (delta.charactersAdded && delta.charactersAdded.length > 0) ||
    (delta.charactersRemoved && delta.charactersRemoved.length > 0) ||
    hasEffectMutations;

  const explicitExhaustionActors = new Set(
    (delta.exhaustionChanges ?? []).map((change) => change.actorId),
  );
  const conditionChangedActors = new Set<string>();

  if (needsCharacterCopy) {
    nextCharacters = { ...state.characters };
    const existingChars = Object.values(state.characters);
    const tableMode: 'digital' | 'hybrid' | null =
      existingChars.length > 0
        ? existingChars[0]!.rollAuthority === 'player-declared'
          ? 'hybrid'
          : 'digital'
        : null;

    for (const addedChar of delta.charactersAdded ?? []) {
      const cloned = cloneCharacter(addedChar);
      if (tableMode !== null) {
        cloned.authority = createDefaultAuthority(tableMode);
        cloned.rollAuthority =
          tableMode === 'hybrid' ? 'player-declared' : 'engine-rolled';
      }
      nextCharacters[cloned.id] = cloned;
    }

    for (const removedId of delta.charactersRemoved ?? []) {
      delete nextCharacters[removedId];
    }

    const ensureCloned = (actorId: string): Character | undefined => {
      const current = nextCharacters[actorId];
      if (!current) return undefined;
      if (current === state.characters[actorId]) {
        const cloned = cloneCharacter(current);
        nextCharacters[actorId] = cloned;
        return cloned;
      }
      return current;
    };

    for (const upd of delta.characterUpdates ?? []) {
      const char = ensureCloned(upd.actorId);
      if (!char) continue;
      if (upd.level !== undefined) char.level = upd.level;
      if (upd.xp !== undefined) char.xp = Math.max(0, upd.xp);
      if (upd.gold !== undefined) char.gold = Math.max(0, upd.gold);
      if (upd.abilities !== undefined) char.abilities = { ...upd.abilities };
      if (upd.hpMax !== undefined) {
        char.hp.max = Math.max(1, upd.hpMax);
        char.hp.current = Math.min(char.hp.current, char.hp.max);
      }
      if (upd.ac !== undefined) char.ac = upd.ac;
      if (upd.speed !== undefined) char.speed = upd.speed;
      if (upd.skillProficiencies !== undefined) {
        char.skillProficiencies = { ...upd.skillProficiencies };
      }
      if (upd.savingThrowProficiencies !== undefined) {
        char.savingThrowProficiencies = [...upd.savingThrowProficiencies];
      }
      if (upd.spellSlots !== undefined) {
        char.spellSlots = Object.fromEntries(
          Object.entries(upd.spellSlots).map(([lvl, pool]) => [lvl, { ...pool }]),
        );
      }
      if (upd.knownSpells !== undefined) {
        char.knownSpells = [...upd.knownSpells];
      }
      if (upd.hitDice !== undefined) {
        char.hitDice = { ...upd.hitDice };
      }
      if (upd.features !== undefined) {
        char.features = upd.features.map((f) => ({ ...f }));
      }
      if (upd.subclassId !== undefined) {
        char.subclassId = upd.subclassId;
      }
      if (upd.resistances !== undefined) {
        char.resistances = [...upd.resistances];
      }
      if (upd.equippedArmorId !== undefined) {
        char.equippedArmorId = upd.equippedArmorId;
      }
      if (upd.shieldEquipped !== undefined) {
        char.shieldEquipped = upd.shieldEquipped;
      }
      if (upd.inventory !== undefined) {
        char.inventory = upd.inventory.map((item) => ({ ...item }));
      }
    }

    for (const change of delta.xpChanges ?? []) {
      const char = ensureCloned(change.actorId);
      if (char) {
        char.xp = Math.max(0, change.after);
      }
    }

    for (const change of delta.goldChanges ?? []) {
      const char = ensureCloned(change.actorId);
      if (char) {
        char.gold = Math.max(0, change.after);
      }
    }

    for (const change of delta.hpChanges ?? []) {
      const char = ensureCloned(change.actorId);
      if (char) {
        char.hp.current = Math.max(0, Math.min(char.hp.max, change.after));
      }
    }

    for (const change of delta.tempHpChanges ?? []) {
      const char = ensureCloned(change.actorId);
      if (char) {
        char.hp.temp = Math.max(0, change.after);
      }
    }

    for (const added of delta.conditionsAdded ?? []) {
      const char = ensureCloned(added.actorId);
      if (!char) continue;
      conditionChangedActors.add(added.actorId);
      if (!char.conditions.includes(added.condition as Condition5e)) {
        char.conditions.push(added.condition as Condition5e);
      }
      // Exhaustion is cumulative unless an explicit exhaustionChanges entry sets the target level
      if (
        added.condition === 'exhaustion' &&
        !explicitExhaustionActors.has(added.actorId)
      ) {
        char.exhaustionLevel = Math.min(6, char.exhaustionLevel + 1);
      }
      if (INCAPACITATING_CONDITIONS.has(added.condition as Condition5e)) {
        char.concentratingOn = null;
      }
    }

    for (const removed of delta.conditionsRemoved ?? []) {
      const char = ensureCloned(removed.actorId);
      if (char) {
        conditionChangedActors.add(removed.actorId);
        char.conditions = char.conditions.filter((c) => c !== removed.condition);
        if (
          removed.condition === 'exhaustion' &&
          !explicitExhaustionActors.has(removed.actorId)
        ) {
          char.exhaustionLevel = 0;
        }
      }
    }

    for (const change of delta.exhaustionChanges ?? []) {
      const char = ensureCloned(change.actorId);
      if (!char) continue;
      conditionChangedActors.add(change.actorId);
      const nextLevel = Math.max(0, Math.min(6, change.after));
      char.exhaustionLevel = nextLevel;
      if (nextLevel > 0) {
        if (!char.conditions.includes('exhaustion')) {
          char.conditions.push('exhaustion');
        }
      } else {
        char.conditions = char.conditions.filter((c) => c !== 'exhaustion');
      }
    }

    for (const change of delta.concentrationChanges ?? []) {
      const char = ensureCloned(change.actorId);
      if (char) {
        char.concentratingOn = change.after;
      }
    }

    for (const inv of delta.inventoryDelta ?? []) {
      const char = ensureCloned(inv.actorId);
      if (!char) continue;
      const existingIdx = char.inventory.findIndex(
        (item) => item.itemId === inv.itemId,
      );
      if (existingIdx >= 0) {
        const existing = char.inventory[existingIdx];
        if (!existing) continue;
        const nextQty = existing.quantity + inv.qtyDelta;
        if (nextQty <= 0) {
          char.inventory.splice(existingIdx, 1);
        } else {
          existing.quantity = nextQty;
          if (inv.equipped !== undefined) {
            existing.equipped = inv.equipped;
          }
        }
      } else if (inv.qtyDelta > 0) {
        char.inventory.push({
          itemId: inv.itemId,
          name: inv.name ?? inv.itemId,
          quantity: inv.qtyDelta,
          ...(inv.equipped !== undefined ? { equipped: inv.equipped } : {}),
        });
      }
    }

    for (const change of delta.spellSlotChanges ?? []) {
      const char = ensureCloned(change.actorId);
      if (!char) continue;
      const existing = char.spellSlots[change.level];
      const maxSlots = existing ? existing.max : Math.max(change.before, change.after);
      char.spellSlots[change.level] = {
        current: Math.max(0, Math.min(maxSlots, change.after)),
        max: maxSlots,
      };
    }

    for (const change of delta.featureUseChanges ?? []) {
      const char = ensureCloned(change.actorId);
      if (!char) continue;
      const nextUses = { ...(char.featureUses ?? {}) };
      const existing = nextUses[change.featureId];
      const maxUses =
        change.max ?? existing?.max ?? Math.max(1, change.before, change.after);
      const recharge = change.recharge ?? existing?.recharge ?? 'long';
      nextUses[change.featureId] = {
        current: Math.max(0, Math.min(maxUses, change.after)),
        max: maxUses,
        recharge,
      };
      char.featureUses = nextUses;
    }

    for (const change of delta.hitDiceChanges ?? []) {
      const char = ensureCloned(change.actorId);
      if (!char) continue;
      const die = change.die ?? char.hitDice?.die ?? 'd8';
      const max = change.max ?? char.hitDice?.max ?? Math.max(1, char.level);
      char.hitDice = {
        die,
        max,
        current: Math.max(0, Math.min(max, change.after)),
      };
    }

    for (const change of delta.deathSaveChanges ?? []) {
      const char = ensureCloned(change.actorId);
      if (!char) continue;
      char.deathSaves = {
        successes: Math.max(0, Math.min(3, change.after.successes)),
        failures: Math.max(0, Math.min(3, change.after.failures)),
        stable: change.after.stable,
      };
    }

    for (const rem of delta.effectsRemoved ?? []) {
      const char = ensureCloned(rem.targetId);
      if (char) {
        const res = removeEffectList(char.activeEffects, rem.effectId);
        char.activeEffects = res.nextEffects;
        if (
          res.removedEffect?.linkedCondition &&
          char.conditions.includes(res.removedEffect.linkedCondition) &&
          !(char.activeEffects ?? []).some(
            (e) => e.linkedCondition === res.removedEffect?.linkedCondition,
          )
        ) {
          conditionChangedActors.add(rem.targetId);
          char.conditions = char.conditions.filter(
            (c) => c !== res.removedEffect?.linkedCondition,
          );
        }
      }
    }

    for (const upd of delta.effectsUpdated ?? []) {
      const char = ensureCloned(upd.targetId);
      if (char) {
        char.activeEffects = updateEffectList(
          char.activeEffects,
          upd.effectId,
          upd.remainingRounds,
        );
      }
    }

    for (const added of delta.effectsAdded ?? []) {
      const char = ensureCloned(added.targetId);
      if (char) {
        char.activeEffects = upsertEffectList(char.activeEffects, added.effect);
      }
    }
  }

  const nextUnlockedClues: Record<string, string[]> = Object.fromEntries(
    Object.entries(state.unlockedClues).map(([k, list]) => [k, [...list]]),
  );

  if (delta.cluesUnlocked && delta.cluesUnlocked.length > 0) {
    const existing = nextUnlockedClues[nextSceneId] ?? [];
    const seen = new Set(existing);
    for (const clueId of delta.cluesUnlocked) {
      if (!seen.has(clueId)) {
        seen.add(clueId);
        existing.push(clueId);
      }
    }
    nextUnlockedClues[nextSceneId] = existing;
  }

  let nextCombat: CombatState | null | undefined;
  if (delta.combat !== undefined) {
    nextCombat = delta.combat ? cloneCombatState(delta.combat) : null;
  } else if (state.combat !== undefined) {
    nextCombat = state.combat ? cloneCombatState(state.combat) : null;
    if (nextCombat && nextCombat.active) {
      if (delta.characterUpdates && delta.characterUpdates.length > 0) {
        for (const upd of delta.characterUpdates) {
          const combatant = nextCombat.combatants.find(
            (c) => c.actorId === upd.actorId || c.id === upd.actorId,
          );
          if (combatant) {
            if (upd.hpMax !== undefined) {
              combatant.hp.max = Math.max(1, upd.hpMax);
              combatant.hp.current = Math.min(combatant.hp.current, combatant.hp.max);
            }
            if (upd.ac !== undefined) {
              combatant.ac = upd.ac;
            }
          }
        }
      }
      if (delta.hpChanges && delta.hpChanges.length > 0) {
        for (const change of delta.hpChanges) {
          const combatant = nextCombat.combatants.find(
            (c) => c.actorId === change.actorId || c.id === change.actorId,
          );
          if (combatant) {
            const clampedHp = Math.max(0, Math.min(combatant.hp.max, change.after));
            combatant.hp.current = clampedHp;
            if (clampedHp > 0) {
              combatant.defeated = false;
            } else if (state.ruleset === '5e-full' && combatant.kind === 'pc') {
              const updatedPc = nextCharacters[change.actorId];
              combatant.defeated = (updatedPc?.deathSaves?.failures ?? 0) >= 3;
            } else {
              combatant.defeated = true;
            }
          }
        }
      }
      if (delta.deathSaveChanges && delta.deathSaveChanges.length > 0) {
        for (const change of delta.deathSaveChanges) {
          const combatant = nextCombat.combatants.find(
            (c) => c.actorId === change.actorId || c.id === change.actorId,
          );
          if (combatant && combatant.kind === 'pc') {
            if (change.after.failures >= 3) {
              combatant.defeated = true;
            } else if (combatant.hp.current > 0) {
              combatant.defeated = false;
            }
          }
        }
      }
      if (conditionChangedActors.size > 0) {
        for (const actorId of conditionChangedActors) {
          const updatedChar = nextCharacters[actorId];
          const combatant = nextCombat.combatants.find(
            (c) => c.actorId === actorId || c.id === actorId,
          );
          if (updatedChar && combatant) {
            if (updatedChar.conditions.length > 0) {
              combatant.conditions = [...updatedChar.conditions];
            } else {
              delete combatant.conditions;
            }
          }
        }
      }
    }
  }

  if (nextCombat && nextCombat.active && hasEffectMutations) {
    for (const rem of delta.effectsRemoved ?? []) {
      const combatant = nextCombat.combatants.find(
        (c) => c.id === rem.targetId || c.actorId === rem.targetId,
      );
      if (combatant) {
        const res = removeEffectList(combatant.activeEffects, rem.effectId);
        combatant.activeEffects = res.nextEffects;
        if (
          res.removedEffect?.linkedCondition &&
          !combatant.actorId &&
          combatant.conditions?.includes(res.removedEffect.linkedCondition) &&
          !(combatant.activeEffects ?? []).some(
            (e) => e.linkedCondition === res.removedEffect?.linkedCondition,
          )
        ) {
          combatant.conditions = combatant.conditions.filter(
            (c) => c !== res.removedEffect?.linkedCondition,
          );
        }
      }
    }
    for (const upd of delta.effectsUpdated ?? []) {
      const combatant = nextCombat.combatants.find(
        (c) => c.id === upd.targetId || c.actorId === upd.targetId,
      );
      if (combatant) {
        combatant.activeEffects = updateEffectList(
          combatant.activeEffects,
          upd.effectId,
          upd.remainingRounds,
        );
      }
    }
    for (const added of delta.effectsAdded ?? []) {
      const combatant = nextCombat.combatants.find(
        (c) => c.id === added.targetId || c.actorId === added.targetId,
      );
      if (combatant) {
        combatant.activeEffects = upsertEffectList(
          combatant.activeEffects,
          added.effect,
        );
      }
    }
  }

  if ((delta.effectsRemoved?.length ?? 0) > 0) {
    for (const ch of Object.values(nextCharacters)) {
      if (!ch.concentratingOn) continue;
      const spellName = ch.concentratingOn;
      // Clear concentration only if this character's concentration spell had an effect removed in this delta and none remain.
      const hadRemovedEffectForThisSpell = (delta.effectsRemoved ?? []).some((rem) => {
        const prevCharEffects = state.characters[rem.targetId]?.activeEffects ?? [];
        const prevCombatEffects =
          state.combat?.combatants.find(
            (cb) => cb.id === rem.targetId || cb.actorId === rem.targetId,
          )?.activeEffects ?? [];
        return [...prevCharEffects, ...prevCombatEffects].some(
          (ef) =>
            ef.id === rem.effectId &&
            ef.sourceActorId === ch.id &&
            ef.concentrationSpell === spellName,
        );
      });
      if (!hadRemovedEffectForThisSpell) continue;

      const stillActive =
        Object.values(nextCharacters).some((other) =>
          (other.activeEffects ?? []).some(
            (ef) => ef.sourceActorId === ch.id && ef.concentrationSpell === spellName,
          ),
        ) ||
        Boolean(
          nextCombat?.active &&
            nextCombat.combatants.some((cb) =>
              (cb.activeEffects ?? []).some(
                (ef) => ef.sourceActorId === ch.id && ef.concentrationSpell === spellName,
              ),
            ),
        );
      if (!stillActive) {
        nextCharacters[ch.id] = {
          ...ch,
          concentratingOn: null,
        };
      }
    }
  }

  let nextNpcs: Record<string, NpcProfileState> | undefined = state.npcs
    ? Object.fromEntries(
        Object.entries(state.npcs).map(([id, npc]) => [
          id,
          {
            ...npc,
            sceneIds: [...npc.sceneIds],
            memories: [...npc.memories],
          },
        ]),
      )
    : undefined;

  if (delta.npcChanges && delta.npcChanges.length > 0) {
    if (!nextNpcs) {
      nextNpcs = {};
    }
    for (const npc of delta.npcChanges) {
      nextNpcs[npc.id] = {
        ...npc,
        sceneIds: [...npc.sceneIds],
        memories: [...npc.memories],
      };
    }
  }

  if (delta.npcRemovedIds && delta.npcRemovedIds.length > 0 && nextNpcs) {
    for (const id of delta.npcRemovedIds) {
      delete nextNpcs[id];
    }
  }

  if (nextNpcs) {
    const unlockedIds = new Set(delta.cluesUnlocked ?? []);
    const unlockedScenes =
      unlockedIds.size > 0
        ? Object.values(state.scenes)
            .filter((s) => s.clues.some((c) => unlockedIds.has(c.id)))
            .map((s) => s.id)
        : [];
    for (const [id, npc] of Object.entries(nextNpcs)) {
      const inCurrentOrUnlockedScene =
        npc.sceneIds.includes(nextSceneId) ||
        unlockedScenes.some((sid) => npc.sceneIds.includes(sid));
      if (inCurrentOrUnlockedScene && !npc.encountered) {
        nextNpcs[id] = {
          ...npc,
          encountered: true,
        };
      }
    }
  }

  const nextState: GameState = {
    ...state,
    sceneId: nextSceneId,
    lastSeq: seq,
    characters: nextCharacters,
    flags: nextFlags,
    unlockedClues: nextUnlockedClues,
    ...(nextNpcs ? { npcs: nextNpcs } : {}),
  };

  if (nextCombat !== undefined) {
    nextState.combat = nextCombat;
  }
  nextState.turnPhase = nextState.combat?.active ? 'combat_turn' : 'exploration';

  return nextState;
}

/**
 * Deterministic event-sourced replay: rebuilds `GameState` from active events.
 */
export function reduceEvents(
  initialState: GameState,
  events: readonly GameEvent[],
): GameState {
  const active = events
    .filter((e) => e.revertedByEventId === null && e.type !== 'ROLLBACK')
    .slice()
    .sort((a, b) => a.seq - b.seq);

  let current = initialState;
  for (const event of active) {
    current = applyDelta(current, event.stateDelta, event.seq);
  }
  return current;
}

export type RollbackResult =
  | {
      ok: true;
      rollbackEvent: GameEvent;
      events: GameEvent[];
      state: GameState;
    }
  | {
      ok: false;
      code: 'INVALID_TARGET_SEQ';
      messageEs: string;
    };

export interface RollbackContext {
  createId: () => string;
  now: () => string;
  actor?: string;
}

/**
 * Reverts campaign state back to `targetSeq` by marking subsequent events with
 * `revertedByEventId`, appending an auditable `ROLLBACK` event, and replaying.
 */
export function rollbackToSeq(
  initialState: GameState,
  events: readonly GameEvent[],
  targetSeq: number,
  ctx: RollbackContext,
): RollbackResult {
  const activeNonRollback = events.filter(
    (e) => e.revertedByEventId === null && e.type !== 'ROLLBACK',
  );
  const maxActiveSeq = activeNonRollback.reduce(
    (max, e) => (e.seq > max ? e.seq : max),
    0,
  );

  if (
    !Number.isInteger(targetSeq) ||
    targetSeq < 0 ||
    targetSeq > maxActiveSeq
  ) {
    return {
      ok: false,
      code: 'INVALID_TARGET_SEQ',
      messageEs: `Secuencia de rollback inválida (${targetSeq}). Rango permitido: 0..${maxActiveSeq}.`,
    };
  }

  const maxAllSeq = events.reduce((max, e) => (e.seq > max ? e.seq : max), 0);
  const rollbackId = ctx.createId();
  const revertedEventIds: string[] = [];

  const updatedEvents: GameEvent[] = events.map((event) => {
    if (
      event.revertedByEventId === null &&
      event.type !== 'ROLLBACK' &&
      event.seq > targetSeq
    ) {
      revertedEventIds.push(event.id);
      return {
        ...event,
        revertedByEventId: rollbackId,
      };
    }
    return event;
  });

  const rollbackEvent: GameEvent = {
    id: rollbackId,
    campaignId: initialState.campaignId,
    sessionId: initialState.sessionId,
    seq: maxAllSeq + 1,
    type: 'ROLLBACK',
    source: 'engine',
    visibility: 'public',
    actor: ctx.actor ?? 'system',
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      targetSeq,
      revertedEventIds,
    },
    stateDelta: {},
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextEvents = [...updatedEvents, rollbackEvent];
  const state = reduceEvents(initialState, nextEvents);

  return {
    ok: true,
    rollbackEvent,
    events: nextEvents,
    state,
  };
}

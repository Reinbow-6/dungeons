import { z } from 'zod';
import {
  consumeCombatActionEconomy,
  validateCombatActionEconomy,
} from './combat.js';
import {
  buildRollTags,
  collectConcentrationPurge,
  getEffectiveSpeed,
  isHealingBlockedByEffects,
} from './effects.js';
import {
  applyDelta,
  cloneCombatState,
  type GameEvent,
  type GameStateDelta,
} from './events.js';
import {
  evaluateConcentrationCheck,
  getAbilityModifier,
  getConditionPenalty,
  getConditionsEffects,
  getProficiencyBonus,
  getSavingThrowModifier,
  resolveDamageRelation,
  type DamageRelation,
} from './modifiers.js';
import type { ResolverContext } from './resolvers.js';
import { isCharacterDead } from './rest-and-death.js';
import { rollD20, rollDice } from './rng.js';
import {
  CombatActionCostSchema,
  VisibilitySchema,
  type ActionEconomyErrorCode,
  type ActiveEffect,
  type Character,
  type CombatActionCost,
  type Combatant,
  type Condition5e,
  type GameState,
} from './types.js';

export const UseFeatureIdSchema = z.enum([
  'second_wind',
  'bardic_inspiration',
  'arcane_recovery',
  'breath_weapon',
  'rage',
  'lay_on_hands',
  'innate_sorcery',
  // Tanda 10 (Niveles 2–5 + Subclases SRD 5.2.1)
  'action_surge',
  'tactical_mind',
  'steady_aim',
  'uncanny_dodge',
  'reckless_attack',
  'channel_divinity',
  'monks_focus',
  'uncanny_metabolism',
  'deflect_attacks',
  'wild_shape',
  'font_of_magic',
  'magical_cunning',
  'lucky',
  'cutting_words',
  'lands_aid',
]);
export type UseFeatureId = z.infer<typeof UseFeatureIdSchema>;

export const WildShapeFormIdSchema = z.enum([
  'wolf',
  'brown_bear',
  'cat',
  'hawk',
]);
export type WildShapeFormId = z.infer<typeof WildShapeFormIdSchema>;

export const WILD_SHAPE_FORMS: Record<
  WildShapeFormId,
  { id: WildShapeFormId; nameEs: string; tempHp: number; speed: number; attackEs: string }
> = {
  wolf: {
    id: 'wolf',
    nameEs: 'Lobo',
    tempHp: 11,
    speed: 40,
    attackEs: 'Mordisco (+4, 2d4+2 perforante)',
  },
  brown_bear: {
    id: 'brown_bear',
    nameEs: 'Oso Pardo',
    tempHp: 34,
    speed: 40,
    attackEs: 'Garras (+6, 2d6+4 cortante, Multiataque)',
  },
  cat: {
    id: 'cat',
    nameEs: 'Gato',
    tempHp: 2,
    speed: 40,
    attackEs: 'Garras (+0, 1 cortante)',
  },
  hawk: {
    id: 'hawk',
    nameEs: 'Halcón',
    tempHp: 1,
    speed: 60,
    attackEs: 'Garras (+5, 1 cortante)',
  },
};

export const FEATURE_DISPLAY_NAMES_ES: Record<UseFeatureId, string> = {
  second_wind: 'Tomar aliento',
  bardic_inspiration: 'Inspiración bárdica',
  arcane_recovery: 'Recuperación arcana',
  breath_weapon: 'Arma de aliento',
  rage: 'Furia',
  lay_on_hands: 'Imposición de manos',
  innate_sorcery: 'Hechicería innata',
  action_surge: 'Oleada de acción',
  tactical_mind: 'Mente táctica',
  steady_aim: 'Puntería firme',
  uncanny_dodge: 'Esquiva asombrosa',
  reckless_attack: 'Ataque temerario',
  channel_divinity: 'Canalizar divinidad',
  monks_focus: 'Concentración monástica',
  uncanny_metabolism: 'Metabolismo asombroso',
  deflect_attacks: 'Desviar ataques',
  wild_shape: 'Forma salvaje',
  font_of_magic: 'Fuente de magia',
  magical_cunning: 'Astucia mágica',
  lucky: 'Afortunado',
  cutting_words: 'Palabras cortantes',
  lands_aid: 'Ayuda de la tierra',
};

const SHARED_POOL_FEATURES: Partial<Record<UseFeatureId, string>> = {
  tactical_mind: 'second_wind',
  cutting_words: 'bardic_inspiration',
  lands_aid: 'wild_shape',
};

const NO_POOL_FEATURES: ReadonlySet<UseFeatureId> = new Set([
  'steady_aim',
  'uncanny_dodge',
  'reckless_attack',
  'deflect_attacks',
]);

export const ResolveUseFeatureInputSchema = z
  .object({
    sceneId: z.string().min(1),
    actorId: z.string().min(1),
    featureId: UseFeatureIdSchema,
    targetId: z.string().min(1).optional(),
    mode: z.string().min(1).optional(),
    beastForm: WildShapeFormIdSchema.optional(),
    slotLevel: z.number().int().min(1).max(5).optional(),
    slotLevels: z.array(z.number().int().min(1).max(5)).optional(),
    amount: z.number().int().min(1).optional(),
    damageType: z.string().min(1).optional(),
    declaredRoll: z.number().int().min(1).max(40).optional(),
    actionCost: CombatActionCostSchema.optional(),
    reason: z.string().trim().max(500).optional(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type ResolveUseFeatureInput = z.infer<
  typeof ResolveUseFeatureInputSchema
>;

export type UseFeatureErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_SCENE'
  | 'UNKNOWN_ACTOR'
  | 'ALREADY_DEAD'
  | 'INCAPACITATED'
  | 'FEATURE_NOT_AVAILABLE'
  | 'NO_FEATURE_USES'
  | 'IN_COMBAT'
  | 'TARGET_REQUIRED'
  | 'UNKNOWN_TARGET'
  | 'INVALID_TARGET'
  | 'NO_SPENT_SLOTS'
  | 'WRONG_MODE'
  | ActionEconomyErrorCode;

export type ResolveUseFeatureResult =
  | {
      ok: true;
      featureId: UseFeatureId;
      featureNameEs: string;
      actorId: string;
      actorName: string;
      targetId?: string;
      targetName?: string;
      usesBefore: number;
      usesAfter: number;
      usesMax: number;
      hpHealed?: number;
      hpBefore?: number;
      hpAfter?: number;
      rolls?: number[];
      recoveredSlots?: Record<string, number>;
      appliedEffectLabelEs?: string;
      damageReduced?: number;
      tempHpGained?: number;
      beastForm?: WildShapeFormId;
      breathSave?: {
        dc: number;
        total: number;
        saved: boolean;
        damageApplied: number;
        damageType: string;
        damageRelation: DamageRelation;
      };
      summaryEs: string;
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code: UseFeatureErrorCode;
      messageEs: string;
    };

function getDefaultFeatureActionCost(featureId: UseFeatureId): CombatActionCost {
  if (
    featureId === 'breath_weapon' ||
    featureId === 'channel_divinity' ||
    featureId === 'lands_aid'
  ) {
    return 'action';
  }
  if (
    featureId === 'arcane_recovery' ||
    featureId === 'action_surge' ||
    featureId === 'tactical_mind' ||
    featureId === 'reckless_attack' ||
    featureId === 'monks_focus' ||
    featureId === 'uncanny_metabolism' ||
    featureId === 'font_of_magic' ||
    featureId === 'magical_cunning' ||
    featureId === 'lucky'
  ) {
    return 'free';
  }
  if (
    featureId === 'uncanny_dodge' ||
    featureId === 'deflect_attacks' ||
    featureId === 'cutting_words'
  ) {
    return 'reaction';
  }
  return 'bonus_action';
}

function getBardicInspirationDie(level: number): string {
  if (level >= 15) return '1d12';
  if (level >= 10) return '1d10';
  if (level >= 5) return '1d8';
  return '1d6';
}

/**
 * Resolves class or racial active features deterministically with reversible `GameStateDelta`.
 */
export function resolveUseFeature(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveUseFeatureResult {
  const parsed = ResolveUseFeatureInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en use_feature: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
    };
  }

  const input = parsed.data;
  if (input.sceneId !== state.sceneId || !state.scenes[input.sceneId]) {
    return {
      ok: false,
      code: 'INVALID_SCENE',
      messageEs: `La escena "${input.sceneId}" no coincide con la escena activa ("${state.sceneId}").`,
    };
  }

  const actor = state.characters[input.actorId];
  if (!actor) {
    return {
      ok: false,
      code: 'UNKNOWN_ACTOR',
      messageEs: `No existe el personaje "${input.actorId}".`,
    };
  }

  if (isCharacterDead(actor)) {
    return {
      ok: false,
      code: 'ALREADY_DEAD',
      messageEs: `${actor.name} está muerto y no puede usar rasgos.`,
    };
  }

  if (getConditionPenalty(actor, state.ruleset).isIncapacitated || actor.hp.current <= 0) {
    return {
      ok: false,
      code: 'INCAPACITATED',
      messageEs: `${actor.name} está incapacitado o en 0 PG y no puede activar este rasgo.`,
    };
  }

  const featureNameEs = FEATURE_DISPLAY_NAMES_ES[input.featureId];
  const isNoPoolFeature = NO_POOL_FEATURES.has(input.featureId);
  const poolKey = SHARED_POOL_FEATURES[input.featureId] ?? input.featureId;
  const pool = isNoPoolFeature ? undefined : actor.featureUses?.[poolKey];
  const hasFeatureEntry = (actor.features ?? []).some(
    (f) => f.id === input.featureId,
  );
  if (isNoPoolFeature) {
    if (!hasFeatureEntry) {
      return {
        ok: false,
        code: 'FEATURE_NOT_AVAILABLE',
        messageEs: `${actor.name} no posee el rasgo «${featureNameEs}».`,
      };
    }
  } else if (!pool) {
    return {
      ok: false,
      code: 'FEATURE_NOT_AVAILABLE',
      messageEs: `${actor.name} no posee el rasgo «${featureNameEs}».`,
    };
  } else if (pool.current < 1) {
    return {
      ok: false,
      code: 'NO_FEATURE_USES',
      messageEs: `${actor.name} no tiene usos restantes de «${featureNameEs}» (0/${pool.max}).`,
    };
  }
  if (SHARED_POOL_FEATURES[input.featureId] && !hasFeatureEntry) {
    return {
      ok: false,
      code: 'FEATURE_NOT_AVAILABLE',
      messageEs: `${actor.name} no posee el rasgo «${featureNameEs}».`,
    };
  }

  const activeCombat = state.combat?.active ? state.combat : null;
  const actionCost =
    input.actionCost ?? getDefaultFeatureActionCost(input.featureId);
  const actorCombatantIdx = activeCombat
    ? activeCombat.combatants.findIndex(
        (c) => c.actorId === actor.id || c.id === actor.id,
      )
    : -1;
  if (activeCombat && actorCombatantIdx >= 0 && actionCost !== 'free') {
    const econCheck = validateCombatActionEconomy(
      activeCombat.combatants[actorCombatantIdx]!,
      actionCost,
    );
    if (!econCheck.ok) {
      return {
        ok: false,
        code: econCheck.code,
        messageEs: econCheck.messageEs,
      };
    }
  }

  const stateDelta: GameStateDelta = {};
  const nextCombat = activeCombat ? cloneCombatState(activeCombat) : undefined;
  let usesCost = 1;
  let targetId: string | undefined;
  let targetName: string | undefined;
  let hpHealed: number | undefined;
  let hpBefore: number | undefined;
  let hpAfter: number | undefined;
  let rolls: number[] | undefined;
  let recoveredSlots: Record<string, number> | undefined;
  let appliedEffectLabelEs: string | undefined;
  let damageReduced: number | undefined;
  let tempHpGained: number | undefined;
  let beastForm: WildShapeFormId | undefined;
  let combatDirty = false;
  const extraFeatureUseChanges: NonNullable<GameStateDelta['featureUseChanges']> = [];
  let breathSave:
    | {
        dc: number;
        total: number;
        saved: boolean;
        damageApplied: number;
        damageType: string;
        damageRelation: DamageRelation;
      }
    | undefined;
  let summaryEs = '';

  const applyPcHealing = (targetChar: Character, amount: number) => {
    hpBefore = targetChar.hp.current;
    if (isHealingBlockedByEffects(targetChar.activeEffects)) {
      hpAfter = hpBefore;
      hpHealed = 0;
      return;
    }
    hpAfter = Math.min(targetChar.hp.max, hpBefore + Math.max(1, amount));
    hpHealed = Math.max(0, hpAfter - hpBefore);
    stateDelta.hpChanges = [
      { actorId: targetChar.id, before: hpBefore, after: hpAfter },
    ];
    if (hpBefore === 0 && hpAfter > 0) {
      if (targetChar.conditions.includes('unconscious')) {
        stateDelta.conditionsRemoved = [
          { actorId: targetChar.id, condition: 'unconscious' },
        ];
      }
      if (targetChar.deathSaves) {
        stateDelta.deathSaveChanges = [
          {
            actorId: targetChar.id,
            before: targetChar.deathSaves,
            after: { successes: 0, failures: 0, stable: false },
          },
        ];
      }
    }
    if (nextCombat) {
      const targetComb = nextCombat.combatants.find(
        (c) => c.actorId === targetChar.id || c.id === targetChar.id,
      );
      if (targetComb) {
        targetComb.hp.current = Math.min(targetComb.hp.max, hpAfter);
        if (hpAfter > 0) {
          targetComb.defeated = false;
          if (hpBefore === 0 && targetComb.conditions) {
            targetComb.conditions = targetComb.conditions.filter(
              (c) => c !== 'unconscious',
            );
          }
        }
      }
    }
  };

  switch (input.featureId) {
    case 'second_wind': {
      if (actor.rollAuthority === 'player-declared' && input.declaredRoll === undefined) {
        return {
          ok: false,
          code: 'WRONG_MODE',
          messageEs: `${actor.name} juega en modo Manual: declarale la tirada de Tomar aliento (1d10) con declaredRoll.`,
        };
      }
      if (
        input.declaredRoll !== undefined &&
        (input.declaredRoll < 1 || input.declaredRoll > 10)
      ) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          messageEs: 'La tirada de Tomar aliento debe ser 1d10 (entre 1 y 10).',
        };
      }
      const d10 =
        input.declaredRoll !== undefined
          ? input.declaredRoll
          : rollDice('1d10', ctx.rng).rolls[0]!;
      rolls = [d10];
      const healed = d10 + actor.level;
      targetId = actor.id;
      targetName = actor.name;
      applyPcHealing(actor, healed);
      let shiftNote = '';
      if (
        nextCombat &&
        actorCombatantIdx >= 0 &&
        (actor.features ?? []).some((f) => f.id === 'tactical_shift')
      ) {
        const halfSpeed = Math.floor(getEffectiveSpeed(actor).effectiveSpeed / 2);
        const actorComb = nextCombat.combatants[actorCombatantIdx]!;
        actorComb.movementRemaining = (actorComb.movementRemaining ?? 0) + halfSpeed;
        combatDirty = true;
        stateDelta.effectsAdded = [
          ...(stateDelta.effectsAdded ?? []),
          {
            targetId: actor.id,
            effect: {
              id: ctx.createId(),
              slug: 'action:disengage',
              labelEs: 'Desplazamiento táctico (sin OA)',
              sourceActorId: actor.id,
              durationRounds: 1,
              remainingRounds: 1,
              expiryTiming: 'end_of_owner_turn',
              preventsOpportunityAttacks: true,
              modifiers: [],
            },
          },
        ];
        shiftNote = ` · Desplazamiento táctico: +${Math.round(halfSpeed * 0.3 * 10) / 10} m sin provocar ataques de oportunidad.`;
      }
      summaryEs = `${actor.name} usa Tomar aliento (${d10} + ${actor.level} = +${healed} PG, ${hpBefore}→${hpAfter}).${shiftNote}`;
      break;
    }

    case 'lay_on_hands': {
      const resolvedTargetId = input.targetId ?? actor.id;
      const targetChar = state.characters[resolvedTargetId];
      if (!targetChar) {
        return {
          ok: false,
          code: 'UNKNOWN_TARGET',
          messageEs: `No existe el personaje objetivo "${resolvedTargetId}".`,
        };
      }
      if (isCharacterDead(targetChar)) {
        return {
          ok: false,
          code: 'ALREADY_DEAD',
          messageEs: `${targetChar.name} está muerto y no puede recibir Imposición de manos.`,
        };
      }
      const missing = Math.max(1, targetChar.hp.max - targetChar.hp.current);
      const amount = input.amount ?? Math.min(pool!.current, missing);
      if (amount > pool!.current) {
        return {
          ok: false,
          code: 'NO_FEATURE_USES',
          messageEs: `Reserva insuficiente de Imposición de manos (${pool!.current}/${pool!.max} PG disponibles).`,
        };
      }
      usesCost = amount;
      targetId = targetChar.id;
      targetName = targetChar.name;
      applyPcHealing(targetChar, amount);
      summaryEs = `${actor.name} aplica Imposición de manos sobre ${targetChar.name} (+${hpHealed} PG, ${hpBefore}→${hpAfter}).`;
      break;
    }

    case 'bardic_inspiration': {
      if (!input.targetId) {
        return {
          ok: false,
          code: 'TARGET_REQUIRED',
          messageEs: 'Inspiración bárdica requiere indicar un aliado objetivo (`targetId`).',
        };
      }
      if (input.targetId === actor.id) {
        return {
          ok: false,
          code: 'INVALID_TARGET',
          messageEs: 'No podés otorgarte Inspiración bárdica a vos mismo.',
        };
      }
      const targetChar = state.characters[input.targetId];
      const targetComb = activeCombat?.combatants.find(
        (c) =>
          (c.id === input.targetId || c.actorId === input.targetId) &&
          (c.kind === 'pc' || c.kind === 'ally') &&
          !c.defeated,
      );
      if (!targetChar && !targetComb) {
        return {
          ok: false,
          code: 'UNKNOWN_TARGET',
          messageEs: `El aliado "${input.targetId}" no está disponible en la escena.`,
        };
      }
      if (targetChar && isCharacterDead(targetChar)) {
        return {
          ok: false,
          code: 'ALREADY_DEAD',
          messageEs: `${targetChar.name} está muerto y no puede recibir Inspiración bárdica.`,
        };
      }

      const die = getBardicInspirationDie(actor.level);
      const effectTargetId = targetChar?.id ?? targetComb!.id;
      targetId = effectTargetId;
      targetName = targetChar?.name ?? targetComb!.name;
      appliedEffectLabelEs = `Inspiración bárdica (+${die})`;
      const effect: ActiveEffect = {
        id: ctx.createId(),
        slug: 'feature:bardic_inspiration',
        labelEs: appliedEffectLabelEs,
        sourceActorId: actor.id,
        durationRounds: 600,
        remainingRounds: 600,
        expiresOnRest: 'short',
        consumeOnUse: true,
        modifiers: [
          {
            slug: 'feature:bardic_inspiration:d20',
            labelEs: 'Inspiración bárdica',
            target: 'd20',
            dice: `+${die}`,
            type: 'circumstance',
          },
        ],
      };
      stateDelta.effectsAdded = [{ targetId: effectTargetId, effect }];
      summaryEs = `${actor.name} otorga Inspiración bárdica (+${die}) a ${targetName}.`;
      break;
    }

    case 'arcane_recovery': {
      if (activeCombat) {
        return {
          ok: false,
          code: 'IN_COMBAT',
          messageEs: 'Recuperación arcana solo puede usarse durante un descanso corto fuera de combate.',
        };
      }
      const budget = Math.ceil(actor.level / 2);
      const spentAvailable: Record<number, number> = {};
      for (const [lvlStr, slotPool] of Object.entries(actor.spellSlots)) {
        const lvl = Number(lvlStr);
        if (Number.isInteger(lvl) && lvl >= 1 && lvl <= 5 && slotPool.current < slotPool.max) {
          spentAvailable[lvl] = slotPool.max - slotPool.current;
        }
      }
      if (Object.keys(spentAvailable).length === 0) {
        return {
          ok: false,
          code: 'NO_SPENT_SLOTS',
          messageEs: `${actor.name} no tiene espacios de conjuro gastados (Nv. 1–5) para recuperar.`,
        };
      }

      const countsToRestore: Record<number, number> = {};
      if (input.slotLevels && input.slotLevels.length > 0) {
        let totalLevels = 0;
        for (const lvl of input.slotLevels) {
          totalLevels += lvl;
          const avail = (spentAvailable[lvl] ?? 0) - (countsToRestore[lvl] ?? 0);
          if (avail < 1) {
            return {
              ok: false,
              code: 'NO_SPENT_SLOTS',
              messageEs: `${actor.name} no tiene espacios gastados suficientes de nivel ${lvl}.`,
            };
          }
          countsToRestore[lvl] = (countsToRestore[lvl] ?? 0) + 1;
        }
        if (totalLevels > budget) {
          return {
            ok: false,
            code: 'INVALID_INPUT',
            messageEs: `Recuperación arcana solo permite recuperar hasta ${budget} niveles de espacio en total (solicitado: ${totalLevels}).`,
          };
        }
      } else {
        let remainingBudget = budget;
        const levelsDesc = Object.keys(spentAvailable)
          .map(Number)
          .sort((a, b) => b - a);
        for (const lvl of levelsDesc) {
          let avail = spentAvailable[lvl] ?? 0;
          while (avail > 0 && remainingBudget >= lvl) {
            countsToRestore[lvl] = (countsToRestore[lvl] ?? 0) + 1;
            avail -= 1;
            remainingBudget -= lvl;
          }
        }
        if (Object.keys(countsToRestore).length === 0) {
          return {
            ok: false,
            code: 'NO_SPENT_SLOTS',
            messageEs: `Ningún espacio gastado entra dentro del límite de Recuperación arcana (${budget}).`,
          };
        }
      }

      const slotChanges: NonNullable<GameStateDelta['spellSlotChanges']> = [];
      recoveredSlots = {};
      for (const [lvlNumStr, addCount] of Object.entries(countsToRestore)) {
        const slotPool = actor.spellSlots[lvlNumStr]!;
        slotChanges.push({
          actorId: actor.id,
          level: lvlNumStr,
          before: slotPool.current,
          after: Math.min(slotPool.max, slotPool.current + addCount),
        });
        recoveredSlots[lvlNumStr] = addCount;
      }
      stateDelta.spellSlotChanges = slotChanges;
      const recSummary = Object.entries(recoveredSlots)
        .map(([lvl, qty]) => `${qty}×Nv.${lvl}`)
        .join(', ');
      summaryEs = `${actor.name} usa Recuperación arcana y restaura ${recSummary}.`;
      break;
    }

    case 'rage': {
      appliedEffectLabelEs = 'Furia';
      targetId = actor.id;
      targetName = actor.name;
      const effect: ActiveEffect = {
        id: ctx.createId(),
        slug: 'feature:rage',
        labelEs: 'Furia',
        sourceActorId: actor.id,
        durationRounds: 10,
        remainingRounds: 10,
        expiryTiming: 'end_of_source_turn',
        expiresOnCombatEnd: true,
        expiresOnRest: 'short',
        modifiers: [
          {
            slug: 'feature:rage:str_adv',
            labelEs: 'Furia (ventaja en FUE)',
            target: 'd20',
            predicate: ['ability:str'],
            grantsAdvantage: true,
            type: 'circumstance',
          },
        ],
      };
      stateDelta.effectsAdded = [{ targetId: actor.id, effect }];
      summaryEs = `${actor.name} entra en Furia (resistencia física y +daño cuerpo a cuerpo).`;
      break;
    }

    case 'innate_sorcery': {
      appliedEffectLabelEs = 'Hechicería innata';
      targetId = actor.id;
      targetName = actor.name;
      const effect: ActiveEffect = {
        id: ctx.createId(),
        slug: 'feature:innate_sorcery',
        labelEs: 'Hechicería innata',
        sourceActorId: actor.id,
        durationRounds: 10,
        remainingRounds: 10,
        expiryTiming: 'end_of_source_turn',
        expiresOnCombatEnd: true,
        expiresOnRest: 'short',
        modifiers: [
          {
            slug: 'feature:innate_sorcery:adv',
            labelEs: 'Hechicería innata',
            target: 'attack',
            predicate: ['spell_attack'],
            type: 'circumstance',
            grantsAdvantage: true,
          },
        ],
      };
      stateDelta.effectsAdded = [{ targetId: actor.id, effect }];
      summaryEs = `${actor.name} desata Hechicería innata (+1 CD de salvación y ventaja en ataques con conjuro).`;
      break;
    }

    case 'breath_weapon': {
      if (!input.targetId) {
        return {
          ok: false,
          code: 'TARGET_REQUIRED',
          messageEs: 'Arma de aliento requiere indicar un objetivo (`targetId`).',
        };
      }
      const targetChar = state.characters[input.targetId];
      const targetCombatantIdx = activeCombat
        ? activeCombat.combatants.findIndex(
            (c) => c.id === input.targetId || c.actorId === input.targetId,
          )
        : -1;
      const targetComb: Combatant | undefined =
        targetCombatantIdx >= 0
          ? activeCombat!.combatants[targetCombatantIdx]
          : undefined;
      if (!targetChar && !targetComb) {
        return {
          ok: false,
          code: 'UNKNOWN_TARGET',
          messageEs: `El objetivo "${input.targetId}" no existe en la escena ni en el combate activo.`,
        };
      }
      if (actor.rollAuthority === 'player-declared' && input.declaredRoll === undefined) {
        return {
          ok: false,
          code: 'WRONG_MODE',
          messageEs: `${actor.name} juega en modo Manual: declarale la tirada de daño de Arma de aliento con declaredRoll.`,
        };
      }

      targetId = targetChar?.id ?? targetComb!.id;
      targetName = targetChar?.name ?? targetComb!.name;
      const dc =
        8 +
        getAbilityModifier(actor.abilities.con) +
        getProficiencyBonus(actor.level);
      const breathDieCount =
        actor.level >= 17 ? 4 : actor.level >= 11 ? 3 : actor.level >= 5 ? 2 : 1;
      const diceExpr = `${breathDieCount}d10`;
      if (
        input.declaredRoll !== undefined &&
        (input.declaredRoll < breathDieCount || input.declaredRoll > breathDieCount * 10)
      ) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          messageEs: `La tirada de Arma de aliento debe estar entre ${breathDieCount} y ${breathDieCount * 10} (${diceExpr}).`,
        };
      }
      const damageType = input.damageType?.trim().toLowerCase() || 'fire';

      let saveTotal: number;
      if (targetChar) {
        const saveTags = buildRollTags({
          kind: 'save',
          ability: 'dex',
          conditions: targetChar.conditions,
          inCombat: Boolean(activeCombat),
          sceneId: input.sceneId,
        });
        const modInfo = getSavingThrowModifier(
          targetChar,
          'dex',
          state.ruleset,
          { rng: ctx.rng, tags: saveTags },
        );
        const conds = getConditionPenalty(targetChar, state.ruleset);
        if (conds.autoFailStrDexSaves) {
          saveTotal = 0;
        } else {
          const mode = modInfo.imposesDisadvantage
            ? 'disadvantage'
            : conds.disadvantageOnDexSaves
              ? 'disadvantage'
              : 'normal';
          saveTotal = rollD20(ctx.rng, mode).chosen + modInfo.totalMod;
        }
      } else {
        const conds = getConditionsEffects(targetComb?.conditions ?? [], 0);
        if (conds.autoFailStrDexSaves) {
          saveTotal = 0;
        } else {
          const dexMod =
            targetComb?.savingThrows?.dex ??
            (targetComb?.abilities
              ? getAbilityModifier(targetComb.abilities.dex)
              : 0);
          saveTotal =
            rollD20(ctx.rng, conds.disadvantageOnDexSaves ? 'disadvantage' : 'normal')
              .chosen + dexMod;
        }
      }

      const saved = saveTotal >= dc;
      let breathRawTotal: number;
      if (input.declaredRoll !== undefined) {
        rolls = [input.declaredRoll];
        breathRawTotal = input.declaredRoll;
      } else {
        const dmgRoll = rollDice(diceExpr, ctx.rng);
        rolls = dmgRoll.rolls;
        breathRawTotal = dmgRoll.total;
      }
      const afterSave = saved
        ? Math.floor(breathRawTotal / 2)
        : breathRawTotal;
      const dmgRel = resolveDamageRelation(afterSave, damageType, {
        immunities: targetComb?.immunities,
        vulnerabilities: targetComb?.vulnerabilities,
        resistances: [
          ...(targetComb?.resistances ?? []),
          ...(targetChar?.resistances ?? []),
        ],
      });

      const damageApplied = dmgRel.damageApplied;
      breathSave = {
        dc,
        total: saveTotal,
        saved,
        damageApplied,
        damageType,
        damageRelation: dmgRel.relation,
      };

      if (targetChar) {
        const tHpBefore = targetChar.hp.current;
        const absorbed = Math.min(targetChar.hp.temp, damageApplied);
        const remDmg = damageApplied - absorbed;
        const tHpAfter = Math.max(0, tHpBefore - remDmg);
        hpBefore = tHpBefore;
        hpAfter = tHpAfter;
        if (tHpAfter !== tHpBefore) {
          stateDelta.hpChanges = [
            { actorId: targetChar.id, before: tHpBefore, after: tHpAfter },
          ];
        }
        if (absorbed > 0) {
          stateDelta.tempHpChanges = [
            {
              actorId: targetChar.id,
              before: targetChar.hp.temp,
              after: targetChar.hp.temp - absorbed,
            },
          ];
        }
        const addUnconscious =
          state.ruleset === '5e-full' &&
          tHpBefore > 0 &&
          tHpAfter <= 0 &&
          !targetChar.conditions.includes('unconscious');
        if (addUnconscious) {
          stateDelta.conditionsAdded = [
            { actorId: targetChar.id, condition: 'unconscious' },
          ];
          stateDelta.deathSaveChanges = [
            {
              actorId: targetChar.id,
              before: targetChar.deathSaves ?? {
                successes: 0,
                failures: 0,
                stable: false,
              },
              after: { successes: 0, failures: 0, stable: false },
            },
          ];
        }
        const concCheck = evaluateConcentrationCheck({
          character: targetChar,
          damageApplied,
          hpAfter: tHpAfter,
          ruleset: state.ruleset,
          rng: ctx.rng,
        });
        if (
          targetChar.concentratingOn &&
          ((concCheck && !concCheck.maintained) || addUnconscious)
        ) {
          const purge = collectConcentrationPurge(
            state,
            targetChar.id,
            targetChar.concentratingOn,
          );
          if (purge.effectsRemoved.length > 0) {
            stateDelta.effectsRemoved = purge.effectsRemoved;
          }
          if (purge.conditionsRemoved.length > 0) {
            stateDelta.conditionsRemoved = purge.conditionsRemoved;
          }
          stateDelta.concentrationChanges = [
            {
              actorId: targetChar.id,
              before: targetChar.concentratingOn,
              after: null,
            },
          ];
        }
        if (nextCombat && targetCombatantIdx >= 0) {
          const updComb = nextCombat.combatants[targetCombatantIdx]!;
          updComb.hp.current = tHpAfter;
          if (addUnconscious) {
            const cSet = new Set<Condition5e>(updComb.conditions ?? []);
            cSet.add('unconscious');
            updComb.conditions = Array.from(cSet);
          }
          updComb.defeated = state.ruleset === '5e-full' ? false : tHpAfter <= 0;
        }
      } else if (nextCombat && targetCombatantIdx >= 0) {
        const updComb = nextCombat.combatants[targetCombatantIdx]!;
        hpBefore = updComb.hp.current;
        hpAfter = Math.max(0, hpBefore - damageApplied);
        updComb.hp.current = hpAfter;
        updComb.defeated = hpAfter <= 0;
      }

      summaryEs = `${actor.name} exhala Arma de aliento (${diceExpr} ${damageType}, CD ${dc}) sobre ${targetName}: salvación ${saveTotal} (${saved ? 'superada, mitad' : 'fallida'}) → ${damageApplied} daño.`;
      break;
    }

    case 'action_surge': {
      if (!nextCombat || actorCombatantIdx < 0) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          messageEs: 'Oleada de acción solo puede usarse durante un combate activo.',
        };
      }
      const actorComb = nextCombat.combatants[actorCombatantIdx]!;
      actorComb.actionUsed = false;
      actorComb.attacksRemaining = actorComb.attacksPerAction ?? 1;
      combatDirty = true;
      appliedEffectLabelEs = 'Oleada de acción (Acción adicional lista)';
      summaryEs = `${actor.name} desata Oleada de acción: recupera su Acción (${actorComb.attacksRemaining} ataque(s) disponible(s)).`;
      break;
    }

    case 'tactical_mind': {
      const effect: ActiveEffect = {
        id: ctx.createId(),
        slug: 'feature:tactical_mind',
        labelEs: 'Mente táctica (+1d10)',
        sourceActorId: actor.id,
        durationRounds: null,
        remainingRounds: null,
        consumeOnUse: true,
        modifiers: [
          {
            slug: 'feature:tactical_mind',
            labelEs: 'Mente táctica',
            target: 'check',
            dice: '1d10',
            type: 'untyped',
          },
        ],
      };
      stateDelta.effectsAdded = [
        ...(stateDelta.effectsAdded ?? []),
        { targetId: actor.id, effect },
      ];
      appliedEffectLabelEs = effect.labelEs;
      summaryEs = `${actor.name} gasta un uso de Tomar aliento en Mente táctica (+1d10 en la próxima prueba).`;
      break;
    }

    case 'steady_aim': {
      if (!nextCombat || actorCombatantIdx < 0) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          messageEs: 'Puntería firme solo puede usarse en combate.',
        };
      }
      const actorComb = nextCombat.combatants[actorCombatantIdx]!;
      const effSpeed = getEffectiveSpeed(actor).effectiveSpeed;
      if ((actorComb.movementRemaining ?? 0) < effSpeed) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          messageEs: 'Puntería firme exige no haber gastado movimiento este turno.',
        };
      }
      actorComb.movementRemaining = 0;
      combatDirty = true;
      const effect: ActiveEffect = {
        id: ctx.createId(),
        slug: 'feature:steady_aim',
        labelEs: 'Puntería firme (ventaja)',
        sourceActorId: actor.id,
        durationRounds: 1,
        remainingRounds: 1,
        expiryTiming: 'end_of_owner_turn',
        consumeOnUse: true,
        modifiers: [
          {
            slug: 'feature:steady_aim',
            labelEs: 'Puntería firme',
            target: 'attack',
            value: 0,
            type: 'untyped',
            grantsAdvantage: true,
          },
        ],
      };
      stateDelta.effectsAdded = [
        ...(stateDelta.effectsAdded ?? []),
        { targetId: actor.id, effect },
      ];
      appliedEffectLabelEs = effect.labelEs;
      summaryEs = `${actor.name} fija el pulso con Puntería firme (velocidad 0 este turno, ventaja en el próximo ataque).`;
      break;
    }

    case 'uncanny_dodge': {
      const effect: ActiveEffect = {
        id: ctx.createId(),
        slug: 'feature:uncanny_dodge',
        labelEs: 'Esquiva asombrosa (mitad de daño)',
        sourceActorId: actor.id,
        durationRounds: 1,
        remainingRounds: 1,
        expiryTiming: 'start_of_owner_turn',
        consumeOnUse: true,
        modifiers: [],
      };
      stateDelta.effectsAdded = [
        ...(stateDelta.effectsAdded ?? []),
        { targetId: actor.id, effect },
      ];
      appliedEffectLabelEs = effect.labelEs;
      summaryEs = `${actor.name} prepara Esquiva asombrosa: el próximo impacto recibido infligirá mitad de daño.`;
      break;
    }

    case 'reckless_attack': {
      if (!nextCombat || actorCombatantIdx < 0) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          messageEs: 'Ataque temerario solo puede activarse durante el combate.',
        };
      }
      const effect: ActiveEffect = {
        id: ctx.createId(),
        slug: 'feature:reckless_attack',
        labelEs: 'Ataque temerario (ventaja FUE / vulnerable)',
        sourceActorId: actor.id,
        durationRounds: 1,
        remainingRounds: 1,
        expiryTiming: 'start_of_owner_turn',
        modifiers: [
          {
            slug: 'feature:reckless_attack:atk',
            labelEs: 'Ataque temerario',
            target: 'attack',
            value: 0,
            type: 'untyped',
            predicate: ['melee'],
            grantsAdvantage: true,
          },
          {
            slug: 'feature:reckless_attack:def',
            labelEs: 'Ataque temerario (expuesto)',
            target: 'ac',
            value: 0,
            type: 'status',
            grantsAdvantageAgainst: true,
          },
        ],
      };
      stateDelta.effectsAdded = [
        ...(stateDelta.effectsAdded ?? []),
        { targetId: actor.id, effect },
      ];
      appliedEffectLabelEs = effect.labelEs;
      summaryEs = `${actor.name} activa Ataque temerario: ventaja en ataques cuerpo a cuerpo con FUE y ventaja a los ataques en su contra.`;
      break;
    }

    case 'channel_divinity': {
      const mode = (input.mode ?? 'divine_spark_heal').toLowerCase();
      const wisMod = getAbilityModifier(actor.abilities.wis);
      const chaMod = getAbilityModifier(actor.abilities.cha);
      const pb = getProficiencyBonus(actor.level);

      if (mode === 'sacred_weapon') {
        if (!(actor.features ?? []).some((f) => f.id === 'sacred_weapon')) {
          return {
            ok: false,
            code: 'FEATURE_NOT_AVAILABLE',
            messageEs: `${actor.name} no posee Arma sagrada (Juramento de Devoción).`,
          };
        }
        const bonus = Math.max(1, chaMod);
        const effect: ActiveEffect = {
          id: ctx.createId(),
          slug: 'feature:sacred_weapon',
          labelEs: `Arma sagrada (+${bonus} atq.)`,
          sourceActorId: actor.id,
          durationRounds: 10,
          remainingRounds: 10,
          expiryTiming: 'end_of_owner_turn',
          modifiers: [
            {
              slug: 'feature:sacred_weapon',
              labelEs: 'Arma sagrada',
              target: 'attack',
              value: bonus,
              type: 'untyped',
            },
          ],
        };
        stateDelta.effectsAdded = [
          ...(stateDelta.effectsAdded ?? []),
          { targetId: actor.id, effect },
        ];
        appliedEffectLabelEs = effect.labelEs;
        summaryEs = `${actor.name} canaliza Arma sagrada (+${bonus} a las tiradas de ataque durante 10 rondas).`;
        break;
      }

      if (mode === 'preserve_life') {
        if (!(actor.features ?? []).some((f) => f.id === 'preserve_life')) {
          return {
            ok: false,
            code: 'FEATURE_NOT_AVAILABLE',
            messageEs: `${actor.name} no posee Preservar la vida (Dominio de la Vida).`,
          };
        }
        const resolvedTargetId = input.targetId ?? actor.id;
        const targetChar = state.characters[resolvedTargetId];
        if (!targetChar) {
          return {
            ok: false,
            code: 'UNKNOWN_TARGET',
            messageEs: `Objetivo "${resolvedTargetId}" no encontrado para Preservar la vida.`,
          };
        }
        const cap = Math.floor(targetChar.hp.max / 2);
        const healPool = 5 * actor.level;
        const healAmount = Math.max(0, Math.min(healPool, cap - targetChar.hp.current));
        targetId = targetChar.id;
        targetName = targetChar.name;
        if (healAmount > 0) {
          applyPcHealing(targetChar, healAmount);
        } else {
          hpBefore = targetChar.hp.current;
          hpAfter = targetChar.hp.current;
          hpHealed = 0;
        }
        summaryEs = `${actor.name} usa Preservar la vida sobre ${targetChar.name}: +${hpHealed ?? 0} PG (tope mitad de PG máx.: ${cap}).`;
        break;
      }

      if (mode === 'turn_undead') {
        if (!nextCombat) {
          return {
            ok: false,
            code: 'INVALID_INPUT',
            messageEs: 'Expulsar muertos vivientes requiere combate activo.',
          };
        }
        const dc = 8 + pb + wisMod;
        const hasSear = (actor.features ?? []).some((f) => f.id === 'sear_undead');
        const undeads = nextCombat.combatants.filter(
          (c) =>
            !c.defeated &&
            c.kind === 'enemy' &&
            c.creatureType &&
            /undead/i.test(c.creatureType),
        );
        const turned: string[] = [];
        const searDice = `${Math.max(1, wisMod)}d8`;
        const searDmg = hasSear ? rollDice(searDice, ctx.rng) : undefined;
        if (searDmg) rolls = searDmg.rolls;
        for (const u of undeads) {
          const saveMod =
            u.savingThrows?.wis ??
            (u.abilities ? getAbilityModifier(u.abilities.wis) : 0);
          const saveRoll = rollD20(ctx.rng, 'normal');
          if (saveRoll.chosen + saveMod < dc) {
            const conds = new Set(u.conditions ?? []);
            conds.add('frightened');
            u.conditions = Array.from(conds);
            if (searDmg) {
              u.hp.current = Math.max(0, u.hp.current - searDmg.total);
              if (u.hp.current <= 0) u.defeated = true;
            }
            turned.push(u.name);
            combatDirty = true;
          }
        }
        summaryEs =
          turned.length > 0
            ? `${actor.name} canaliza Expulsar muertos vivientes (CD ${dc}): ${turned.join(', ')} quedan Asustados${searDmg ? ` y reciben ${searDmg.total} daño radiante (Abrasar muertos vivientes)` : ''}.`
            : `${actor.name} canaliza Expulsar muertos vivientes (CD ${dc}), pero ningún muerto viviente falló la salvación.`;
        break;
      }

      if (mode === 'divine_spark_damage') {
        if (!input.targetId) {
          return {
            ok: false,
            code: 'TARGET_REQUIRED',
            messageEs: 'Chispa divina (daño) requiere un objetivo (`targetId`).',
          };
        }
        const tComb = nextCombat?.combatants.find(
          (c) => c.id === input.targetId || c.actorId === input.targetId,
        );
        if (!tComb) {
          return {
            ok: false,
            code: 'UNKNOWN_TARGET',
            messageEs: `Objetivo "${input.targetId}" no encontrado en el combate.`,
          };
        }
        const dc = 8 + pb + wisMod;
        const dmgRoll = rollDice('1d8', ctx.rng);
        rolls = dmgRoll.rolls;
        const raw = Math.max(1, dmgRoll.total + wisMod);
        const saveMod =
          tComb.savingThrows?.con ??
          (tComb.abilities ? getAbilityModifier(tComb.abilities.con) : 0);
        const saveRoll = rollD20(ctx.rng, 'normal');
        const total = saveRoll.chosen + saveMod;
        const saved = total >= dc;
        const dealt = saved ? Math.floor(raw / 2) : raw;
        tComb.hp.current = Math.max(0, tComb.hp.current - dealt);
        if (tComb.hp.current <= 0) tComb.defeated = true;
        combatDirty = true;
        targetId = tComb.id;
        targetName = tComb.name;
        summaryEs = `${actor.name} desata Chispa divina sobre ${tComb.name} (CD ${dc}, salv. CON ${total} ${saved ? 'superada' : 'fallida'}): ${dealt} daño radiante.`;
        break;
      }

      // Default: divine_spark_heal
      const resolvedTargetId = input.targetId ?? actor.id;
      const targetChar = state.characters[resolvedTargetId];
      if (!targetChar) {
        return {
          ok: false,
          code: 'UNKNOWN_TARGET',
          messageEs: `Objetivo "${resolvedTargetId}" no encontrado para Chispa divina.`,
        };
      }
      const healRoll = rollDice('1d8', ctx.rng);
      rolls = healRoll.rolls;
      const healed = Math.max(1, healRoll.total + wisMod);
      targetId = targetChar.id;
      targetName = targetChar.name;
      applyPcHealing(targetChar, healed);
      summaryEs = `${actor.name} canaliza Chispa divina sobre ${targetChar.name}: +${hpHealed ?? 0} PG (${hpBefore}→${hpAfter}).`;
      break;
    }

    case 'monks_focus': {
      const mode = (input.mode ?? 'flurry_of_blows').toLowerCase();
      if (mode === 'stunning_strike') {
        if (!(actor.features ?? []).some((f) => f.id === 'stunning_strike')) {
          return {
            ok: false,
            code: 'FEATURE_NOT_AVAILABLE',
            messageEs: `${actor.name} todavía no posee Golpe aturdidor (Monje Nv. 5).`,
          };
        }
        if (!input.targetId || !nextCombat) {
          return {
            ok: false,
            code: 'TARGET_REQUIRED',
            messageEs: 'Golpe aturdidor requiere combate activo y un objetivo (`targetId`).',
          };
        }
        const tComb = nextCombat.combatants.find(
          (c) => c.id === input.targetId || c.actorId === input.targetId,
        );
        if (!tComb) {
          return {
            ok: false,
            code: 'UNKNOWN_TARGET',
            messageEs: `Objetivo "${input.targetId}" no encontrado.`,
          };
        }
        const dc = 8 + getProficiencyBonus(actor.level) + getAbilityModifier(actor.abilities.wis);
        const saveMod =
          tComb.savingThrows?.con ??
          (tComb.abilities ? getAbilityModifier(tComb.abilities.con) : 0);
        const saveRoll = rollD20(ctx.rng, 'normal');
        const total = saveRoll.chosen + saveMod;
        const saved = total >= dc;
        targetId = tComb.id;
        targetName = tComb.name;
        if (!saved) {
          const conds = new Set(tComb.conditions ?? []);
          conds.add('stunned');
          tComb.conditions = Array.from(conds);
          combatDirty = true;
          stateDelta.effectsAdded = [
            ...(stateDelta.effectsAdded ?? []),
            {
              targetId: tComb.id,
              effect: {
                id: ctx.createId(),
                slug: 'feature:stunning_strike',
                labelEs: 'Aturdido (Golpe aturdidor)',
                sourceActorId: actor.id,
                durationRounds: 1,
                remainingRounds: 1,
                expiryTiming: 'end_of_source_turn',
                linkedCondition: 'stunned',
                modifiers: [],
              },
            },
          ];
        }
        summaryEs = `${actor.name} intenta Golpe aturdidor sobre ${tComb.name} (CD ${dc}, salv. CON ${total} ${saved ? 'superada' : 'fallida: ¡Aturdido!'}).`;
        break;
      }

      if (mode === 'patient_defense') {
        if (nextCombat && actorCombatantIdx >= 0) {
          combatDirty = true;
        }
        stateDelta.effectsAdded = [
          ...(stateDelta.effectsAdded ?? []),
          {
            targetId: actor.id,
            effect: {
              id: ctx.createId(),
              slug: 'action:disengage',
              labelEs: 'Defensa paciente (Retirada)',
              sourceActorId: actor.id,
              durationRounds: 1,
              remainingRounds: 1,
              expiryTiming: 'end_of_owner_turn',
              preventsOpportunityAttacks: true,
              modifiers: [],
            },
          },
          {
            targetId: actor.id,
            effect: {
              id: ctx.createId(),
              slug: 'action:dodge',
              labelEs: 'Defensa paciente (Esquivar)',
              sourceActorId: actor.id,
              durationRounds: 1,
              remainingRounds: 1,
              expiryTiming: 'start_of_owner_turn',
              modifiers: [
                {
                  slug: 'action:dodge',
                  labelEs: 'Defensa paciente',
                  target: 'ac',
                  value: 0,
                  type: 'status',
                  imposesDisadvantageAgainst: true,
                },
              ],
            },
          },
        ];
        appliedEffectLabelEs = 'Defensa paciente (Retirada + Esquivar)';
        summaryEs = `${actor.name} gasta 1 punto de Concentración en Defensa paciente (Retirada + Esquivar).`;
        break;
      }

      if (mode === 'step_of_the_wind') {
        if (nextCombat && actorCombatantIdx >= 0) {
          const effSpeed = getEffectiveSpeed(actor).effectiveSpeed;
          const actorComb = nextCombat.combatants[actorCombatantIdx]!;
          actorComb.movementRemaining = (actorComb.movementRemaining ?? 0) + effSpeed;
          combatDirty = true;
        }
        stateDelta.effectsAdded = [
          ...(stateDelta.effectsAdded ?? []),
          {
            targetId: actor.id,
            effect: {
              id: ctx.createId(),
              slug: 'action:disengage',
              labelEs: 'Paso del viento (Retirada + Correr)',
              sourceActorId: actor.id,
              durationRounds: 1,
              remainingRounds: 1,
              expiryTiming: 'end_of_owner_turn',
              preventsOpportunityAttacks: true,
              modifiers: [],
            },
          },
        ];
        appliedEffectLabelEs = 'Paso del viento (Retirada + Correr)';
        summaryEs = `${actor.name} gasta 1 punto de Concentración en Paso del viento (duplica movimiento sin provocar OA).`;
        break;
      }

      // flurry_of_blows (+ Open Hand technique optional note/effect)
      const hasOpenHand = (actor.features ?? []).some(
        (f) => f.id === 'open_hand_technique',
      );
      let openHandNote = '';
      if (hasOpenHand && input.targetId && nextCombat) {
        const tComb = nextCombat.combatants.find(
          (c) => c.id === input.targetId || c.actorId === input.targetId,
        );
        if (tComb) {
          const dc = 8 + getProficiencyBonus(actor.level) + getAbilityModifier(actor.abilities.wis);
          const saveMod =
            tComb.savingThrows?.dex ??
            (tComb.abilities ? getAbilityModifier(tComb.abilities.dex) : 0);
          const saveRoll = rollD20(ctx.rng, 'normal');
          if (saveRoll.chosen + saveMod < dc) {
            const conds = new Set(tComb.conditions ?? []);
            conds.add('prone');
            tComb.conditions = Array.from(conds);
            combatDirty = true;
            openHandNote = ` · Técnica de Mano Abierta: ${tComb.name} cae Derribado (CD ${dc}).`;
          } else {
            openHandNote = ` · Técnica de Mano Abierta: ${tComb.name} resiste el derribo (CD ${dc}).`;
          }
        }
      }
      appliedEffectLabelEs = 'Ráfaga de golpes';
      summaryEs = `${actor.name} gasta 1 punto de Concentración en Ráfaga de golpes (2 ataques desarmados como Acción Adicional).${openHandNote}`;
      break;
    }

    case 'uncanny_metabolism': {
      const healRoll = rollDice('1d6', ctx.rng);
      rolls = healRoll.rolls;
      const healed = healRoll.rolls[0]! + actor.level;
      targetId = actor.id;
      targetName = actor.name;
      applyPcHealing(actor, healed);
      const focusPool = actor.featureUses?.monks_focus;
      if (focusPool) {
        extraFeatureUseChanges.push({
          actorId: actor.id,
          featureId: 'monks_focus',
          before: focusPool.current,
          after: focusPool.max,
          max: focusPool.max,
          recharge: focusPool.recharge,
        });
      }
      summaryEs = `${actor.name} activa Metabolismo asombroso: recupera toda su Concentración monástica y +${hpHealed ?? 0} PG.`;
      break;
    }

    case 'deflect_attacks': {
      const dexMod = getAbilityModifier(actor.abilities.dex);
      const roll = rollDice('1d10', ctx.rng);
      rolls = roll.rolls;
      damageReduced = Math.max(1, roll.rolls[0]! + dexMod + actor.level);
      appliedEffectLabelEs = `Desviar ataques (-${damageReduced} daño)`;
      summaryEs = `${actor.name} desvía el ataque y reduce el daño recibido en ${damageReduced} puntos (${roll.rolls[0]} + ${dexMod} DES + ${actor.level} Nv.).`;
      break;
    }

    case 'wild_shape': {
      const selectedForm: WildShapeFormId = input.beastForm ?? 'wolf';
      const formSpec = WILD_SHAPE_FORMS[selectedForm];
      beastForm = selectedForm;
      const nextTemp = Math.max(actor.hp.temp, formSpec.tempHp);
      tempHpGained = Math.max(0, nextTemp - actor.hp.temp);
      if (nextTemp > actor.hp.temp) {
        stateDelta.tempHpChanges = [
          ...(stateDelta.tempHpChanges ?? []),
          { actorId: actor.id, before: actor.hp.temp, after: nextTemp },
        ];
      }
      const speedDelta = Math.max(0, formSpec.speed - actor.speed);
      const effect: ActiveEffect = {
        id: ctx.createId(),
        slug: `feature:wild_shape:${selectedForm}`,
        labelEs: `Forma salvaje: ${formSpec.nameEs}`,
        sourceActorId: actor.id,
        durationRounds: null,
        remainingRounds: null,
        expiresOnRest: 'short',
        modifiers:
          speedDelta > 0
            ? [
                {
                  slug: `feature:wild_shape:${selectedForm}:speed`,
                  labelEs: `Forma salvaje: ${formSpec.nameEs}`,
                  target: 'speed',
                  value: speedDelta,
                  type: 'untyped',
                },
              ]
            : [],
      };
      stateDelta.effectsAdded = [
        ...(stateDelta.effectsAdded ?? []),
        { targetId: actor.id, effect },
      ];
      appliedEffectLabelEs = `${effect.labelEs} · ${formSpec.attackEs}`;
      summaryEs = `${actor.name} adopta Forma salvaje de ${formSpec.nameEs} (${formSpec.tempHp} PG temp., vel. ${Math.round(formSpec.speed * 0.3 * 10) / 10} m, ataque: ${formSpec.attackEs}).`;
      break;
    }

    case 'lands_aid': {
      const mode = (input.mode ?? 'heal').toLowerCase();
      const roll = rollDice('2d6', ctx.rng);
      rolls = roll.rolls;
      if (mode === 'damage' && input.targetId && nextCombat) {
        const tComb = nextCombat.combatants.find(
          (c) => c.id === input.targetId || c.actorId === input.targetId,
        );
        if (!tComb) {
          return {
            ok: false,
            code: 'UNKNOWN_TARGET',
            messageEs: `Objetivo "${input.targetId}" no encontrado.`,
          };
        }
        const dc = 8 + getProficiencyBonus(actor.level) + getAbilityModifier(actor.abilities.wis);
        const saveMod =
          tComb.savingThrows?.con ??
          (tComb.abilities ? getAbilityModifier(tComb.abilities.con) : 0);
        const saveRoll = rollD20(ctx.rng, 'normal');
        const saved = saveRoll.chosen + saveMod >= dc;
        const dealt = saved ? Math.floor(roll.total / 2) : roll.total;
        tComb.hp.current = Math.max(0, tComb.hp.current - dealt);
        if (tComb.hp.current <= 0) tComb.defeated = true;
        combatDirty = true;
        targetId = tComb.id;
        targetName = tComb.name;
        summaryEs = `${actor.name} invoca Ayuda de la tierra sobre ${tComb.name} (CD ${dc}, ${saved ? 'salvación superada' : 'fallida'}): ${dealt} daño necrótico.`;
      } else {
        const resolvedTargetId = input.targetId ?? actor.id;
        const targetChar = state.characters[resolvedTargetId];
        if (!targetChar) {
          return {
            ok: false,
            code: 'UNKNOWN_TARGET',
            messageEs: `Objetivo "${resolvedTargetId}" no encontrado.`,
          };
        }
        targetId = targetChar.id;
        targetName = targetChar.name;
        applyPcHealing(targetChar, roll.total);
        summaryEs = `${actor.name} invoca Ayuda de la tierra sobre ${targetChar.name}: +${hpHealed ?? 0} PG.`;
      }
      break;
    }

    case 'font_of_magic': {
      const mode = (input.mode ?? 'quickened_spell').toLowerCase();
      if (mode === 'to_slot') {
        const targetLvl = input.slotLevel ?? 1;
        const costBySlot: Record<number, number> = { 1: 2, 2: 3, 3: 5, 4: 6, 5: 7 };
        const ptsCost = costBySlot[targetLvl] ?? 2;
        if (pool!.current < ptsCost) {
          return {
            ok: false,
            code: 'NO_FEATURE_USES',
            messageEs: `Necesitás ${ptsCost} puntos de hechicería para crear un espacio Nv.${targetLvl} (tenés ${pool!.current}).`,
          };
        }
        usesCost = ptsCost;
        const slotKey = String(targetLvl);
        const existingSlot = actor.spellSlots[slotKey] ?? { current: 0, max: 0 };
        stateDelta.spellSlotChanges = [
          {
            actorId: actor.id,
            level: slotKey,
            before: existingSlot.current,
            after: existingSlot.current + 1,
          },
        ];
        recoveredSlots = { [slotKey]: 1 };
        summaryEs = `${actor.name} convierte ${ptsCost} puntos de hechicería en 1 espacio de conjuro Nv.${targetLvl}.`;
        break;
      }
      if (mode === 'to_points') {
        const srcLvl = input.slotLevel ?? 1;
        const slotKey = String(srcLvl);
        const slotPool = actor.spellSlots[slotKey];
        if (!slotPool || slotPool.current < 1) {
          return {
            ok: false,
            code: 'NO_SPENT_SLOTS',
            messageEs: `${actor.name} no tiene espacios Nv.${srcLvl} para convertir.`,
          };
        }
        usesCost = 0;
        const gain = Math.min(pool!.max - pool!.current, srcLvl);
        extraFeatureUseChanges.push({
          actorId: actor.id,
          featureId: 'font_of_magic',
          before: pool!.current,
          after: pool!.current + gain,
          max: pool!.max,
          recharge: pool!.recharge,
        });
        stateDelta.spellSlotChanges = [
          {
            actorId: actor.id,
            level: slotKey,
            before: slotPool.current,
            after: slotPool.current - 1,
          },
        ];
        summaryEs = `${actor.name} convierte 1 espacio Nv.${srcLvl} en +${gain} puntos de hechicería.`;
        break;
      }
      const mmCosts: Record<string, { cost: number; labelEs: string }> = {
        quickened_spell: { cost: 2, labelEs: 'Metamagia: Conjuro acelerado' },
        empowered_spell: { cost: 1, labelEs: 'Metamagia: Conjuro potenciado' },
        careful_spell: { cost: 1, labelEs: 'Metamagia: Conjuro cuidadoso' },
      };
      const chosen = mmCosts[mode] ?? mmCosts.quickened_spell!;
      if (pool!.current < chosen.cost) {
        return {
          ok: false,
          code: 'NO_FEATURE_USES',
          messageEs: `Necesitás ${chosen.cost} punto(s) de hechicería para ${chosen.labelEs}.`,
        };
      }
      usesCost = chosen.cost;
      stateDelta.effectsAdded = [
        ...(stateDelta.effectsAdded ?? []),
        {
          targetId: actor.id,
          effect: {
            id: ctx.createId(),
            slug: `feature:metamagic:${mode}`,
            labelEs: chosen.labelEs,
            sourceActorId: actor.id,
            durationRounds: 1,
            remainingRounds: 1,
            expiryTiming: 'end_of_owner_turn',
            consumeOnUse: true,
            modifiers: [],
          },
        },
      ];
      appliedEffectLabelEs = chosen.labelEs;
      summaryEs = `${actor.name} activa ${chosen.labelEs} (${chosen.cost} pt(s) de hechicería).`;
      break;
    }

    case 'magical_cunning': {
      const recovered: Record<string, number> = {};
      const slotChanges: NonNullable<GameStateDelta['spellSlotChanges']> = [];
      for (const [lvl, sp] of Object.entries(actor.spellSlots)) {
        const missing = Math.max(0, sp.max - sp.current);
        if (missing > 0) {
          const restore = Math.min(missing, Math.max(1, Math.ceil(sp.max / 2)));
          slotChanges.push({
            actorId: actor.id,
            level: lvl,
            before: sp.current,
            after: sp.current + restore,
          });
          recovered[lvl] = restore;
        }
      }
      if (slotChanges.length === 0) {
        return {
          ok: false,
          code: 'NO_SPENT_SLOTS',
          messageEs: `${actor.name} ya tiene todos sus espacios de Magia de Pacto completos.`,
        };
      }
      stateDelta.spellSlotChanges = slotChanges;
      recoveredSlots = recovered;
      summaryEs = `${actor.name} usa Astucia mágica y recupera espacios de pacto: ${Object.entries(recovered).map(([l, c]) => `+${c} Nv.${l}`).join(', ')}.`;
      break;
    }

    case 'lucky': {
      const mode = (input.mode ?? 'advantage').toLowerCase();
      const isDisadv = mode === 'disadvantage';
      const effect: ActiveEffect = {
        id: ctx.createId(),
        slug: 'feature:lucky',
        labelEs: isDisadv
          ? 'Afortunado (desventaja al atacante)'
          : 'Afortunado (ventaja en d20)',
        sourceActorId: actor.id,
        durationRounds: 1,
        remainingRounds: 1,
        consumeOnUse: true,
        modifiers: isDisadv
          ? [
              {
                slug: 'feature:lucky:disadv',
                labelEs: 'Afortunado',
                target: 'ac',
                value: 0,
                type: 'untyped',
                imposesDisadvantageAgainst: true,
              },
            ]
          : [
              {
                slug: 'feature:lucky:atk',
                labelEs: 'Afortunado',
                target: 'attack',
                value: 0,
                type: 'untyped',
                grantsAdvantage: true,
              },
              {
                slug: 'feature:lucky:chk',
                labelEs: 'Afortunado',
                target: 'check',
                value: 0,
                type: 'untyped',
                grantsAdvantage: true,
              },
              {
                slug: 'feature:lucky:sav',
                labelEs: 'Afortunado',
                target: 'save',
                value: 0,
                type: 'untyped',
                grantsAdvantage: true,
              },
            ],
      };
      stateDelta.effectsAdded = [
        ...(stateDelta.effectsAdded ?? []),
        { targetId: actor.id, effect },
      ];
      appliedEffectLabelEs = effect.labelEs;
      summaryEs = `${actor.name} gasta 1 punto de Suerte (${effect.labelEs}).`;
      break;
    }

    case 'cutting_words': {
      if (!input.targetId) {
        return {
          ok: false,
          code: 'TARGET_REQUIRED',
          messageEs: 'Palabras cortantes requiere indicar un enemigo objetivo (`targetId`).',
        };
      }
      const dieExpr = getBardicInspirationDie(actor.level);
      const roll = rollDice(dieExpr, ctx.rng);
      rolls = roll.rolls;
      const penalty = -roll.total;
      const effect: ActiveEffect = {
        id: ctx.createId(),
        slug: 'feature:cutting_words',
        labelEs: `Palabras cortantes (${penalty})`,
        sourceActorId: actor.id,
        durationRounds: 1,
        remainingRounds: 1,
        consumeOnUse: true,
        modifiers: [
          {
            slug: 'feature:cutting_words:atk',
            labelEs: 'Palabras cortantes',
            target: 'attack',
            value: penalty,
            type: 'untyped',
          },
          {
            slug: 'feature:cutting_words:chk',
            labelEs: 'Palabras cortantes',
            target: 'check',
            value: penalty,
            type: 'untyped',
          },
        ],
      };
      stateDelta.effectsAdded = [
        ...(stateDelta.effectsAdded ?? []),
        { targetId: input.targetId, effect },
      ];
      targetId = input.targetId;
      appliedEffectLabelEs = effect.labelEs;
      summaryEs = `${actor.name} lanza Palabras cortantes (${dieExpr} → ${penalty}) contra ${input.targetId}.`;
      break;
    }
  }

  const usesBefore = pool?.current ?? 0;
  const usesAfter = pool ? Math.max(0, usesBefore - usesCost) : 0;
  const usesMax = pool?.max ?? 0;
  const changes: NonNullable<GameStateDelta['featureUseChanges']> = [];
  if (pool && usesCost > 0) {
    changes.push({
      actorId: actor.id,
      featureId: poolKey,
      before: usesBefore,
      after: usesAfter,
      max: pool.max,
      recharge: pool.recharge,
    });
  }
  changes.push(...extraFeatureUseChanges);
  if (changes.length > 0) {
    stateDelta.featureUseChanges = changes;
  }

  if (nextCombat && actorCombatantIdx >= 0 && actionCost !== 'free') {
    consumeCombatActionEconomy(nextCombat.combatants[actorCombatantIdx]!, actionCost);
    stateDelta.combat = nextCombat;
  } else if (nextCombat && (breathSave || combatDirty)) {
    stateDelta.combat = nextCombat;
  }

  const declaredRollUsed =
    input.declaredRoll !== undefined &&
    (input.featureId === 'second_wind' || input.featureId === 'breath_weapon');
  const nextSeq = state.lastSeq + 1;
  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'FEATURE_USED',
    source: declaredRollUsed ? 'player-declared' : 'engine',
    visibility: input.visibility ?? 'public',
    actor: actor.id,
    checkId: null,
    declaredTotal: declaredRollUsed
      ? input.featureId === 'second_wind'
        ? input.declaredRoll! + actor.level
        : input.declaredRoll!
      : null,
    dieResults: rolls ?? null,
    payload: {
      sceneId: input.sceneId,
      actorId: actor.id,
      actorName: actor.name,
      featureId: input.featureId,
      featureNameEs,
      usesBefore,
      usesAfter,
      usesMax,
      ...(targetId ? { targetId } : {}),
      ...(targetName ? { targetName } : {}),
      ...(hpHealed !== undefined ? { hpHealed, hpBefore, hpAfter } : {}),
      ...(recoveredSlots ? { recoveredSlots } : {}),
      ...(appliedEffectLabelEs ? { appliedEffectLabelEs } : {}),
      ...(damageReduced !== undefined ? { damageReduced } : {}),
      ...(tempHpGained !== undefined ? { tempHpGained } : {}),
      ...(beastForm ? { beastForm } : {}),
      ...(breathSave ? { breathSave } : {}),
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    featureId: input.featureId,
    featureNameEs,
    actorId: actor.id,
    actorName: actor.name,
    ...(targetId ? { targetId } : {}),
    ...(targetName ? { targetName } : {}),
    usesBefore,
    usesAfter,
    usesMax,
    ...(hpHealed !== undefined ? { hpHealed, hpBefore, hpAfter } : {}),
    ...(rolls ? { rolls } : {}),
    ...(recoveredSlots ? { recoveredSlots } : {}),
    ...(appliedEffectLabelEs ? { appliedEffectLabelEs } : {}),
    ...(damageReduced !== undefined ? { damageReduced } : {}),
    ...(tempHpGained !== undefined ? { tempHpGained } : {}),
    ...(beastForm ? { beastForm } : {}),
    ...(breathSave ? { breathSave } : {}),
    summaryEs,
    event,
    nextState,
  };
}

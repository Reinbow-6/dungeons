import { z } from 'zod';
import {
  consumeCombatActionEconomy,
  validateCombatActionEconomy,
} from './combat.js';
import {
  buildRollTags,
  collectConcentrationPurge,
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
]);
export type UseFeatureId = z.infer<typeof UseFeatureIdSchema>;

export const FEATURE_DISPLAY_NAMES_ES: Record<UseFeatureId, string> = {
  second_wind: 'Tomar aliento',
  bardic_inspiration: 'Inspiración bárdica',
  arcane_recovery: 'Recuperación arcana',
  breath_weapon: 'Arma de aliento',
  rage: 'Furia',
  lay_on_hands: 'Imposición de manos',
  innate_sorcery: 'Hechicería innata',
};

export const ResolveUseFeatureInputSchema = z
  .object({
    sceneId: z.string().min(1),
    actorId: z.string().min(1),
    featureId: UseFeatureIdSchema,
    targetId: z.string().min(1).optional(),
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
  if (featureId === 'breath_weapon') return 'action';
  if (featureId === 'arcane_recovery') return 'free';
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
  const pool = actor.featureUses?.[input.featureId];
  if (!pool) {
    return {
      ok: false,
      code: 'FEATURE_NOT_AVAILABLE',
      messageEs: `${actor.name} no posee el rasgo «${featureNameEs}».`,
    };
  }

  if (pool.current < 1) {
    return {
      ok: false,
      code: 'NO_FEATURE_USES',
      messageEs: `${actor.name} no tiene usos restantes de «${featureNameEs}» (0/${pool.max}).`,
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
      summaryEs = `${actor.name} usa Tomar aliento (${d10} + ${actor.level} = +${healed} PG, ${hpBefore}→${hpAfter}).`;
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
      const amount = input.amount ?? Math.min(pool.current, missing);
      if (amount > pool.current) {
        return {
          ok: false,
          code: 'NO_FEATURE_USES',
          messageEs: `Reserva insuficiente de Imposición de manos (${pool.current}/${pool.max} PG disponibles).`,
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
  }

  const usesBefore = pool.current;
  const usesAfter = Math.max(0, usesBefore - usesCost);
  stateDelta.featureUseChanges = [
    {
      actorId: actor.id,
      featureId: input.featureId,
      before: usesBefore,
      after: usesAfter,
      max: pool.max,
      recharge: pool.recharge,
    },
  ];

  if (nextCombat && actorCombatantIdx >= 0 && actionCost !== 'free') {
    consumeCombatActionEconomy(nextCombat.combatants[actorCombatantIdx]!, actionCost);
    stateDelta.combat = nextCombat;
  } else if (nextCombat && breathSave) {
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
      usesMax: pool.max,
      ...(targetId ? { targetId } : {}),
      ...(targetName ? { targetName } : {}),
      ...(hpHealed !== undefined ? { hpHealed, hpBefore, hpAfter } : {}),
      ...(recoveredSlots ? { recoveredSlots } : {}),
      ...(appliedEffectLabelEs ? { appliedEffectLabelEs } : {}),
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
    usesMax: pool.max,
    ...(hpHealed !== undefined ? { hpHealed, hpBefore, hpAfter } : {}),
    ...(rolls ? { rolls } : {}),
    ...(recoveredSlots ? { recoveredSlots } : {}),
    ...(appliedEffectLabelEs ? { appliedEffectLabelEs } : {}),
    ...(breathSave ? { breathSave } : {}),
    summaryEs,
    event,
    nextState,
  };
}

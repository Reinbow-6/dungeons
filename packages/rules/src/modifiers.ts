import { isStandardArmorId, STANDARD_ARMORS } from './economy.js';
import { buildRollTags, resolveModifiers } from './effects.js';
import { rollD20, type Rng, type RollMode } from './rng.js';
import {
  SKILL_TO_ABILITY,
  type Ability,
  type Character,
  type CheckTarget,
  type Condition5e,
  type ResolvedModifierEntry,
  type RulesetProfile,
  type Skill,
  type SourcedModifier,
} from './types.js';

export function getAbilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function getProficiencyBonus(level: number): number {
  const clamped = Math.min(20, Math.max(1, Math.trunc(level)));
  return Math.floor((clamped - 1) / 4) + 2;
}

export function combineRollMode(
  requested: RollMode,
  forcedDisadvantage: boolean,
): RollMode {
  if (!forcedDisadvantage) {
    return requested;
  }
  if (requested === 'advantage') {
    return 'normal';
  }
  return 'disadvantage';
}

export function resolveRollMode(params: {
  requested?: RollMode;
  hasAdvantage?: boolean;
  hasDisadvantage?: boolean;
}): RollMode {
  const adv = params.requested === 'advantage' || Boolean(params.hasAdvantage);
  const dis =
    params.requested === 'disadvantage' || Boolean(params.hasDisadvantage);
  if (adv && dis) {
    return 'normal';
  }
  if (adv) {
    return 'advantage';
  }
  if (dis) {
    return 'disadvantage';
  }
  return 'normal';
}

export interface ConditionPenaltySummary {
  d20Modifier: number;
  speedPenaltyFeet: number;
  effectiveExhaustionLevel: number;
  isExhaustionLethal: boolean;
  imposesDisadvantageOnChecks: boolean;
  imposesDisadvantageOnAttacks: boolean;
  grantsAdvantageOnAttacks: boolean;
  grantsAdvantageToAttackers: boolean;
  imposesDisadvantageToAttackers: boolean;
  isIncapacitated: boolean;
  autoFailSightChecks: boolean;
  autoFailStrDexSaves: boolean;
  disadvantageOnDexSaves: boolean;
  autoCritFromMelee: boolean;
}

/**
 * Computes normalized SRD 5.2.1 condition effects for a list of conditions + exhaustion level.
 */
export function getConditionsEffects(
  conditions: readonly Condition5e[],
  exhaustionLevel = 0,
): ConditionPenaltySummary {
  const rawLevel =
    exhaustionLevel > 0
      ? exhaustionLevel
      : conditions.includes('exhaustion')
        ? 1
        : 0;
  const effectiveExhaustionLevel = Math.max(0, Math.min(6, Math.trunc(rawLevel)));

  // SRD 5.2.1: each Exhaustion level imposes -2 to D20 Tests and -5 ft speed; level 6 is lethal.
  const d20Modifier =
    effectiveExhaustionLevel > 0 ? -2 * effectiveExhaustionLevel : 0;
  const speedPenaltyFeet =
    effectiveExhaustionLevel > 0 ? -5 * effectiveExhaustionLevel : 0;

  const set = new Set<Condition5e>(conditions);
  const hasBlinded = set.has('blinded');
  const hasFrightened = set.has('frightened');
  const hasIncapacitated = set.has('incapacitated');
  const hasInvisible = set.has('invisible');
  const hasParalyzed = set.has('paralyzed');
  const hasPetrified = set.has('petrified');
  const hasPoisoned = set.has('poisoned');
  const hasProne = set.has('prone');
  const hasRestrained = set.has('restrained');
  const hasStunned = set.has('stunned');
  const hasUnconscious = set.has('unconscious');

  const isIncapacitated =
    hasIncapacitated ||
    hasParalyzed ||
    hasPetrified ||
    hasStunned ||
    hasUnconscious;

  return {
    d20Modifier,
    speedPenaltyFeet,
    effectiveExhaustionLevel,
    isExhaustionLethal: effectiveExhaustionLevel >= 6,
    imposesDisadvantageOnChecks: hasPoisoned || hasFrightened,
    imposesDisadvantageOnAttacks:
      hasBlinded ||
      hasFrightened ||
      hasPoisoned ||
      hasProne ||
      hasRestrained,
    grantsAdvantageOnAttacks: hasInvisible,
    grantsAdvantageToAttackers:
      hasBlinded ||
      hasParalyzed ||
      hasPetrified ||
      hasRestrained ||
      hasStunned ||
      hasUnconscious,
    imposesDisadvantageToAttackers: hasInvisible,
    isIncapacitated,
    autoFailSightChecks: hasBlinded || hasUnconscious,
    autoFailStrDexSaves:
      hasParalyzed || hasPetrified || hasStunned || hasUnconscious,
    disadvantageOnDexSaves: hasRestrained,
    autoCritFromMelee: hasParalyzed || hasUnconscious,
  };
}

/**
 * Computes active condition modifiers following SRD 5.2.1 rules.
 * `5e-lite` is a strict subset of `5e-full` and shares the same core penalties.
 */
export function getConditionPenalty(
  character: Character,
  _ruleset: RulesetProfile,
): ConditionPenaltySummary {
  return getConditionsEffects(character.conditions, character.exhaustionLevel);
}

function isSkill(target: CheckTarget): target is Skill {
  return Object.prototype.hasOwnProperty.call(SKILL_TO_ABILITY, target);
}

export interface CheckModifierBreakdown {
  ability: Ability;
  abilityMod: number;
  proficiencyMod: number;
  conditionMod: number;
  totalMod: number;
  imposesDisadvantage: boolean;
  grantsAdvantage: boolean;
  breakdown: ResolvedModifierEntry[];
  diceBonusRange: { min: number; max: number };
  consumedEffectIds: string[];
}

export function getCheckModifier(
  character: Character,
  target: CheckTarget,
  ruleset: RulesetProfile,
  options?: { rng?: Rng; tags?: ReadonlySet<string>; declaredBonusDieRoll?: number },
): CheckModifierBreakdown {
  const ability: Ability = isSkill(target) ? SKILL_TO_ABILITY[target] : target;
  const abilityMod = getAbilityModifier(character.abilities[ability]);

  let proficiencyMod = 0;
  let tier: 'none' | 'proficient' | 'expertise' = 'none';
  if (isSkill(target)) {
    tier = character.skillProficiencies[target] ?? 'none';
    const pb = getProficiencyBonus(character.level);
    if (tier === 'proficient') {
      proficiencyMod = pb;
    } else if (tier === 'expertise') {
      proficiencyMod = pb * 2;
    }
  }

  const conditions = getConditionPenalty(character, ruleset);
  const conditionMod = conditions.d20Modifier;

  const baseModifiers: SourcedModifier[] = [];
  if (abilityMod !== 0) {
    baseModifiers.push({
      slug: `ability:${ability}`,
      labelEs: ability.toUpperCase(),
      target: 'check',
      value: abilityMod,
      type: 'untyped',
    });
  }
  if (proficiencyMod !== 0) {
    baseModifiers.push({
      slug: `proficiency:${target}`,
      labelEs: tier === 'expertise' ? 'Pericia' : 'Comp.',
      target: 'check',
      value: proficiencyMod,
      type: 'untyped',
    });
  }
  if (conditions.effectiveExhaustionLevel > 0) {
    baseModifiers.push({
      slug: 'exhaustion',
      labelEs: `Agotamiento Nv.${conditions.effectiveExhaustionLevel}`,
      target: 'check',
      value: conditionMod,
      type: 'status',
    });
  }
  if (
    (target === 'arcana' || target === 'religion') &&
    (character.features ?? []).some((f) => f.id === 'divine_order:thaumaturge')
  ) {
    baseModifiers.push({
      slug: 'feature:divine_order_thaumaturge',
      labelEs: 'Orden divina: Taumaturgo',
      target: 'check',
      value: Math.max(1, getAbilityModifier(character.abilities.wis)),
      type: 'untyped',
    });
  }
  if (
    tier === 'none' &&
    isSkill(target) &&
    (character.features ?? []).some((f) => f.id === 'jack_of_all_trades')
  ) {
    const halfPb = Math.floor(getProficiencyBonus(character.level) / 2);
    if (halfPb > 0) {
      baseModifiers.push({
        slug: 'feature:jack_of_all_trades',
        labelEs: 'Polifacético',
        target: 'check',
        value: halfPb,
        type: 'untyped',
      });
    }
  }
  const hasRemarkableAthleteAdv =
    target === 'athletics' &&
    (character.features ?? []).some((f) => f.id === 'remarkable_athlete');

  const tags =
    options?.tags ??
    buildRollTags({
      kind: 'check',
      ...(isSkill(target) ? { skill: target } : {}),
      ability,
      conditions: character.conditions,
    });
  const resolved = resolveModifiers({
    baseModifiers,
    activeEffects: character.activeEffects,
    target: 'check',
    tags,
    rng: options?.rng,
    declaredBonusDieRoll: options?.declaredBonusDieRoll,
  });

  const stealthArmor =
    target === 'stealth' &&
    character.equippedArmorId &&
    isStandardArmorId(character.equippedArmorId) &&
    STANDARD_ARMORS[character.equippedArmorId].stealthDisadvantage
      ? STANDARD_ARMORS[character.equippedArmorId]
      : undefined;

  const breakdown = [...resolved.breakdown];
  if (stealthArmor) {
    breakdown.push({
      slug: `armor:stealth_disadvantage:${stealthArmor.id}`,
      labelEs: `${stealthArmor.nameEs} (desventaja en Sigilo)`,
      value: 0,
      type: 'item',
    });
  }

  return {
    ability,
    abilityMod,
    proficiencyMod,
    conditionMod,
    totalMod: resolved.totalMod,
    imposesDisadvantage:
      conditions.imposesDisadvantageOnChecks ||
      resolved.imposesDisadvantage ||
      Boolean(stealthArmor),
    grantsAdvantage: resolved.grantsAdvantage || hasRemarkableAthleteAdv,
    breakdown,
    diceBonusRange: resolved.diceBonusRange,
    consumedEffectIds: resolved.consumedEffectIds,
  };
}

export interface SaveModifierBreakdown {
  ability: Ability;
  abilityMod: number;
  proficiencyMod: number;
  conditionMod: number;
  totalMod: number;
  imposesDisadvantage: boolean;
  grantsAdvantage: boolean;
  breakdown: ResolvedModifierEntry[];
  diceBonusRange: { min: number; max: number };
  consumedEffectIds: string[];
}

export function getSavingThrowModifier(
  character: Character,
  ability: Ability,
  ruleset: RulesetProfile,
  options?: { rng?: Rng; tags?: ReadonlySet<string>; declaredBonusDieRoll?: number },
): SaveModifierBreakdown {
  const abilityMod = getAbilityModifier(character.abilities[ability]);
  const isProficient = character.savingThrowProficiencies.includes(ability);
  const proficiencyMod = isProficient ? getProficiencyBonus(character.level) : 0;
  const conditions = getConditionPenalty(character, ruleset);
  const conditionMod = conditions.d20Modifier;

  const baseModifiers: SourcedModifier[] = [];
  if (abilityMod !== 0) {
    baseModifiers.push({
      slug: `ability:${ability}`,
      labelEs: ability.toUpperCase(),
      target: 'save',
      value: abilityMod,
      type: 'untyped',
    });
  }
  if (proficiencyMod !== 0) {
    baseModifiers.push({
      slug: `proficiency:save:${ability}`,
      labelEs: 'Comp. salv.',
      target: 'save',
      value: proficiencyMod,
      type: 'untyped',
    });
  }
  if (conditions.effectiveExhaustionLevel > 0) {
    baseModifiers.push({
      slug: 'exhaustion',
      labelEs: `Agotamiento Nv.${conditions.effectiveExhaustionLevel}`,
      target: 'save',
      value: conditionMod,
      type: 'status',
    });
  }

  const tags =
    options?.tags ??
    buildRollTags({
      kind: 'save',
      ability,
      conditions: character.conditions,
    });
  const resolved = resolveModifiers({
    baseModifiers,
    activeEffects: character.activeEffects,
    target: 'save',
    tags,
    rng: options?.rng,
    declaredBonusDieRoll: options?.declaredBonusDieRoll,
  });

  const hasDangerSenseAdv =
    ability === 'dex' &&
    !conditions.isIncapacitated &&
    (character.features ?? []).some((f) => f.id === 'danger_sense');

  return {
    ability,
    abilityMod,
    proficiencyMod,
    conditionMod,
    totalMod: resolved.totalMod,
    imposesDisadvantage: resolved.imposesDisadvantage,
    grantsAdvantage: resolved.grantsAdvantage || hasDangerSenseAdv,
    breakdown: resolved.breakdown,
    diceBonusRange: resolved.diceBonusRange,
    consumedEffectIds: resolved.consumedEffectIds,
  };
}

export type DamageRelation = 'normal' | 'resistant' | 'vulnerable' | 'immune';

/**
 * Resolves SRD damage multipliers (`immune` > cancelled `resistant+vulnerable` > `resistant` > `vulnerable`).
 */
export function resolveDamageRelation(
  rawDamage: number,
  damageType: string,
  sets: {
    immunities?: Iterable<string>;
    resistances?: Iterable<string>;
    vulnerabilities?: Iterable<string>;
  },
): { relation: DamageRelation; damageApplied: number } {
  const normalized = damageType.trim().toLowerCase();
  const immunities = new Set(
    Array.from(sets.immunities ?? [], (t) => t.trim().toLowerCase()),
  );
  const resistances = new Set(
    Array.from(sets.resistances ?? [], (t) => t.trim().toLowerCase()),
  );
  const vulnerabilities = new Set(
    Array.from(sets.vulnerabilities ?? [], (t) => t.trim().toLowerCase()),
  );

  if (immunities.has(normalized)) {
    return { relation: 'immune', damageApplied: 0 };
  }
  const hasResist = resistances.has(normalized);
  const hasVuln = vulnerabilities.has(normalized);
  if (hasResist && hasVuln) {
    return { relation: 'normal', damageApplied: rawDamage };
  }
  if (hasResist) {
    return { relation: 'resistant', damageApplied: Math.floor(rawDamage / 2) };
  }
  if (hasVuln) {
    return { relation: 'vulnerable', damageApplied: rawDamage * 2 };
  }
  return { relation: 'normal', damageApplied: rawDamage };
}

export interface ConcentrationCheckOutcome {
  spell: string;
  dc: number;
  naturalRoll: number | null;
  modifier: number;
  total: number | null;
  maintained: boolean;
}

/**
 * Evaluates an SRD 5.2.1 Concentration check after taking damage.
 */
export function evaluateConcentrationCheck(params: {
  character: Character;
  damageApplied: number;
  hpAfter: number;
  ruleset: RulesetProfile;
  rng: Rng;
}): ConcentrationCheckOutcome | undefined {
  const { character, damageApplied, hpAfter, ruleset, rng } = params;
  if (damageApplied <= 0 || !character.concentratingOn) {
    return undefined;
  }

  const spell = character.concentratingOn;
  const dc = Math.max(10, Math.floor(damageApplied / 2));
  const saveBreakdown = getSavingThrowModifier(character, 'con', ruleset, {
    rng,
  });
  const effects = getConditionPenalty(character, ruleset);

  if (hpAfter <= 0 || effects.isIncapacitated) {
    return {
      spell,
      dc,
      naturalRoll: null,
      modifier: saveBreakdown.totalMod,
      total: null,
      maintained: false,
    };
  }

  const hasWarCaster = (character.features ?? []).some(
    (f) => f.id === 'war_caster',
  );
  const rollMode = resolveRollMode({
    requested: 'normal',
    hasAdvantage: saveBreakdown.grantsAdvantage || hasWarCaster,
    hasDisadvantage: saveBreakdown.imposesDisadvantage,
  });
  const roll = rollD20(rng, rollMode);
  const total = roll.chosen + saveBreakdown.totalMod;
  return {
    spell,
    dc,
    naturalRoll: roll.chosen,
    modifier: saveBreakdown.totalMod,
    total,
    maintained: total >= dc,
  };
}

export interface EffectiveRollModePreview {
  mode: RollMode;
  hasAdvantage: boolean;
  hasDisadvantage: boolean;
  reasonsEs: string[];
}

const DISADV_CHECK_COND_LABELS: Partial<Record<Condition5e, string>> = {
  poisoned: 'envenenado',
  frightened: 'asustado',
};

const DISADV_ATTACK_COND_LABELS: Partial<Record<Condition5e, string>> = {
  blinded: 'cegado',
  frightened: 'asustado',
  poisoned: 'envenenado',
  prone: 'derribado',
  restrained: 'apresado',
};

const ABILITY_SET = new Set<string>(['str', 'dex', 'con', 'int', 'wis', 'cha']);

function isCheckTargetValue(raw: string): raw is CheckTarget {
  return (
    ABILITY_SET.has(raw) ||
    Object.prototype.hasOwnProperty.call(SKILL_TO_ABILITY, raw)
  );
}

/**
 * Pure preview of the effective d20 roll mode (normal / advantage / disadvantage)
 * for a character, reusing the exact same armor, condition, feature, and active-effect
 * logic as the resolvers so UI cards match server validation without drift.
 */
export function computeEffectiveRollModeForActor(params: {
  actor: Character;
  ruleset: RulesetProfile;
  purpose:
    | 'check'
    | 'investigate'
    | 'save'
    | 'attack'
    | 'initiative'
    | 'death_save'
    | 'spell';
  skill?: string;
  requestedMode?: RollMode;
  inCombat?: boolean;
  sceneId?: string;
}): EffectiveRollModePreview {
  const { actor, ruleset, purpose } = params;
  const requested = params.requestedMode ?? 'normal';
  const condEffects = getConditionPenalty(actor, ruleset);
  const reasonsEs: string[] = [];

  let hasAdvantage = requested === 'advantage';
  let hasDisadvantage = requested === 'disadvantage';

  if (purpose === 'check' || purpose === 'investigate') {
    const rawSkill =
      params.skill ?? (purpose === 'investigate' ? 'investigation' : '');
    const target: CheckTarget = isCheckTargetValue(rawSkill) ? rawSkill : 'int';
    const ability: Ability = isSkill(target) ? SKILL_TO_ABILITY[target] : target;
    const tags = buildRollTags({
      kind: 'check',
      ...(isSkill(target) ? { skill: target } : {}),
      ability,
      conditions: actor.conditions,
      inCombat: params.inCombat,
      sceneId: params.sceneId,
    });
    const modBreakdown = getCheckModifier(actor, target, ruleset, { tags });
    if (modBreakdown.grantsAdvantage) {
      hasAdvantage = true;
      if (
        target === 'athletics' &&
        (actor.features ?? []).some((f) => f.id === 'remarkable_athlete')
      ) {
        reasonsEs.push('Ventaja por Atleta extraordinario');
      } else {
        reasonsEs.push('Ventaja por efecto activo');
      }
    }
    if (modBreakdown.imposesDisadvantage) {
      hasDisadvantage = true;
      const stealthArmor =
        target === 'stealth' &&
        actor.equippedArmorId &&
        isStandardArmorId(actor.equippedArmorId) &&
        STANDARD_ARMORS[actor.equippedArmorId].stealthDisadvantage
          ? STANDARD_ARMORS[actor.equippedArmorId]
          : undefined;
      if (stealthArmor) {
        reasonsEs.push(`Desventaja por armadura (${stealthArmor.nameEs})`);
      }
      const condMatches = actor.conditions
        .map((c) => DISADV_CHECK_COND_LABELS[c])
        .filter((v): v is string => Boolean(v));
      if (condMatches.length > 0) {
        reasonsEs.push(`Desventaja por condición (${condMatches.join(', ')})`);
      }
      if (!stealthArmor && condMatches.length === 0) {
        reasonsEs.push('Desventaja por efecto activo');
      }
    }
  } else if (purpose === 'save') {
    const rawAbility = (params.skill ?? 'dex').toLowerCase();
    const ability: Ability = ABILITY_SET.has(rawAbility)
      ? (rawAbility as Ability)
      : 'dex';
    const tags = buildRollTags({
      kind: 'save',
      ability,
      conditions: actor.conditions,
      inCombat: params.inCombat,
      sceneId: params.sceneId,
    });
    const saveBreakdown = getSavingThrowModifier(actor, ability, ruleset, {
      tags,
    });
    if (saveBreakdown.grantsAdvantage) {
      hasAdvantage = true;
      if (
        ability === 'dex' &&
        !condEffects.isIncapacitated &&
        (actor.features ?? []).some((f) => f.id === 'danger_sense')
      ) {
        reasonsEs.push('Ventaja por Sentido del peligro');
      } else {
        reasonsEs.push('Ventaja por efecto activo');
      }
    }
    if (saveBreakdown.imposesDisadvantage) {
      hasDisadvantage = true;
      reasonsEs.push('Desventaja por efecto activo');
    }
    if (condEffects.disadvantageOnDexSaves && ability === 'dex') {
      hasDisadvantage = true;
      reasonsEs.push('Desventaja por condición (apresado)');
    }
  } else if (purpose === 'attack') {
    const tags = buildRollTags({
      kind: 'attack',
      conditions: actor.conditions,
      inCombat: params.inCombat ?? true,
      sceneId: params.sceneId,
    });
    const resolved = resolveModifiers({
      baseModifiers: [],
      activeEffects: actor.activeEffects,
      target: 'attack',
      tags,
    });
    if (condEffects.grantsAdvantageOnAttacks) {
      hasAdvantage = true;
      reasonsEs.push('Ventaja por condición (invisible)');
    }
    if (resolved.grantsAdvantage) {
      hasAdvantage = true;
      reasonsEs.push('Ventaja por efecto activo');
    }
    if (condEffects.imposesDisadvantageOnAttacks) {
      hasDisadvantage = true;
      const condMatches = actor.conditions
        .map((c) => DISADV_ATTACK_COND_LABELS[c])
        .filter((v): v is string => Boolean(v));
      reasonsEs.push(
        condMatches.length > 0
          ? `Desventaja por condición (${condMatches.join(', ')})`
          : 'Desventaja por condición',
      );
    }
    if (resolved.imposesDisadvantage) {
      hasDisadvantage = true;
      reasonsEs.push('Desventaja por efecto activo');
    }
  }

  const mode = resolveRollMode({
    requested,
    hasAdvantage,
    hasDisadvantage,
  });

  if (hasAdvantage && hasDisadvantage) {
    reasonsEs.push('Ventaja y desventaja se anulan');
  }

  return {
    mode,
    hasAdvantage,
    hasDisadvantage,
    reasonsEs,
  };
}



import { z } from 'zod';
import type { AdventureCreature } from './adventure-pack.js';
import {
  createInitialBoardLayout,
  formatGridCoord,
  measureGridDistance,
} from './board.js';
import {
  buildCombatActionEffect,
  buildRollTags,
  collectCombatEndPurge,
  collectConcentrationPurge,
  collectSleepBreakOnDamage,
  getEffectiveAc,
  getEffectiveSpeed,
  hasOpportunityAttackImmunity,
  resolveModifiers,
  tickCombatEffects,
  type ExpiredEffectSummary,
} from './effects.js';
import {
  applyDelta,
  cloneCombatState as cloneCombatStateLocal,
  type GameEvent,
  type GameStateDelta,
} from './events.js';
import { buildNpcCombatDispositionChange } from './npcs.js';
import {
  evaluateConcentrationCheck,
  getAbilityModifier,
  getCheckModifier,
  getConditionPenalty,
  getConditionsEffects,
  getProficiencyBonus,
  getSavingThrowModifier,
  resolveDamageRelation,
  resolveRollMode,
  type ConcentrationCheckOutcome,
  type DamageRelation,
} from './modifiers.js';
import {
  calculateCombatXpReward,
  inferCharacterClassId,
} from './progression.js';
import type { ResolverContext } from './resolvers.js';
import {
  parseDiceExpression,
  RollModeSchema,
  rollD20,
  rollDice,
  RulesError,
  type RollMode,
} from './rng.js';
import {
  AbilitiesBlockSchema,
  AbilitySchema,
  CombatActionCostSchema,
  CombatantAttackSchema,
  Condition5eSchema,
  SkillSchema,
  VisibilitySchema,
  type Ability,
  type ActionEconomyErrorCode,
  type ActiveEffect,
  type Character,
  type CombatActionCost,
  type Combatant,
  type CombatantAttack,
  type CombatantKind,
  type CombatState,
  type Condition5e,
  type GameState,
  type ResolvedModifierEntry,
  type SourcedModifier,
  type Visibility,
} from './types.js';

export type { DamageRelation } from './modifiers.js';

// ---------- Standard 5e-lite weapons & PC attack derivation ----------

interface StandardWeaponSpec {
  nameEs: string;
  damageBase: string;
  damageType: string;
  abilityMode: 'str' | 'dex' | 'finesse';
  addAbilityToDamage?: boolean;
  kind?: 'melee' | 'ranged';
  reachFeet?: number;
  rangeFeet?: number;
  longRangeFeet?: number;
}

const STANDARD_5E_WEAPONS = {
  shortbow: {
    nameEs: 'Arco corto',
    damageBase: '1d6',
    damageType: 'piercing',
    abilityMode: 'dex',
    kind: 'ranged',
    rangeFeet: 80,
    longRangeFeet: 320,
  },
  shortsword: {
    nameEs: 'Espada corta',
    damageBase: '1d6',
    damageType: 'piercing',
    abilityMode: 'finesse',
    kind: 'melee',
    reachFeet: 5,
  },
  longsword: {
    nameEs: 'Espada larga',
    damageBase: '1d8',
    damageType: 'slashing',
    abilityMode: 'str',
    kind: 'melee',
    reachFeet: 5,
  },
  dagger: {
    nameEs: 'Daga',
    damageBase: '1d4',
    damageType: 'piercing',
    abilityMode: 'finesse',
    kind: 'melee',
    reachFeet: 5,
    rangeFeet: 20,
    longRangeFeet: 60,
  },
  longbow: {
    nameEs: 'Arco largo',
    damageBase: '1d8',
    damageType: 'piercing',
    abilityMode: 'dex',
    kind: 'ranged',
    rangeFeet: 150,
    longRangeFeet: 600,
  },
  rapier: {
    nameEs: 'Estoque',
    damageBase: '1d8',
    damageType: 'piercing',
    abilityMode: 'finesse',
    kind: 'melee',
    reachFeet: 5,
  },
  greatsword: {
    nameEs: 'Espadón',
    damageBase: '2d6',
    damageType: 'slashing',
    abilityMode: 'str',
    kind: 'melee',
    reachFeet: 5,
  },
  greataxe: {
    nameEs: 'Hacha grande',
    damageBase: '1d12',
    damageType: 'slashing',
    abilityMode: 'str',
    kind: 'melee',
    reachFeet: 5,
  },
  battleaxe: {
    nameEs: 'Hacha de batalla',
    damageBase: '1d8',
    damageType: 'slashing',
    abilityMode: 'str',
    kind: 'melee',
    reachFeet: 5,
  },
  handaxe: {
    nameEs: 'Hacha de mano',
    damageBase: '1d6',
    damageType: 'slashing',
    abilityMode: 'str',
    kind: 'melee',
    reachFeet: 5,
    rangeFeet: 20,
    longRangeFeet: 60,
  },
  mace: {
    nameEs: 'Maza',
    damageBase: '1d6',
    damageType: 'bludgeoning',
    abilityMode: 'str',
    kind: 'melee',
    reachFeet: 5,
  },
  quarterstaff: {
    nameEs: 'Bastón',
    damageBase: '1d6',
    damageType: 'bludgeoning',
    abilityMode: 'str',
    kind: 'melee',
    reachFeet: 5,
  },
  spear: {
    nameEs: 'Lanza',
    damageBase: '1d6',
    damageType: 'piercing',
    abilityMode: 'str',
    kind: 'melee',
    reachFeet: 5,
    rangeFeet: 20,
    longRangeFeet: 60,
  },
  warhammer: {
    nameEs: 'Martillo de guerra',
    damageBase: '1d8',
    damageType: 'bludgeoning',
    abilityMode: 'str',
    kind: 'melee',
    reachFeet: 5,
  },
  'light-crossbow': {
    nameEs: 'Ballesta ligera',
    damageBase: '1d8',
    damageType: 'piercing',
    abilityMode: 'dex',
    kind: 'ranged',
    rangeFeet: 80,
    longRangeFeet: 320,
  },
  torch: {
    nameEs: 'Antorcha encendida',
    damageBase: '1d4',
    damageType: 'fire',
    abilityMode: 'str',
    addAbilityToDamage: false,
    kind: 'melee',
    reachFeet: 5,
  },
  unarmed: {
    nameEs: 'Golpe desarmado',
    damageBase: '1d4',
    damageType: 'bludgeoning',
    abilityMode: 'str',
    kind: 'melee',
    reachFeet: 5,
  },
} as const satisfies Record<string, StandardWeaponSpec>;

export type StandardWeaponId = keyof typeof STANDARD_5E_WEAPONS;

export const StandardWeaponIdSchema = z.enum([
  'shortbow',
  'shortsword',
  'longsword',
  'dagger',
  'longbow',
  'rapier',
  'greatsword',
  'greataxe',
  'battleaxe',
  'handaxe',
  'mace',
  'quarterstaff',
  'spear',
  'warhammer',
  'light-crossbow',
  'torch',
  'unarmed',
]);

function isStandardWeaponId(value: string): value is StandardWeaponId {
  return Object.prototype.hasOwnProperty.call(STANDARD_5E_WEAPONS, value);
}

// ---------- Maestría con armas (SRD 5.2.1) ----------

export const WeaponMasteryPropertySchema = z.enum([
  'cleave',
  'graze',
  'nick',
  'push',
  'sap',
  'slow',
  'topple',
  'vex',
]);
export type WeaponMasteryProperty = z.infer<typeof WeaponMasteryPropertySchema>;

export const WEAPON_MASTERY_LABELS_ES: Record<WeaponMasteryProperty, string> = {
  cleave: 'Hender',
  graze: 'Rozar',
  nick: 'Mellar',
  push: 'Empujar',
  sap: 'Socavar',
  slow: 'Ralentizar',
  topple: 'Derribar',
  vex: 'Vexar',
};

/**
 * Ventana de las maestrías Sap/Slow/Vex: «hasta el final de tu próximo turno».
 * `tickCombatEffects` descuenta `end_of_source_turn` cuando el combatiente anterior
 * del ciclo es la fuente, así que 2 ticks dejan el efecto vivo durante el turno
 * actual y el siguiente, y lo expiran al cerrarse el próximo turno del atacante.
 */
const MASTERY_NEXT_TURN_ROUNDS = 2;

export const WEAPON_MASTERY_DESCRIPTIONS_ES: Record<WeaponMasteryProperty, string> =
  {
    cleave: 'Al impactar, tu próximo ataque del turno puede ir contra otra criatura sin modificador de daño.',
    graze: 'Si fallás, igual hacés daño igual a tu modificador de habilidad.',
    nick: 'El ataque extra de dos armas no gasta tu Acción Adicional (1/turno).',
    push: 'Al impactar, empujás al objetivo 3 m (2 casillas).',
    sap: 'Al impactar, el objetivo tiene desventaja en su próximo ataque.',
    slow: 'Al impactar, el objetivo pierde 3 m de velocidad.',
    topple: 'Al impactar, el objetivo hace una salvación de CON (CD 8 + mod. + competencia) o queda derribado.',
    vex: 'Al impactar, tenés ventaja en tu próximo ataque del turno.',
  };

/** Propiedad de maestría canónica por arma del catálogo estándar. */
export const WEAPON_MASTERY_PROPERTY_BY_WEAPON: Record<
  StandardWeaponId,
  WeaponMasteryProperty | null
> = {
  longsword: 'sap',
  greataxe: 'cleave',
  greatsword: 'graze',
  battleaxe: 'topple',
  shortsword: 'vex',
  rapier: 'vex',
  dagger: 'nick',
  handaxe: 'vex',
  mace: 'sap',
  quarterstaff: 'topple',
  spear: 'sap',
  warhammer: 'push',
  shortbow: 'vex',
  longbow: 'slow',
  'light-crossbow': 'slow',
  // No son armas del SRD con maestría: solo se muestran con su descriptor.
  torch: null,
  unarmed: null,
};

const NON_SRD_WEAPON_MASTERY_LABELS_ES: Partial<Record<StandardWeaponId, string>> = {
  torch: 'Quemar',
  unarmed: 'Empujar',
};

export function getWeaponMasteryProperty(
  weaponId: string | null | undefined,
): WeaponMasteryProperty | null {
  if (!weaponId) return null;
  const key = weaponId.trim().toLowerCase();
  return isStandardWeaponId(key) ? WEAPON_MASTERY_PROPERTY_BY_WEAPON[key] : null;
}

/** Etiqueta ES de la propiedad para UI/resúmenes (incluye antorcha y golpe desarmado). */
export function weaponMasteryLabelEs(weaponId: string): string {
  const property = getWeaponMasteryProperty(weaponId);
  if (property) return WEAPON_MASTERY_LABELS_ES[property];
  const key = weaponId.trim().toLowerCase();
  return isStandardWeaponId(key)
    ? (NON_SRD_WEAPON_MASTERY_LABELS_ES[key] ?? 'Sin maestría')
    : 'Sin maestría';
}

/** ¿El personaje eligió esta arma entre sus maestrías? */
export function ownsWeaponMastery(
  character: Pick<Character, 'weaponMasteries'>,
  weaponId: string,
): boolean {
  const owned = character.weaponMasteries;
  if (!owned || owned.length === 0) return false;
  const key = weaponId.trim().toLowerCase();
  return owned.some((w) => w.trim().toLowerCase() === key);
}

// ---------- Competencia con armas (SRD 5.2.1) ----------

const SIMPLE_WEAPONS: ReadonlySet<StandardWeaponId> = new Set([
  'dagger',
  'handaxe',
  'mace',
  'quarterstaff',
  'spear',
  'shortbow',
  'light-crossbow',
  'torch',
  'unarmed',
]);

/** Clases con competencia en todas las armas marciales. */
const ALL_MARTIAL_CLASSES: ReadonlySet<string> = new Set([
  'fighter',
  'barbarian',
  'paladin',
  'ranger',
]);

/** Armas marciales puntuales que otras clases sí dominan. */
const MARTIAL_EXTRA_BY_CLASS: Record<string, readonly StandardWeaponId[]> = {
  rogue: ['shortsword', 'rapier'],
  bard: ['rapier', 'longsword', 'shortsword'],
  monk: ['shortsword'],
};

/**
 * Competencia con armas por clase y orden divina. Sin competencia no se suma el
 * bonificador de competencia al ataque (SRD 5.2.1) y el creador lo advierte.
 */
export function isWeaponProficientForClass(
  classId: string | undefined,
  divineOrder: 'protector' | 'thaumaturge' | null | undefined,
  weaponId: StandardWeaponId,
): boolean {
  if (SIMPLE_WEAPONS.has(weaponId)) return true;
  if (!classId) return true; // PNJ/presets sin clase declarada: no penalizamos
  if (ALL_MARTIAL_CLASSES.has(classId)) return true;
  if (classId === 'cleric' && divineOrder === 'protector') return true;
  return (MARTIAL_EXTRA_BY_CLASS[classId] ?? []).includes(weaponId);
}

export function isWeaponProficient(
  character: Pick<Character, 'classId' | 'features'>,
  weaponId: StandardWeaponId,
): boolean {
  const isProtector = (character.features ?? []).some(
    (f) => f.id === 'divine_order:protector',
  );
  return isWeaponProficientForClass(
    character.classId,
    isProtector ? 'protector' : null,
    weaponId,
  );
}

/** Modificador de habilidad que el arma usa para atacar. */
function weaponAbilityModifier(
  character: Character,
  weaponId: StandardWeaponId,
): number {
  const spec: StandardWeaponSpec = STANDARD_5E_WEAPONS[weaponId];
  if (spec.abilityMode === 'finesse') {
    return Math.max(
      getAbilityModifier(character.abilities.str),
      getAbilityModifier(character.abilities.dex),
    );
  }
  if (spec.abilityMode === 'dex') {
    return getAbilityModifier(character.abilities.dex);
  }
  // Artes Marciales (SRD 5.2.1): el Monje usa Destreza con armas de monje, así que
  // ese es el modificador real del ataque (y el que usan el daño de Rozar y la CD
  // de Derribar). Debe coincidir con `buildWeaponAttack`.
  const features = character.features ?? [];
  const isMonk =
    character.classId === 'monk' || features.some((f) => f.id === 'martial_arts');
  if (isMonk && MONK_MELEE_WEAPONS.has(weaponId)) {
    return Math.max(
      getAbilityModifier(character.abilities.str),
      getAbilityModifier(character.abilities.dex),
    );
  }
  return getAbilityModifier(character.abilities.str);
}

function formatDamageExpression(baseDice: string, modifier: number): string {
  if (modifier === 0) return baseDice;
  return modifier > 0 ? `${baseDice}+${modifier}` : `${baseDice}${modifier}`;
}

/**
 * Doubles the number of damage dice in a dice expression per 5e critical hit rules,
 * keeping the flat modifier added only once (e.g. `1d8+3` -> `2d8+3`).
 */
export function doubleDiceExpression(expr: string): string {
  const parsed = parseDiceExpression(expr);
  const doubledCount = Math.min(100, parsed.count * 2);
  return formatDamageExpression(`${doubledCount}d${parsed.sides}`, parsed.modifier);
}

const MONK_MELEE_WEAPONS = new Set<StandardWeaponId>([
  'unarmed',
  'dagger',
  'shortsword',
  'quarterstaff',
  'spear',
  'handaxe',
  'mace',
]);

/**
 * Computes a deterministic 5e-lite attack profile for a PC using a validated SRD weapon.
 */
export function buildWeaponAttack(
  character: Character,
  weaponId: StandardWeaponId,
  customNameEs?: string,
): CombatantAttack {
  const spec: StandardWeaponSpec = STANDARD_5E_WEAPONS[weaponId];
  const strMod = getAbilityModifier(character.abilities.str);
  const dexMod = getAbilityModifier(character.abilities.dex);
  const pb = getProficiencyBonus(character.level);
  const features = character.features ?? [];
  const isMonk =
    character.classId === 'monk' ||
    features.some((f) => f.id === 'martial_arts');

  let abilityMod: number;
  if (spec.abilityMode === 'dex') {
    abilityMod = dexMod;
  } else if (spec.abilityMode === 'finesse' || (isMonk && MONK_MELEE_WEAPONS.has(weaponId))) {
    abilityMod = Math.max(strMod, dexMod);
  } else {
    abilityMod = strMod;
  }

  let damageBase: string = spec.damageBase;
  if (isMonk && weaponId === 'unarmed') {
    damageBase =
      character.level >= 17
        ? '1d12'
        : character.level >= 11
          ? '1d10'
          : character.level >= 5
            ? '1d8'
            : '1d6';
  }

  const isRangedWeapon =
    weaponId === 'shortbow' ||
    weaponId === 'longbow' ||
    weaponId === 'light-crossbow';
  const archeryBonus =
    isRangedWeapon && features.some((f) => f.id === 'fighting_style:archery')
      ? 2
      : 0;
  const duelingBonus =
    !isRangedWeapon &&
    weaponId !== 'greatsword' &&
    weaponId !== 'greataxe' &&
    weaponId !== 'unarmed' &&
    weaponId !== 'torch' &&
    features.some((f) => f.id === 'fighting_style:dueling')
      ? 2
      : 0;

  const damageMod =
    spec.addAbilityToDamage === false ? 0 : abilityMod + duelingBonus;

  return {
    id: weaponId,
    nameEs: customNameEs ?? spec.nameEs,
    kind: spec.kind ?? (isRangedWeapon ? 'ranged' : 'melee'),
    attackBonus:
      abilityMod + (isWeaponProficient(character, weaponId) ? pb : 0) + archeryBonus,
    damageDice: formatDamageExpression(damageBase, damageMod),
    damageType: spec.damageType,
    ...(spec.reachFeet !== undefined ? { reachFeet: spec.reachFeet } : {}),
    ...(spec.rangeFeet !== undefined ? { rangeFeet: spec.rangeFeet } : {}),
    ...(spec.longRangeFeet !== undefined ? { longRangeFeet: spec.longRangeFeet } : {}),
  };
}

/**
 * Derives deterministic 5e-lite attacks from a character's equipped inventory and abilities.
 */
export function deriveCharacterAttacks(character: Character): CombatantAttack[] {
  const derived: CombatantAttack[] = [];
  const seen = new Set<string>();

  for (const item of character.inventory) {
    if (item.quantity <= 0 || item.equipped === false) continue;
    const normalizedId = item.itemId.trim().toLowerCase();
    if (isStandardWeaponId(normalizedId) && !seen.has(normalizedId)) {
      seen.add(normalizedId);
      derived.push(buildWeaponAttack(character, normalizedId, item.name));
    }
  }

  const isMonk =
    character.classId === 'monk' ||
    (character.features ?? []).some((f) => f.id === 'martial_arts');
  if (derived.length === 0 || (isMonk && !seen.has('unarmed'))) {
    derived.push(buildWeaponAttack(character, 'unarmed'));
  }

  return derived;
}

function kindTieRank(kind: CombatantKind): number {
  if (kind === 'pc') return 0;
  if (kind === 'ally') return 1;
  return 2;
}

export function getCombatantEffectiveSpeed(
  combatant: Combatant,
  state: GameState,
  overrides?: {
    removedEffectIds?: ReadonlySet<string>;
    removedConditions?: ReadonlySet<Condition5e>;
  },
): number {
  const pc =
    combatant.kind === 'pc' && combatant.actorId
      ? state.characters[combatant.actorId]
      : undefined;
  const baseSpeed = pc?.speed ?? combatant.speed ?? 30;
  const rawConditions = pc?.conditions ?? combatant.conditions ?? [];
  const rawEffects = pc?.activeEffects ?? combatant.activeEffects ?? [];
  const conditions = overrides?.removedConditions
    ? rawConditions.filter((c) => !overrides.removedConditions!.has(c))
    : rawConditions;
  const activeEffects = overrides?.removedEffectIds
    ? rawEffects.filter((e) => !overrides.removedEffectIds!.has(e.id))
    : rawEffects;
  return getEffectiveSpeed({
    speed: baseSpeed,
    conditions,
    exhaustionLevel: pc?.exhaustionLevel,
    activeEffects,
    equippedArmorId: pc?.equippedArmorId,
    abilities: pc?.abilities ?? combatant.abilities,
  }).effectiveSpeed;
}

/**
 * SRD 5.2.1: cantidad de ataques de la acción de Atacar para un PJ
 * (Ataque adicional Nv. 5 → 2; Nv. 11 → 3; Nv. 20 → 4). Usa los rasgos
 * registrados en la ficha y cae a clase/nivel para personajes sin features.
 */
export function getCharacterAttacksPerAction(
  character: Pick<Character, 'features' | 'classId' | 'className' | 'level'>,
): number {
  const ids = new Set((character.features ?? []).map((f) => f.id));
  if (ids.has('three_extra_attacks')) return 4;
  if (ids.has('two_extra_attacks')) return 3;
  if (ids.has('extra_attack')) return 2;
  const cls = character.classId ?? inferCharacterClassId(character);
  if (!cls) return 1;
  if (cls === 'fighter') {
    if (character.level >= 20) return 4;
    if (character.level >= 11) return 3;
    if (character.level >= 5) return 2;
    return 1;
  }
  if (
    character.level >= 5 &&
    (cls === 'barbarian' ||
      cls === 'ranger' ||
      cls === 'monk' ||
      cls === 'paladin')
  ) {
    return 2;
  }
  return 1;
}

export function validateCombatActionEconomy(
  combatant: Combatant,
  cost: CombatActionCost,
): { ok: true } | { ok: false; code: ActionEconomyErrorCode; messageEs: string } {
  if (cost === 'action') {
    if (combatant.actionUsed) {
      return {
        ok: false,
        code: 'ACTION_ALREADY_USED',
        messageEs: `${combatant.name} ya usó su Acción en este turno (pasá de turno con combat_next_turn o usá una Acción Adicional/Reacción).`,
      };
    }
    const perAction = combatant.attacksPerAction ?? 1;
    const remaining = combatant.attacksRemaining ?? perAction;
    // Ataque adicional / Multiattack: la Acción ya está comprometida en Atacar
    // aunque queden ataques por resolver; no se puede gastar en otra cosa.
    if (perAction > 1 && remaining < perAction) {
      return {
        ok: false,
        code: 'ACTION_ALREADY_USED',
        messageEs: `${combatant.name} ya inició la acción de Atacar este turno: completá los ataques restantes (${remaining}/${perAction}) antes de usar otra Acción.`,
      };
    }
  }
  if (cost === 'bonus_action' && combatant.bonusActionUsed) {
    return {
      ok: false,
      code: 'BONUS_ACTION_ALREADY_USED',
      messageEs: `${combatant.name} ya usó su Acción Adicional en este turno.`,
    };
  }
  if (cost === 'reaction' && combatant.reactionUsed) {
    return {
      ok: false,
      code: 'REACTION_ALREADY_USED',
      messageEs: `${combatant.name} ya gastó su Reacción hasta el inicio de su próximo turno.`,
    };
  }
  return { ok: true };
}

/**
 * Validación de economía para un ataque que consume la Acción de Atacar:
 * permite continuar mientras `attacksRemaining > 0` (Ataque adicional / Multiattack).
 */
export function validateCombatAttackAction(
  combatant: Combatant,
): { ok: true } | { ok: false; code: ActionEconomyErrorCode; messageEs: string } {
  if (combatant.actionUsed) {
    return {
      ok: false,
      code: 'ACTION_ALREADY_USED',
      messageEs: `${combatant.name} ya usó su Acción en este turno (pasá de turno con combat_next_turn o usá una Acción Adicional/Reacción).`,
    };
  }
  return { ok: true };
}

/**
 * Descuenta un ataque de la Acción de Atacar. Con `attacksPerAction > 1` la Acción
 * no se marca agotada hasta resolver el último ataque.
 */
export function consumeCombatAttackAction(combatant: Combatant): void {
  const perAction = combatant.attacksPerAction ?? 1;
  if (perAction <= 1) {
    combatant.actionUsed = true;
    if (combatant.attacksRemaining !== undefined) {
      combatant.attacksRemaining = 0;
    }
    return;
  }
  const remaining = combatant.attacksRemaining ?? perAction;
  const nextRemaining = Math.max(0, remaining - 1);
  combatant.attacksRemaining = nextRemaining;
  combatant.actionUsed = nextRemaining <= 0;
}

export function consumeCombatActionEconomy(
  combatant: Combatant,
  cost: CombatActionCost,
): void {
  if (cost === 'action') {
    combatant.actionUsed = true;
    if (
      combatant.attacksPerAction !== undefined ||
      combatant.attacksRemaining !== undefined
    ) {
      combatant.attacksRemaining = 0;
    }
  } else if (cost === 'bonus_action') {
    combatant.bonusActionUsed = true;
  } else if (cost === 'reaction') {
    combatant.reactionUsed = true;
  }
}

export function resetCombatantTurnEconomy(
  combatant: Combatant,
  state: GameState,
  overrides?: {
    removedEffectIds?: ReadonlySet<string>;
    removedConditions?: ReadonlySet<Condition5e>;
  },
): void {
  combatant.actionUsed = false;
  combatant.bonusActionUsed = false;
  combatant.reactionUsed = false;
  combatant.sneakAttackUsedThisTurn = false;
  combatant.nickUsedThisTurn = false;
  combatant.cleaveReady = false;
  delete combatant.lastMeleeHitTargetId;
  if (combatant.attacksPerAction !== undefined) {
    combatant.attacksRemaining = combatant.attacksPerAction;
  }
  combatant.movementRemaining = getCombatantEffectiveSpeed(
    combatant,
    state,
    overrides,
  );
}

/**
 * Parses attack range strings in meters (`1,5 m`, `3 m`, `24/96 m`, `45/180 m`)
 * or feet (`5 ft`, `80/320 ft`) into SRD 5e reach/range feet.
 */
export function parseAttackRangeFeet(
  rangeText: string | undefined,
  kind: 'melee' | 'ranged',
): { reachFeet?: number; rangeFeet?: number; longRangeFeet?: number } {
  if (!rangeText) {
    return kind === 'melee'
      ? { reachFeet: 5 }
      : { rangeFeet: 80, longRangeFeet: 320 };
  }
  const meterPair = /(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)\s*m\b/i.exec(rangeText);
  if (meterPair) {
    const normal = Math.round(Number(meterPair[1]!.replace(',', '.')) / 1.5) * 5;
    const long = Math.round(Number(meterPair[2]!.replace(',', '.')) / 1.5) * 5;
    return kind === 'melee'
      ? { reachFeet: 5, rangeFeet: Math.max(5, normal), longRangeFeet: Math.max(5, long) }
      : { rangeFeet: Math.max(5, normal), longRangeFeet: Math.max(5, long) };
  }
  const feetPair = /(\d+)\s*\/\s*(\d+)\s*(?:ft|pies)\b/i.exec(rangeText);
  if (feetPair) {
    const normal = Math.max(5, Number(feetPair[1]));
    const long = Math.max(normal, Number(feetPair[2]));
    return kind === 'melee'
      ? { reachFeet: 5, rangeFeet: normal, longRangeFeet: long }
      : { rangeFeet: normal, longRangeFeet: long };
  }
  const meterSingle = /(\d+(?:[.,]\d+)?)\s*m\b/i.exec(rangeText);
  if (meterSingle) {
    const ft = Math.max(5, Math.round(Number(meterSingle[1]!.replace(',', '.')) / 1.5) * 5);
    return kind === 'melee' ? { reachFeet: ft } : { rangeFeet: ft, longRangeFeet: ft };
  }
  const feetSingle = /(\d+)\s*(?:ft|pies)\b/i.exec(rangeText);
  if (feetSingle) {
    const ft = Math.max(5, Number(feetSingle[1]));
    return kind === 'melee' ? { reachFeet: ft } : { rangeFeet: ft, longRangeFeet: ft };
  }
  return kind === 'melee'
    ? { reachFeet: 5 }
    : { rangeFeet: 80, longRangeFeet: 320 };
}

/**
 * Evaluates a non-PC combatant's saving throw modifier using explicit statblock
 * `savingThrows` first, falling back to the raw ability modifier.
 */
export function evaluateNonPcSaveMod(
  combatant: Pick<Combatant, 'savingThrows' | 'abilities'>,
  ability: Ability,
): number {
  const explicit = combatant.savingThrows?.[ability];
  if (explicit !== undefined) return explicit;
  if (combatant.abilities) {
    return getAbilityModifier(combatant.abilities[ability]);
  }
  return 0;
}

function crToProficiencyBonus(cr: number | undefined): number {
  if (cr === undefined || cr < 5) return 2;
  if (cr < 9) return 3;
  if (cr < 13) return 4;
  if (cr < 17) return 5;
  if (cr < 21) return 6;
  if (cr < 25) return 7;
  if (cr < 29) return 8;
  return 9;
}

// ---------- startCombat ----------

export const CombatEnemyDefinitionSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    creatureId: z.string().min(1).optional(),
    creatureType: z.string().min(1).optional(),
    cr: z.number().nonnegative().optional(),
    xp: z.number().int().min(0).optional(),
    hp: z.number().int().min(1),
    ac: z.number().int().min(1).max(40),
    speed: z.number().int().min(0).max(200).optional(),
    dexMod: z.number().int().min(-10).max(20),
    abilities: AbilitiesBlockSchema.optional(),
    savingThrows: z.record(AbilitySchema, z.number().int()).optional(),
    skills: z.record(SkillSchema, z.number().int()).optional(),
    attacks: z.array(CombatantAttackSchema).min(1),
    /** Multiattack del statblock: ataques que puede hacer con una Acción (default 1). */
    attacksPerAction: z.number().int().min(1).max(10).optional(),
    vulnerabilities: z.array(z.string().min(1)).optional(),
    immunities: z.array(z.string().min(1)).optional(),
    resistances: z.array(z.string().min(1)).optional(),
    conditionImmunities: z.array(z.string().min(1)).optional(),
    traitsEs: z.array(z.string().min(1)).optional(),
    conditions: z.array(Condition5eSchema).optional(),
  })
  .strict();
export type CombatEnemyDefinition = z.infer<typeof CombatEnemyDefinitionSchema>;

export const StartCombatInputSchema = z
  .object({
    sceneId: z.string().min(1),
    enemies: z.array(CombatEnemyDefinitionSchema).min(1).max(12),
    allies: z.array(CombatEnemyDefinitionSchema).max(6).optional(),
    enforceRange: z.boolean().optional(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type StartCombatInput = z.infer<typeof StartCombatInputSchema>;

export interface InitiativeRollEntry {
  combatantId: string;
  name: string;
  kind: CombatantKind;
  naturalRoll: number;
  dexMod: number;
  alertBonus?: number;
  total: number;
}

export type StartCombatResult =
  | {
      ok: true;
      combat: CombatState;
      activeCombatant: Combatant;
      initiativeRolls: InitiativeRollEntry[];
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code: 'INVALID_INPUT' | 'INVALID_SCENE' | 'COMBAT_ALREADY_ACTIVE';
      messageEs: string;
      expectedMode?: RollMode;
      expectedDieCount?: number;
    };

export function startCombat(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): StartCombatResult {
  const parsed = StartCombatInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en start_combat: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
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

  if (state.combat?.active) {
    return {
      ok: false,
      code: 'COMBAT_ALREADY_ACTIVE',
      messageEs: 'Ya hay un combate activo en curso. Finalizalo antes de iniciar otro.',
    };
  }

  // Validate damage dice expressions on all enemy/ally attacks before mutating anything
  const allNonPcDefs = [...input.enemies, ...(input.allies ?? [])];
  for (const def of allNonPcDefs) {
    for (const atk of def.attacks) {
      try {
        parseDiceExpression(atk.damageDice);
      } catch (err) {
        if (err instanceof RulesError) {
          return {
            ok: false,
            code: 'INVALID_INPUT',
            messageEs: `Expresión de daño inválida en ataque "${atk.nameEs}" de "${def.name}": ${err.message}`,
          };
        }
        throw err;
      }
    }
  }

  const seenIds = new Set<string>();
  const pcChars = Object.values(state.characters).sort((a, b) =>
    a.id.localeCompare(b.id, 'en'),
  );

  for (const pc of pcChars) {
    seenIds.add(pc.id);
  }
  for (const def of allNonPcDefs) {
    if (seenIds.has(def.id)) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        messageEs: `ID de combatiente duplicado al iniciar combate: "${def.id}".`,
      };
    }
    seenIds.add(def.id);
  }

  const rolledEntries: Array<{
    combatant: Combatant;
    dexMod: number;
    entry: InitiativeRollEntry;
  }> = [];

  for (const char of pcChars) {
    const dexMod = getAbilityModifier(char.abilities.dex);
    const hasAlert = (char.features ?? []).some((f) => f.id === 'alert');
    const hasJackOfAllTrades =
      !hasAlert &&
      (char.features ?? []).some((f) => f.id === 'jack_of_all_trades');
    const hasRemarkableAthlete = (char.features ?? []).some(
      (f) => f.id === 'remarkable_athlete',
    );
    const alertBonus = hasAlert
      ? getProficiencyBonus(char.level)
      : hasJackOfAllTrades
        ? Math.floor(getProficiencyBonus(char.level) / 2)
        : 0;
    const roll = rollD20(ctx.rng, hasRemarkableAthlete ? 'advantage' : 'normal');
    const initiative = roll.chosen + dexMod + alertBonus;
    const pcAttacksPerAction = getCharacterAttacksPerAction(char);
    const combatant: Combatant = {
      id: char.id,
      name: char.name,
      kind: 'pc',
      actorId: char.id,
      initiative,
      speed: char.speed,
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      attacksPerAction: pcAttacksPerAction,
      attacksRemaining: pcAttacksPerAction,
      movementRemaining: getEffectiveSpeed(char).effectiveSpeed,
      hp: {
        current: char.hp.current,
        max: char.hp.max,
      },
      ac: char.ac,
      attacks: deriveCharacterAttacks(char),
      vulnerabilities: [],
      immunities: [],
      ...(char.resistances && char.resistances.length > 0
        ? { resistances: [...char.resistances] }
        : {}),
      ...(char.conditions.length > 0
        ? { conditions: [...char.conditions] }
        : {}),
      ...(char.activeEffects && char.activeEffects.length > 0
        ? { activeEffects: char.activeEffects.map((e) => ({ ...e })) }
        : {}),
      defeated:
        state.ruleset === '5e-full'
          ? (char.deathSaves?.failures ?? 0) >= 3
          : char.hp.current <= 0,
    };
    rolledEntries.push({
      combatant,
      dexMod,
      entry: {
        combatantId: combatant.id,
        name: combatant.name,
        kind: 'pc',
        naturalRoll: roll.chosen,
        dexMod,
        ...(alertBonus > 0 ? { alertBonus } : {}),
        total: initiative,
      },
    });
  }

  for (const ally of input.allies ?? []) {
    const roll = rollD20(ctx.rng, 'normal');
    const initiative = roll.chosen + ally.dexMod;
    const allySpeed = ally.speed ?? 30;
    const allyAttacksPerAction = ally.attacksPerAction ?? 1;
    const combatant: Combatant = {
      id: ally.id,
      name: ally.name,
      kind: 'ally',
      ...(ally.creatureId ? { creatureId: ally.creatureId } : {}),
      ...(ally.cr !== undefined ? { cr: ally.cr } : {}),
      ...(ally.xp !== undefined ? { xp: ally.xp } : {}),
      initiative,
      speed: allySpeed,
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      attacksPerAction: allyAttacksPerAction,
      attacksRemaining: allyAttacksPerAction,
      movementRemaining: getEffectiveSpeed({
        speed: allySpeed,
        conditions: ally.conditions ?? [],
        ...(ally.abilities ? { abilities: ally.abilities } : {}),
      }).effectiveSpeed,
      hp: {
        current: ally.hp,
        max: ally.hp,
      },
      ac: ally.ac,
      attacks: ally.attacks.map((a) => ({ ...a })),
      vulnerabilities: [...(ally.vulnerabilities ?? [])],
      immunities: [...(ally.immunities ?? [])],
      ...(ally.resistances && ally.resistances.length > 0
        ? { resistances: [...ally.resistances] }
        : {}),
      ...(ally.conditions && ally.conditions.length > 0
        ? { conditions: [...ally.conditions] }
        : {}),
      ...(ally.abilities ? { abilities: { ...ally.abilities } } : {}),
      ...(ally.creatureType ? { creatureType: ally.creatureType.toLowerCase() } : {}),
      ...(ally.savingThrows && Object.keys(ally.savingThrows).length > 0
        ? { savingThrows: { ...ally.savingThrows } }
        : {}),
      ...(ally.skills && Object.keys(ally.skills).length > 0
        ? { skills: { ...ally.skills } }
        : {}),
      ...(ally.conditionImmunities && ally.conditionImmunities.length > 0
        ? { conditionImmunities: [...ally.conditionImmunities] }
        : {}),
      ...(ally.traitsEs && ally.traitsEs.length > 0
        ? { traitsEs: [...ally.traitsEs] }
        : {}),
      defeated: false,
    };
    rolledEntries.push({
      combatant,
      dexMod: ally.dexMod,
      entry: {
        combatantId: combatant.id,
        name: combatant.name,
        kind: 'ally',
        naturalRoll: roll.chosen,
        dexMod: ally.dexMod,
        total: initiative,
      },
    });
  }

  for (const enemy of input.enemies) {
    const roll = rollD20(ctx.rng, 'normal');
    const initiative = roll.chosen + enemy.dexMod;
    const enemySpeed = enemy.speed ?? 30;
    const enemyAttacksPerAction = enemy.attacksPerAction ?? 1;
    const combatant: Combatant = {
      id: enemy.id,
      name: enemy.name,
      kind: 'enemy',
      ...(enemy.creatureId ? { creatureId: enemy.creatureId } : {}),
      ...(enemy.cr !== undefined ? { cr: enemy.cr } : {}),
      ...(enemy.xp !== undefined ? { xp: enemy.xp } : {}),
      initiative,
      speed: enemySpeed,
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      attacksPerAction: enemyAttacksPerAction,
      attacksRemaining: enemyAttacksPerAction,
      movementRemaining: getEffectiveSpeed({
        speed: enemySpeed,
        conditions: enemy.conditions ?? [],
        ...(enemy.abilities ? { abilities: enemy.abilities } : {}),
      }).effectiveSpeed,
      hp: {
        current: enemy.hp,
        max: enemy.hp,
      },
      ac: enemy.ac,
      attacks: enemy.attacks.map((a) => ({ ...a })),
      vulnerabilities: [...(enemy.vulnerabilities ?? [])],
      immunities: [...(enemy.immunities ?? [])],
      ...(enemy.resistances && enemy.resistances.length > 0
        ? { resistances: [...enemy.resistances] }
        : {}),
      ...(enemy.conditions && enemy.conditions.length > 0
        ? { conditions: [...enemy.conditions] }
        : {}),
      ...(enemy.abilities ? { abilities: { ...enemy.abilities } } : {}),
      ...(enemy.creatureType ? { creatureType: enemy.creatureType.toLowerCase() } : {}),
      ...(enemy.savingThrows && Object.keys(enemy.savingThrows).length > 0
        ? { savingThrows: { ...enemy.savingThrows } }
        : {}),
      ...(enemy.skills && Object.keys(enemy.skills).length > 0
        ? { skills: { ...enemy.skills } }
        : {}),
      ...(enemy.conditionImmunities && enemy.conditionImmunities.length > 0
        ? { conditionImmunities: [...enemy.conditionImmunities] }
        : {}),
      ...(enemy.traitsEs && enemy.traitsEs.length > 0
        ? { traitsEs: [...enemy.traitsEs] }
        : {}),
      defeated: false,
    };
    rolledEntries.push({
      combatant,
      dexMod: enemy.dexMod,
      entry: {
        combatantId: combatant.id,
        name: combatant.name,
        kind: 'enemy',
        naturalRoll: roll.chosen,
        dexMod: enemy.dexMod,
        total: initiative,
      },
    });
  }

  // Deterministic 5e initiative sort: initiative desc -> dexMod desc -> PC/ally/enemy -> id asc
  rolledEntries.sort((a, b) => {
    if (b.combatant.initiative !== a.combatant.initiative) {
      return b.combatant.initiative - a.combatant.initiative;
    }
    if (b.dexMod !== a.dexMod) {
      return b.dexMod - a.dexMod;
    }
    const kindDiff = kindTieRank(a.combatant.kind) - kindTieRank(b.combatant.kind);
    if (kindDiff !== 0) {
      return kindDiff;
    }
    return a.combatant.id.localeCompare(b.combatant.id, 'en');
  });

  const rawCombatants = rolledEntries.map((r) => r.combatant);
  const initialBoard = createInitialBoardLayout(rawCombatants);
  const combatants = rawCombatants.map((c) => ({
    ...c,
    position: initialBoard.positions[c.id] ?? { x: 0, y: 0 },
  }));
  const initiativeRolls = rolledEntries.map((r) => r.entry);
  const firstEligibleIdx = combatants.findIndex((c) =>
    isEligibleTurnCombatant(state, c),
  );
  const turnIndex = firstEligibleIdx >= 0 ? firstEligibleIdx : 0;
  const activeCombatant = combatants[turnIndex]!;

  const combat: CombatState = {
    active: true,
    round: 1,
    turnIndex,
    combatants,
    board: {
      ...initialBoard.board,
      ...(input.enforceRange !== undefined
        ? { enforceRange: input.enforceRange }
        : {}),
    },
  };

  const nextSeq = state.lastSeq + 1;
  const stateDelta: GameStateDelta = {
    combat,
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'COMBAT_STARTED',
    source: 'engine',
    visibility: input.visibility ?? 'public',
    actor: pcChars[0]?.id ?? activeCombatant.id,
    checkId: null,
    declaredTotal: null,
    dieResults: initiativeRolls.map((r) => r.naturalRoll),
    payload: {
      sceneId: input.sceneId,
      round: 1,
      turnIndex,
      activeCombatantId: activeCombatant.id,
      initiativeOrder: initiativeRolls,
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    combat: nextState.combat!,
    activeCombatant,
    initiativeRolls,
    event,
    nextState,
  };
}

// ---------- resolveCombatAttack ----------

export const ResolveCombatAttackInputSchema = z
  .object({
    sceneId: z.string().min(1),
    attackerId: z.string().min(1),
    targetId: z.string().min(1),
    attackId: z.string().min(1).optional(),
    weaponId: StandardWeaponIdSchema.optional(),
    actionCost: CombatActionCostSchema.optional(),
    mode: RollModeSchema.optional(),
    sneakAttackEligible: z.boolean().optional(),
    enforceRange: z.boolean().optional(),
    isOpportunityAttack: z.boolean().optional(),
    reason: z.string().trim().max(500).optional(),
    declared: z
      .object({
        attackDieResults: z.array(z.number()),
        bonusDieRoll: z.number().int().min(1).max(12).optional(),
        damageDieResults: z.array(z.number()).optional(),
        deferDamage: z.boolean().optional(),
      })
      .strict()
      .optional(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type ResolveCombatAttackInput = z.infer<
  typeof ResolveCombatAttackInputSchema
>;

export type ResolveCombatAttackResult =
  | {
      ok: true;
      attackerId: string;
      attackerName: string;
      targetId: string;
      targetName: string;
      attackId: string;
      attackNameEs: string;
      effectiveMode: RollMode;
      attackRolls: number[];
      naturalRoll: number;
      attackBonus: number;
      attackBreakdown?: ResolvedModifierEntry[];
      attackTotal: number;
      targetBaseAc?: number;
      targetAc: number;
      acBreakdown?: ResolvedModifierEntry[];
      hit: boolean;
      isCritical: boolean;
      isCriticalMiss: boolean;
      damagePending?: boolean;
      /** Ataques por Acción de Atacar (Ataque adicional / Multiattack). */
      attacksPerAction: number;
      /** Ataques restantes de la Acción en este turno (0 = Acción agotada). */
      attacksRemaining: number;
      damageType: string;
      damageExpressionUsed: string | null;
      damageRolls: number[];
      rawDamage: number;
      damageRelation: DamageRelation;
      damageApplied: number;
      sneakAttackApplied?: { dice: string; rolls: number[]; total: number };
      weaponMastery?: {
        property: WeaponMasteryProperty;
        labelEs: string;
        detailEs: string;
        targetId: string;
        save?: { dc: number; total: number; saved: boolean };
        pushedFeet?: number;
      };
      targetHpBefore: number;
      targetHpAfter: number;
      targetDefeated: boolean;
      allEnemiesDefeated: boolean;
      allPcsDefeated: boolean;
      concentrationCheck?: ConcentrationCheckOutcome;
      combat: CombatState;
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code:
        | 'INVALID_INPUT'
        | 'INVALID_SCENE'
        | 'NO_ACTIVE_COMBAT'
        | 'UNKNOWN_COMBATANT'
        | 'INVALID_TARGET'
        | 'COMBATANT_DEFEATED'
        | 'ATTACKER_INCAPACITATED'
        | 'UNKNOWN_ATTACK'
        | 'INVALID_DICE_EXPRESSION'
        | 'IMPOSSIBLE_DIE'
        | 'OUT_OF_RANGE'
        | 'OPPORTUNITY_ATTACK_PREVENTED'
        | ActionEconomyErrorCode;
      messageEs: string;
      expectedMode?: RollMode;
      expectedDieCount?: number;
    };

function isRangedAttack(attack: CombatantAttack): boolean {
  if (attack.kind === 'ranged') return true;
  if (attack.kind === 'melee') return false;
  return /bow|arco|crossbow|ballesta|sling|honda/i.test(
    `${attack.id} ${attack.nameEs}`,
  );
}

function getAttackRangeProfile(attack: CombatantAttack): {
  isRanged: boolean;
  reachFeet: number;
  normalRangeFeet?: number;
  longRangeFeet?: number;
} {
  const ranged = isRangedAttack(attack);
  if (ranged) {
    const normal = attack.rangeFeet ?? 80;
    const long = attack.longRangeFeet ?? Math.max(normal, normal * 4);
    return {
      isRanged: true,
      reachFeet: 0,
      normalRangeFeet: normal,
      longRangeFeet: long,
    };
  }
  return {
    isRanged: false,
    reachFeet: attack.reachFeet ?? 5,
    ...(attack.rangeFeet !== undefined ? { normalRangeFeet: attack.rangeFeet } : {}),
    ...(attack.longRangeFeet !== undefined
      ? { longRangeFeet: attack.longRangeFeet }
      : attack.rangeFeet !== undefined
        ? { longRangeFeet: attack.rangeFeet * 3 }
        : {}),
  };
}

function findCombatantIndex(
  combatants: readonly Combatant[],
  idOrActorId: string,
): number {
  return combatants.findIndex(
    (c) => c.id === idOrActorId || c.actorId === idOrActorId,
  );
}

function selectCombatantAttack(
  state: GameState,
  attacker: Combatant,
  attackId: string | undefined,
  weaponId: StandardWeaponId | undefined,
): CombatantAttack | null {
  const pcChar =
    attacker.kind === 'pc' && attacker.actorId
      ? state.characters[attacker.actorId]
      : undefined;

  if (attackId) {
    const exact = attacker.attacks.find((a) => a.id === attackId);
    if (exact) return exact;

    if (pcChar && isStandardWeaponId(attackId.trim().toLowerCase())) {
      return buildWeaponAttack(
        pcChar,
        attackId.trim().toLowerCase() as StandardWeaponId,
      );
    }
    return null;
  }

  if (weaponId && pcChar) {
    return buildWeaponAttack(pcChar, weaponId);
  }

  if (attacker.attacks.length > 0) {
    return attacker.attacks[0]!;
  }

  if (pcChar) {
    return deriveCharacterAttacks(pcChar)[0] ?? null;
  }

  return null;
}

export function resolveCombatAttack(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveCombatAttackResult {
  const parsed = ResolveCombatAttackInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en combat_attack: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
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

  if (!state.combat || !state.combat.active) {
    return {
      ok: false,
      code: 'NO_ACTIVE_COMBAT',
      messageEs: 'No hay ningún combate activo. Iniciá un combate antes de atacar.',
    };
  }

  const attackerIdx = findCombatantIndex(
    state.combat.combatants,
    input.attackerId,
  );
  if (attackerIdx < 0) {
    return {
      ok: false,
      code: 'UNKNOWN_COMBATANT',
      messageEs: `El atacante "${input.attackerId}" no participa en el combate actual.`,
    };
  }

  const targetIdx = findCombatantIndex(state.combat.combatants, input.targetId);
  if (targetIdx < 0) {
    return {
      ok: false,
      code: 'UNKNOWN_COMBATANT',
      messageEs: `El objetivo "${input.targetId}" no participa en el combate actual.`,
    };
  }

  const attacker = state.combat.combatants[attackerIdx]!;
  const target = state.combat.combatants[targetIdx]!;

  if (attacker.id === target.id) {
    return {
      ok: false,
      code: 'INVALID_TARGET',
      messageEs: `"${attacker.name}" no puede atacarse a sí mismo.`,
    };
  }

  if (attacker.defeated) {
    return {
      ok: false,
      code: 'COMBATANT_DEFEATED',
      messageEs: `"${attacker.name}" está derrotado y no puede realizar ataques.`,
    };
  }

  if (target.defeated) {
    return {
      ok: false,
      code: 'COMBATANT_DEFEATED',
      messageEs: `"${target.name}" ya está derrotado.`,
    };
  }

  const attack = selectCombatantAttack(
    state,
    attacker,
    input.attackId,
    input.weaponId,
  );
  if (!attack) {
    return {
      ok: false,
      code: 'UNKNOWN_ATTACK',
      messageEs: `No se encontró el ataque "${input.attackId ?? ''}" para "${attacker.name}".`,
    };
  }

  const attackerChar =
    attacker.kind === 'pc' && attacker.actorId
      ? state.characters[attacker.actorId]
      : undefined;
  const targetChar =
    target.kind === 'pc' && target.actorId
      ? state.characters[target.actorId]
      : undefined;

  // --- Maestría con armas: solo aplica si el PJ eligió esta arma en el creador.
  const masteryProperty = isStandardWeaponId(attack.id)
    ? getWeaponMasteryProperty(attack.id)
    : null;
  const masteryOwned = Boolean(
    attackerChar &&
      masteryProperty &&
      ownsWeaponMastery(attackerChar, attack.id),
  );
  const usingCleaveFollowUp = Boolean(
    masteryOwned && masteryProperty === 'cleave' && attacker.cleaveReady,
  );
  const weaponAbilityMod =
    attackerChar && isStandardWeaponId(attack.id)
      ? weaponAbilityModifier(attackerChar, attack.id)
      : 0;

  const attackerEffects = attackerChar
    ? getConditionPenalty(attackerChar, state.ruleset)
    : getConditionsEffects(attacker.conditions ?? [], 0);
  if (attackerEffects.isIncapacitated) {
    return {
      ok: false,
      code: 'ATTACKER_INCAPACITATED',
      messageEs: `"${attacker.name}" está incapacitado y no puede realizar ataques.`,
    };
  }

  let actionCost: CombatActionCost = input.actionCost ?? 'action';
  // Maestría «Mellar» (Nick): el ataque extra de dos armas no gasta la Acción
  // Adicional, una vez por turno.
  const nickFreeAttack =
    masteryOwned &&
    masteryProperty === 'nick' &&
    actionCost === 'bonus_action' &&
    !attacker.nickUsedThisTurn;
  if (nickFreeAttack) actionCost = 'free';
  const econCheck =
    actionCost === 'action'
      ? validateCombatAttackAction(attacker)
      : validateCombatActionEconomy(attacker, actionCost);
  if (!econCheck.ok) {
    return {
      ok: false,
      code: econCheck.code,
      messageEs: econCheck.messageEs,
    };
  }

  const targetConditions = targetChar
    ? targetChar.conditions
    : (target.conditions ?? []);
  const targetEffects = targetChar
    ? getConditionPenalty(targetChar, state.ruleset)
    : getConditionsEffects(targetConditions, 0);

  const ranged = isRangedAttack(attack);
  const attackerActiveEffects =
    attackerChar?.activeEffects ?? attacker.activeEffects ?? [];
  const targetActiveEffects =
    targetChar?.activeEffects ?? target.activeEffects ?? [];

  const isOa = Boolean(input.isOpportunityAttack && actionCost === 'reaction');
  const pendingOaList = state.combat.pendingOpportunityAttacks ?? [];
  const matchingPendingOaIdx = pendingOaList.findIndex(
    (p) => p.attackerId === attacker.id && p.targetId === target.id,
  );
  const usingPendingOa =
    actionCost === 'reaction' && matchingPendingOaIdx >= 0;

  if (isOa && hasOpportunityAttackImmunity(targetActiveEffects)) {
    return {
      ok: false,
      code: 'OPPORTUNITY_ATTACK_PREVENTED',
      messageEs: `${target.name} se retiró (Disengage) y no provoca ataques de oportunidad.`,
    };
  }

  const shouldEnforceRange =
    input.enforceRange ?? Boolean(state.combat.board?.enforceRange);
  let longRangeDisadvantage = false;
  let meleeProximityRangedDisadvantage = false;
  if (
    shouldEnforceRange &&
    attacker.position &&
    target.position &&
    !usingPendingOa
  ) {
    const profile = getAttackRangeProfile(attack);
    const dist = measureGridDistance(attacker.position, target.position);
    if (!profile.isRanged && profile.normalRangeFeet === undefined) {
      if (dist.feet > profile.reachFeet) {
        const reachLabel = `${(profile.reachFeet / 5) * 1.5}`.replace('.', ',');
        return {
          ok: false,
          code: 'OUT_OF_RANGE',
          messageEs: `${target.name} está fuera de alcance cuerpo a cuerpo (${dist.metersLabelEs}; alcance de ${attack.nameEs}: ${reachLabel} m).`,
        };
      }
    } else if (profile.isRanged || dist.feet > profile.reachFeet) {
      const maxRange = profile.longRangeFeet ?? profile.normalRangeFeet ?? 80;
      const normalRange = profile.normalRangeFeet ?? maxRange;
      if (dist.feet > maxRange) {
        const maxLabel = `${(maxRange / 5) * 1.5}`.replace('.', ',');
        return {
          ok: false,
          code: 'OUT_OF_RANGE',
          messageEs: `${target.name} está fuera de alcance (${dist.metersLabelEs}; alcance máximo de ${attack.nameEs}: ${maxLabel} m).`,
        };
      }
      if (dist.feet > normalRange) {
        longRangeDisadvantage = true;
      }
      if (profile.isRanged) {
        const hasHostileInMelee = state.combat.combatants.some((c) => {
          if (c.defeated || c.id === attacker.id || !c.position) return false;
          const aFriendly = attacker.kind === 'pc' || attacker.kind === 'ally';
          const cFriendly = c.kind === 'pc' || c.kind === 'ally';
          if (c.kind === 'neutral' || aFriendly === cFriendly) return false;
          const cConds =
            (c.actorId ? state.characters[c.actorId]?.conditions : undefined) ??
            c.conditions ??
            [];
          if (getConditionsEffects(cConds, 0).isIncapacitated) return false;
          return measureGridDistance(attacker.position!, c.position).squares <= 1;
        });
        if (hasHostileInMelee) {
          meleeProximityRangedDisadvantage = true;
        }
      }
    }
  }
  const attackTags = buildRollTags({
    kind: 'attack',
    attackKind: ranged ? 'ranged' : 'melee',
    conditions: attackerChar ? attackerChar.conditions : attacker.conditions,
    inCombat: true,
    sceneId: input.sceneId,
  });
  const baseAttackModifiers: SourcedModifier[] = [
    {
      slug: 'attack:base',
      labelEs: attack.nameEs,
      target: 'attack',
      value: attack.attackBonus,
      type: 'untyped',
    },
  ];
  if (attackerEffects.effectiveExhaustionLevel > 0) {
    baseAttackModifiers.push({
      slug: 'exhaustion',
      labelEs: `Agotamiento Nv.${attackerEffects.effectiveExhaustionLevel}`,
      target: 'attack',
      value: attackerEffects.d20Modifier,
      type: 'status',
    });
  }
  const attackResolved = resolveModifiers({
    baseModifiers: baseAttackModifiers,
    activeEffects: attackerActiveEffects,
    opponentEffects: targetActiveEffects,
    target: 'attack',
    tags: attackTags,
    rng: ctx.rng,
    ...(input.declared?.bonusDieRoll !== undefined
      ? { declaredBonusDieRoll: input.declared.bonusDieRoll }
      : {}),
  });
  const acRes = getEffectiveAc(
    { ac: target.ac, activeEffects: targetActiveEffects },
    buildRollTags({
      kind: 'ac',
      attackKind: ranged ? 'ranged' : 'melee',
      conditions: targetConditions,
      inCombat: true,
      sceneId: input.sceneId,
    }),
  );

  const hasAdvantage =
    attackerEffects.grantsAdvantageOnAttacks ||
    targetEffects.grantsAdvantageToAttackers ||
    (!ranged && targetConditions.includes('prone')) ||
    attackResolved.grantsAdvantage;
  const hasDisadvantage =
    attackerEffects.imposesDisadvantageOnAttacks ||
    targetEffects.imposesDisadvantageToAttackers ||
    (ranged && targetConditions.includes('prone')) ||
    longRangeDisadvantage ||
    meleeProximityRangedDisadvantage ||
    attackResolved.imposesDisadvantage;

  const effectiveMode = resolveRollMode({
    requested: input.mode ?? 'normal',
    hasAdvantage,
    hasDisadvantage,
  });
  const effectiveAttackBonus = attackResolved.totalMod;

  let attackRoll: { rolls: number[]; chosen: number; isNatural20: boolean; isNatural1: boolean };
  if (input.declared) {
    const expectedDice = effectiveMode === 'normal' ? 1 : 2;
    if (input.declared.attackDieResults.length !== expectedDice) {
      return {
        ok: false,
        code: 'IMPOSSIBLE_DIE',
        messageEs: `Se esperaban ${expectedDice} dado(s) d20 para el ataque (${effectiveMode}), pero se recibieron ${input.declared.attackDieResults.length}.`,
        expectedMode: effectiveMode,
        expectedDieCount: expectedDice,
      };
    }
    for (const d of input.declared.attackDieResults) {
      if (!Number.isInteger(d) || d < 1 || d > 20) {
        return {
          ok: false,
          code: 'IMPOSSIBLE_DIE',
          messageEs: `Valor de d20 imposible (${d}) en el ataque. Debe estar entre 1 y 20.`,
        };
      }
    }
    const first = input.declared.attackDieResults[0]!;
    const second = input.declared.attackDieResults[1] ?? first;
    const chosen =
      effectiveMode === 'normal'
        ? first
        : effectiveMode === 'advantage'
          ? Math.max(first, second)
          : Math.min(first, second);
    attackRoll = {
      rolls: [...input.declared.attackDieResults],
      chosen,
      isNatural20: chosen === 20,
      isNatural1: chosen === 1,
    };
  } else {
    attackRoll = rollD20(ctx.rng, effectiveMode);
  }

  const hasImprovedCritical = Boolean(
    attackerChar &&
      (attackerChar.features ?? []).some((f) => f.id === 'improved_critical'),
  );
  const isCriticalHitRoll =
    attackRoll.isNatural20 ||
    (hasImprovedCritical && attackRoll.chosen === 19);
  const isCriticalMiss = attackRoll.isNatural1;
  const attackTotal = attackRoll.chosen + effectiveAttackBonus;
  const hit =
    isCriticalHitRoll || (!isCriticalMiss && attackTotal >= acRes.effectiveAc);
  const isCritical =
    isCriticalHitRoll ||
    (!isCriticalMiss && hit && !ranged && targetEffects.autoCritFromMelee);

  let damageExpressionUsed: string | null = null;

  // --- Resultado de la propiedad de maestría (al impactar y con daño resuelto)
  const masteryConditionAdds: Condition5e[] = [];
  const masteryEffectAdds: Array<{ targetId: string; effect: ActiveEffect }> = [];
  let masteryPushPosition: { x: number; y: number } | undefined;
  let masteryOutcome:
    | {
        property: WeaponMasteryProperty;
        labelEs: string;
        detailEs: string;
        targetId: string;
        save?: { dc: number; total: number; saved: boolean };
        pushedFeet?: number;
      }
    | undefined;
  const masteryTargetId = targetChar?.id ?? target.id;

  if (hit && masteryOwned && masteryProperty && !input.declared?.deferDamage) {
    const labelEs = WEAPON_MASTERY_LABELS_ES[masteryProperty];
    if (masteryProperty === 'topple') {
      // CD = 8 + modificador de habilidad usado en el ataque + competencia (SRD
      // 5.2.1). `weaponAbilityMod` ya contempla Artes Marciales del Monje.
      const dc = 8 + weaponAbilityMod + getProficiencyBonus(attackerChar!.level);
      let saveTotal: number;
      if (targetChar) {
        const saveTags = buildRollTags({
          kind: 'save',
          ability: 'con',
          conditions: targetChar.conditions,
          inCombat: true,
          sceneId: input.sceneId,
        });
        const modInfo = getSavingThrowModifier(targetChar, 'con', state.ruleset, {
          rng: ctx.rng,
          tags: saveTags,
        });
        saveTotal = rollD20(ctx.rng, 'normal').chosen + modInfo.totalMod;
      } else {
        const conMod = evaluateNonPcSaveMod(target, 'con');
        saveTotal = rollD20(ctx.rng, 'normal').chosen + conMod;
      }
      const saved = saveTotal >= dc;
      if (!saved) masteryConditionAdds.push('prone');
      masteryOutcome = {
        property: masteryProperty,
        labelEs,
        detailEs: saved
          ? `salvación de CON ${saveTotal} ≥ CD ${dc}: se mantiene en pie`
          : `salvación de CON ${saveTotal} < CD ${dc}: queda derribado`,
        targetId: masteryTargetId,
        save: { dc, total: saveTotal, saved },
      };
    } else if (masteryProperty === 'push') {
      let pushedFeet = 0;
      if (attacker.position && target.position) {
        const cols = state.combat.board?.cols;
        const rows = state.combat.board?.rows;
        const tiles = state.combat.board?.tiles;
        const dx = Math.sign(target.position.x - attacker.position.x);
        const dy = Math.sign(target.position.y - attacker.position.y);
        if (dx !== 0 || dy !== 0) {
          let curX = target.position.x;
          let curY = target.position.y;
          let stepsMoved = 0;
          for (let step = 1; step <= 2; step += 1) {
            const cx = target.position.x + dx * step;
            const cy = target.position.y + dy * step;
            if (cx < 0 || cy < 0) break;
            if (cols !== undefined && cx >= cols) break;
            if (rows !== undefined && cy >= rows) break;
            if (tiles?.[`${cx},${cy}`] === 'obstacle') break;
            const occupied = state.combat.combatants.some(
              (c) =>
                c.id !== target.id &&
                !c.defeated &&
                c.position?.x === cx &&
                c.position?.y === cy,
            );
            if (occupied) break;
            curX = cx;
            curY = cy;
            stepsMoved = step;
          }
          if (stepsMoved > 0) {
            masteryPushPosition = { x: curX, y: curY };
            pushedFeet = stepsMoved * 5;
          }
        }
      }
      masteryOutcome = {
        property: masteryProperty,
        labelEs,
        detailEs:
          pushedFeet > 0
            ? pushedFeet === 10
              ? 'empujado 3 m (2 casillas)'
              : 'empujado 1,5 m (1 casilla)'
            : attacker.position && target.position
              ? 'bloqueado: sin casillas libres detrás del objetivo'
              : 'sin coordenadas en la grilla: el empuje queda en la narración',
        targetId: masteryTargetId,
        pushedFeet,
      };
    } else if (masteryProperty === 'sap') {
      masteryEffectAdds.push({
        targetId: masteryTargetId,
        effect: {
          id: ctx.createId(),
          slug: 'mastery:sap',
          labelEs: 'Socavado',
          sourceActorId: attackerChar!.id,
          durationRounds: MASTERY_NEXT_TURN_ROUNDS,
          remainingRounds: MASTERY_NEXT_TURN_ROUNDS,
          expiryTiming: 'end_of_source_turn',
          expiresOnCombatEnd: true,
          // «Su próximo ataque»: el efecto se consume cuando aporta la desventaja.
          consumeOnUse: true,
          modifiers: [
            {
              slug: 'mastery:sap:disadvantage',
              labelEs: 'Socavado',
              target: 'attack',
              imposesDisadvantage: true,
              type: 'circumstance',
            },
          ],
        },
      });
      masteryOutcome = {
        property: masteryProperty,
        labelEs,
        detailEs: 'desventaja en su próximo ataque',
        targetId: masteryTargetId,
      };
    } else if (masteryProperty === 'slow') {
      masteryEffectAdds.push({
        targetId: masteryTargetId,
        effect: {
          id: ctx.createId(),
          slug: 'mastery:slow',
          labelEs: 'Ralentizado',
          sourceActorId: attackerChar!.id,
          durationRounds: MASTERY_NEXT_TURN_ROUNDS,
          remainingRounds: MASTERY_NEXT_TURN_ROUNDS,
          expiryTiming: 'end_of_source_turn',
          expiresOnCombatEnd: true,
          modifiers: [
            {
              slug: 'mastery:slow:speed',
              labelEs: 'Ralentizado',
              target: 'speed',
              value: -10,
              type: 'status',
            },
          ],
        },
      });
      masteryOutcome = {
        property: masteryProperty,
        labelEs,
        detailEs: '−3 m de velocidad',
        targetId: masteryTargetId,
      };
    } else if (masteryProperty === 'vex') {
      masteryEffectAdds.push({
        targetId: attackerChar!.id,
        effect: {
          id: ctx.createId(),
          slug: 'mastery:vex',
          labelEs: 'Vexado',
          sourceActorId: attackerChar!.id,
          durationRounds: MASTERY_NEXT_TURN_ROUNDS,
          remainingRounds: MASTERY_NEXT_TURN_ROUNDS,
          expiryTiming: 'end_of_source_turn',
          expiresOnCombatEnd: true,
          consumeOnUse: true,
          modifiers: [
            {
              slug: 'mastery:vex:advantage',
              labelEs: 'Vexado',
              target: 'attack',
              grantsAdvantage: true,
              type: 'circumstance',
            },
          ],
        },
      });
      masteryOutcome = {
        property: masteryProperty,
        labelEs,
        detailEs: 'ventaja en tu próximo ataque del turno',
        targetId: masteryTargetId,
      };
    } else if (masteryProperty === 'cleave') {
      masteryOutcome = {
        property: masteryProperty,
        labelEs,
        detailEs: 'habilitado un ataque extra contra otra criatura',
        targetId: masteryTargetId,
      };
    }
  }

  let damageRolls: number[] = [];
  let rawDamage = 0;
  let damageRelation: DamageRelation = 'normal';
  let damageApplied = 0;
  let sneakAttackApplied: { dice: string; rolls: number[]; total: number } | undefined;
  const damagePending = Boolean(hit && input.declared?.deferDamage);
  const attackerHasRage =
    !ranged && attackerActiveEffects.some((ef) => ef.slug === 'feature:rage');
  const rageDamageBonus =
    attackerHasRage && attackerChar
      ? attackerChar.level >= 16
        ? 4
        : attackerChar.level >= 9
          ? 3
          : 2
      : 0;
  const targetRageResistances: string[] = targetActiveEffects.some(
    (ef) => ef.slug === 'feature:rage',
  )
    ? ['bludgeoning', 'piercing', 'slashing']
    : [];
  const combinedTargetResistances = [
    ...(target.resistances ?? []),
    ...(targetChar?.resistances ?? []),
    ...targetRageResistances,
  ];

  if (hit) {
    try {
      damageExpressionUsed = isCritical
        ? doubleDiceExpression(attack.damageDice)
        : attack.damageDice;
      if (damagePending) {
        // Two-step manual flow: attack hit is verified first, damage dice follow
      } else if (
        input.declared?.damageDieResults &&
        input.declared.damageDieResults.length > 0
      ) {
        const parsedDmg = parseDiceExpression(damageExpressionUsed);
        if (input.declared.damageDieResults.length !== parsedDmg.count) {
          return {
            ok: false,
            code: 'IMPOSSIBLE_DIE',
            messageEs: `Se esperaban ${parsedDmg.count} dado(s) d${parsedDmg.sides} para el daño (${damageExpressionUsed}), pero se recibieron ${input.declared.damageDieResults.length}.`,
          };
        }
        for (const d of input.declared.damageDieResults) {
          if (!Number.isInteger(d) || d < 1 || d > parsedDmg.sides) {
            return {
              ok: false,
              code: 'IMPOSSIBLE_DIE',
              messageEs: `Valor de daño imposible (${d}): cada dado debe estar entre 1 y ${parsedDmg.sides}.`,
            };
          }
        }
        damageRolls = [...input.declared.damageDieResults];
        const sum = damageRolls.reduce((acc, v) => acc + v, 0);
        rawDamage = Math.max(0, sum + parsedDmg.modifier + rageDamageBonus);
      } else {
        const dmgResult = rollDice(damageExpressionUsed, ctx.rng);
        const hasSavageAttacker = Boolean(
          attackerChar &&
            !ranged &&
            (attackerChar.features ?? []).some((f) => f.id === 'savage_attacker'),
        );
        const bestResult = hasSavageAttacker
          ? (() => {
              const second = rollDice(damageExpressionUsed, ctx.rng);
              return second.total > dmgResult.total ? second : dmgResult;
            })()
          : dmgResult;
        const hasGreatWeaponStyle = Boolean(
          attackerChar &&
            (attackerChar.features ?? []).some(
              (f) => f.id === 'fighting_style:great_weapon',
            ) &&
            (attack.id === 'greatsword' || attack.id === 'greataxe'),
        );
        if (hasGreatWeaponStyle) {
          const parsedDmg = parseDiceExpression(damageExpressionUsed);
          damageRolls = bestResult.rolls.map((r) => (r <= 2 ? 3 : r));
          const sum = damageRolls.reduce((acc, v) => acc + v, 0);
          rawDamage = Math.max(0, sum + parsedDmg.modifier + rageDamageBonus);
        } else {
          damageRolls = bestResult.rolls;
          rawDamage = Math.max(0, bestResult.total + rageDamageBonus);
        }
      }
    } catch (err) {
      if (err instanceof RulesError) {
        return {
          ok: false,
          code: 'INVALID_DICE_EXPRESSION',
          messageEs: err.message,
        };
      }
      throw err;
    }

    if (!damagePending) {
      const dmgRel = resolveDamageRelation(rawDamage, attack.damageType, {
        immunities: target.immunities,
        vulnerabilities: target.vulnerabilities,
        resistances: combinedTargetResistances,
      });
      damageRelation = dmgRel.relation;
      damageApplied = dmgRel.damageApplied;

      const bonusSpellDamage: Array<{ slug: string; damageType: string }> = [
        { slug: 'spell:hunters-mark', damageType: 'force' },
        { slug: 'spell:hex', damageType: 'necrotic' },
      ];
      for (const spec of bonusSpellDamage) {
        const hasEffect = targetActiveEffects.some(
          (ef) =>
            ef.slug === spec.slug &&
            (ef.sourceActorId === attacker.actorId ||
              ef.sourceActorId === attacker.id),
        );
        if (hasEffect) {
          const markExpr = isCritical ? '2d6' : '1d6';
          const markRoll = rollDice(markExpr, ctx.rng);
          damageRolls.push(...markRoll.rolls);
          rawDamage += markRoll.total;
          const markRel = resolveDamageRelation(markRoll.total, spec.damageType, {
            immunities: target.immunities,
            vulnerabilities: target.vulnerabilities,
            resistances: combinedTargetResistances,
          });
          damageApplied += markRel.damageApplied;
        }
      }

      // Rogue Sneak Attack (1/turn, finesse or ranged weapon, not disadvantage, advantage or adjacent ally)
      const isRogue = Boolean(
        attackerChar &&
          (attackerChar.classId === 'rogue' ||
            (attackerChar.features ?? []).some((f) => f.id === 'sneak_attack')),
      );
      const weaponSpec = isStandardWeaponId(attack.id)
        ? STANDARD_5E_WEAPONS[attack.id]
        : undefined;
      const sneakWeaponOk =
        Boolean(
          weaponSpec &&
            (weaponSpec.abilityMode === 'finesse' ||
              weaponSpec.abilityMode === 'dex'),
        ) || ranged;
      if (
        isRogue &&
        attackerChar &&
        sneakWeaponOk &&
        effectiveMode !== 'disadvantage' &&
        !attacker.sneakAttackUsedThisTurn
      ) {
        const isFriendly = (c: Combatant) =>
          attacker.kind === 'pc' || attacker.kind === 'ally'
            ? c.kind === 'pc' || c.kind === 'ally'
            : c.kind === attacker.kind;
        const hasAdjacentAlly = state.combat.combatants.some((c) => {
          if (c.id === attacker.id || c.defeated || !isFriendly(c)) return false;
          const cConds =
            (c.actorId ? state.characters[c.actorId]?.conditions : undefined) ??
            c.conditions ??
            [];
          if (getConditionsEffects(cConds, 0).isIncapacitated) return false;
          if (target.position && c.position) {
            const dist = Math.max(
              Math.abs(c.position.x - target.position.x),
              Math.abs(c.position.y - target.position.y),
            );
            return dist <= 1;
          }
          return true;
        });
        const eligible =
          input.sneakAttackEligible ??
          (effectiveMode === 'advantage' || hasAdjacentAlly);
        if (eligible) {
          const diceCount =
            Math.ceil(attackerChar.level / 2) * (isCritical ? 2 : 1);
          const sneakExpr = `${diceCount}d6`;
          const sneakRoll = rollDice(sneakExpr, ctx.rng);
          damageRolls.push(...sneakRoll.rolls);
          rawDamage += sneakRoll.total;
          const sneakRel = resolveDamageRelation(
            sneakRoll.total,
            attack.damageType,
            {
              immunities: target.immunities,
              vulnerabilities: target.vulnerabilities,
              resistances: combinedTargetResistances,
            },
          );
          damageApplied += sneakRel.damageApplied;
          sneakAttackApplied = {
            dice: sneakExpr,
            rolls: sneakRoll.rolls,
            total: sneakRoll.total,
          };
        }
      }

      // Berserker Frenzy (Lv. 3): +2d6 damage while raging + reckless_attack active
      if (
        attackerChar &&
        (attackerChar.features ?? []).some((f) => f.id === 'frenzy') &&
        attackerActiveEffects.some((ef) => ef.slug === 'feature:rage') &&
        attackerActiveEffects.some((ef) => ef.slug === 'feature:reckless_attack')
      ) {
        const frenzyExpr = isCritical ? '4d6' : '2d6';
        const frenzyRoll = rollDice(frenzyExpr, ctx.rng);
        damageRolls.push(...frenzyRoll.rolls);
        rawDamage += frenzyRoll.total;
        const frenzyRel = resolveDamageRelation(frenzyRoll.total, attack.damageType, {
          immunities: target.immunities,
          vulnerabilities: target.vulnerabilities,
          resistances: combinedTargetResistances,
        });
        damageApplied += frenzyRel.damageApplied;
      }

      // Hunter Colossus Slayer (Lv. 3): +1d8 damage vs wounded target
      if (
        attackerChar &&
        target.hp.current < target.hp.max &&
        (attackerChar.features ?? []).some(
          (f) => f.id === 'hunters_prey_colossus_slayer',
        )
      ) {
        const slayerExpr = isCritical ? '2d8' : '1d8';
        const slayerRoll = rollDice(slayerExpr, ctx.rng);
        damageRolls.push(...slayerRoll.rolls);
        rawDamage += slayerRoll.total;
        const slayerRel = resolveDamageRelation(slayerRoll.total, attack.damageType, {
          immunities: target.immunities,
          vulnerabilities: target.vulnerabilities,
          resistances: combinedTargetResistances,
        });
        damageApplied += slayerRel.damageApplied;
      }
    }

    // Uncanny Dodge (Rogue Lv. 5): halves incoming damage once if active effect present
    const uncannyEff = targetActiveEffects.find(
      (ef) => ef.slug === 'feature:uncanny_dodge',
    );
    if (hit && uncannyEff && damageApplied > 0) {
      damageApplied = Math.floor(damageApplied / 2);
      attackResolved.consumedEffectIds.push(uncannyEff.id);
    }

    // Maestría «Hender» (Cleave): el ataque extra no suma el modificador de habilidad.
    if (usingCleaveFollowUp && weaponAbilityMod > 0) {
      rawDamage = Math.max(0, rawDamage - weaponAbilityMod);
      damageApplied = Math.max(0, damageApplied - weaponAbilityMod);
    }
  }

  // Maestría «Rozar» (Graze): al fallar, daño igual al modificador de habilidad.
  // Es daño de arma real: pasa por la relación de daño del objetivo (inmunidad,
  // resistencia, vulnerabilidad) y dispara las consecuencias de recibir daño
  // (0 PG, salvaciones de muerte, inconsciente y concentración).
  if (!hit && masteryOwned && masteryProperty === 'graze' && !damagePending) {
    const grazeDamage = Math.max(0, weaponAbilityMod);
    if (grazeDamage > 0) {
      const grazeRelation = resolveDamageRelation(grazeDamage, attack.damageType, {
        immunities: target.immunities,
        vulnerabilities: target.vulnerabilities,
        resistances: combinedTargetResistances,
      });
      rawDamage = grazeDamage;
      damageRelation = grazeRelation.relation;
      damageApplied = grazeRelation.damageApplied;
      const relationNote =
        grazeRelation.relation === 'immune'
          ? ' (inmune a ese tipo de daño)'
          : grazeRelation.relation === 'resistant'
            ? ' (resistencia: daño reducido a la mitad)'
            : grazeRelation.relation === 'vulnerable'
              ? ' (vulnerabilidad: daño duplicado)'
              : '';
      masteryOutcome = {
        property: 'graze',
        labelEs: WEAPON_MASTERY_LABELS_ES.graze,
        detailEs: `fallaste, pero Rozar aplica ${damageApplied} de daño${relationNote}`,
        targetId: masteryTargetId,
      };
    }
  }

  const nextCombat = cloneCombatStateLocal(state.combat);
  if (actionCost === 'action') {
    consumeCombatAttackAction(nextCombat.combatants[attackerIdx]!);
  } else {
    consumeCombatActionEconomy(nextCombat.combatants[attackerIdx]!, actionCost);
  }
  const attackerAfter = nextCombat.combatants[attackerIdx]!;
  if (usingPendingOa && nextCombat.pendingOpportunityAttacks) {
    nextCombat.pendingOpportunityAttacks = nextCombat.pendingOpportunityAttacks.filter(
      (p) => !(p.attackerId === attacker.id && p.targetId === target.id),
    );
    if (nextCombat.pendingOpportunityAttacks.length === 0) {
      delete nextCombat.pendingOpportunityAttacks;
    }
  }
  // SRD 5.2.1 *Divine Smite*: recordar el último objetivo impactado cuerpo a
  // cuerpo en este turno (se consume al lanzar el Castigo divino).
  if (hit && !ranged) {
    nextCombat.combatants[attackerIdx]!.lastMeleeHitTargetId = target.id;
  }
  if (sneakAttackApplied) {
    nextCombat.combatants[attackerIdx]!.sneakAttackUsedThisTurn = true;
  }
  if (nickFreeAttack) {
    nextCombat.combatants[attackerIdx]!.nickUsedThisTurn = true;
  }
  if (masteryOwned && masteryProperty === 'cleave' && hit) {
    nextCombat.combatants[attackerIdx]!.cleaveReady = true;
  }
  if (usingCleaveFollowUp) {
    nextCombat.combatants[attackerIdx]!.cleaveReady = false;
  }
  // Los efectos de maestría solo pueden persistir en el `Character` si el
  // afectado es un PJ; contra enemigos viven en el combatiente.
  const masteryDeltaEffects: Array<{ targetId: string; effect: ActiveEffect }> =
    [];
  for (const pending of masteryEffectAdds) {
    if (!targetChar && pending.targetId === target.id) {
      const comb = nextCombat.combatants[targetIdx]!;
      comb.activeEffects = [...(comb.activeEffects ?? []), pending.effect];
    } else {
      masteryDeltaEffects.push(pending);
    }
  }
  const updatedTargetCombatant = nextCombat.combatants[targetIdx]!;

  let absorbedByTemp = 0;
  let targetHpBefore: number;
  let targetHpAfter: number;

  if (targetChar) {
    absorbedByTemp = Math.min(targetChar.hp.temp, damageApplied);
    const remainingDamage = damageApplied - absorbedByTemp;
    targetHpBefore = targetChar.hp.current;
    targetHpAfter = Math.max(0, targetHpBefore - remainingDamage);
  } else {
    targetHpBefore = target.hp.current;
    targetHpAfter = Math.max(0, targetHpBefore - damageApplied);
  }

  const isFiveEFullPc = state.ruleset === '5e-full' && Boolean(targetChar);
  const existingDeathSaves = targetChar?.deathSaves ?? {
    successes: 0,
    failures: 0,
    stable: false,
  };
  let nextDeathSaves: { successes: number; failures: number; stable: boolean } | undefined;
  let addUnconscious = false;
  let pcDiedAtZero = false;

  // Cualquier daño efectivo (impacto o Rozar, que ocurre en un fallo) aplica las
  // consecuencias de recibir daño a 0 PG.
  const damageLanded = damageApplied > 0 || targetHpAfter !== targetHpBefore;

  if (isFiveEFullPc && targetChar && damageLanded && targetHpAfter <= 0) {
    if (targetHpBefore > 0) {
      // Dropped to 0 HP in 5e-full: enters unconscious + dying state
      addUnconscious = !targetChar.conditions.includes('unconscious');
      nextDeathSaves = { successes: 0, failures: 0, stable: false };
    } else if (damageApplied > 0) {
      // Already at 0 HP and took damage: +1 failure (+2 on critical hit)
      const addedFailures = isCritical ? 2 : 1;
      const failures = Math.min(3, existingDeathSaves.failures + addedFailures);
      nextDeathSaves = {
        successes: existingDeathSaves.successes,
        failures,
        stable: false,
      };
      pcDiedAtZero = failures >= 3;
    }
  }

  const targetDefeated = isFiveEFullPc
    ? pcDiedAtZero || existingDeathSaves.failures >= 3
    : targetHpAfter <= 0;
  updatedTargetCombatant.hp.current = targetHpAfter;
  updatedTargetCombatant.defeated = targetDefeated;
  if (addUnconscious) {
    const conds = new Set(updatedTargetCombatant.conditions ?? []);
    conds.add('unconscious');
    updatedTargetCombatant.conditions = Array.from(conds);
  }
  if (masteryPushPosition) {
    updatedTargetCombatant.position = masteryPushPosition;
  }
  if (masteryConditionAdds.length > 0) {
    const conds = new Set(updatedTargetCombatant.conditions ?? []);
    for (const cond of masteryConditionAdds) conds.add(cond);
    updatedTargetCombatant.conditions = Array.from(conds);
  }

  const concentrationCheck =
    targetChar && damageApplied > 0
      ? evaluateConcentrationCheck({
          character: targetChar,
          damageApplied,
          hpAfter: targetHpAfter,
          ruleset: state.ruleset,
          rng: ctx.rng,
        })
      : undefined;

  const lostConcentration =
    targetChar &&
    targetChar.concentratingOn &&
    ((concentrationCheck && !concentrationCheck.maintained) || addUnconscious);
  const concPurge = lostConcentration
    ? collectConcentrationPurge(state, targetChar.id, targetChar.concentratingOn!)
    : { effectsRemoved: [], conditionsRemoved: [] };

  const consumedRemovals: Array<{ targetId: string; effectId: string }> = [];
  const consumedLinkedConditions: Array<{
    actorId: string;
    condition: Condition5e;
  }> = [];
  const checkLinkedCondRemoval = (
    ownerId: string,
    ownerEffects: readonly ActiveEffect[],
    removedId: string,
  ) => {
    const removed = ownerEffects.find((e) => e.id === removedId);
    if (!removed?.linkedCondition) return;
    const stillHas = ownerEffects.some(
      (e) =>
        e.id !== removedId &&
        !attackResolved.consumedEffectIds.includes(e.id) &&
        e.linkedCondition === removed.linkedCondition,
    );
    if (!stillHas) {
      consumedLinkedConditions.push({
        actorId: ownerId,
        condition: removed.linkedCondition,
      });
    }
  };
  for (const effId of attackResolved.consumedEffectIds) {
    if (attackerActiveEffects.some((e) => e.id === effId)) {
      const ownerId = attackerChar?.id ?? attacker.id;
      consumedRemovals.push({ targetId: ownerId, effectId: effId });
      checkLinkedCondRemoval(ownerId, attackerActiveEffects, effId);
    } else if (targetActiveEffects.some((e) => e.id === effId)) {
      const ownerId = targetChar?.id ?? target.id;
      consumedRemovals.push({ targetId: ownerId, effectId: effId });
      checkLinkedCondRemoval(ownerId, targetActiveEffects, effId);
    }
  }
  const allEffectsRemoved = [...concPurge.effectsRemoved, ...consumedRemovals];
  const conditionsRemovedDelta = [
    ...concPurge.conditionsRemoved,
    ...consumedLinkedConditions,
  ];
  // SRD 5.2.1 *Sleep*: recibir daño termina el conjuro sobre el objetivo.
  if (damageLanded) {
    const sleepBreak = collectSleepBreakOnDamage(targetActiveEffects);
    const breakTargetId = targetChar?.id ?? target.id;
    for (const effectId of sleepBreak.effectIds) {
      allEffectsRemoved.push({ targetId: breakTargetId, effectId });
    }
    for (const condition of sleepBreak.conditions) {
      conditionsRemovedDelta.push({ actorId: breakTargetId, condition });
    }
  }

  if (conditionsRemovedDelta.length > 0) {
    for (const rem of conditionsRemovedDelta) {
      const comb = nextCombat.combatants.find(
        (c) => c.actorId === rem.actorId || c.id === rem.actorId,
      );
      if (comb?.conditions) {
        comb.conditions = comb.conditions.filter((c) => c !== rem.condition);
      }
    }
  }

  const allEnemiesDefeated = nextCombat.combatants
    .filter((c) => c.kind === 'enemy')
    .every((c) => c.defeated);
  const allPcsDefeated = nextCombat.combatants
    .filter((c) => c.kind === 'pc')
    .every((c) => c.defeated || c.hp.current <= 0);

  const tempHpChangesOut: Array<{ actorId: string; before: number; after: number }> = [];
  if (targetChar && absorbedByTemp > 0) {
    tempHpChangesOut.push({
      actorId: targetChar.id,
      before: targetChar.hp.temp,
      after: Math.max(0, targetChar.hp.temp - absorbedByTemp),
    });
  }
  // Fiend Warlock Dark One's Blessing (Lv. 3): temp HP on killing an enemy
  if (
    targetDefeated &&
    target.kind === 'enemy' &&
    attackerChar &&
    (attackerChar.features ?? []).some((f) => f.id === 'dark_ones_blessing')
  ) {
    const blessingTemp = Math.max(
      1,
      getAbilityModifier(attackerChar.abilities.cha) + attackerChar.level,
    );
    if (blessingTemp > attackerChar.hp.temp) {
      tempHpChangesOut.push({
        actorId: attackerChar.id,
        before: attackerChar.hp.temp,
        after: blessingTemp,
      });
    }
  }

  const nextSeq = state.lastSeq + 1;
  const stateDelta: GameStateDelta = {
    combat: nextCombat,
    ...(targetChar && (damageApplied > 0 || targetHpAfter !== targetHpBefore)
      ? {
          hpChanges: [
            {
              actorId: targetChar.id,
              before: targetHpBefore,
              after: targetHpAfter,
            },
          ],
        }
      : {}),
    ...(tempHpChangesOut.length > 0 ? { tempHpChanges: tempHpChangesOut } : {}),
    ...(targetChar && (addUnconscious || masteryConditionAdds.length > 0)
      ? {
          conditionsAdded: [
            ...(addUnconscious
              ? [
                  {
                    actorId: targetChar.id,
                    condition: 'unconscious' as const,
                  },
                ]
              : []),
            ...masteryConditionAdds.map((condition) => ({
              actorId: targetChar!.id,
              condition,
            })),
          ],
        }
      : {}),
    ...(masteryDeltaEffects.length > 0
      ? { effectsAdded: masteryDeltaEffects }
      : {}),
    ...(conditionsRemovedDelta.length > 0
      ? { conditionsRemoved: conditionsRemovedDelta }
      : {}),
    ...(allEffectsRemoved.length > 0
      ? { effectsRemoved: allEffectsRemoved }
      : {}),
    ...(targetChar && nextDeathSaves
      ? {
          deathSaveChanges: [
            {
              actorId: targetChar.id,
              before: existingDeathSaves,
              after: nextDeathSaves,
            },
          ],
        }
      : {}),
    ...(targetChar && pcDiedAtZero
      ? {
          flagsSet: {
            [`pc:${targetChar.id}:dead`]: true,
          },
        }
      : {}),
    ...(lostConcentration && targetChar
      ? {
          concentrationChanges: [
            {
              actorId: targetChar.id,
              before: targetChar.concentratingOn,
              after: null,
            },
          ],
        }
      : {}),
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'COMBAT_ATTACK',
    source: input.declared ? 'player-declared' : 'engine',
    visibility: input.visibility ?? 'public',
    actor: attacker.id,
    checkId: null,
    declaredTotal: input.declared ? attackTotal : null,
    dieResults: attackRoll.rolls,
    payload: {
      sceneId: input.sceneId,
      round: state.combat.round,
      actionCost,
      attackerId: attacker.id,
      attackerName: attacker.name,
      targetId: target.id,
      targetName: target.name,
      attackId: attack.id,
      attackNameEs: attack.nameEs,
      mode: effectiveMode,
      attackBonus: effectiveAttackBonus,
      attackBreakdown: attackResolved.breakdown,
      naturalRoll: attackRoll.chosen,
      attackTotal,
      targetBaseAc: target.ac,
      targetAc: acRes.effectiveAc,
      acBreakdown: acRes.breakdown,
      hit,
      isCritical,
      isCriticalMiss,
      attacksPerAction: attackerAfter.attacksPerAction ?? 1,
      attacksRemaining:
        attackerAfter.attacksRemaining ??
        (attackerAfter.actionUsed ? 0 : 1),
      damageType: attack.damageType,
      damageExpressionUsed,
      damageRolls,
      rawDamage,
      damageRelation,
      damageApplied,
      ...(sneakAttackApplied ? { sneakAttackApplied } : {}),
      ...(masteryOutcome ? { weaponMastery: masteryOutcome } : {}),
      absorbedByTemp,
      targetHpBefore,
      targetHpAfter,
      targetDefeated,
      allEnemiesDefeated,
      allPcsDefeated,
      concentrationCheck: concentrationCheck ?? null,
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    attackerId: attacker.id,
    attackerName: attacker.name,
    targetId: target.id,
    targetName: target.name,
    attackId: attack.id,
    attackNameEs: attack.nameEs,
    effectiveMode,
    attackRolls: attackRoll.rolls,
    naturalRoll: attackRoll.chosen,
    attackBonus: effectiveAttackBonus,
    attackBreakdown: attackResolved.breakdown,
    attackTotal,
    targetBaseAc: target.ac,
    targetAc: acRes.effectiveAc,
    acBreakdown: acRes.breakdown,
    hit,
    isCritical,
    isCriticalMiss,
    ...(damagePending ? { damagePending: true } : {}),
    attacksPerAction: attackerAfter.attacksPerAction ?? 1,
    attacksRemaining:
      attackerAfter.attacksRemaining ??
      (attackerAfter.actionUsed ? 0 : 1),
    damageType: attack.damageType,
    damageExpressionUsed,
    damageRolls,
    rawDamage,
    damageRelation,
    damageApplied,
    ...(sneakAttackApplied ? { sneakAttackApplied } : {}),
    ...(masteryOutcome ? { weaponMastery: masteryOutcome } : {}),
    targetHpBefore,
    targetHpAfter,
    targetDefeated,
    allEnemiesDefeated,
    allPcsDefeated,
    ...(concentrationCheck ? { concentrationCheck } : {}),
    combat: nextState.combat!,
    event,
    nextState,
  };
}

// ---------- advanceCombatTurn ----------

/**
 * Elegibilidad de turno (fuente única para `advanceCombatTurn` y
 * `resolveCombatDisposition`): solo actúa un combatiente no derrotado, que no sea
 * neutral y que no sea un PJ inconsciente estable a 0 PG. Ese PJ conserva su lugar
 * en la iniciativa pero no puede actuar; sin este filtro un cambio de bando podía
 * dejar el turno sobre él y bloquear la mesa.
 */
function isEligibleTurnCombatant(
  state: GameState,
  candidate: Combatant,
): boolean {
  if (candidate.defeated) return false;
  if (candidate.kind === 'neutral') return false;
  if (state.ruleset !== '5e-full' || candidate.kind !== 'pc') return true;
  const pc = state.characters[candidate.actorId ?? candidate.id];
  if (!pc) return true;
  const stableAtZeroHp =
    pc.hp.current <= 0 &&
    Boolean(pc.deathSaves?.stable) &&
    (pc.deathSaves?.failures ?? 0) < 3;
  return !stableAtZeroHp;
}

export const AdvanceCombatTurnInputSchema = z
  .object({
    sceneId: z.string().min(1),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type AdvanceCombatTurnInput = z.infer<
  typeof AdvanceCombatTurnInputSchema
>;

export interface RepeatSaveOutcome {
  targetId: string;
  targetName: string;
  effectSlug: string;
  ability: Ability;
  dc: number;
  naturalRoll: number;
  modifier: number;
  total: number;
  saved: boolean;
  conditionApplied?: Condition5e;
}

export type AdvanceCombatTurnResult =
  | {
      ok: true;
      combat: CombatState;
      previousCombatant: Combatant;
      activeCombatant: Combatant;
      round: number;
      roundAdvanced: boolean;
      expiredEffects: ExpiredEffectSummary[];
      repeatSaves: RepeatSaveOutcome[];
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code:
        | 'INVALID_INPUT'
        | 'INVALID_SCENE'
        | 'NO_ACTIVE_COMBAT'
        | 'NO_ACTIVE_COMBATANTS'
        | 'ALL_PCS_DEFEATED';
      messageEs: string;
      expectedMode?: RollMode;
      expectedDieCount?: number;
    };

export function advanceCombatTurn(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): AdvanceCombatTurnResult {
  const parsed = AdvanceCombatTurnInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en combat_next_turn: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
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

  if (!state.combat || !state.combat.active) {
    return {
      ok: false,
      code: 'NO_ACTIVE_COMBAT',
      messageEs: 'No hay ningún combate activo para avanzar el turno.',
    };
  }

  const count = state.combat.combatants.length;
  if (count === 0) {
    return {
      ok: false,
      code: 'NO_ACTIVE_COMBATANTS',
      messageEs: 'No hay combatientes en el combate actual.',
    };
  }

  const currentIdx = state.combat.turnIndex;
  const previousCombatant = state.combat.combatants[currentIdx]!;

  let nextIdx = -1;
  for (let step = 1; step <= count; step += 1) {
    const candidateIdx = (currentIdx + step) % count;
    const candidate = state.combat.combatants[candidateIdx];
    if (candidate && isEligibleTurnCombatant(state, candidate)) {
      nextIdx = candidateIdx;
      break;
    }
  }

  const pcsInCombat = state.combat.combatants.filter((c) => c.kind === 'pc');
  const hasActiveAlly = state.combat.combatants.some(
    (c) => c.kind === 'ally' && isEligibleTurnCombatant(state, c),
  );
  if (
    pcsInCombat.length > 0 &&
    pcsInCombat.every((c) => !isEligibleTurnCombatant(state, c)) &&
    !hasActiveAlly
  ) {
    return {
      ok: false,
      code: 'ALL_PCS_DEFEATED',
      messageEs:
        'Todos los personajes jugadores están derrotados. Finalizá el combate con combat_end y narrá el desenlace.',
    };
  }

  if (nextIdx < 0) {
    return {
      ok: false,
      code: 'NO_ACTIVE_COMBATANTS',
      messageEs: 'Todos los combatientes están derrotados. Finalizá el combate con combat_end.',
    };
  }

  const roundAdvanced = nextIdx <= currentIdx;
  const nextRound = roundAdvanced ? state.combat.round + 1 : state.combat.round;

  const nextCombat = cloneCombatStateLocal(state.combat);
  nextCombat.turnIndex = nextIdx;
  nextCombat.round = nextRound;
  delete nextCombat.pendingOpportunityAttacks;
  // `board.lastAoeOverlay` se conserva hasta que otro AoE lo reemplace: el DM suele
  // encadenar el conjuro con `combat_next_turn` en el mismo turno y el Tablero debe
  // seguir mostrando la última plantilla (el campo es "last", no "current turn").

  const activeCombatant = nextCombat.combatants[nextIdx]!;
  const tick = tickCombatEffects(state, {
    previousCombatant,
    activeCombatant,
  });
  if (tick.conditionsRemoved.length > 0) {
    for (const rem of tick.conditionsRemoved) {
      const comb = nextCombat.combatants.find(
        (c) => c.actorId === rem.actorId || c.id === rem.actorId,
      );
      if (comb?.conditions) {
        comb.conditions = comb.conditions.filter((c) => c !== rem.condition);
      }
    }
  }

  // Salvaciones repetidas al expirar una etapa (SRD 5.2.1 *Sleep*): se resuelven
  // acá porque `tickCombatEffects` no tiene RNG. Si falla, el efecto cambia de
  // condición y conserva la concentración del lanzador; si supera, termina.
  const repeatSaveOutcomes: RepeatSaveOutcome[] = [];
  const extraEffectsRemoved: Array<{ targetId: string; effectId: string }> = [];
  const extraEffectsAdded: Array<{ targetId: string; effect: ActiveEffect }> = [];
  const extraConditionsRemoved: Array<{
    actorId: string;
    condition: Condition5e;
  }> = [];
  const extraConditionsAdded: Array<{
    actorId: string;
    condition: Condition5e;
  }> = [];
  for (const trigger of tick.repeatSaveTriggers) {
    const ef = trigger.effect;
    const rs = ef.repeatSave;
    if (!rs) continue;
    const combRef = state.combat.combatants.find(
      (c) => c.id === trigger.targetId || c.actorId === trigger.targetId,
    );
    const charRef =
      state.characters[trigger.targetId] ??
      (combRef?.actorId ? state.characters[combRef.actorId] : undefined);
    const modifier = charRef
      ? getSavingThrowModifier(charRef, rs.ability, state.ruleset).totalMod
      : combRef
        ? evaluateNonPcSaveMod(combRef, rs.ability)
        : 0;
    const roll = rollD20(ctx.rng, 'normal');
    const total = roll.chosen + modifier;
    const saved = total >= rs.dc;

    extraEffectsRemoved.push({ targetId: trigger.targetId, effectId: ef.id });
    if (ef.linkedCondition) {
      extraConditionsRemoved.push({
        actorId: trigger.targetId,
        condition: ef.linkedCondition,
      });
    }
    const nextCombRef = nextCombat.combatants.find(
      (c) => c.id === trigger.targetId || c.actorId === trigger.targetId,
    );
    if (nextCombRef) {
      nextCombRef.activeEffects = (nextCombRef.activeEffects ?? []).filter(
        (e) => e.id !== ef.id,
      );
      if (
        ef.linkedCondition &&
        nextCombRef.conditions?.includes(ef.linkedCondition) &&
        !(nextCombRef.activeEffects ?? []).some(
          (e) => e.linkedCondition === ef.linkedCondition,
        )
      ) {
        nextCombRef.conditions = nextCombRef.conditions.filter(
          (c) => c !== ef.linkedCondition,
        );
      }
    }

    if (!saved) {
      const nextEffect: ActiveEffect = {
        ...ef,
        id: ctx.createId(),
        linkedCondition: rs.failCondition,
        durationRounds: rs.failDurationRounds,
        remainingRounds: rs.failDurationRounds,
        expiryTiming: 'end_of_owner_turn',
      };
      delete nextEffect.repeatSave;
      extraEffectsAdded.push({
        targetId: trigger.targetId,
        effect: nextEffect,
      });
      extraConditionsAdded.push({
        actorId: trigger.targetId,
        condition: rs.failCondition,
      });
      if (nextCombRef) {
        nextCombRef.activeEffects = [
          ...(nextCombRef.activeEffects ?? []),
          nextEffect,
        ];
        const conds = new Set(nextCombRef.conditions ?? []);
        conds.add(rs.failCondition);
        nextCombRef.conditions = Array.from(conds);
      }
    }

    repeatSaveOutcomes.push({
      targetId: trigger.targetId,
      targetName: trigger.targetName,
      effectSlug: ef.slug,
      ability: rs.ability,
      dc: rs.dc,
      naturalRoll: roll.chosen,
      modifier,
      total,
      saved,
      ...(saved ? {} : { conditionApplied: rs.failCondition }),
    });
  }

  const removedEffectIds = new Set<string>(
    tick.effectsRemoved
      .filter(
        (r) =>
          r.targetId === activeCombatant.id ||
          (activeCombatant.actorId !== undefined &&
            r.targetId === activeCombatant.actorId),
      )
      .map((r) => r.effectId),
  );
  const removedConditions = new Set<Condition5e>(
    tick.conditionsRemoved
      .filter(
        (r) =>
          r.actorId === activeCombatant.id ||
          (activeCombatant.actorId !== undefined &&
            r.actorId === activeCombatant.actorId),
      )
      .map((r) => r.condition),
  );
  resetCombatantTurnEconomy(activeCombatant, state, {
    ...(removedEffectIds.size > 0 ? { removedEffectIds } : {}),
    ...(removedConditions.size > 0 ? { removedConditions } : {}),
  });

  const nextSeq = state.lastSeq + 1;
  const mergedEffectsRemoved = [...tick.effectsRemoved, ...extraEffectsRemoved];
  const mergedConditionsRemoved = [
    ...tick.conditionsRemoved,
    ...extraConditionsRemoved,
  ];
  const stateDelta: GameStateDelta = {
    combat: nextCombat,
    ...(tick.effectsUpdated.length > 0
      ? { effectsUpdated: tick.effectsUpdated }
      : {}),
    ...(mergedEffectsRemoved.length > 0
      ? { effectsRemoved: mergedEffectsRemoved }
      : {}),
    ...(extraEffectsAdded.length > 0
      ? { effectsAdded: extraEffectsAdded }
      : {}),
    ...(mergedConditionsRemoved.length > 0
      ? { conditionsRemoved: mergedConditionsRemoved }
      : {}),
    ...(extraConditionsAdded.length > 0
      ? { conditionsAdded: extraConditionsAdded }
      : {}),
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'COMBAT_TURN_ADVANCED',
    source: 'engine',
    visibility: input.visibility ?? 'public',
    actor: activeCombatant.id,
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      sceneId: input.sceneId,
      previousCombatantId: previousCombatant.id,
      activeCombatantId: activeCombatant.id,
      activeCombatantName: activeCombatant.name,
      turnIndex: nextIdx,
      round: nextRound,
      roundAdvanced,
      ...(tick.expiredEffects.length > 0
        ? { expiredEffects: tick.expiredEffects }
        : {}),
      ...(repeatSaveOutcomes.length > 0
        ? { repeatSaves: repeatSaveOutcomes }
        : {}),
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    combat: nextState.combat!,
    previousCombatant,
    activeCombatant,
    round: nextRound,
    roundAdvanced,
    expiredEffects: tick.expiredEffects,
    repeatSaves: repeatSaveOutcomes,
    event,
    nextState,
  };
}

// ---------- resolveCombatDisposition ----------

export const ResolveCombatDispositionInputSchema = z
  .object({
    sceneId: z.string().min(1),
    combatantId: z.string().min(1),
    disposition: z.enum(['ally', 'neutral', 'enemy']),
    reasonEs: z.string().min(1).max(300).optional(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type ResolveCombatDispositionInput = z.infer<
  typeof ResolveCombatDispositionInputSchema
>;

export type ResolveCombatDispositionResult =
  | {
      ok: true;
      combatantId: string;
      combatantName: string;
      previousKind: CombatantKind;
      disposition: 'ally' | 'neutral' | 'enemy';
      allEnemiesDefeated: boolean;
      combat: CombatState;
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code:
        | 'INVALID_INPUT'
        | 'INVALID_SCENE'
        | 'NO_ACTIVE_COMBAT'
        | 'UNKNOWN_COMBATANT'
        | 'INVALID_TARGET'
        | 'COMBATANT_DEFEATED';
      messageEs: string;
      expectedMode?: RollMode;
      expectedDieCount?: number;
    };

export function resolveCombatDisposition(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveCombatDispositionResult {
  const parsed = ResolveCombatDispositionInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en combat_disposition: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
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

  if (!state.combat || !state.combat.active) {
    return {
      ok: false,
      code: 'NO_ACTIVE_COMBAT',
      messageEs: 'No hay ningún combate activo.',
    };
  }

  const idx = findCombatantIndex(state.combat.combatants, input.combatantId);
  if (idx < 0) {
    return {
      ok: false,
      code: 'UNKNOWN_COMBATANT',
      messageEs: `El combatiente "${input.combatantId}" no participa en el combate actual.`,
    };
  }

  const target = state.combat.combatants[idx]!;
  if (target.kind === 'pc') {
    return {
      ok: false,
      code: 'INVALID_TARGET',
      messageEs: `No se puede cambiar el bando de un personaje jugador ("${target.name}").`,
    };
  }

  if (target.defeated) {
    return {
      ok: false,
      code: 'COMBATANT_DEFEATED',
      messageEs: `"${target.name}" ya está derrotado.`,
    };
  }

  const previousKind = target.kind;
  const nextCombat = cloneCombatStateLocal(state.combat);
  nextCombat.combatants[idx]!.kind = input.disposition;

  // Si el combatiente activo pasa a neutral, saltamos al siguiente combatiente
  // elegible usando el mismo helper que `advanceCombatTurn` (nunca dejamos el turno
  // en un PJ inconsciente estable ni en un neutral). Si no hay nadie elegible el
  // `turnIndex` queda donde está y el evento se resuelve igual (guía determinista).
  if (input.disposition === 'neutral' && nextCombat.turnIndex === idx) {
    const count = nextCombat.combatants.length;
    for (let step = 1; step <= count; step += 1) {
      const candidateIdx = (idx + step) % count;
      const candidate = nextCombat.combatants[candidateIdx];
      if (candidate && candidateIdx !== idx && isEligibleTurnCombatant(state, candidate)) {
        nextCombat.turnIndex = candidateIdx;
        break;
      }
    }
  }

  const allEnemiesDefeated = !nextCombat.combatants.some(
    (c) => c.kind === 'enemy' && !c.defeated,
  );
  const nextSeq = state.lastSeq + 1;
  const npcChange = buildNpcCombatDispositionChange(state, {
    combatantId: target.id,
    combatantName: target.name,
    disposition: input.disposition,
    reasonEs: input.reasonEs ?? null,
    sceneId: input.sceneId,
    nextSeq,
  });
  const stateDelta: GameStateDelta = {
    combat: nextCombat,
    npcChanges: [npcChange],
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'COMBAT_DISPOSITION_CHANGED',
    source: 'engine',
    visibility: input.visibility ?? 'public',
    actor: target.id,
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      sceneId: input.sceneId,
      combatantId: target.id,
      combatantName: target.name,
      previousKind,
      disposition: input.disposition,
      reasonEs: input.reasonEs ?? null,
      allEnemiesDefeated,
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    combatantId: target.id,
    combatantName: target.name,
    previousKind,
    disposition: input.disposition,
    allEnemiesDefeated,
    combat: nextState.combat!,
    event,
    nextState,
  };
}

// ---------- endCombat ----------

export const CombatOutcomeSchema = z.enum(['victory', 'fled', 'truce']);
export type CombatOutcome = z.infer<typeof CombatOutcomeSchema>;

export const EndCombatInputSchema = z
  .object({
    sceneId: z.string().min(1),
    outcome: CombatOutcomeSchema.optional(),
    reason: z.string().min(1).optional(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type EndCombatInput = z.infer<typeof EndCombatInputSchema>;

export type EndCombatResult =
  | {
      ok: true;
      outcome: CombatOutcome | null;
      reason: string | null;
      roundsElapsed: number;
      enemyXpTotal?: number;
      expiredEffects: ExpiredEffectSummary[];
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code: 'INVALID_INPUT' | 'INVALID_SCENE' | 'NO_ACTIVE_COMBAT';
      messageEs: string;
      expectedMode?: RollMode;
      expectedDieCount?: number;
    };

export function endCombat(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
  options?: { bestiary?: readonly AdventureCreature[] },
): EndCombatResult {
  const parsed = EndCombatInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en combat_end: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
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

  if (!state.combat || !state.combat.active) {
    return {
      ok: false,
      code: 'NO_ACTIVE_COMBAT',
      messageEs: 'No hay ningún combate activo para finalizar.',
    };
  }

  const roundsElapsed = state.combat.round;
  const enemyXpTotal =
    input.outcome === 'victory'
      ? calculateCombatXpReward(state.combat, options?.bestiary)
      : undefined;
  const purge = collectCombatEndPurge(state);
  const nextSeq = state.lastSeq + 1;
  const stateDelta: GameStateDelta = {
    combat: null,
    ...(purge.effectsRemoved.length > 0
      ? { effectsRemoved: purge.effectsRemoved }
      : {}),
    ...(purge.conditionsRemoved.length > 0
      ? { conditionsRemoved: purge.conditionsRemoved }
      : {}),
    ...(input.outcome
      ? {
          flagsSet: {
            'combat:lastOutcome': input.outcome,
            [`combat:${input.sceneId}:outcome`]: input.outcome,
          },
        }
      : {}),
  };

  const firstPcId = Object.keys(state.characters)[0] ?? 'system';
  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'COMBAT_ENDED',
    source: 'engine',
    visibility: input.visibility ?? 'public',
    actor: firstPcId,
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      sceneId: input.sceneId,
      outcome: input.outcome ?? null,
      reason: input.reason ?? null,
      roundsElapsed,
      ...(enemyXpTotal !== undefined ? { enemyXpTotal } : {}),
      ...(purge.expiredEffects.length > 0
        ? { expiredEffects: purge.expiredEffects }
        : {}),
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    outcome: input.outcome ?? null,
    reason: input.reason ?? null,
    roundsElapsed,
    ...(enemyXpTotal !== undefined ? { enemyXpTotal } : {}),
    expiredEffects: purge.expiredEffects,
    event,
    nextState,
  };
}

// ---------- 9C-1: Standard Combat Actions (Dodge/Dash/Disengage/Help/Hide/Ready/Grapple/Shove) ----------

export const StandardCombatActionSchema = z.enum([
  'dodge',
  'dash',
  'disengage',
  'help',
  'hide',
  'ready',
  'grapple',
  'shove',
]);
export type StandardCombatAction = z.infer<typeof StandardCombatActionSchema>;

export const ResolveCombatActionInputSchema = z
  .object({
    sceneId: z.string().min(1),
    actorId: z.string().min(1),
    action: StandardCombatActionSchema,
    targetId: z.string().min(1).optional(),
    actionCost: CombatActionCostSchema.optional(),
    helpKind: z.enum(['attack', 'ability_check']).optional(),
    dc: z.number().int().min(1).max(40).optional(),
    readyTriggerEs: z.string().trim().min(1).max(200).optional(),
    shoveMode: z.enum(['prone', 'push']).optional(),
    saveAbility: z.enum(['str', 'dex']).optional(),
    enforceRange: z.boolean().optional(),
    declared: z
      .object({
        dieResults: z.array(z.number().int().min(1).max(20)).min(1).max(2),
      })
      .strict()
      .optional(),
    reason: z.string().trim().max(500).optional(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type ResolveCombatActionInput = z.infer<
  typeof ResolveCombatActionInputSchema
>;

export type CombatActionErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_SCENE'
  | 'NO_ACTIVE_COMBAT'
  | 'UNKNOWN_COMBATANT'
  | 'COMBATANT_DEFEATED'
  | 'ATTACKER_INCAPACITATED'
  | 'TARGET_REQUIRED'
  | 'INVALID_TARGET'
  | 'OUT_OF_RANGE'
  | 'WRONG_MODE'
  | 'IMPOSSIBLE_DIE'
  | ActionEconomyErrorCode;

export type ResolveCombatActionResult =
  | {
      ok: true;
      action: StandardCombatAction;
      actorId: string;
      actorName: string;
      targetId?: string;
      targetName?: string;
      summaryEs: string;
      movementAddedFeet?: number;
      movementRemainingAfter?: number;
      checkResult?: {
        skill: 'stealth';
        dc: number;
        rolls: number[];
        naturalRoll: number;
        modifier: number;
        total: number;
        success: boolean;
      };
      saveResult?: {
        ability: 'str' | 'dex';
        dc: number;
        rolls: number[];
        naturalRoll: number;
        modifier: number;
        total: number;
        saved: boolean;
      };
      conditionApplied?: Condition5e;
      pushedToCoord?: string;
      pushedFeet?: number;
      effectLabelEs?: string;
      attacksPerAction: number;
      attacksRemaining: number;
      combat: CombatState;
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code: CombatActionErrorCode;
      messageEs: string;
      expectedMode?: RollMode;
      expectedDieCount?: number;
    };

export function getStandFromProneCostFeet(actor: {
  speed: number;
  features?: readonly { id: string }[];
}): number {
  if ((actor.features ?? []).some((f) => f.id === 'athlete')) {
    return 5;
  }
  return Math.max(5, Math.floor(actor.speed / 2));
}

export function resolveCombatAction(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveCombatActionResult {
  const parsed = ResolveCombatActionInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en combat_action: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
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
  if (!state.combat || !state.combat.active) {
    return {
      ok: false,
      code: 'NO_ACTIVE_COMBAT',
      messageEs: 'No hay ningún combate activo.',
    };
  }

  const actorIdx = findCombatantIndex(state.combat.combatants, input.actorId);
  if (actorIdx < 0) {
    return {
      ok: false,
      code: 'UNKNOWN_COMBATANT',
      messageEs: `El combatiente "${input.actorId}" no participa en el combate actual.`,
    };
  }

  const actor = state.combat.combatants[actorIdx]!;
  if (actor.defeated) {
    return {
      ok: false,
      code: 'COMBATANT_DEFEATED',
      messageEs: `"${actor.name}" está derrotado y no puede actuar.`,
    };
  }

  const actorChar =
    actor.kind === 'pc' && actor.actorId
      ? state.characters[actor.actorId]
      : undefined;
  const actorCondEffects = actorChar
    ? getConditionPenalty(actorChar, state.ruleset)
    : getConditionsEffects(actor.conditions ?? [], 0);
  if (actorCondEffects.isIncapacitated) {
    return {
      ok: false,
      code: 'ATTACKER_INCAPACITATED',
      messageEs: `"${actor.name}" está incapacitado y no puede realizar acciones.`,
    };
  }

  const actionCost: CombatActionCost = input.actionCost ?? 'action';
  if (actionCost === 'bonus_action') {
    const feats = actorChar?.features ?? [];
    const hasCunning = feats.some((f) => f.id === 'cunning_action');
    const hasFastHands = feats.some((f) => f.id === 'fast_hands');
    const isCunningAction =
      input.action === 'dash' ||
      input.action === 'disengage' ||
      input.action === 'hide';
    const allowedBonus =
      (isCunningAction && hasCunning) ||
      (input.action === 'help' && hasFastHands);
    if (!allowedBonus) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        messageEs: `"${input.action}" no puede ejecutarse como Acción Adicional sin Acción astuta (Pícaro Nv. 2) o Manos rápidas (Ladrón Nv. 3).`,
      };
    }
  }
  const replacesAttack =
    (input.action === 'grapple' || input.action === 'shove') &&
    actionCost === 'action';
  const econCheck = replacesAttack
    ? validateCombatAttackAction(actor)
    : validateCombatActionEconomy(actor, actionCost);
  if (!econCheck.ok) {
    return { ok: false, code: econCheck.code, messageEs: econCheck.messageEs };
  }

  const actorOwnerId = actorChar?.id ?? actor.id;
  let targetIdx = -1;
  let target: Combatant | undefined;
  let targetChar: Character | undefined;
  if (input.targetId) {
    targetIdx = findCombatantIndex(state.combat.combatants, input.targetId);
    if (targetIdx < 0) {
      return {
        ok: false,
        code: 'UNKNOWN_COMBATANT',
        messageEs: `El objetivo "${input.targetId}" no participa en el combate actual.`,
      };
    }
    target = state.combat.combatants[targetIdx]!;
    if (target.defeated) {
      return {
        ok: false,
        code: 'COMBATANT_DEFEATED',
        messageEs: `"${target.name}" ya está derrotado.`,
      };
    }
    if (target.id === actor.id) {
      return {
        ok: false,
        code: 'INVALID_TARGET',
        messageEs: `"${actor.name}" no puede usar ${input.action} sobre sí mismo.`,
      };
    }
    targetChar =
      target.kind === 'pc' && target.actorId
        ? state.characters[target.actorId]
        : undefined;
  }

  if (
    (input.action === 'help' ||
      input.action === 'grapple' ||
      input.action === 'shove') &&
    !target
  ) {
    return {
      ok: false,
      code: 'TARGET_REQUIRED',
      messageEs: `La acción "${input.action}" requiere indicar un objetivo (targetId).`,
    };
  }

  // Hide: hybrid PC must provide declared d20
  if (
    input.action === 'hide' &&
    actorChar?.rollAuthority === 'player-declared' &&
    !input.declared
  ) {
    return {
      ok: false,
      code: 'WRONG_MODE',
      messageEs: `"${actorChar.name}" declara sus tiradas en modo híbrido: pedí su d20 de Sigilo antes de resolver Esconderse.`,
    };
  }

  // Range check for grapple/shove when enforced
  const shouldEnforceRange =
    input.enforceRange ?? Boolean(state.combat.board?.enforceRange);
  if (
    (input.action === 'grapple' || input.action === 'shove') &&
    target &&
    shouldEnforceRange &&
    actor.position &&
    target.position
  ) {
    const dist = measureGridDistance(actor.position, target.position);
    if (dist.feet > 5) {
      return {
        ok: false,
        code: 'OUT_OF_RANGE',
        messageEs: `${target.name} está demasiado lejos para ${input.action === 'grapple' ? 'agarrar' : 'empujar'} (${dist.metersLabelEs}; alcance: 1,5 m).`,
      };
    }
  }

  const nextCombat = cloneCombatStateLocal(state.combat);
  const nextActor = nextCombat.combatants[actorIdx]!;
  if (replacesAttack) {
    consumeCombatAttackAction(nextActor);
  } else {
    consumeCombatActionEconomy(nextActor, actionCost);
  }

  const effectsAdded: Array<{ targetId: string; effect: ActiveEffect }> = [];
  const effectsRemoved: Array<{ targetId: string; effectId: string }> = [];
  const conditionsAdded: Array<{ actorId: string; condition: Condition5e }> = [];
  let movementAddedFeet: number | undefined;
  let movementRemainingAfter: number | undefined;
  let checkResult:
    | {
        skill: 'stealth';
        dc: number;
        rolls: number[];
        naturalRoll: number;
        modifier: number;
        total: number;
        success: boolean;
      }
    | undefined;
  let saveResult:
    | {
        ability: 'str' | 'dex';
        dc: number;
        rolls: number[];
        naturalRoll: number;
        modifier: number;
        total: number;
        saved: boolean;
      }
    | undefined;
  let conditionApplied: Condition5e | undefined;
  let pushedToCoord: string | undefined;
  let pushedFeet: number | undefined;
  let effectLabelEs: string | undefined;
  let summaryEs = '';
  let dieResults: number[] | null = null;

  switch (input.action) {
    case 'dash': {
      const extraFeet = getCombatantEffectiveSpeed(actor, state);
      const currentRem = nextActor.movementRemaining ?? extraFeet;
      nextActor.movementRemaining = currentRem + extraFeet;
      movementAddedFeet = extraFeet;
      movementRemainingAfter = nextActor.movementRemaining;
      const addedLabel = `${(extraFeet / 5) * 1.5}`.replace('.', ',');
      const totalLabel = `${(nextActor.movementRemaining / 5) * 1.5}`.replace('.', ',');
      summaryEs = `${actor.name} usa Correr (Dash) y gana +${addedLabel} m de movimiento (total disponible: ${totalLabel} m).`;
      break;
    }

    case 'dodge': {
      const effect = buildCombatActionEffect({
        action: 'dodge',
        effectId: ctx.createId(),
        sourceActorId: actorOwnerId,
      });
      effectsAdded.push({ targetId: actorOwnerId, effect });
      effectLabelEs = effect.labelEs;
      summaryEs = `${actor.name} usa Esquivar (Dodge): ataques en su contra con desventaja y ventaja en salvaciones de DES hasta su próximo turno.`;
      break;
    }

    case 'disengage': {
      const effect = buildCombatActionEffect({
        action: 'disengage',
        effectId: ctx.createId(),
        sourceActorId: actorOwnerId,
      });
      effectsAdded.push({ targetId: actorOwnerId, effect });
      effectLabelEs = effect.labelEs;
      summaryEs = `${actor.name} usa Retirarse (Disengage): su movimiento no provoca ataques de oportunidad hasta el fin del turno.`;
      break;
    }

    case 'ready': {
      const effect = buildCombatActionEffect({
        action: 'ready',
        effectId: ctx.createId(),
        sourceActorId: actorOwnerId,
        readyTriggerEs: input.readyTriggerEs,
      });
      effectsAdded.push({ targetId: actorOwnerId, effect });
      effectLabelEs = effect.labelEs;
      summaryEs = `${actor.name} prepara una acción (${input.readyTriggerEs ?? 'al activarse el disparador'}).`;
      break;
    }

    case 'help': {
      const tgt = target!;
      const targetOwnerId = targetChar?.id ?? tgt.id;
      const actorFriendly = actor.kind === 'pc' || actor.kind === 'ally';
      const targetFriendly = tgt.kind === 'pc' || tgt.kind === 'ally';
      const helpKind: 'attack' | 'ability_check' =
        input.helpKind ?? (actorFriendly !== targetFriendly ? 'attack' : 'ability_check');
      const effect = buildCombatActionEffect({
        action: 'help',
        effectId: ctx.createId(),
        sourceActorId: actorOwnerId,
        helpKind,
      });
      effectsAdded.push({ targetId: targetOwnerId, effect });
      effectLabelEs = effect.labelEs;
      summaryEs =
        helpKind === 'attack'
          ? `${actor.name} usa Ayudar contra ${tgt.name}: el próximo ataque contra ${tgt.name} tendrá ventaja.`
          : `${actor.name} usa Ayudar en favor de ${tgt.name}: tendrá ventaja en su próxima prueba.`;
      break;
    }

    case 'hide': {
      const dc = input.dc ?? 15;
      const tags = buildRollTags({
        kind: 'check',
        skill: 'stealth',
        ability: 'dex',
        conditions: actorChar?.conditions ?? actor.conditions ?? [],
        inCombat: true,
        sceneId: input.sceneId,
      });
      const modRes = actorChar
        ? getCheckModifier(actorChar, 'stealth', state.ruleset, {
            rng: ctx.rng,
            tags,
          })
        : resolveModifiers({
            baseModifiers: [
              {
                slug: 'skill:stealth',
                labelEs: 'Sigilo',
                target: 'check',
                value:
                  actor.skills?.stealth ??
                  getAbilityModifier(actor.abilities?.dex ?? 10),
                type: 'untyped',
              },
            ],
            activeEffects: actor.activeEffects,
            target: 'check',
            tags,
            rng: ctx.rng,
          });
      for (const id of modRes.consumedEffectIds) {
        effectsRemoved.push({ targetId: actorOwnerId, effectId: id });
      }
      const effectiveMode = resolveRollMode({
        requested: 'normal',
        hasAdvantage: modRes.grantsAdvantage,
        hasDisadvantage:
          modRes.imposesDisadvantage ||
          (!actorChar && actorCondEffects.imposesDisadvantageOnChecks),
      });
      let rolls: number[];
      let chosen: number;
      if (input.declared) {
        const expected = effectiveMode === 'normal' ? 1 : 2;
        if (input.declared.dieResults.length !== expected) {
          return {
            ok: false,
            code: 'IMPOSSIBLE_DIE',
            messageEs: `Se esperaban ${expected} dado(s) d20 para Sigilo (${effectiveMode}).`,
          };
        }
        rolls = [...input.declared.dieResults];
        const first = rolls[0]!;
        const second = rolls[1] ?? first;
        chosen =
          effectiveMode === 'advantage'
            ? Math.max(first, second)
            : effectiveMode === 'disadvantage'
              ? Math.min(first, second)
              : first;
      } else {
        const r = rollD20(ctx.rng, effectiveMode);
        rolls = r.rolls;
        chosen = r.chosen;
      }
      dieResults = rolls;
      const total = chosen + modRes.totalMod;
      const success = total >= dc;
      checkResult = {
        skill: 'stealth',
        dc,
        rolls,
        naturalRoll: chosen,
        modifier: modRes.totalMod,
        total,
        success,
      };
      if (success) {
        const effect = buildCombatActionEffect({
          action: 'hide',
          effectId: ctx.createId(),
          sourceActorId: actorOwnerId,
        });
        effectsAdded.push({ targetId: actorOwnerId, effect });
        conditionsAdded.push({ actorId: actorOwnerId, condition: 'invisible' });
        if (!actorChar) {
          const conds = new Set(nextActor.conditions ?? []);
          conds.add('invisible');
          nextActor.conditions = Array.from(conds);
        } else {
          const conds = new Set(nextActor.conditions ?? []);
          conds.add('invisible');
          nextActor.conditions = Array.from(conds);
        }
        effectLabelEs = effect.labelEs;
        summaryEs = `${actor.name} logra esconderse (Sigilo ${total} vs CD ${dc}) y queda invisible hasta atacar o ser descubierto.`;
      } else {
        summaryEs = `${actor.name} intenta esconderse pero no lo logra (Sigilo ${total} vs CD ${dc}).`;
      }
      break;
    }

    case 'grapple':
    case 'shove': {
      const tgt = target!;
      const targetOwnerId = targetChar?.id ?? tgt.id;
      const nextTarget = nextCombat.combatants[targetIdx]!;
      const strMod = actorChar
        ? getAbilityModifier(actorChar.abilities.str)
        : getAbilityModifier(actor.abilities?.str ?? 10);
      const profBonus = actorChar
        ? getProficiencyBonus(actorChar.level)
        : crToProficiencyBonus(actor.cr);
      const dc = 8 + strMod + profBonus;

      const strSaveMod = targetChar
        ? getSavingThrowModifier(targetChar, 'str', state.ruleset).totalMod
        : evaluateNonPcSaveMod(tgt, 'str');
      const dexSaveMod = targetChar
        ? getSavingThrowModifier(targetChar, 'dex', state.ruleset).totalMod
        : evaluateNonPcSaveMod(tgt, 'dex');
      const chosenAbility: 'str' | 'dex' =
        input.saveAbility ?? (dexSaveMod > strSaveMod ? 'dex' : 'str');
      const saveTags = buildRollTags({
        kind: 'save',
        ability: chosenAbility,
        conditions: targetChar?.conditions ?? tgt.conditions ?? [],
        inCombat: true,
        sceneId: input.sceneId,
      });
      const targetCondEff = targetChar
        ? getConditionPenalty(targetChar, state.ruleset)
        : getConditionsEffects(tgt.conditions ?? [], 0);
      const saveModRes = targetChar
        ? getSavingThrowModifier(targetChar, chosenAbility, state.ruleset, {
            rng: ctx.rng,
            tags: saveTags,
          })
        : resolveModifiers({
            baseModifiers: [
              {
                slug: `save:${chosenAbility}`,
                labelEs: `Salvación ${chosenAbility.toUpperCase()}`,
                target: 'save',
                value: evaluateNonPcSaveMod(tgt, chosenAbility),
                type: 'untyped',
              },
            ],
            activeEffects: tgt.activeEffects,
            target: 'save',
            tags: saveTags,
            rng: ctx.rng,
          });
      for (const id of saveModRes.consumedEffectIds) {
        effectsRemoved.push({ targetId: targetOwnerId, effectId: id });
      }
      const autoFail = targetCondEff.autoFailStrDexSaves;
      const saveMode = resolveRollMode({
        requested: 'normal',
        hasAdvantage: saveModRes.grantsAdvantage,
        hasDisadvantage:
          saveModRes.imposesDisadvantage ||
          (chosenAbility === 'dex' && targetCondEff.disadvantageOnDexSaves),
      });
      const roll = autoFail
        ? { rolls: [1], chosen: 1 }
        : rollD20(ctx.rng, saveMode);
      dieResults = roll.rolls;
      const total = autoFail ? 0 : roll.chosen + saveModRes.totalMod;
      const saved = !autoFail && total >= dc;
      saveResult = {
        ability: chosenAbility,
        dc,
        rolls: roll.rolls,
        naturalRoll: roll.chosen,
        modifier: saveModRes.totalMod,
        total,
        saved,
      };

      if (saved) {
        summaryEs = `${tgt.name} resiste el ${input.action === 'grapple' ? 'agarre' : 'empujón'} de ${actor.name} (salvación ${chosenAbility.toUpperCase()} ${total} vs CD ${dc}).`;
      } else if (input.action === 'grapple') {
        const targetImmune = (tgt.conditionImmunities ?? []).some(
          (c) => c.toLowerCase() === 'grappled',
        );
        if (targetImmune) {
          summaryEs = `${tgt.name} falla la salvación (${total} vs CD ${dc}), pero es inmune a la condición agarrado.`;
        } else {
          const effect = buildCombatActionEffect({
            action: 'grapple',
            effectId: ctx.createId(),
            sourceActorId: actorOwnerId,
          });
          effectsAdded.push({ targetId: targetOwnerId, effect });
          conditionsAdded.push({ actorId: targetOwnerId, condition: 'grappled' });
          const conds = new Set(nextTarget.conditions ?? []);
          conds.add('grappled');
          nextTarget.conditions = Array.from(conds);
          nextTarget.movementRemaining = 0;
          conditionApplied = 'grappled';
          effectLabelEs = effect.labelEs;
          summaryEs = `${actor.name} agarra a ${tgt.name} (salvación ${chosenAbility.toUpperCase()} ${total} vs CD ${dc}): velocidad 0.`;
        }
      } else {
        const shoveMode = input.shoveMode ?? 'prone';
        if (shoveMode === 'prone') {
          const targetImmune = (tgt.conditionImmunities ?? []).some(
            (c) => c.toLowerCase() === 'prone',
          );
          if (targetImmune) {
            summaryEs = `${tgt.name} falla la salvación (${total} vs CD ${dc}), pero es inmune a quedar derribado.`;
          } else {
            conditionsAdded.push({ actorId: targetOwnerId, condition: 'prone' });
            const conds = new Set(nextTarget.conditions ?? []);
            conds.add('prone');
            nextTarget.conditions = Array.from(conds);
            conditionApplied = 'prone';
            summaryEs = `${actor.name} derriba a ${tgt.name} (salvación ${chosenAbility.toUpperCase()} ${total} vs CD ${dc}): condición derribado.`;
          }
        } else {
          let moved = false;
          if (actor.position && tgt.position) {
            const dx = Math.sign(tgt.position.x - actor.position.x);
            const dy = Math.sign(tgt.position.y - actor.position.y);
            if (dx !== 0 || dy !== 0) {
              const cx = tgt.position.x + dx;
              const cy = tgt.position.y + dy;
              const cols = nextCombat.board?.cols;
              const rows = nextCombat.board?.rows;
              const tiles = nextCombat.board?.tiles;
              const inBounds =
                cx >= 0 &&
                cy >= 0 &&
                (cols === undefined || cx < cols) &&
                (rows === undefined || cy < rows);
              const blocked =
                !inBounds ||
                tiles?.[`${cx},${cy}`] === 'obstacle' ||
                nextCombat.combatants.some(
                  (c) =>
                    c.id !== tgt.id &&
                    !c.defeated &&
                    c.position?.x === cx &&
                    c.position?.y === cy,
                );
              if (!blocked) {
                nextTarget.position = { x: cx, y: cy };
                pushedToCoord = formatGridCoord({ x: cx, y: cy });
                pushedFeet = 5;
                moved = true;
              }
            }
          }
          summaryEs = moved
            ? `${actor.name} empuja a ${tgt.name} hasta ${pushedToCoord} (1,5 m; salvación ${chosenAbility.toUpperCase()} ${total} vs CD ${dc}).`
            : `${actor.name} empuja a ${tgt.name} (salvación ${chosenAbility.toUpperCase()} ${total} vs CD ${dc}), pero no había casilla libre detrás.`;
        }
      }
      break;
    }
  }

  const attacksPerAction = nextActor.attacksPerAction ?? 1;
  const attacksRemaining =
    nextActor.attacksRemaining ?? (nextActor.actionUsed ? 0 : attacksPerAction);

  const nextSeq = state.lastSeq + 1;
  const stateDelta: GameStateDelta = {
    combat: nextCombat,
    ...(effectsAdded.length > 0 ? { effectsAdded } : {}),
    ...(effectsRemoved.length > 0 ? { effectsRemoved } : {}),
    ...(conditionsAdded.length > 0 ? { conditionsAdded } : {}),
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'COMBAT_ACTION_TAKEN',
    source: input.declared ? 'player-declared' : 'engine',
    visibility: input.visibility ?? 'public',
    actor: actorOwnerId,
    checkId: null,
    declaredTotal: input.declared ? (checkResult?.total ?? null) : null,
    dieResults,
    payload: {
      sceneId: input.sceneId,
      round: nextCombat.round,
      action: input.action,
      actionCost,
      actorId: actor.id,
      actorName: actor.name,
      ...(target ? { targetId: target.id, targetName: target.name } : {}),
      ...(movementAddedFeet !== undefined ? { movementAddedFeet } : {}),
      ...(movementRemainingAfter !== undefined ? { movementRemainingAfter } : {}),
      ...(checkResult ? { checkResult } : {}),
      ...(saveResult ? { saveResult } : {}),
      ...(conditionApplied ? { conditionApplied } : {}),
      ...(pushedToCoord ? { pushedToCoord, pushedFeet } : {}),
      ...(effectLabelEs ? { effectLabelEs } : {}),
      summaryEs,
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);
  return {
    ok: true,
    action: input.action,
    actorId: actor.id,
    actorName: actor.name,
    ...(target ? { targetId: target.id, targetName: target.name } : {}),
    summaryEs,
    ...(movementAddedFeet !== undefined ? { movementAddedFeet } : {}),
    ...(movementRemainingAfter !== undefined ? { movementRemainingAfter } : {}),
    ...(checkResult ? { checkResult } : {}),
    ...(saveResult ? { saveResult } : {}),
    ...(conditionApplied ? { conditionApplied } : {}),
    ...(pushedToCoord ? { pushedToCoord, pushedFeet } : {}),
    ...(effectLabelEs ? { effectLabelEs } : {}),
    attacksPerAction,
    attacksRemaining,
    combat: nextState.combat!,
    event,
    nextState,
  };
}

/**
 * SRD 5.2.1 *Opportunity Attack*: convenience wrapper over `resolveCombatAttack`
 * with `actionCost: 'reaction'` and `isOpportunityAttack: true`.
 */
export function resolveOpportunityAttack(
  state: GameState,
  rawInput: {
    sceneId: string;
    attackerId: string;
    targetId: string;
    attackId?: string;
    mode?: RollMode;
    declared?: ResolveCombatAttackInput['declared'];
    visibility?: Visibility;
  },
  ctx: ResolverContext,
): ResolveCombatAttackResult {
  return resolveCombatAttack(
    state,
    {
      ...rawInput,
      actionCost: 'reaction',
      isOpportunityAttack: true,
    },
    ctx,
  );
}

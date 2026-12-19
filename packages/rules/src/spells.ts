import { z } from 'zod';
import { formatMetersLabelEs, measureGridDistance } from './board.js';
import {
  consumeCombatActionEconomy,
  doubleDiceExpression,
  evaluateNonPcSaveMod,
  validateCombatActionEconomy,
} from './combat.js';
import {
  buildRollTags,
  buildSpellActiveEffect,
  collectConcentrationPurge,
  collectSleepBreakOnDamage,
  getEffectiveAc,
  isHealingBlockedByEffects,
  resolveModifiers,
} from './effects.js';
import {
  applyDelta,
  cloneCombatState as cloneCombatLocal,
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
  resolveRollMode,
  type ConcentrationCheckOutcome,
  type DamageRelation,
} from './modifiers.js';
import { isCharacterDead } from './rest-and-death.js';
import type { ResolverContext } from './resolvers.js';
import {
  parseDiceExpression,
  RollModeSchema,
  rollD20,
  rollDice,
  type RollMode,
} from './rng.js';
import {
  AbilitySchema,
  CombatActionCostSchema,
  VisibilitySchema,
  type Ability,
  type ActionEconomyErrorCode,
  type ActiveEffect,
  type Character,
  type CombatActionCost,
  type CombatState,
  type Condition5e,
  type GameState,
} from './types.js';

export type SpellResolutionKind =
  | 'attack'
  | 'save'
  | 'auto_hit'
  | 'heal'
  | 'utility';

export interface CoreSpellSpec {
  id: string;
  nameEs: string;
  level: number;
  kind: SpellResolutionKind;
  castingAction?: CombatActionCost;
  concentration: boolean;
  attackType?: 'melee' | 'ranged';
  saveAbility?: Ability;
  halfOnSave?: boolean;
  /** Base dice expression (e.g. '1d10', '4d6', '2d8', '1d4+1'). */
  baseDice?: string;
  /** Dice added per slot level above base (e.g. '1d6', '2d8'). */
  upcastDicePerLevel?: string;
  /** Fixed number of projectiles/rays at base level (e.g. 3 for magic-missile / scorching-ray). */
  baseProjectiles?: number;
  projectilesPerUpcast?: number;
  /** Adds spellcasting modifier to healing or damage. */
  addsSpellMod?: boolean;
  /** Flat healing/HP bonus (e.g. Aid +5). */
  flatBonus?: number;
  /** SRD 5.2.1 *Aid*: suma `flatBonus` (+5 por espacio extra) a PG máximos y actuales. */
  flatBonusRaisesHpMax?: boolean;
  /** Máximo de objetivos elegidos (p. ej. Auxilio: hasta 3 criaturas). */
  maxTargets?: number;
  /** SRD 5.2.1 *Eldritch Blast*: 1 rayo base; 2/3/4 rayos a Nv. 5/11/17, cada uno con ataque propio. */
  beamPerTier?: boolean;
  /** SRD 5.2.1 *Divine Smite*: Acción Adicional inmediatamente después de impactar cuerpo a cuerpo. */
  requiresMeleeHit?: boolean;
  damageType?: string;
  /** Alcance máximo SRD 5.2.1 en pies (0 = Personal, 5 = Toque). */
  rangeFeet?: number;
  appliedConditionOnFail?: Condition5e;
  cantripScales?: boolean;
  ritual?: boolean;
  summaryEs: string;
}

export const CORE_SPELLS_521: Record<string, CoreSpellSpec> = {
  'fire-bolt': {
    id: 'fire-bolt',
    nameEs: 'Descarga de fuego',
    level: 0,
    kind: 'attack',
    attackType: 'ranged',
    concentration: false,
    baseDice: '1d10',
    damageType: 'fire',
    rangeFeet: 120,
    cantripScales: true,
    summaryEs: 'Ataque mágico a distancia que inflige daño por fuego.',
  },
  'ray-of-frost': {
    id: 'ray-of-frost',
    nameEs: 'Rayo de escarcha',
    level: 0,
    kind: 'attack',
    attackType: 'ranged',
    concentration: false,
    baseDice: '1d8',
    damageType: 'cold',
    rangeFeet: 60,
    cantripScales: true,
    summaryEs: 'Ataque mágico a distancia de frío (-3 m de velocidad hasta tu próximo turno).',
  },
  'chill-touch': {
    id: 'chill-touch',
    nameEs: 'Toque helado',
    level: 0,
    kind: 'attack',
    attackType: 'melee',
    concentration: false,
    baseDice: '1d10',
    damageType: 'necrotic',
    rangeFeet: 5,
    cantripScales: true,
    summaryEs: 'Ataque mágico cuerpo a cuerpo necrótico que impide curarse.',
  },
  'sacred-flame': {
    id: 'sacred-flame',
    nameEs: 'Llama sagrada',
    level: 0,
    kind: 'save',
    saveAbility: 'dex',
    halfOnSave: false,
    concentration: false,
    baseDice: '1d8',
    damageType: 'radiant',
    rangeFeet: 60,
    cantripScales: true,
    summaryEs: 'Llama divina (salvación de DES o daño radiante).',
  },
  'acid-splash': {
    id: 'acid-splash',
    nameEs: 'Salpicadura de ácido',
    level: 0,
    kind: 'save',
    saveAbility: 'dex',
    halfOnSave: false,
    concentration: false,
    baseDice: '1d6',
    damageType: 'acid',
    rangeFeet: 60,
    cantripScales: true,
    summaryEs: 'Burbuja ácida (salvación de DES o daño ácido).',
  },
  'produce-flame': {
    id: 'produce-flame',
    nameEs: 'Producir llama',
    level: 0,
    kind: 'attack',
    attackType: 'ranged',
    concentration: false,
    baseDice: '1d8',
    damageType: 'fire',
    rangeFeet: 60,
    cantripScales: true,
    summaryEs: 'Llama primigenia que ilumina y puede arrojarse como ataque mágico a distancia.',
  },
  'eldritch-blast': {
    id: 'eldritch-blast',
    nameEs: 'Descarga sobrenatural',
    level: 0,
    kind: 'attack',
    attackType: 'ranged',
    concentration: false,
    baseDice: '1d10',
    beamPerTier: true,
    damageType: 'force',
    rangeFeet: 120,
    summaryEs:
      'Rayo de energía arcana de fuerza a distancia (1d10 fuerza; 2/3/4 rayos a Nv. 5/11/17, cada uno con su propio ataque).',
  },
  prestidigitation: {
    id: 'prestidigitation',
    nameEs: 'Prestidigitación',
    level: 0,
    kind: 'utility',
    concentration: false,
    summaryEs: 'Truco menor arcano para crear chispas, limpiar, encender o generar ilusiones sensoriales.',
  },
  thaumaturgy: {
    id: 'thaumaturgy',
    nameEs: 'Taumaturgia',
    level: 0,
    kind: 'utility',
    concentration: false,
    summaryEs: 'Manifestación divina menor: voz resonante, temblores, llamas parpadeantes o puertas que se abren.',
  },
  guidance: {
    id: 'guidance',
    nameEs: 'Guía',
    level: 0,
    kind: 'utility',
    concentration: true,
    summaryEs: 'Concentración: otorga +1d4 a la próxima prueba de habilidad elegida.',
  },
  'guiding-bolt': {
    id: 'guiding-bolt',
    nameEs: 'Saeta guía',
    level: 1,
    kind: 'attack',
    attackType: 'ranged',
    concentration: false,
    baseDice: '4d6',
    upcastDicePerLevel: '1d6',
    damageType: 'radiant',
    rangeFeet: 120,
    summaryEs: 'Ataque mágico radiante; el siguiente ataque contra el objetivo tiene ventaja.',
  },
  'magic-missile': {
    id: 'magic-missile',
    nameEs: 'Proyectil mágico',
    level: 1,
    kind: 'auto_hit',
    concentration: false,
    baseDice: '1d4+1',
    baseProjectiles: 3,
    projectilesPerUpcast: 1,
    damageType: 'force',
    rangeFeet: 120,
    summaryEs: 'Dardos de fuerza que impactan automáticamente (3 dardos en Nv. 1, +1 por nivel superior).',
  },
  'burning-hands': {
    id: 'burning-hands',
    nameEs: 'Manos ardientes',
    level: 1,
    kind: 'save',
    saveAbility: 'dex',
    halfOnSave: true,
    concentration: false,
    baseDice: '3d6',
    upcastDicePerLevel: '1d6',
    damageType: 'fire',
    rangeFeet: 15,
    summaryEs: 'Cono de fuego (salvación de DES para recibir mitad de daño).',
  },
  thunderwave: {
    id: 'thunderwave',
    nameEs: 'Onda atronadora',
    level: 1,
    kind: 'save',
    saveAbility: 'con',
    halfOnSave: true,
    concentration: false,
    baseDice: '2d8',
    upcastDicePerLevel: '1d8',
    damageType: 'thunder',
    rangeFeet: 15,
    summaryEs: 'Onda de choque (salvación de CON mitad; empuja 3 m si falla).',
  },
  'inflict-wounds': {
    id: 'inflict-wounds',
    nameEs: 'Infligir heridas',
    level: 1,
    kind: 'save',
    saveAbility: 'con',
    halfOnSave: true,
    concentration: false,
    baseDice: '2d10',
    upcastDicePerLevel: '1d10',
    damageType: 'necrotic',
    rangeFeet: 5,
    summaryEs: 'Toque necrótico SRD 5.2.1 (salvación de CON mitad).',
  },
  'cure-wounds': {
    id: 'cure-wounds',
    nameEs: 'Curar heridas',
    level: 1,
    kind: 'heal',
    concentration: false,
    baseDice: '2d8',
    upcastDicePerLevel: '2d8',
    addsSpellMod: true,
    rangeFeet: 5,
    summaryEs: 'Curación de toque SRD 5.2.1 (2d8 + mod de lanzamiento).',
  },
  'healing-word': {
    id: 'healing-word',
    nameEs: 'Palabra de curación',
    level: 1,
    kind: 'heal',
    castingAction: 'bonus_action',
    concentration: false,
    baseDice: '2d4',
    upcastDicePerLevel: '2d4',
    addsSpellMod: true,
    rangeFeet: 60,
    summaryEs: 'Curación a distancia como Acción Adicional SRD 5.2.1 (2d4 + mod).',
  },
  bless: {
    id: 'bless',
    nameEs: 'Bendición',
    level: 1,
    kind: 'utility',
    concentration: true,
    rangeFeet: 30,
    summaryEs: 'Concentración: hasta 3 aliados suman +1d4 a ataques y salvaciones.',
  },
  bane: {
    id: 'bane',
    nameEs: 'Perdición',
    level: 1,
    kind: 'save',
    saveAbility: 'cha',
    halfOnSave: false,
    concentration: true,
    rangeFeet: 30,
    summaryEs: 'Concentración (salvación de CAR): enemigos restan 1d4 a ataques y salvaciones.',
  },
  'shield-of-faith': {
    id: 'shield-of-faith',
    nameEs: 'Escudo de la fe',
    level: 1,
    kind: 'utility',
    castingAction: 'bonus_action',
    concentration: true,
    rangeFeet: 60,
    summaryEs: 'Concentración: +2 a la CA de una criatura a 18 m.',
  },
  shield: {
    id: 'shield',
    nameEs: 'Escudo arcano',
    level: 1,
    kind: 'utility',
    castingAction: 'reaction',
    concentration: false,
    rangeFeet: 0,
    summaryEs: 'Reacción: +5 a la CA hasta el inicio de tu próximo turno y bloquea Proyectil mágico.',
  },
  sleep: {
    id: 'sleep',
    nameEs: 'Dormir',
    level: 1,
    kind: 'save',
    saveAbility: 'wis',
    halfOnSave: false,
    concentration: true,
    rangeFeet: 60,
    appliedConditionOnFail: 'incapacitated',
    summaryEs: 'Concentración SRD 5.2.1 (salvación de SAB): incapacita y duerme al objetivo.',
  },
  'faerie-fire': {
    id: 'faerie-fire',
    nameEs: 'Fuego feérico',
    level: 1,
    kind: 'save',
    saveAbility: 'dex',
    halfOnSave: false,
    concentration: true,
    rangeFeet: 60,
    summaryEs: 'Concentración (salvación de DES): los objetivos brillan y los ataques contra ellos tienen ventaja.',
  },
  'hunters-mark': {
    id: 'hunters-mark',
    nameEs: 'Marca del cazador',
    level: 1,
    kind: 'utility',
    castingAction: 'bonus_action',
    concentration: true,
    baseDice: '1d6',
    damageType: 'force',
    rangeFeet: 90,
    summaryEs:
      'Acción adicional + Concentración: marcás a una presa; tus ataques con arma contra ella infligen +1d6 de daño de fuerza.',
  },
  entangle: {
    id: 'entangle',
    nameEs: 'Enmarañar',
    level: 1,
    kind: 'save',
    saveAbility: 'str',
    halfOnSave: false,
    concentration: true,
    rangeFeet: 90,
    appliedConditionOnFail: 'restrained',
    summaryEs:
      'Concentración (salvación de FUE): raíces y maleza apresan a las criaturas en un cuadrado de 6 m.',
  },
  hex: {
    id: 'hex',
    nameEs: 'Maleficio',
    level: 1,
    kind: 'utility',
    castingAction: 'bonus_action',
    concentration: true,
    baseDice: '1d6',
    damageType: 'necrotic',
    rangeFeet: 90,
    summaryEs:
      'Acción adicional + Concentración: maldecís un objetivo; tus ataques le infligen +1d6 de daño necrótico.',
  },
  'hellish-rebuke': {
    id: 'hellish-rebuke',
    nameEs: 'Reprensión infernal',
    level: 1,
    kind: 'save',
    saveAbility: 'dex',
    halfOnSave: true,
    castingAction: 'reaction',
    concentration: false,
    baseDice: '2d10',
    upcastDicePerLevel: '1d10',
    damageType: 'fire',
    rangeFeet: 60,
    summaryEs:
      'Reacción al recibir daño (salvación de DES mitad): llamas infernales infligen 2d10 de daño por fuego.',
  },
  'divine-smite': {
    id: 'divine-smite',
    nameEs: 'Castigo divino',
    level: 1,
    kind: 'auto_hit',
    castingAction: 'bonus_action',
    requiresMeleeHit: true,
    concentration: false,
    baseDice: '2d8',
    upcastDicePerLevel: '1d8',
    damageType: 'radiant',
    rangeFeet: 5,
    summaryEs:
      'Acción adicional tras impactar cuerpo a cuerpo: inflige 2d8 de daño radiante adicional (+1d8 por nivel superior; +1d8 extra contra infernales o no muertos).',
  },
  'detect-magic': {
    id: 'detect-magic',
    nameEs: 'Detectar magia',
    level: 1,
    kind: 'utility',
    concentration: true,
    ritual: true,
    rangeFeet: 0,
    summaryEs:
      'Concentración / Ritual: percibís auras mágicas y sus escuelas a 9 m durante 10 minutos.',
  },
  'scorching-ray': {
    id: 'scorching-ray',
    nameEs: 'Rayo abrasador',
    level: 2,
    kind: 'attack',
    attackType: 'ranged',
    concentration: false,
    baseDice: '2d6',
    baseProjectiles: 3,
    projectilesPerUpcast: 1,
    damageType: 'fire',
    rangeFeet: 120,
    summaryEs: 'Tres rayos de fuego a distancia (2d6 fuego cada uno).',
  },
  'hold-person': {
    id: 'hold-person',
    nameEs: 'Inmovilizar persona',
    level: 2,
    kind: 'save',
    saveAbility: 'wis',
    halfOnSave: false,
    concentration: true,
    rangeFeet: 60,
    appliedConditionOnFail: 'paralyzed',
    summaryEs: 'Concentración (salvación de SAB): paraliza a un humanoide.',
  },
  aid: {
    id: 'aid',
    nameEs: 'Auxilio',
    level: 2,
    kind: 'heal',
    concentration: false,
    flatBonus: 5,
    flatBonusRaisesHpMax: true,
    maxTargets: 3,
    rangeFeet: 30,
    summaryEs:
      'Hasta 3 criaturas: +5 a PG máximos y actuales (+5 por nivel de espacio superior; dura 8 horas).',
  },
};

export interface SpellcastingStats {
  ability: Ability;
  abilityMod: number;
  proficiencyBonus: number;
  spellAttackBonus: number;
  spellSaveDc: number;
}

export function getSpellcastingStats(
  character: Character,
): SpellcastingStats | null {
  let ability: Ability | undefined = character.spellcastingAbility;
  if (!ability) {
    const hasSlotsOrSpells =
      Object.keys(character.spellSlots).length > 0 ||
      (character.knownSpells && character.knownSpells.length > 0);
    if (!hasSlotsOrSpells) {
      return null;
    }
    const cls = character.className.toLowerCase();
    if (cls.includes('mag') || cls.includes('wiz') || cls.includes('artif')) {
      ability = 'int';
    } else if (
      cls.includes('clér') ||
      cls.includes('cler') ||
      cls.includes('druid') ||
      cls.includes('explor') ||
      cls.includes('rang')
    ) {
      ability = 'wis';
    } else {
      ability = 'cha';
    }
  }

  const abilityMod = getAbilityModifier(character.abilities[ability]);
  const proficiencyBonus = getProficiencyBonus(character.level);
  const innateSorceryBonus = (character.activeEffects ?? []).some(
    (e) => e.slug === 'feature:innate_sorcery',
  )
    ? 1
    : 0;
  return {
    ability,
    abilityMod,
    proficiencyBonus,
    spellAttackBonus: proficiencyBonus + abilityMod,
    spellSaveDc: 8 + proficiencyBonus + abilityMod + innateSorceryBonus,
  };
}

function scaleCantripDice(baseDice: string, casterLevel: number): string {
  const tier =
    casterLevel >= 17 ? 4 : casterLevel >= 11 ? 3 : casterLevel >= 5 ? 2 : 1;
  if (tier === 1) return baseDice;
  const match = /^(\d+)d(\d+)([+-]\d+)?$/i.exec(baseDice.trim());
  if (!match) return baseDice;
  const count = Number(match[1]) * tier;
  return `${count}d${match[2]}${match[3] ?? ''}`;
}

/**
 * Upcast de conjuros `auto_hit` (p. ej. divine-smite): los dados efectivos son
 * base + `upcastDicePerLevel` × niveles extra, SIN tope — SRD 5.2.1
 * (`packages/srd/src/data/5e-SRD-Spells.json`, divine-smite): "The damage increases
 * by 1d8 for each spell slot level above 1." El tope de 5d8 es material legado 5.1
 * (PHB 2014, "to a maximum of 5d8") y NO se aplica (AGENTS.md §1.3: 5.2.1 prevalece).
 * Recorte declarado: el rider "+1d8 si el objetivo es un Fiend o Undead" de la
 * descripción 5.2.1 no está modelado (el combatiente no expone tipo de criatura).
 */
function addUpcastDice(
  baseDice: string,
  upcastDicePerLevel: string | undefined,
  extraLevels: number,
): string {
  if (!upcastDicePerLevel || extraLevels <= 0) return baseDice;
  const baseMatch = /^(\d+)d(\d+)([+-]\d+)?$/i.exec(baseDice.trim());
  const upMatch = /^(\d+)d(\d+)$/i.exec(upcastDicePerLevel.trim());
  if (baseMatch && upMatch && baseMatch[2] === upMatch[2]) {
    const totalCount = Number(baseMatch[1]) + Number(upMatch[1]) * extraLevels;
    return `${totalCount}d${baseMatch[2]}${baseMatch[3] ?? ''}`;
  }
  return baseDice;
}

export const SpellFallbackMetaSchema = z.object({
  id: z.string().min(1),
  nameEs: z.string().min(1),
  level: z.number().int().min(0).max(9),
  concentration: z.boolean(),
  castingTime: z.string().optional(),
  attackType: z.enum(['melee', 'ranged']).nullable().optional(),
  damageType: z.string().nullable().optional(),
  damageDice: z.string().nullable().optional(),
  saveAbility: AbilitySchema.optional(),
  /**
   * SRD 5.2.1: daño a la mitad en salvación exitosa. Debe venir explícito
   * (el motor ya no lo deriva de `level >= 1`).
   */
  halfOnSave: z.boolean().optional(),
  rangeFeet: z.number().int().min(0).max(5280).optional(),
  ritual: z.boolean().optional(),
});

/** Cantidad de rayos de *Eldritch Blast* según el nivel del lanzador (SRD 5.2.1). */
function cantripBeamCount(casterLevel: number): number {
  if (casterLevel >= 17) return 4;
  if (casterLevel >= 11) return 3;
  if (casterLevel >= 5) return 2;
  return 1;
}

/**
 * SRD 5.2.1 *Sleep*: las criaturas que no duermen (elfos) superan la salvación
 * automáticamente. La inmunidad a la condición Agotamiento no está modelada en
 * el motor (recorte declarado, RUL-03).
 */
function isNonSleeperSpecies(character: Character): boolean {
  const id = character.speciesId;
  if (id === 'elf' || id === 'wood_elf' || id === 'high_elf') return true;
  return /\belfo?s?\b/i.test(character.species);
}

export const ResolveCastSpellInputSchema = z
  .object({
    sceneId: z.string().min(1),
    casterId: z.string().min(1),
    spellId: z.string().min(1),
    slotLevel: z.number().int().min(0).max(9).optional(),
    targetId: z.string().min(1).optional(),
    /** Varios objetivos elegidos (solo conjuros con `maxTargets > 1`, p. ej. Auxilio: hasta 3). */
    targetIds: z.array(z.string().min(1)).min(1).max(3).optional(),
    actionCost: CombatActionCostSchema.optional(),
    asRitual: z.boolean().optional(),
    mode: RollModeSchema.optional(),
    enforceRange: z.boolean().optional(),
    reason: z.string().trim().max(500).optional(),
    declared: z
      .object({
        attackDieResults: z.array(z.number().int().min(1).max(20)).min(1).max(8).optional(),
        effectDieResults: z.array(z.number().int().min(1).max(100)).min(1).optional(),
        deferEffect: z.boolean().optional(),
      })
      .strict()
      .optional(),
    visibility: VisibilitySchema.optional(),
    spellMetaFallback: SpellFallbackMetaSchema.optional(),
  })
  .strict();
export type ResolveCastSpellInput = z.infer<typeof ResolveCastSpellInputSchema>;

export type CastSpellErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_SCENE'
  | 'UNKNOWN_ACTOR'
  | 'INCAPACITATED'
  | 'NOT_A_SPELLCASTER'
  | 'UNKNOWN_SPELL'
  | 'SPELL_NOT_KNOWN'
  | 'INVALID_SLOT_LEVEL'
  | 'NO_SPELL_SLOTS'
  | 'TARGET_REQUIRED'
  | 'UNKNOWN_TARGET'
  | 'ALREADY_DEAD'
  | 'IN_COMBAT'
  | 'NOT_A_RITUAL'
  | 'CANNOT_CAST_RITUAL'
  | 'WRONG_MODE'
  | 'DIE_OUT_OF_RANGE'
  | 'UNSUPPORTED_SPELL_METADATA'
  | 'SMITE_REQUIRES_MELEE_HIT'
  | 'OUT_OF_RANGE'
  | ActionEconomyErrorCode;

export type ResolveCastSpellResult =
  | {
      ok: true;
      spellId: string;
      spellNameEs: string;
      spellLevel: number;
      slotLevelUsed: number;
      castAsRitual?: boolean;
      kind: SpellResolutionKind;
      concentration: boolean;
      spellAttackBonus: number;
      spellSaveDc: number;
      targetId?: string;
      targetName?: string;
      attackRoll?: {
        rolls: number[];
        naturalRoll: number;
        total: number;
        targetAc: number;
        hit: boolean;
        isCritical: boolean;
        effectiveMode: RollMode;
      };
      /** Ataques separados por rayo (Eldritch Blast Nv. 5+); `attackRoll` refleja el primero. */
      beamAttacks?: Array<{
        rolls: number[];
        naturalRoll: number;
        total: number;
        hit: boolean;
        isCritical: boolean;
      }>;
      savingThrow?: {
        ability: Ability;
        dc: number;
        rolls: number[];
        naturalRoll: number;
        modifier: number;
        total: number;
        saved: boolean;
      };
      damageRolls?: number[];
      damageDiceUsed?: string;
      damageType?: string;
      rawDamage?: number;
      damageApplied?: number;
      damageRelation?: DamageRelation;
      healingRolls?: number[];
      healingDiceUsed?: string;
      healingApplied?: number;
      /** SRD 5.2.1 *Chill Touch*: el objetivo no puede recuperar PG. */
      healingBlocked?: boolean;
      /** SRD 5.2.1 *Aid*: resultado por objetivo (PG máx. y actuales). */
      aidApplied?: Array<{
        targetId: string;
        targetName: string;
        hpMaxBefore: number;
        hpMaxAfter: number;
        hpBefore: number;
        hpAfter: number;
      }>;
      effectPending?: boolean;
      targetHpBefore?: number;
      targetHpAfter?: number;
      targetConditionApplied?: Condition5e;
      targetConcentrationCheck?: ConcentrationCheckOutcome;
      slotPoolAfter?: { current: number; max: number };
      summaryEs: string;
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code: CastSpellErrorCode;
      messageEs: string;
    };

type SpellSpecLookup =
  | { ok: true; spec: CoreSpellSpec }
  | {
      ok: false;
      code: 'UNKNOWN_SPELL' | 'UNSUPPORTED_SPELL_METADATA';
      messageEs: string;
    };

function resolveSpellSpec(
  spellId: string,
  slotLevel: number | undefined,
  fallback?: z.infer<typeof SpellFallbackMetaSchema>,
): SpellSpecLookup {
  const normalized = spellId
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '-');
  const core = CORE_SPELLS_521[normalized];
  if (core) return { ok: true, spec: core };

  const normalizedSpace = normalized.replace(/-/g, ' ');
  for (const spec of Object.values(CORE_SPELLS_521)) {
    const normEs = spec.nameEs
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (normEs === normalizedSpace) {
      return { ok: true, spec };
    }
  }

  if (!fallback) {
    return {
      ok: false,
      code: 'UNKNOWN_SPELL',
      messageEs: `No se reconoce el conjuro "${spellId}". Consultá primero lookup_rules o revisá los conjuros conocidos del personaje.`,
    };
  }

  // Política estricta RUL-03: fuera de CORE_SPELLS_521 solo se resuelve con
  // metadatos explícitos. Nunca se adivina la salvación ni la mitad de daño.
  const hasDamage = Boolean(fallback.damageDice);
  let kind: SpellResolutionKind = 'utility';
  if (fallback.attackType) {
    kind = 'attack';
  } else if (fallback.saveAbility) {
    kind = 'save';
  } else if (hasDamage) {
    return {
      ok: false,
      code: 'UNSUPPORTED_SPELL_METADATA',
      messageEs: `«${fallback.nameEs}» tiene dados de daño en los metadatos SRD pero no declara si se resuelve por ataque o por salvación (y de qué aptitud). El motor no adivina: agregalo a CORE_SPELLS_521 o pasá metadatos explícitos.`,
    };
  }

  if (kind === 'save' && hasDamage && fallback.halfOnSave === undefined) {
    return {
      ok: false,
      code: 'UNSUPPORTED_SPELL_METADATA',
      messageEs: `«${fallback.nameEs}» no declara si el daño se reduce a la mitad con una salvación exitosa. El motor ya no lo deriva del nivel del conjuro: pasá halfOnSave explícito.`,
    };
  }

  const castingAction: CombatActionCost = fallback.castingTime
    ? /bonus/i.test(fallback.castingTime)
      ? 'bonus_action'
      : /reaction/i.test(fallback.castingTime)
        ? 'reaction'
        : 'action'
    : 'action';

  return {
    ok: true,
    spec: {
      id: fallback.id,
      nameEs: fallback.nameEs,
      level: fallback.level,
      kind,
      castingAction,
      concentration: fallback.concentration,
      attackType: fallback.attackType ?? undefined,
      saveAbility: fallback.saveAbility,
      halfOnSave: fallback.halfOnSave === true,
      baseDice: fallback.damageDice ?? undefined,
      damageType: fallback.damageType ?? undefined,
      ...(fallback.rangeFeet !== undefined ? { rangeFeet: fallback.rangeFeet } : {}),
      cantripScales: fallback.level === 0,
      ritual: fallback.ritual,
      summaryEs: `Conjuro SRD 5.2.1 (${fallback.nameEs}, nivel ${slotLevel ?? fallback.level}).`,
    },
  };
}

export function resolveCastSpell(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveCastSpellResult {
  const parsed = ResolveCastSpellInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en cast_spell: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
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

  const caster = state.characters[input.casterId];
  if (!caster) {
    return {
      ok: false,
      code: 'UNKNOWN_ACTOR',
      messageEs: `No existe el personaje lanzador "${input.casterId}".`,
    };
  }

  const casterEffects = getConditionPenalty(caster, state.ruleset);
  if (casterEffects.isIncapacitated || caster.hp.current <= 0) {
    return {
      ok: false,
      code: 'INCAPACITATED',
      messageEs: `${caster.name} está incapacitado o en 0 PG y no puede lanzar conjuros.`,
    };
  }

  const stats = getSpellcastingStats(caster);
  if (!stats) {
    return {
      ok: false,
      code: 'NOT_A_SPELLCASTER',
      messageEs: `${caster.name} (${caster.className}) no posee capacidad de lanzamiento de conjuros.`,
    };
  }

  const specLookup = resolveSpellSpec(
    input.spellId,
    input.slotLevel,
    input.spellMetaFallback,
  );
  if (!specLookup.ok) {
    return {
      ok: false,
      code: specLookup.code,
      messageEs: specLookup.messageEs,
    };
  }
  const spec = specLookup.spec;

  if (
    caster.knownSpells &&
    caster.knownSpells.length > 0 &&
    !caster.knownSpells.includes(spec.id)
  ) {
    const knownDisplay = caster.knownSpells
      .map((id) => CORE_SPELLS_521[id]?.nameEs ?? id)
      .join(', ');
    return {
      ok: false,
      code: 'SPELL_NOT_KNOWN',
      messageEs: `${caster.name} no conoce ni tiene preparado «${spec.nameEs}» (te falta prepararlo). Conjuros disponibles: ${knownDisplay}.`,
    };
  }

  const slotLevelUsed = spec.level === 0 ? 0 : (input.slotLevel ?? spec.level);
  if (spec.level > 0 && slotLevelUsed < spec.level) {
    return {
      ok: false,
      code: 'INVALID_SLOT_LEVEL',
      messageEs: `${spec.nameEs} requiere al menos un espacio de conjuro de nivel ${spec.level}.`,
    };
  }

  const activeCombat = state.combat?.active ? state.combat : null;
  const castAsRitual = Boolean(input.asRitual);
  if (castAsRitual) {
    if (activeCombat) {
      return {
        ok: false,
        code: 'IN_COMBAT',
        messageEs: `No podés lanzar «${spec.nameEs}» como ritual en medio de un combate activo.`,
      };
    }
    if (spec.level === 0 || !spec.ritual) {
      return {
        ok: false,
        code: 'NOT_A_RITUAL',
        messageEs: `«${spec.nameEs}» no tiene la etiqueta de Ritual.`,
      };
    }
    const canRitualCast =
      caster.classId === 'wizard' ||
      caster.classId === 'cleric' ||
      caster.classId === 'druid' ||
      caster.classId === 'bard' ||
      (caster.features ?? []).some((f) =>
        [
          'ritual_adept',
          'wizard_spellcasting',
          'cleric_spellcasting',
          'druid_spellcasting',
          'bard_spellcasting',
        ].includes(f.id),
      );
    if (!canRitualCast) {
      return {
        ok: false,
        code: 'CANNOT_CAST_RITUAL',
        messageEs: `${caster.name} no posee el rasgo de lanzamiento ritual necesario.`,
      };
    }
  }

  const actionCost: CombatActionCost =
    input.actionCost ?? spec.castingAction ?? 'action';
  const casterCombatantIdx = activeCombat
    ? activeCombat.combatants.findIndex(
        (c) => c.actorId === caster.id || c.id === caster.id,
      )
    : -1;
  if (activeCombat && casterCombatantIdx >= 0) {
    const econCheck = validateCombatActionEconomy(
      activeCombat.combatants[casterCombatantIdx]!,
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

  let slotPoolBefore: { current: number; max: number } | undefined;
  let slotPoolAfter: { current: number; max: number } | undefined;
  let freeFeatureUse:
    | {
        featureId: string;
        before: number;
        after: number;
        max: number;
        recharge: 'short' | 'long';
      }
    | undefined;
  if (slotLevelUsed >= 1 && !castAsRitual) {
    const favoredEnemyPool =
      spec.id === 'hunters-mark' && slotLevelUsed === 1
        ? caster.featureUses?.favored_enemy
        : undefined;
    if (favoredEnemyPool && favoredEnemyPool.current >= 1) {
      freeFeatureUse = {
        featureId: 'favored_enemy',
        before: favoredEnemyPool.current,
        after: favoredEnemyPool.current - 1,
        max: favoredEnemyPool.max,
        recharge: favoredEnemyPool.recharge,
      };
    } else {
      const pool = caster.spellSlots[String(slotLevelUsed)];
      if (!pool || pool.current < 1) {
        return {
          ok: false,
          code: 'NO_SPELL_SLOTS',
          messageEs: `${caster.name} no tiene espacios de conjuro de nivel ${slotLevelUsed} disponibles.`,
        };
      }
      slotPoolBefore = { ...pool };
      slotPoolAfter = { current: pool.current - 1, max: pool.max };
    }
  }

  // Resolve target (character or combatant)
  const requestedTargetIds: string[] = input.targetIds
    ? input.targetIds
    : input.targetId
      ? [input.targetId]
      : [];
  if (input.targetIds && input.targetId) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Indicá targetId o targetIds para ${spec.nameEs}, no ambos.`,
    };
  }
  if (input.targetIds && (spec.maxTargets ?? 1) < 2) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `${spec.nameEs} admite un solo objetivo: usá targetId en lugar de targetIds.`,
    };
  }
  if (new Set(requestedTargetIds).size !== requestedTargetIds.length) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Los objetivos de ${spec.nameEs} no pueden repetirse.`,
    };
  }
  if (requestedTargetIds.length > (spec.maxTargets ?? 1)) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `${spec.nameEs} admite hasta ${spec.maxTargets} objetivos (recibió ${requestedTargetIds.length}).`,
    };
  }
  const resolvedTargetId = spec.flatBonusRaisesHpMax
    ? (requestedTargetIds[0] ?? caster.id)
    : (requestedTargetIds[0] ?? (spec.kind === 'heal' ? caster.id : undefined));
  let targetChar: Character | undefined;
  let targetCombatantIdx = -1;

  if (resolvedTargetId) {
    targetChar = state.characters[resolvedTargetId];
    if (activeCombat) {
      targetCombatantIdx = activeCombat.combatants.findIndex(
        (c) => c.id === resolvedTargetId || c.actorId === resolvedTargetId,
      );
      if (!targetChar && targetCombatantIdx >= 0) {
        const comb = activeCombat.combatants[targetCombatantIdx];
        if (comb?.actorId && state.characters[comb.actorId]) {
          targetChar = state.characters[comb.actorId];
        }
      }
    }
    if (!targetChar && targetCombatantIdx < 0) {
      return {
        ok: false,
        code: 'UNKNOWN_TARGET',
        messageEs: `El objetivo "${resolvedTargetId}" no existe en la escena ni en el combate activo.`,
      };
    }
  } else if (
    spec.kind === 'attack' ||
    spec.kind === 'save' ||
    spec.kind === 'auto_hit'
  ) {
    return {
      ok: false,
      code: 'TARGET_REQUIRED',
      messageEs: `${spec.nameEs} requiere especificar un objetivo (targetId).`,
    };
  }

  if (spec.kind === 'heal' && targetChar && isCharacterDead(targetChar)) {
    return {
      ok: false,
      code: 'ALREADY_DEAD',
      messageEs: `${targetChar.name} ya murió (3 fallos de salvación contra la muerte); ${spec.nameEs} no puede revivir a los muertos.`,
    };
  }

  const targetCombatant =
    activeCombat && targetCombatantIdx >= 0
      ? activeCombat.combatants[targetCombatantIdx]
      : undefined;
  const targetName = targetChar?.name ?? targetCombatant?.name;

  // SRD 5.2.1 *Aid*: hasta 3 criaturas elegidas (targetIds o targetId; default lanzador).
  let aidTargets:
    | Array<{
        targetId: string;
        targetName: string;
        char?: Character;
        combatantIdx: number;
      }>
    | undefined;
  if (spec.flatBonusRaisesHpMax) {
    const ids = requestedTargetIds.length > 0 ? requestedTargetIds : [caster.id];
    aidTargets = [];
    for (const tid of ids) {
      const ch = state.characters[tid];
      const combIdx = activeCombat
        ? activeCombat.combatants.findIndex(
            (c) => c.id === tid || c.actorId === tid,
          )
        : -1;
      let resolvedChar = ch;
      if (!resolvedChar && activeCombat && combIdx >= 0) {
        const comb = activeCombat.combatants[combIdx];
        if (comb?.actorId && state.characters[comb.actorId]) {
          resolvedChar = state.characters[comb.actorId];
        }
      }
      if (!resolvedChar && combIdx < 0) {
        return {
          ok: false,
          code: 'UNKNOWN_TARGET',
          messageEs: `El objetivo "${tid}" no existe en la escena ni en el combate activo.`,
        };
      }
      if (resolvedChar && isCharacterDead(resolvedChar)) {
        return {
          ok: false,
          code: 'ALREADY_DEAD',
          messageEs: `${resolvedChar.name} ya murió (3 fallos de salvación contra la muerte); ${spec.nameEs} no puede revivir a los muertos.`,
        };
      }
      const comb =
        activeCombat && combIdx >= 0
          ? activeCombat.combatants[combIdx]
          : undefined;
      aidTargets.push({
        targetId: resolvedChar?.id ?? comb?.id ?? tid,
        targetName: resolvedChar?.name ?? comb?.name ?? tid,
        char: resolvedChar,
        combatantIdx: combIdx,
      });
    }
  }

  // SRD 5.2.1: validación de alcance de conjuros en casillas cuando enforceRange está activo.
  const shouldEnforceRange =
    input.enforceRange ?? Boolean(activeCombat?.board?.enforceRange);
  if (
    shouldEnforceRange &&
    activeCombat &&
    casterCombatantIdx >= 0 &&
    spec.rangeFeet !== undefined &&
    spec.rangeFeet > 0
  ) {
    const casterComb = activeCombat.combatants[casterCombatantIdx]!;
    if (casterComb.position) {
      const checkIds =
        spec.flatBonusRaisesHpMax && aidTargets
          ? aidTargets.map((t) => ({ name: t.targetName, idx: t.combatantIdx }))
          : targetCombatantIdx >= 0
            ? [{ name: targetName ?? resolvedTargetId ?? 'objetivo', idx: targetCombatantIdx }]
            : [];
      for (const entry of checkIds) {
        if (entry.idx < 0 || entry.idx === casterCombatantIdx) continue;
        const tComb = activeCombat.combatants[entry.idx]!;
        if (!tComb.position) continue;
        const dist = measureGridDistance(casterComb.position, tComb.position);
        if (dist.feet > spec.rangeFeet) {
          const maxLabel = formatMetersLabelEs(spec.rangeFeet / 5);
          return {
            ok: false,
            code: 'OUT_OF_RANGE',
            messageEs: `${entry.name} está fuera del alcance de ${spec.nameEs} (${dist.metersLabelEs}; alcance máximo: ${maxLabel}).`,
          };
        }
      }
    }
  }

  // SRD 5.2.1 *Divine Smite*: Acción Adicional inmediatamente después de impactar
  // con un arma cuerpo a cuerpo o un golpe desarmado (mismo objetivo, mismo turno).
  let smiteConsumesMeleeHit = false;
  if (spec.requiresMeleeHit) {
    if (!activeCombat || casterCombatantIdx < 0) {
      return {
        ok: false,
        code: 'SMITE_REQUIRES_MELEE_HIT',
        messageEs: `${spec.nameEs} solo puede lanzarse como Acción Adicional inmediatamente después de impactar con un ataque cuerpo a cuerpo o un golpe desarmado en combate.`,
      };
    }
    const casterComb = activeCombat.combatants[casterCombatantIdx]!;
    const targetCombId =
      activeCombat && targetCombatantIdx >= 0
        ? activeCombat.combatants[targetCombatantIdx]!.id
        : undefined;
    const hitId = casterComb.lastMeleeHitTargetId;
    const hitMatches =
      hitId !== undefined &&
      (hitId === targetCombId ||
        hitId === resolvedTargetId ||
        hitId === targetChar?.id);
    if (!hitMatches) {
      return {
        ok: false,
        code: 'SMITE_REQUIRES_MELEE_HIT',
        messageEs: `${caster.name} no puede lanzar ${spec.nameEs}: debe ser inmediatamente después de impactar a ${targetName ?? 'ese objetivo'} con un arma cuerpo a cuerpo o un golpe desarmado en este turno.`,
      };
    }
    smiteConsumesMeleeHit = true;
  }
  const targetActiveEffects =
    targetChar?.activeEffects ?? targetCombatant?.activeEffects ?? [];
  const targetBaseAc = targetChar?.ac ?? targetCombatant?.ac ?? 12;
  const effectiveTargetAc = getEffectiveAc(
    { ac: targetBaseAc, activeEffects: targetActiveEffects },
    buildRollTags({
      kind: 'ac',
      attackKind: spec.attackType,
      conditions: targetChar?.conditions ?? targetCombatant?.conditions ?? [],
      inCombat: Boolean(activeCombat),
      sceneId: input.sceneId,
    }),
  ).effectiveAc;

  const extraUpcastLevels =
    spec.level >= 1 ? Math.max(0, slotLevelUsed - spec.level) : 0;

  let attackRollSummary:
    | {
        rolls: number[];
        naturalRoll: number;
        total: number;
        targetAc: number;
        hit: boolean;
        isCritical: boolean;
        effectiveMode: RollMode;
      }
    | undefined;
  let savingThrowSummary:
    | {
        ability: Ability;
        dc: number;
        rolls: number[];
        naturalRoll: number;
        modifier: number;
        total: number;
        saved: boolean;
      }
    | undefined;
  let beamAttacksSummary:
    | Array<{
        rolls: number[];
        naturalRoll: number;
        total: number;
        hit: boolean;
        isCritical: boolean;
      }>
    | undefined;
  let damageRolls: number[] | undefined;
  let damageDiceUsed: string | undefined;
  let rawDamage: number | undefined;
  let damageApplied: number | undefined;
  let damageRelation: DamageRelation | undefined;
  let healingRolls: number[] | undefined;
  let healingDiceUsed: string | undefined;
  let healingApplied: number | undefined;
  let aidBonusAmount: number | undefined;
  let healingBlocked = false;
  let targetConditionApplied: Condition5e | undefined;
  let dieResults: number[] | null = null;
  const consumedAttackEffects: Array<{ targetId: string; effectId: string }> = [];

  const computeEffectiveDice = (): string | undefined => {
    if (!spec.baseDice) return undefined;
    if (spec.level === 0 && spec.cantripScales) {
      return scaleCantripDice(spec.baseDice, caster.level);
    }
    return addUpcastDice(
      spec.baseDice,
      spec.upcastDicePerLevel,
      extraUpcastLevels,
    );
  };

  const spellNeedsPlayerDice =
    spec.kind === 'attack' ||
    spec.kind === 'auto_hit' ||
    (spec.kind === 'save' && Boolean(spec.baseDice)) ||
    (spec.kind === 'heal' && Boolean(computeEffectiveDice()));

  if (
    caster.rollAuthority === 'player-declared' &&
    spellNeedsPlayerDice &&
    !input.declared
  ) {
    return {
      ok: false,
      code: 'WRONG_MODE',
      messageEs: `${caster.name} juega en modo Manual: para lanzar ${spec.nameEs} pedile la tirada física usando declare_check con purpose: "spell" y spellId: "${spec.id}".`,
    };
  }

  let effectPending = false;

  const parseDeclaredDice = (
    expr: string,
    declaredRolls: readonly number[],
    projectiles = 1,
  ): { ok: true; rolls: number[]; total: number } | { ok: false; messageEs: string } => {
    const parsedExpr = parseDiceExpression(expr);
    const expectedCount = parsedExpr.count * projectiles;
    if (declaredRolls.length !== expectedCount) {
      return {
        ok: false,
        messageEs: `Se esperaban ${expectedCount} dado(s) d${parsedExpr.sides} para ${spec.nameEs}, pero se recibieron ${declaredRolls.length}.`,
      };
    }
    for (const d of declaredRolls) {
      if (!Number.isInteger(d) || d < 1 || d > parsedExpr.sides) {
        return {
          ok: false,
          messageEs: `Dado fuera de rango (${d}): debe estar entre 1 y ${parsedExpr.sides} para ${spec.nameEs}.`,
        };
      }
    }
    const sum = declaredRolls.reduce((acc, v) => acc + v, 0) + parsedExpr.modifier * projectiles;
    return { ok: true, rolls: [...declaredRolls], total: Math.max(0, sum) };
  };

  if (spec.kind === 'attack') {
    const targetEffects = targetChar
      ? getConditionPenalty(targetChar, state.ruleset)
      : getConditionsEffects(targetCombatant?.conditions ?? [], 0);
    const spellAttackTags = buildRollTags({
      kind: 'attack',
      attackKind: spec.attackType,
      isSpellAttack: true,
      conditions: caster.conditions,
      inCombat: Boolean(activeCombat),
      sceneId: input.sceneId,
    });
    const spellAttackRes = resolveModifiers({
      baseModifiers: [
        {
          slug: 'spell:attack',
          labelEs: 'Atq. conjuro',
          target: 'attack',
          value: stats.spellAttackBonus,
          type: 'untyped',
        },
        ...(casterEffects.effectiveExhaustionLevel > 0
          ? [
              {
                slug: 'exhaustion',
                labelEs: `Agotamiento Nv.${casterEffects.effectiveExhaustionLevel}`,
                target: 'attack' as const,
                value: casterEffects.d20Modifier,
                type: 'status' as const,
              },
            ]
          : []),
      ],
      activeEffects: caster.activeEffects,
      opponentEffects: targetActiveEffects,
      target: 'attack',
      tags: spellAttackTags,
      rng: ctx.rng,
    });
    for (const effId of spellAttackRes.consumedEffectIds) {
      if ((caster.activeEffects ?? []).some((e) => e.id === effId)) {
        consumedAttackEffects.push({ targetId: caster.id, effectId: effId });
      } else if (targetActiveEffects.some((e) => e.id === effId)) {
        consumedAttackEffects.push({
          targetId: targetChar?.id ?? targetCombatant?.id ?? resolvedTargetId!,
          effectId: effId,
        });
      }
    }

    const effectiveMode = resolveRollMode({
      requested: input.mode ?? 'normal',
      hasAdvantage:
        casterEffects.grantsAdvantageOnAttacks ||
        targetEffects.grantsAdvantageToAttackers ||
        spellAttackRes.grantsAdvantage,
      hasDisadvantage:
        casterEffects.imposesDisadvantageOnAttacks ||
        targetEffects.imposesDisadvantageToAttackers ||
        spellAttackRes.imposesDisadvantage,
    });
    const beamCount = spec.beamPerTier ? cantripBeamCount(caster.level) : 1;
    const beamRolls: Array<{ rolls: number[]; chosen: number }> = [];
    if (input.declared?.attackDieResults) {
      const perBeam = effectiveMode === 'normal' ? 1 : 2;
      const expectedCount = beamCount * perBeam;
      if (input.declared.attackDieResults.length !== expectedCount) {
        return {
          ok: false,
          code: 'DIE_OUT_OF_RANGE',
          messageEs: `Se esperaban ${expectedCount} dado(s) d20 para el ataque de ${spec.nameEs}.`,
        };
      }
      for (let i = 0; i < beamCount; i += 1) {
        const slice = input.declared.attackDieResults.slice(
          i * perBeam,
          i * perBeam + perBeam,
        );
        const first = slice[0]!;
        const second = slice[1] ?? first;
        const chosen =
          effectiveMode === 'advantage'
            ? Math.max(first, second)
            : effectiveMode === 'disadvantage'
              ? Math.min(first, second)
              : first;
        beamRolls.push({ rolls: [...slice], chosen });
      }
    } else {
      for (let i = 0; i < beamCount; i += 1) {
        beamRolls.push(rollD20(ctx.rng, effectiveMode));
      }
    }
    dieResults = beamRolls.flatMap((r) => r.rolls);
    // SRD 5.2.1 (condición Unconscious / Paralyzed): un ataque que IMPACTE a una
    // criatura inconsciente es crítico automático si el atacante está a 5 pies o menos.
    // El motor no modela distancia, así que para conjuros de ataque cuerpo a cuerpo se
    // asume que el lanzador está dentro de los 5 pies (aproximación declarada).
    // `autoCritFromMelee` ya resume las condiciones que lo habilitan (unconscious,
    // paralyzed) igual que el camino de armas en combat.ts.
    const autoCritVsHelpless =
      spec.attackType === 'melee' && targetEffects.autoCritFromMelee;
    const beamResults = beamRolls.map((r) => {
      const isNatural20 = r.chosen === 20;
      const isAutoMiss = r.chosen === 1;
      const total = r.chosen + spellAttackRes.totalMod;
      // El auto-crítico NO convierte un fallo en impacto: primero se resuelve el impacto.
      const hit = !isAutoMiss && (isNatural20 || total >= effectiveTargetAc);
      const isCritical = hit && (isNatural20 || autoCritVsHelpless);
      return {
        rolls: r.rolls,
        naturalRoll: r.chosen,
        total,
        hit,
        isCritical,
      };
    });
    const primaryBeam = beamResults[0]!;
    if (beamCount > 1) {
      beamAttacksSummary = beamResults.map((b) => ({ ...b }));
    }
    attackRollSummary = {
      ...primaryBeam,
      targetAc: effectiveTargetAc,
      effectiveMode,
    };
    const hitBeams = beamResults.filter((b) => b.hit);

    if (beamCount > 1 && spec.baseDice) {
      // SRD 5.2.1 *Eldritch Blast*: cada rayo hace su propio ataque y su propio
      // daño (1d10; crítico duplica sólo los dados de ese rayo).
      if (hitBeams.length > 0) {
        const baseExpr = computeEffectiveDice()!;
        const parsedBase = parseDiceExpression(baseExpr);
        damageDiceUsed = hitBeams
          .map((b) => (b.isCritical ? doubleDiceExpression(baseExpr) : baseExpr))
          .join(' + ');
        if (input.declared?.deferEffect) {
          effectPending = true;
        } else if (input.declared?.effectDieResults) {
          const expectedDice = hitBeams.reduce(
            (acc, b) => acc + parsedBase.count * (b.isCritical ? 2 : 1),
            0,
          );
          if (input.declared.effectDieResults.length !== expectedDice) {
            return {
              ok: false,
              code: 'DIE_OUT_OF_RANGE',
              messageEs: `Se esperaban ${expectedDice} dado(s) d${parsedBase.sides} para los rayos que impactaron de ${spec.nameEs}, pero se recibieron ${input.declared.effectDieResults.length}.`,
            };
          }
          for (const d of input.declared.effectDieResults) {
            if (!Number.isInteger(d) || d < 1 || d > parsedBase.sides) {
              return {
                ok: false,
                code: 'DIE_OUT_OF_RANGE',
                messageEs: `Dado fuera de rango (${d}): debe estar entre 1 y ${parsedBase.sides} para ${spec.nameEs}.`,
              };
            }
          }
          let cursor = 0;
          let sum = 0;
          for (const b of hitBeams) {
            const count = parsedBase.count * (b.isCritical ? 2 : 1);
            const slice = input.declared.effectDieResults.slice(
              cursor,
              cursor + count,
            );
            cursor += count;
            sum +=
              slice.reduce((acc, v) => acc + v, 0) + parsedBase.modifier;
          }
          damageRolls = [...input.declared.effectDieResults];
          rawDamage = Math.max(0, sum);
        } else {
          const rollsCollected: number[] = [];
          let sum = 0;
          for (const b of hitBeams) {
            const expr = b.isCritical
              ? doubleDiceExpression(baseExpr)
              : baseExpr;
            const rolled = rollDice(expr, ctx.rng);
            rollsCollected.push(...rolled.rolls);
            sum += Math.max(0, rolled.total);
          }
          damageRolls = rollsCollected;
          rawDamage = Math.max(0, sum);
        }
      }
    } else if (primaryBeam.hit && spec.baseDice) {
      const baseExpr = computeEffectiveDice()!;
      const projectiles =
        (spec.baseProjectiles ?? 1) +
        (spec.projectilesPerUpcast ?? 0) * extraUpcastLevels;
      damageDiceUsed =
        projectiles > 1
          ? `${projectiles}×(${primaryBeam.isCritical ? doubleDiceExpression(baseExpr) : baseExpr})`
          : primaryBeam.isCritical
            ? doubleDiceExpression(baseExpr)
            : baseExpr;
      const singleExpr = primaryBeam.isCritical
        ? doubleDiceExpression(baseExpr)
        : baseExpr;
      if (input.declared?.deferEffect) {
        effectPending = true;
      } else if (input.declared?.effectDieResults) {
        const res = parseDeclaredDice(singleExpr, input.declared.effectDieResults, projectiles);
        if (!res.ok) {
          return { ok: false, code: 'DIE_OUT_OF_RANGE', messageEs: res.messageEs };
        }
        damageRolls = res.rolls;
        rawDamage = Math.max(0, res.total + (spec.addsSpellMod ? stats.abilityMod : 0));
      } else {
        const rollsCollected: number[] = [];
        let sum = 0;
        for (let i = 0; i < projectiles; i += 1) {
          const res = rollDice(singleExpr, ctx.rng);
          rollsCollected.push(...res.rolls);
          sum += Math.max(0, res.total);
        }
        if (spec.addsSpellMod) {
          sum += stats.abilityMod;
        }
        damageRolls = rollsCollected;
        rawDamage = Math.max(0, sum);
      }
    }
  } else if (spec.kind === 'auto_hit') {
    const projectiles =
      (spec.baseProjectiles ?? 1) +
      (spec.projectilesPerUpcast ?? 0) * extraUpcastLevels;
    // Usa el mismo cómputo de dados que el resto de los branches (base + upcast por
    // nivel de espacio). Sin tope: SRD 5.2.1 no fija máximo para divine-smite.
    // SRD 5.2.1 *Divine Smite*: +1d8 radiante extra contra infernal (fiend) o no muerto (undead).
    const smiteBonusAgainstType =
      spec.id === 'divine-smite' &&
      targetCombatant?.creatureType !== undefined &&
      /^(fiend|undead)$/i.test(targetCombatant.creatureType);
    let singleExpr = computeEffectiveDice() ?? '1d4+1';
    if (smiteBonusAgainstType) {
      const parsedSmite = parseDiceExpression(singleExpr);
      singleExpr = `${parsedSmite.count + 1}d${parsedSmite.sides}${parsedSmite.modifier > 0 ? `+${parsedSmite.modifier}` : parsedSmite.modifier < 0 ? `${parsedSmite.modifier}` : ''}`;
    }
    damageDiceUsed =
      projectiles > 1 ? `${projectiles}×(${singleExpr})` : singleExpr;
    if (input.declared?.effectDieResults) {
      const res = parseDeclaredDice(singleExpr, input.declared.effectDieResults, projectiles);
      if (!res.ok) {
        return { ok: false, code: 'DIE_OUT_OF_RANGE', messageEs: res.messageEs };
      }
      damageRolls = res.rolls;
      rawDamage = res.total;
    } else {
      const rollsCollected: number[] = [];
      let sum = 0;
      for (let i = 0; i < projectiles; i += 1) {
        const res = rollDice(singleExpr, ctx.rng);
        rollsCollected.push(...res.rolls);
        sum += Math.max(0, res.total);
      }
      damageRolls = rollsCollected;
      rawDamage = Math.max(0, sum);
    }
  } else if (spec.kind === 'save') {
    const saveAbility = spec.saveAbility;
    if (!saveAbility) {
      // Defensivo: resolveSpellSpec ya rechaza un conjuro de salvación sin aptitud.
      return {
        ok: false,
        code: 'UNSUPPORTED_SPELL_METADATA',
        messageEs: `«${spec.nameEs}» no declara de qué aptitud es la salvación; el motor no adivina.`,
      };
    }
    const targetEffects = targetChar
      ? getConditionPenalty(targetChar, state.ruleset)
      : getConditionsEffects(targetCombatant?.conditions ?? [], 0);
    const targetSaveTags = buildRollTags({
      kind: 'save',
      ability: saveAbility,
      conditions: targetChar?.conditions ?? targetCombatant?.conditions ?? [],
      inCombat: Boolean(activeCombat),
      sceneId: input.sceneId,
    });
    const targetSaveRes = targetChar
      ? getSavingThrowModifier(targetChar, saveAbility, state.ruleset, {
          rng: ctx.rng,
          tags: targetSaveTags,
        })
      : resolveModifiers({
          activeEffects: targetCombatant?.activeEffects,
          target: 'save',
          tags: targetSaveTags,
          rng: ctx.rng,
        });
    const npcAbilitySaveMod =
      !targetChar && targetCombatant
        ? evaluateNonPcSaveMod(targetCombatant, saveAbility)
        : 0;
    const saveMod = targetSaveRes.totalMod + npcAbilitySaveMod;
    for (const effId of targetSaveRes.consumedEffectIds) {
      consumedAttackEffects.push({
        targetId: targetChar?.id ?? targetCombatant?.id ?? resolvedTargetId!,
        effectId: effId,
      });
    }
    const autoFail =
      targetEffects.autoFailStrDexSaves &&
      (saveAbility === 'str' || saveAbility === 'dex');
    const effectiveSaveMode = resolveRollMode({
      requested: input.mode ?? 'normal',
      hasAdvantage: targetSaveRes.grantsAdvantage,
      hasDisadvantage:
        targetSaveRes.imposesDisadvantage ||
        (saveAbility === 'dex' && targetEffects.disadvantageOnDexSaves),
    });
    const roll = autoFail
      ? { rolls: [1], chosen: 1 }
      : rollD20(ctx.rng, effectiveSaveMode);
    dieResults = roll.rolls;
    const total = autoFail ? 0 : roll.chosen + saveMod;
    // SRD 5.2.1 *Sleep*: las criaturas que no duermen (elfos, no muertos, constructos
    // o inmunes a inconsciente/agotamiento) superan automáticamente.
    const nonPcImmuneToSleep =
      targetCombatant !== undefined &&
      ((targetCombatant.creatureType !== undefined &&
        /^(undead|construct)$/i.test(targetCombatant.creatureType)) ||
        (targetCombatant.conditionImmunities ?? []).some((c) =>
          /^(unconscious|exhaustion)$/i.test(c),
        ));
    const sleepAutoSucceed =
      spec.id === 'sleep' &&
      ((targetChar !== undefined && isNonSleeperSpecies(targetChar)) ||
        nonPcImmuneToSleep);
    const saved =
      sleepAutoSucceed || (!autoFail && total >= stats.spellSaveDc);

    savingThrowSummary = {
      ability: saveAbility,
      dc: stats.spellSaveDc,
      rolls: roll.rolls,
      naturalRoll: roll.chosen,
      modifier: saveMod,
      total,
      saved,
    };

    if (spec.baseDice) {
      damageDiceUsed = computeEffectiveDice()!;
      let rolled: number;
      if (input.declared?.effectDieResults) {
        const res = parseDeclaredDice(damageDiceUsed, input.declared.effectDieResults);
        if (!res.ok) {
          return { ok: false, code: 'DIE_OUT_OF_RANGE', messageEs: res.messageEs };
        }
        damageRolls = res.rolls;
        rolled = res.total;
      } else {
        const dmgRes = rollDice(damageDiceUsed, ctx.rng);
        damageRolls = dmgRes.rolls;
        rolled = Math.max(0, dmgRes.total);
      }
      if (!saved) {
        rawDamage = rolled;
      } else if (spec.halfOnSave) {
        rawDamage = Math.floor(rolled / 2);
      } else {
        rawDamage = 0;
      }
    }

    if (!saved && spec.appliedConditionOnFail) {
      targetConditionApplied = spec.appliedConditionOnFail;
    }
  } else if (spec.kind === 'heal') {
    const baseExpr = computeEffectiveDice();
    let totalHeal = 0;
    if (baseExpr) {
      healingDiceUsed = spec.addsSpellMod
        ? `${baseExpr}+${stats.abilityMod}`
        : baseExpr;
      if (input.declared?.effectDieResults) {
        const res = parseDeclaredDice(baseExpr, input.declared.effectDieResults);
        if (!res.ok) {
          return { ok: false, code: 'DIE_OUT_OF_RANGE', messageEs: res.messageEs };
        }
        healingRolls = res.rolls;
        totalHeal += res.total + (spec.addsSpellMod ? stats.abilityMod : 0);
      } else {
        const healRes = rollDice(baseExpr, ctx.rng);
        healingRolls = healRes.rolls;
        totalHeal += healRes.total + (spec.addsSpellMod ? stats.abilityMod : 0);
      }
    }
    if (spec.flatBonus) {
      totalHeal += spec.flatBonus + 5 * extraUpcastLevels;
      if (!healingDiceUsed) {
        healingDiceUsed = `+${totalHeal}`;
      }
    }
    if (spec.flatBonusRaisesHpMax) {
      // SRD 5.2.1 *Aid*: aumenta PG máximos Y actuales (no es curación con tope).
      aidBonusAmount = spec.flatBonus! + 5 * extraUpcastLevels;
      healingDiceUsed = `+${aidBonusAmount}`;
    } else {
      // SRD 5.2.1 *Chill Touch*: el objetivo no puede recuperar PG.
      const blocked = targetChar
        ? isHealingBlockedByEffects(targetChar.activeEffects)
        : isHealingBlockedByEffects(targetCombatant?.activeEffects);
      if (blocked) {
        healingBlocked = true;
        healingApplied = 0;
      } else {
        healingApplied = Math.max(1, totalHeal);
      }
    }
  }

  // Apply damage/healing & build reversible stateDelta
  const stateDelta: GameStateDelta = {};
  if (freeFeatureUse) {
    stateDelta.featureUseChanges = [
      {
        actorId: caster.id,
        featureId: freeFeatureUse.featureId,
        before: freeFeatureUse.before,
        after: freeFeatureUse.after,
        max: freeFeatureUse.max,
        recharge: freeFeatureUse.recharge,
      },
    ];
  } else if (slotLevelUsed >= 1 && slotPoolBefore && slotPoolAfter) {
    stateDelta.spellSlotChanges = [
      {
        actorId: caster.id,
        level: String(slotLevelUsed),
        before: slotPoolBefore.current,
        after: slotPoolAfter.current,
      },
    ];
  }

  const effectsRemovedAcc: Array<{ targetId: string; effectId: string }> = [
    ...consumedAttackEffects,
  ];
  const conditionsRemovedAcc: Array<{ actorId: string; condition: Condition5e }> =
    [];

  if (spec.concentration) {
    if (caster.concentratingOn) {
      // SRD 5.2.1: lanzar CUALQUIER conjuro de concentración (incluido el mismo otra
      // vez, p. ej. maleficio sobre otro objetivo) termina la concentración anterior
      // antes de aplicar la nueva. El purge se calcula sobre `state` (pre-delta), así
      // que no puede borrar el efecto que este mismo lanzamiento agrega en el delta.
      const prevPurge = collectConcentrationPurge(
        state,
        caster.id,
        caster.concentratingOn,
      );
      effectsRemovedAcc.push(...prevPurge.effectsRemoved);
      conditionsRemovedAcc.push(...prevPurge.conditionsRemoved);
    }
    stateDelta.concentrationChanges = [
      {
        actorId: caster.id,
        before: caster.concentratingOn,
        after: spec.nameEs,
      },
    ];
  }

  // Attach tactical ActiveEffect when spell hits / target fails save / utility buff
  const shouldApplySpellEffect =
    !spec.flatBonusRaisesHpMax &&
    ((spec.kind === 'utility' && Boolean(targetChar || targetCombatant || !resolvedTargetId)) ||
      (spec.kind === 'attack' && Boolean(attackRollSummary?.hit)) ||
      (spec.kind === 'save' && Boolean(savingThrowSummary && !savingThrowSummary.saved)));
  const effectsAddedAcc: Array<{ targetId: string; effect: ActiveEffect }> = [];

  if (shouldApplySpellEffect) {
    const effectTargetId =
      targetChar?.id ?? targetCombatant?.id ?? resolvedTargetId ?? caster.id;
    const builtEffect = buildSpellActiveEffect({
      spellId: spec.id,
      effectId: ctx.createId(),
      sourceActorId: caster.id,
      targetNameEs: targetName ?? caster.name,
      spellSaveDc: stats.spellSaveDc,
    });
    if (builtEffect) {
      effectsAddedAcc.push({
        targetId: effectTargetId,
        effect: builtEffect,
      });
    }
  }

  let targetHpBefore: number | undefined;
  let targetHpAfter: number | undefined;
  let targetConcentrationCheck: ConcentrationCheckOutcome | undefined;

  const nextCombat = activeCombat ? cloneCombatLocal(activeCombat) : undefined;
  if (nextCombat && casterCombatantIdx >= 0) {
    consumeCombatActionEconomy(
      nextCombat.combatants[casterCombatantIdx]!,
      actionCost,
    );
    if (smiteConsumesMeleeHit) {
      delete nextCombat.combatants[casterCombatantIdx]!.lastMeleeHitTargetId;
    }
    stateDelta.combat = nextCombat;
  }
  const updatedCombatant =
    nextCombat && targetCombatantIdx >= 0
      ? nextCombat.combatants[targetCombatantIdx]
      : undefined;

  // SRD 5.2.1 *Aid*: +N a PG máximos y actuales por objetivo elegido (hasta 3).
  const aidOutcomes: Array<{
    targetId: string;
    targetName: string;
    hpMaxBefore: number;
    hpMaxAfter: number;
    hpBefore: number;
    hpAfter: number;
  }> = [];
  if (aidBonusAmount !== undefined && aidTargets && aidTargets.length > 0) {
    const hpChangesAcc = [...(stateDelta.hpChanges ?? [])];
    const charUpdatesAcc = [...(stateDelta.characterUpdates ?? [])];
    const condsRemovedAid = [...(stateDelta.conditionsRemoved ?? [])];
    const deathSavesAid = [...(stateDelta.deathSaveChanges ?? [])];
    for (const t of aidTargets) {
      const effectTargetId =
        t.char?.id ??
        (nextCombat && t.combatantIdx >= 0
          ? nextCombat.combatants[t.combatantIdx]!.id
          : t.targetId);
      if (t.char) {
        const hpMaxBefore = t.char.hp.max;
        const hpMaxAfter = hpMaxBefore + aidBonusAmount;
        const hpBefore = t.char.hp.current;
        const hpAfter = hpBefore + aidBonusAmount;
        charUpdatesAcc.push({ actorId: t.char.id, hpMax: hpMaxAfter });
        hpChangesAcc.push({ actorId: t.char.id, before: hpBefore, after: hpAfter });
        if (hpBefore === 0 && hpAfter > 0) {
          if (t.char.conditions.includes('unconscious')) {
            condsRemovedAid.push({ actorId: t.char.id, condition: 'unconscious' });
          }
          if (t.char.deathSaves) {
            deathSavesAid.push({
              actorId: t.char.id,
              before: t.char.deathSaves,
              after: { successes: 0, failures: 0, stable: false },
            });
          }
        }
        if (nextCombat && t.combatantIdx >= 0) {
          const comb = nextCombat.combatants[t.combatantIdx]!;
          comb.hp.max = hpMaxAfter;
          comb.hp.current = hpAfter;
          comb.defeated = false;
          if (hpBefore === 0 && hpAfter > 0 && comb.conditions) {
            comb.conditions = comb.conditions.filter((c) => c !== 'unconscious');
          }
          stateDelta.combat = nextCombat;
        }
        aidOutcomes.push({
          targetId: t.char.id,
          targetName: t.char.name,
          hpMaxBefore,
          hpMaxAfter,
          hpBefore,
          hpAfter,
        });
      } else if (nextCombat && t.combatantIdx >= 0) {
        const comb = nextCombat.combatants[t.combatantIdx]!;
        const hpMaxBefore = comb.hp.max;
        const hpMaxAfter = hpMaxBefore + aidBonusAmount;
        const hpBefore = comb.hp.current;
        const hpAfter = hpBefore + aidBonusAmount;
        comb.hp.max = hpMaxAfter;
        comb.hp.current = hpAfter;
        comb.defeated = false;
        stateDelta.combat = nextCombat;
        aidOutcomes.push({
          targetId: comb.id,
          targetName: comb.name,
          hpMaxBefore,
          hpMaxAfter,
          hpBefore,
          hpAfter,
        });
      }
      const built = buildSpellActiveEffect({
        spellId: spec.id,
        effectId: ctx.createId(),
        sourceActorId: caster.id,
        targetNameEs: t.targetName,
      });
      if (built) {
        effectsAddedAcc.push({ targetId: effectTargetId, effect: built });
      }
    }
    stateDelta.hpChanges = hpChangesAcc;
    stateDelta.characterUpdates = charUpdatesAcc;
    if (condsRemovedAid.length > 0) {
      stateDelta.conditionsRemoved = condsRemovedAid;
    }
    if (deathSavesAid.length > 0) {
      stateDelta.deathSaveChanges = deathSavesAid;
    }
    targetHpBefore = aidOutcomes[0]?.hpBefore;
    targetHpAfter = aidOutcomes[0]?.hpAfter;
  }

  if (rawDamage !== undefined && rawDamage > 0 && (targetChar || targetCombatant)) {
    const dmgRel = resolveDamageRelation(rawDamage, spec.damageType ?? 'force', {
      immunities: targetCombatant?.immunities ?? [],
      vulnerabilities: targetCombatant?.vulnerabilities ?? [],
      resistances: [
        ...(targetCombatant?.resistances ?? []),
        ...(targetChar?.resistances ?? []),
      ],
    });
    damageRelation = dmgRel.relation;
    damageApplied = dmgRel.damageApplied;

    // SRD 5.2.1 *Sleep*: recibir daño termina el conjuro sobre el objetivo.
    if (damageApplied > 0) {
      const sleepBreak = collectSleepBreakOnDamage(targetActiveEffects);
      if (sleepBreak.effectIds.length > 0) {
        const breakTargetId =
          targetChar?.id ?? targetCombatant?.id ?? resolvedTargetId!;
        for (const effectId of sleepBreak.effectIds) {
          effectsRemovedAcc.push({ targetId: breakTargetId, effectId });
        }
        for (const condition of sleepBreak.conditions) {
          conditionsRemovedAcc.push({ actorId: breakTargetId, condition });
        }
      }
    }

    if (targetChar) {
      const absorbed = Math.min(targetChar.hp.temp, damageApplied);
      const remaining = damageApplied - absorbed;
      targetHpBefore = targetChar.hp.current;
      targetHpAfter = Math.max(0, targetHpBefore - remaining);

      stateDelta.hpChanges = [
        { actorId: targetChar.id, before: targetHpBefore, after: targetHpAfter },
      ];
      if (absorbed > 0) {
        stateDelta.tempHpChanges = [
          {
            actorId: targetChar.id,
            before: targetChar.hp.temp,
            after: Math.max(0, targetChar.hp.temp - absorbed),
          },
        ];
      }

      if (state.ruleset === '5e-full' && targetHpAfter <= 0) {
        const existingDs = targetChar.deathSaves ?? {
          successes: 0,
          failures: 0,
          stable: false,
        };
        if (targetHpBefore > 0) {
          if (!targetChar.conditions.includes('unconscious')) {
            stateDelta.conditionsAdded = [
              ...(stateDelta.conditionsAdded ?? []),
              { actorId: targetChar.id, condition: 'unconscious' },
            ];
          }
          stateDelta.deathSaveChanges = [
            {
              actorId: targetChar.id,
              before: existingDs,
              after: { successes: 0, failures: 0, stable: false },
            },
          ];
        } else if (damageApplied > 0) {
          const added = attackRollSummary?.isCritical ? 2 : 1;
          const failures = Math.min(3, existingDs.failures + added);
          stateDelta.deathSaveChanges = [
            {
              actorId: targetChar.id,
              before: existingDs,
              after: {
                successes: existingDs.successes,
                failures,
                stable: false,
              },
            },
          ];
          if (failures >= 3) {
            stateDelta.flagsSet = {
              ...(stateDelta.flagsSet ?? {}),
              [`pc:${targetChar.id}:dead`]: true,
            };
          }
        }
      }

      targetConcentrationCheck = evaluateConcentrationCheck({
        character: targetChar,
        damageApplied,
        hpAfter: targetHpAfter,
        ruleset: state.ruleset,
        rng: ctx.rng,
      });
      if (
        targetConcentrationCheck &&
        !targetConcentrationCheck.maintained &&
        targetChar.concentratingOn
      ) {
        const tgtPurge = collectConcentrationPurge(
          state,
          targetChar.id,
          targetChar.concentratingOn,
        );
        effectsRemovedAcc.push(...tgtPurge.effectsRemoved);
        conditionsRemovedAcc.push(...tgtPurge.conditionsRemoved);
        stateDelta.concentrationChanges = [
          ...(stateDelta.concentrationChanges ?? []),
          {
            actorId: targetChar.id,
            before: targetChar.concentratingOn,
            after: null,
          },
        ];
      }
    } else if (updatedCombatant) {
      targetHpBefore = updatedCombatant.hp.current;
      targetHpAfter = Math.max(0, targetHpBefore - damageApplied);
      updatedCombatant.hp.current = targetHpAfter;
      updatedCombatant.defeated = targetHpAfter <= 0;
      stateDelta.combat = nextCombat;
    }

    if (updatedCombatant && targetChar && targetHpAfter !== undefined) {
      updatedCombatant.hp.current = targetHpAfter;
      if (state.ruleset === '5e-full') {
        const failuresAfter =
          stateDelta.deathSaveChanges?.[0]?.after.failures ??
          targetChar.deathSaves?.failures ??
          0;
        updatedCombatant.defeated = targetHpAfter <= 0 && failuresAfter >= 3;
      } else {
        updatedCombatant.defeated = targetHpAfter <= 0;
      }
      stateDelta.combat = nextCombat;
    }
  } else if (rawDamage === 0) {
    damageApplied = 0;
  }

  if (healingApplied !== undefined && healingApplied > 0) {
    if (targetChar) {
      targetHpBefore = targetChar.hp.current;
      targetHpAfter = Math.min(targetChar.hp.max, targetHpBefore + healingApplied);
      stateDelta.hpChanges = [
        { actorId: targetChar.id, before: targetHpBefore, after: targetHpAfter },
      ];
      if (targetHpBefore === 0 && targetHpAfter > 0) {
        if (targetChar.conditions.includes('unconscious')) {
          stateDelta.conditionsRemoved = [
            ...(stateDelta.conditionsRemoved ?? []),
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
      if (updatedCombatant) {
        updatedCombatant.hp.current = targetHpAfter;
        updatedCombatant.defeated = false;
        if (targetHpBefore === 0 && targetHpAfter > 0 && updatedCombatant.conditions) {
          updatedCombatant.conditions = updatedCombatant.conditions.filter(
            (c) => c !== 'unconscious',
          );
        }
        stateDelta.combat = nextCombat;
      }
    } else if (updatedCombatant) {
      targetHpBefore = updatedCombatant.hp.current;
      targetHpAfter = Math.min(
        updatedCombatant.hp.max,
        targetHpBefore + healingApplied,
      );
      updatedCombatant.hp.current = targetHpAfter;
      updatedCombatant.defeated = false;
      stateDelta.combat = nextCombat;
    }
  }

  if (targetConditionApplied) {
    if (targetChar && !targetChar.conditions.includes(targetConditionApplied)) {
      stateDelta.conditionsAdded = [
        ...(stateDelta.conditionsAdded ?? []),
        { actorId: targetChar.id, condition: targetConditionApplied },
      ];
    }
    if (updatedCombatant) {
      const conds = new Set(updatedCombatant.conditions ?? []);
      conds.add(targetConditionApplied);
      updatedCombatant.conditions = Array.from(conds);
      stateDelta.combat = nextCombat;
    }
  }

  if (effectsAddedAcc.length > 0) {
    stateDelta.effectsAdded = effectsAddedAcc;
  }
  if (effectsRemovedAcc.length > 0) {
    stateDelta.effectsRemoved = effectsRemovedAcc;
  }
  if (conditionsRemovedAcc.length > 0) {
    stateDelta.conditionsRemoved = [
      ...(stateDelta.conditionsRemoved ?? []),
      ...conditionsRemovedAcc,
    ];
    if (nextCombat) {
      for (const rem of conditionsRemovedAcc) {
        const comb = nextCombat.combatants.find(
          (c) => c.actorId === rem.actorId || c.id === rem.actorId,
        );
        if (comb?.conditions) {
          comb.conditions = comb.conditions.filter((c) => c !== rem.condition);
        }
      }
      stateDelta.combat = nextCombat;
    }
  }

  const declaredTotal = input.declared
    ? attackRollSummary?.total ??
      rawDamage ??
      healingApplied ??
      savingThrowSummary?.total ??
      null
    : null;
  const nextSeq = state.lastSeq + 1;
  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'SPELL_CAST',
    source: input.declared ? 'player-declared' : 'engine',
    visibility: input.visibility ?? 'public',
    actor: caster.id,
    checkId: null,
    declaredTotal,
    dieResults,
    payload: {
      sceneId: input.sceneId,
      casterId: caster.id,
      casterName: caster.name,
      spellId: spec.id,
      spellNameEs: spec.nameEs,
      spellLevel: spec.level,
      slotLevelUsed: castAsRitual ? 0 : slotLevelUsed,
      ...(castAsRitual ? { castAsRitual: true } : {}),
      kind: spec.kind,
      actionCost,
      concentration: spec.concentration,
      spellAttackBonus: stats.spellAttackBonus,
      spellSaveDc: stats.spellSaveDc,
      ...(resolvedTargetId ? { targetId: resolvedTargetId } : {}),
      ...(targetName ? { targetName } : {}),
      ...(attackRollSummary ? { attackRoll: attackRollSummary } : {}),
      ...(beamAttacksSummary ? { beamAttacks: beamAttacksSummary } : {}),
      ...(savingThrowSummary ? { savingThrow: savingThrowSummary } : {}),
      ...(damageApplied !== undefined ? { damageApplied, damageType: spec.damageType } : {}),
      ...(healingApplied !== undefined ? { healingApplied } : {}),
      ...(healingBlocked ? { healingBlocked: true } : {}),
      ...(aidOutcomes.length > 0 ? { aidApplied: aidOutcomes } : {}),
      ...(targetHpBefore !== undefined ? { targetHpBefore, targetHpAfter } : {}),
      ...(targetConditionApplied ? { targetConditionApplied } : {}),
      ...(slotPoolAfter ? { slotPoolAfter } : {}),
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    spellId: spec.id,
    spellNameEs: spec.nameEs,
    spellLevel: spec.level,
    slotLevelUsed: castAsRitual ? 0 : slotLevelUsed,
    ...(castAsRitual ? { castAsRitual: true } : {}),
    kind: spec.kind,
    concentration: spec.concentration,
    spellAttackBonus: stats.spellAttackBonus,
    spellSaveDc: stats.spellSaveDc,
    ...(resolvedTargetId ? { targetId: resolvedTargetId } : {}),
    ...(targetName ? { targetName } : {}),
    ...(attackRollSummary ? { attackRoll: attackRollSummary } : {}),
    ...(beamAttacksSummary ? { beamAttacks: beamAttacksSummary } : {}),
    ...(savingThrowSummary ? { savingThrow: savingThrowSummary } : {}),
    ...(damageRolls ? { damageRolls } : {}),
    ...(damageDiceUsed ? { damageDiceUsed } : {}),
    ...(spec.damageType ? { damageType: spec.damageType } : {}),
    ...(rawDamage !== undefined ? { rawDamage } : {}),
    ...(damageApplied !== undefined ? { damageApplied } : {}),
    ...(damageRelation ? { damageRelation } : {}),
    ...(healingRolls ? { healingRolls } : {}),
    ...(healingDiceUsed ? { healingDiceUsed } : {}),
    ...(healingApplied !== undefined ? { healingApplied } : {}),
    ...(healingBlocked ? { healingBlocked: true } : {}),
    ...(aidOutcomes.length > 0 ? { aidApplied: aidOutcomes } : {}),
    ...(effectPending ? { effectPending: true } : {}),
    ...(targetHpBefore !== undefined ? { targetHpBefore, targetHpAfter } : {}),
    ...(targetConditionApplied ? { targetConditionApplied } : {}),
    ...(targetConcentrationCheck ? { targetConcentrationCheck } : {}),
    ...(slotPoolAfter ? { slotPoolAfter } : {}),
    summaryEs: spec.summaryEs,
    event,
    nextState,
  };
}

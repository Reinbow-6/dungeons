import { z } from 'zod';
import type { AdventureCreature } from './adventure-pack.js';
import { computeCharacterAc } from './economy.js';
import {
  applyDelta,
  type CharacterUpdateDelta,
  type GameEvent,
  type GameStateDelta,
} from './events.js';
import { getAbilityModifier } from './modifiers.js';
import type { ResolverContext } from './resolvers.js';
import { rollDice } from './rng.js';
import {
  AbilitySchema,
  SkillSchema,
  VisibilitySchema,
  type Ability,
  type Character,
  type CharacterClassId,
  type CharacterFeature,
  type CombatState,
  type GameState,
  type HitDieType,
  type Skill,
  type SpellSlotPool,
} from './types.js';

/**
 * Official SRD 5.2.1 cumulative XP required to reach each level (1..20).
 */
export const XP_THRESHOLDS_BY_LEVEL: Record<number, number> = {
  1: 0,
  2: 300,
  3: 900,
  4: 2700,
  5: 6500,
  6: 14000,
  7: 23000,
  8: 34000,
  9: 48000,
  10: 64000,
  11: 85000,
  12: 100000,
  13: 120000,
  14: 140000,
  15: 165000,
  16: 195000,
  17: 225000,
  18: 265000,
  19: 305000,
  20: 355000,
};

/**
 * Official SRD 5.2.1 Challenge Rating to Experience Points table.
 */
export const CR_TO_XP: Record<number, number> = {
  0: 10,
  0.125: 25,
  0.25: 50,
  0.5: 100,
  1: 200,
  2: 450,
  3: 700,
  4: 1100,
  5: 1800,
  6: 2300,
  7: 2900,
  8: 3900,
  9: 5000,
  10: 5900,
  11: 7200,
  12: 8400,
  13: 10000,
  14: 11500,
  15: 13000,
  16: 15000,
  17: 18000,
  18: 20000,
  19: 22000,
  20: 25000,
  21: 33000,
  22: 41000,
  23: 50000,
  24: 62000,
  25: 75000,
  26: 90000,
  27: 105000,
  28: 120000,
  29: 135000,
  30: 155000,
};

export const ASI_LEVELS = [4, 8, 12, 16, 19] as const;

export function getXpForCr(cr: number): number {
  if (!Number.isFinite(cr) || cr < 0) return 0;
  const exact = CR_TO_XP[cr];
  if (exact !== undefined) return exact;
  const keys = Object.keys(CR_TO_XP)
    .map(Number)
    .sort((a, b) => a - b);
  let bestKey = 0;
  for (const k of keys) {
    if (k <= cr) bestKey = k;
  }
  return CR_TO_XP[bestKey] ?? 0;
}

export interface ClassFeatureTemplate {
  id: string;
  nameEs: string;
  descriptionEs: string;
}

export interface ClassProgressionSpec {
  id: CharacterClassId;
  nameEs: string;
  shortDescEs: string;
  primaryAbilities: readonly Ability[];
  hitDie: HitDieType;
  averageHpPerLevel: number;
  savingThrows: readonly [Ability, Ability];
  skillChoicesCount: number;
  allowedSkills: readonly Skill[];
  armorProficiencies: readonly ('light' | 'medium' | 'heavy' | 'shield')[];
  armorSummaryEs: string;
  weaponSummaryEs: string;
  spellcastingAbility: Ability | null;
  casterProgression: 'full' | 'half' | 'none';
  spellSlotsByLevel: Record<number, Record<string, number>>;
  spellLearnCountsByLevel: Record<number, { cantrips: number; spells: number }>;
  asiLevels: readonly number[];
  featuresByLevel: Record<number, readonly ClassFeatureTemplate[]>;
}

const FULL_CASTER_SLOTS: Record<number, Record<string, number>> = {
  1: { '1': 2 },
  2: { '1': 3 },
  3: { '1': 4, '2': 2 },
  4: { '1': 4, '2': 3 },
  5: { '1': 4, '2': 3, '3': 2 },
  6: { '1': 4, '2': 3, '3': 3 },
  7: { '1': 4, '2': 3, '3': 3, '4': 1 },
  8: { '1': 4, '2': 3, '3': 3, '4': 2 },
  9: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 1 },
  10: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2 },
  11: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1 },
  12: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1 },
  13: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1, '7': 1 },
  14: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1, '7': 1 },
  15: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1, '7': 1, '8': 1 },
  16: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1, '7': 1, '8': 1 },
  17: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1, '7': 1, '8': 1, '9': 1 },
  18: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 3, '6': 1, '7': 1, '8': 1, '9': 1 },
  19: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 3, '6': 2, '7': 1, '8': 1, '9': 1 },
  20: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 3, '6': 2, '7': 2, '8': 1, '9': 1 },
};

const HALF_CASTER_SLOTS: Record<number, Record<string, number>> = {
  1: { '1': 2 },
  2: { '1': 2 },
  3: { '1': 3 },
  4: { '1': 3 },
  5: { '1': 4, '2': 2 },
  6: { '1': 4, '2': 2 },
  7: { '1': 4, '2': 3 },
  8: { '1': 4, '2': 3 },
  9: { '1': 4, '2': 3, '3': 2 },
  10: { '1': 4, '2': 3, '3': 2 },
  11: { '1': 4, '2': 3, '3': 3 },
  12: { '1': 4, '2': 3, '3': 3 },
  13: { '1': 4, '2': 3, '3': 3, '4': 1 },
  14: { '1': 4, '2': 3, '3': 3, '4': 1 },
  15: { '1': 4, '2': 3, '3': 3, '4': 2 },
  16: { '1': 4, '2': 3, '3': 3, '4': 2 },
  17: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 1 },
  18: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 1 },
  19: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2 },
  20: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2 },
};

function makeEmptySpellCounts(): Record<number, { cantrips: number; spells: number }> {
  const out: Record<number, { cantrips: number; spells: number }> = {};
  for (let lvl = 1; lvl <= 20; lvl += 1) {
    out[lvl] = { cantrips: 0, spells: 0 };
  }
  return out;
}

function makeEmptySlots(): Record<number, Record<string, number>> {
  const out: Record<number, Record<string, number>> = {};
  for (let lvl = 1; lvl <= 20; lvl += 1) {
    out[lvl] = {};
  }
  return out;
}

const NO_SLOTS = makeEmptySlots();
const NO_SPELLS = makeEmptySpellCounts();

const ALL_SKILLS: readonly Skill[] = SkillSchema.options;

/**
 * Declarative SRD 5.2.1 progression specifications for the 6 core classes.
 */
export const CLASS_PROGRESSION_SPECS: Record<
  CharacterClassId,
  ClassProgressionSpec
> = {
  fighter: {
    id: 'fighter',
    nameEs: 'Guerrero',
    shortDescEs:
      'Maestro de armas y armaduras pesadas, resistente en primera línea.',
    primaryAbilities: ['str', 'dex'],
    hitDie: 'd10',
    averageHpPerLevel: 6,
    savingThrows: ['str', 'con'],
    skillChoicesCount: 2,
    allowedSkills: [
      'acrobatics',
      'animal_handling',
      'athletics',
      'history',
      'insight',
      'intimidation',
      'perception',
      'persuasion',
      'survival',
    ],
    armorProficiencies: ['light', 'medium', 'heavy', 'shield'],
    armorSummaryEs: 'Armaduras ligeras, medias, pesadas y escudos',
    weaponSummaryEs: 'Armas sencillas y marciales',
    spellcastingAbility: null,
    casterProgression: 'none',
    spellSlotsByLevel: NO_SLOTS,
    spellLearnCountsByLevel: NO_SPELLS,
    asiLevels: ASI_LEVELS,
    featuresByLevel: {
      1: [
        {
          id: 'fighting_style',
          nameEs: 'Estilo de combate',
          descriptionEs:
            'Adoptás una especialidad marcial (Defensa, Duelista o Tiro con arco).',
        },
        {
          id: 'second_wind',
          nameEs: 'Tomar aliento',
          descriptionEs:
            'Como acción adicional recuperás 1d10 + nivel de Guerrero PG (2 usos por descanso largo, +1 por descanso corto).',
        },
        {
          id: 'weapon_mastery',
          nameEs: 'Maestría con armas',
          descriptionEs:
            'Dominás las propiedades de maestría de 3 tipos de armas.',
        },
      ],
      2: [
        {
          id: 'action_surge',
          nameEs: 'Oleada de acción',
          descriptionEs:
            'Obtenés una acción adicional en tu turno una vez por descanso corto o largo.',
        },
        {
          id: 'tactical_mind',
          nameEs: 'Mente táctica',
          descriptionEs:
            'Podés gastar un uso de Tomar aliento para sumar 1d10 a una prueba de característica fallida.',
        },
      ],
      3: [
        {
          id: 'fighter_subclass',
          nameEs: 'Subclase de Guerrero (Campeón)',
          descriptionEs:
            'Tus ataques con arma logran golpes críticos con 19 o 20 en el dado.',
        },
      ],
      4: [
        {
          id: 'asi_4',
          nameEs: 'Mejora de característica / Dote',
          descriptionEs:
            'Aumentás una puntuación en +2, dos en +1 o elegís una dote SRD 5.2.1.',
        },
      ],
      5: [
        {
          id: 'extra_attack',
          nameEs: 'Ataque adicional',
          descriptionEs:
            'Atacás dos veces en lugar de una cuando realizás la acción de Atacar.',
        },
        {
          id: 'tactical_shift',
          nameEs: 'Desplazamiento táctico',
          descriptionEs:
            'Al usar Tomar aliento podés moverte hasta la mitad de tu velocidad sin provocar ataques de oportunidad.',
        },
      ],
      7: [
        {
          id: 'remarkable_athlete',
          nameEs: 'Atleta extraordinario',
          descriptionEs:
            'Ventaja en tiradas de iniciativa y pruebas de Atletismo.',
        },
      ],
      9: [
        {
          id: 'indomitable',
          nameEs: 'Indomable',
          descriptionEs:
            'Podés repetir una tirada de salvación fallida sumando tu nivel de Guerrero.',
        },
      ],
      11: [
        {
          id: 'two_extra_attacks',
          nameEs: 'Dos ataques adicionales',
          descriptionEs:
            'Atacás tres veces cuando realizás la acción de Atacar.',
        },
      ],
      20: [
        {
          id: 'three_extra_attacks',
          nameEs: 'Tres ataques adicionales',
          descriptionEs:
            'Atacás cuatro veces cuando realizás la acción de Atacar.',
        },
      ],
    },
  },

  ranger: {
    id: 'ranger',
    nameEs: 'Explorador',
    shortDescEs:
      'Rastreador ágil de fronteras que combina combate marcial y magia natural.',
    primaryAbilities: ['dex', 'wis'],
    hitDie: 'd10',
    averageHpPerLevel: 6,
    savingThrows: ['str', 'dex'],
    skillChoicesCount: 3,
    allowedSkills: [
      'animal_handling',
      'athletics',
      'insight',
      'investigation',
      'nature',
      'perception',
      'stealth',
      'survival',
    ],
    armorProficiencies: ['light', 'medium', 'shield'],
    armorSummaryEs: 'Armaduras ligeras, medias y escudos',
    weaponSummaryEs: 'Armas sencillas y marciales',
    spellcastingAbility: 'wis',
    casterProgression: 'half',
    spellSlotsByLevel: HALF_CASTER_SLOTS,
    spellLearnCountsByLevel: {
      1: { cantrips: 0, spells: 2 },
      2: { cantrips: 0, spells: 3 },
      3: { cantrips: 0, spells: 4 },
      4: { cantrips: 0, spells: 5 },
      5: { cantrips: 0, spells: 6 },
      6: { cantrips: 0, spells: 6 },
      7: { cantrips: 0, spells: 7 },
      8: { cantrips: 0, spells: 7 },
      9: { cantrips: 0, spells: 9 },
      10: { cantrips: 0, spells: 9 },
      11: { cantrips: 0, spells: 10 },
      12: { cantrips: 0, spells: 10 },
      13: { cantrips: 0, spells: 11 },
      14: { cantrips: 0, spells: 11 },
      15: { cantrips: 0, spells: 12 },
      16: { cantrips: 0, spells: 12 },
      17: { cantrips: 0, spells: 14 },
      18: { cantrips: 0, spells: 14 },
      19: { cantrips: 0, spells: 15 },
      20: { cantrips: 0, spells: 15 },
    },
    asiLevels: ASI_LEVELS,
    featuresByLevel: {
      1: [
        {
          id: 'favored_enemy',
          nameEs: 'Enemigo predilecto',
          descriptionEs:
            'Tenés siempre preparado Marca del cazador y podés lanzarlo sin gastar espacio (2 veces/descanso largo).',
        },
        {
          id: 'ranger_spellcasting',
          nameEs: 'Lanzamiento de conjuros',
          descriptionEs:
            'Canalizás magia de la naturaleza usando Sabiduría desde nivel 1 (SRD 5.2.1).',
        },
      ],
      2: [
        {
          id: 'deft_explorer',
          nameEs: 'Explorador experto',
          descriptionEs:
            'Obtenés Pericia en una habilidad competente y dos idiomas adicionales.',
        },
        {
          id: 'ranger_fighting_style',
          nameEs: 'Estilo de combate',
          descriptionEs:
            'Elegís una especialidad como Tiro con arco (+2 ataque a distancia) o Combate con dos armas.',
        },
      ],
      3: [
        {
          id: 'ranger_subclass',
          nameEs: 'Subclase de Explorador (Cazador)',
          descriptionEs:
            'Especialización en abatir presas con Presa del cazador (+1d8 daño).',
        },
      ],
      5: [
        {
          id: 'extra_attack',
          nameEs: 'Ataque adicional',
          descriptionEs:
            'Atacás dos veces cuando realizás la acción de Atacar.',
        },
      ],
      6: [
        {
          id: 'roving',
          nameEs: 'Paso errante',
          descriptionEs:
            'Tu velocidad aumenta en +10 pies y ganás velocidad de trepar y nadar.',
        },
      ],
      14: [
        {
          id: 'vanish',
          nameEs: 'Desvanecerse',
          descriptionEs:
            'Podés usar la acción de Esconderte como acción adicional en tu turno.',
        },
      ],
    },
  },

  rogue: {
    id: 'rogue',
    nameEs: 'Pícaro',
    shortDescEs:
      'Especialista en sigilo, pericia y ataques furtivos de precisión letal.',
    primaryAbilities: ['dex'],
    hitDie: 'd8',
    averageHpPerLevel: 5,
    savingThrows: ['dex', 'int'],
    skillChoicesCount: 4,
    allowedSkills: [
      'acrobatics',
      'athletics',
      'deception',
      'insight',
      'intimidation',
      'investigation',
      'perception',
      'persuasion',
      'sleight_of_hand',
      'stealth',
    ],
    armorProficiencies: ['light'],
    armorSummaryEs: 'Armadura ligera',
    weaponSummaryEs: 'Armas sencillas y marciales sutiles o ligeras',
    spellcastingAbility: null,
    casterProgression: 'none',
    spellSlotsByLevel: NO_SLOTS,
    spellLearnCountsByLevel: NO_SPELLS,
    asiLevels: ASI_LEVELS,
    featuresByLevel: {
      1: [
        {
          id: 'expertise',
          nameEs: 'Pericia',
          descriptionEs:
            'Duplicás tu bonificador de competencia en dos habilidades competentes.',
        },
        {
          id: 'sneak_attack',
          nameEs: 'Ataque furtivo',
          descriptionEs:
            'Infligís 1d6 de daño adicional (escala con el nivel) con ventaja o un aliado adyacente.',
        },
        {
          id: 'thieves_cant',
          nameEs: 'Jerga de ladrones',
          descriptionEs:
            'Dominás códigos secretos, señales y dialectos del submundo.',
        },
      ],
      2: [
        {
          id: 'cunning_action',
          nameEs: 'Acción astuta',
          descriptionEs:
            'Podés usar Correr, Retirarse o Esconderse como acción adicional.',
        },
      ],
      3: [
        {
          id: 'rogue_subclass',
          nameEs: 'Subclase de Pícaro (Ladrón)',
          descriptionEs:
            'Manos rápidas y escalada ágil para dominar entornos urbanos y mazmorras.',
        },
        {
          id: 'steady_aim',
          nameEs: 'Puntería firme',
          descriptionEs:
            'Como acción adicional obtenés ventaja en tu siguiente ataque si no te moviste.',
        },
      ],
      5: [
        {
          id: 'uncanny_dodge',
          nameEs: 'Esquiva asombrosa',
          descriptionEs:
            'Usás tu reacción para reducir a la mitad el daño de un ataque que te impacte.',
        },
      ],
      7: [
        {
          id: 'evasion',
          nameEs: 'Evasión',
          descriptionEs:
            'No recibís daño al superar salvaciones de Destreza y solo mitad si fallás.',
        },
      ],
      11: [
        {
          id: 'reliable_talent',
          nameEs: 'Talento fiable',
          descriptionEs:
            'Cualquier tirada de d20 menor a 10 en una habilidad competente cuenta como 10.',
        },
      ],
    },
  },

  cleric: {
    id: 'cleric',
    nameEs: 'Clérigo',
    shortDescEs:
      'Canalizador divino capaz de sanar aliados, expulsar no-muertos y sostener el frente.',
    primaryAbilities: ['wis'],
    hitDie: 'd8',
    averageHpPerLevel: 5,
    savingThrows: ['wis', 'cha'],
    skillChoicesCount: 2,
    allowedSkills: [
      'history',
      'insight',
      'medicine',
      'persuasion',
      'religion',
    ],
    armorProficiencies: ['light', 'medium', 'shield'],
    armorSummaryEs: 'Armaduras ligeras, medias y escudos',
    weaponSummaryEs: 'Armas sencillas',
    spellcastingAbility: 'wis',
    casterProgression: 'full',
    spellSlotsByLevel: FULL_CASTER_SLOTS,
    spellLearnCountsByLevel: {
      1: { cantrips: 3, spells: 4 },
      2: { cantrips: 3, spells: 5 },
      3: { cantrips: 3, spells: 6 },
      4: { cantrips: 4, spells: 7 },
      5: { cantrips: 4, spells: 9 },
      6: { cantrips: 4, spells: 10 },
      7: { cantrips: 4, spells: 11 },
      8: { cantrips: 4, spells: 12 },
      9: { cantrips: 4, spells: 14 },
      10: { cantrips: 5, spells: 15 },
      11: { cantrips: 5, spells: 16 },
      12: { cantrips: 5, spells: 16 },
      13: { cantrips: 5, spells: 17 },
      14: { cantrips: 5, spells: 17 },
      15: { cantrips: 5, spells: 18 },
      16: { cantrips: 5, spells: 18 },
      17: { cantrips: 5, spells: 19 },
      18: { cantrips: 5, spells: 20 },
      19: { cantrips: 5, spells: 21 },
      20: { cantrips: 5, spells: 22 },
    },
    asiLevels: ASI_LEVELS,
    featuresByLevel: {
      1: [
        {
          id: 'cleric_spellcasting',
          nameEs: 'Lanzamiento de conjuros',
          descriptionEs:
            'Preparás y lanzás conjuros divinos usando Sabiduría como aptitud mágica.',
        },
        {
          id: 'divine_order',
          nameEs: 'Orden divina',
          descriptionEs:
            'Elegís Protector (armadura pesada y armas marciales) o Taumaturgo (+1 truco y +SAB a Religión/Arcanos).',
        },
      ],
      2: [
        {
          id: 'channel_divinity',
          nameEs: 'Canalizar divinidad',
          descriptionEs:
            'Invocás energía divina para Expulsar muertos vivientes o emitir una Chispa divina.',
        },
      ],
      3: [
        {
          id: 'cleric_subclass',
          nameEs: 'Dominio divino (Dominio de la Vida)',
          descriptionEs:
            'Tus conjuros de curación restauran PG adicionales (2 + nivel del espacio).',
        },
      ],
      5: [
        {
          id: 'sear_undead',
          nameEs: 'Abrasar muertos vivientes',
          descriptionEs:
            'Al usar Expulsar muertos vivientes infligís daño radiante igual a Xd8 según tu Sabiduría.',
        },
      ],
      10: [
        {
          id: 'divine_intervention',
          nameEs: 'Intervención divina',
          descriptionEs:
            'Invocás directamente a tu deidad para lanzar cualquier conjuro de Clérigo de nivel 5 o inferior sin gastar espacio.',
        },
      ],
    },
  },

  wizard: {
    id: 'wizard',
    nameEs: 'Mago',
    shortDescEs:
      'Erudito de lo arcano con el repertorio mágico más versátil y devastador.',
    primaryAbilities: ['int'],
    hitDie: 'd6',
    averageHpPerLevel: 4,
    savingThrows: ['int', 'wis'],
    skillChoicesCount: 2,
    allowedSkills: [
      'arcana',
      'history',
      'insight',
      'investigation',
      'medicine',
      'nature',
      'religion',
    ],
    armorProficiencies: [],
    armorSummaryEs: 'Sin competencia en armaduras',
    weaponSummaryEs: 'Armas sencillas',
    spellcastingAbility: 'int',
    casterProgression: 'full',
    spellSlotsByLevel: FULL_CASTER_SLOTS,
    spellLearnCountsByLevel: {
      1: { cantrips: 3, spells: 4 },
      2: { cantrips: 3, spells: 5 },
      3: { cantrips: 3, spells: 6 },
      4: { cantrips: 4, spells: 7 },
      5: { cantrips: 4, spells: 9 },
      6: { cantrips: 4, spells: 10 },
      7: { cantrips: 4, spells: 11 },
      8: { cantrips: 4, spells: 12 },
      9: { cantrips: 4, spells: 14 },
      10: { cantrips: 5, spells: 15 },
      11: { cantrips: 5, spells: 16 },
      12: { cantrips: 5, spells: 16 },
      13: { cantrips: 5, spells: 18 },
      14: { cantrips: 5, spells: 18 },
      15: { cantrips: 5, spells: 19 },
      16: { cantrips: 5, spells: 21 },
      17: { cantrips: 5, spells: 22 },
      18: { cantrips: 5, spells: 23 },
      19: { cantrips: 5, spells: 24 },
      20: { cantrips: 5, spells: 25 },
    },
    asiLevels: ASI_LEVELS,
    featuresByLevel: {
      1: [
        {
          id: 'wizard_spellcasting',
          nameEs: 'Lanzamiento de conjuros',
          descriptionEs:
            'Preparás conjuros arcanos de tu libro usando Inteligencia como aptitud mágica.',
        },
        {
          id: 'arcane_recovery',
          nameEs: 'Recuperación arcana',
          descriptionEs:
            'Una vez al día durante un descanso corto recuperás espacios de conjuro por valor total de hasta mitad de tu nivel (redondeado arriba).',
        },
        {
          id: 'ritual_adept',
          nameEs: 'Adepto ritual',
          descriptionEs:
            'Podés lanzar como ritual cualquier conjuro ritual de tu libro sin tenerlo preparado.',
        },
      ],
      2: [
        {
          id: 'scholar',
          nameEs: 'Erudito',
          descriptionEs:
            'Obtenés Pericia en una de tus competencias académicas (Arcanos, Historia, Investigación, Naturaleza o Religión).',
        },
      ],
      3: [
        {
          id: 'wizard_subclass',
          nameEs: 'Tradición arcana (Evocador)',
          descriptionEs:
            'Protegés a tus aliados de tus propios conjuros de evocación en área.',
        },
      ],
      18: [
        {
          id: 'spell_mastery',
          nameEs: 'Maestría en conjuros',
          descriptionEs:
            'Podés lanzar a voluntad un conjuro de nivel 1 y otro de nivel 2 sin gastar espacios.',
        },
      ],
    },
  },

  bard: {
    id: 'bard',
    nameEs: 'Bardo',
    shortDescEs:
      'Versátil narrador y lanzador arcano que inspira aliados y manipula el campo de batalla.',
    primaryAbilities: ['cha'],
    hitDie: 'd8',
    averageHpPerLevel: 5,
    savingThrows: ['dex', 'cha'],
    skillChoicesCount: 3,
    allowedSkills: ALL_SKILLS,
    armorProficiencies: ['light'],
    armorSummaryEs: 'Armadura ligera',
    weaponSummaryEs: 'Armas sencillas',
    spellcastingAbility: 'cha',
    casterProgression: 'full',
    spellSlotsByLevel: FULL_CASTER_SLOTS,
    spellLearnCountsByLevel: {
      1: { cantrips: 2, spells: 4 },
      2: { cantrips: 2, spells: 5 },
      3: { cantrips: 2, spells: 6 },
      4: { cantrips: 3, spells: 7 },
      5: { cantrips: 3, spells: 9 },
      6: { cantrips: 3, spells: 10 },
      7: { cantrips: 3, spells: 11 },
      8: { cantrips: 3, spells: 12 },
      9: { cantrips: 3, spells: 14 },
      10: { cantrips: 4, spells: 15 },
      11: { cantrips: 4, spells: 16 },
      12: { cantrips: 4, spells: 16 },
      13: { cantrips: 4, spells: 17 },
      14: { cantrips: 4, spells: 17 },
      15: { cantrips: 4, spells: 18 },
      16: { cantrips: 4, spells: 18 },
      17: { cantrips: 4, spells: 19 },
      18: { cantrips: 4, spells: 20 },
      19: { cantrips: 4, spells: 21 },
      20: { cantrips: 4, spells: 22 },
    },
    asiLevels: ASI_LEVELS,
    featuresByLevel: {
      1: [
        {
          id: 'bardic_inspiration',
          nameEs: 'Inspiración bárdica',
          descriptionEs:
            'Otorgás dados de inspiración (d6, escala con el nivel) a tus aliados como acción adicional.',
        },
        {
          id: 'bard_spellcasting',
          nameEs: 'Lanzamiento de conjuros',
          descriptionEs:
            'Lanzás conjuros arcanos de Bardo usando Carisma como aptitud mágica.',
        },
      ],
      2: [
        {
          id: 'expertise',
          nameEs: 'Pericia',
          descriptionEs:
            'Duplicás tu bonificador de competencia en dos habilidades competentes.',
        },
        {
          id: 'jack_of_all_trades',
          nameEs: 'Polifacético',
          descriptionEs:
            'Sumás la mitad de tu bonificador de competencia a las pruebas de característica en las que no sos competente.',
        },
      ],
      3: [
        {
          id: 'bard_subclass',
          nameEs: 'Colegio bárdico (Colegio de la Sabiduría)',
          descriptionEs:
            'Obtenés competencias adicionales y Palabras cortantes para restar tu dado de inspiración a enemigos.',
        },
      ],
      5: [
        {
          id: 'font_of_inspiration',
          nameEs: 'Fuente de inspiración',
          descriptionEs:
            'Recuperás tus usos de Inspiración bárdica al terminar un descanso corto o largo.',
        },
      ],
      10: [
        {
          id: 'magical_secrets',
          nameEs: 'Secretos mágicos',
          descriptionEs:
            'Aprendés conjuros de las listas de Bardo, Clérigo, Druida o Mago.',
        },
      ],
    },
  },
};

export type SrdFeatId =
  | 'alert'
  | 'tough'
  | 'lucky'
  | 'war_caster'
  | 'observant'
  | 'athlete';

export interface SrdFeatSpec {
  id: SrdFeatId;
  nameEs: string;
  category: 'origin' | 'general';
  abilityChoices?: readonly Ability[];
  summaryEs: string;
  descriptionEs: string;
}

/**
 * Curated SRD 5.2.1 feats available during character progression.
 */
export const SRD_FEATS_521: Record<SrdFeatId, SrdFeatSpec> = {
  alert: {
    id: 'alert',
    nameEs: 'Alerta',
    category: 'origin',
    summaryEs: '+Bonificador de competencia a la iniciativa.',
    descriptionEs:
      'Sumás tu bonificador de competencia a todas las tiradas de Iniciativa y podés intercambiar tu posición de iniciativa con un aliado voluntario al inicio del combate.',
  },
  tough: {
    id: 'tough',
    nameEs: 'Duro',
    category: 'origin',
    summaryEs: '+2 PG máximos por nivel (retroactivo y futuro).',
    descriptionEs:
      'Tu máximo de Puntos de Golpe aumenta en 2 por cada nivel que tengas al elegir esta dote, y aumenta en +2 adicionales cada vez que subas de nivel.',
  },
  lucky: {
    id: 'lucky',
    nameEs: 'Afortunado',
    category: 'origin',
    summaryEs: 'Puntos de suerte iguales a tu bonificador de competencia.',
    descriptionEs:
      'Obtenés puntos de suerte iguales a tu bonificador de competencia (por descanso largo) para ganar ventaja en una prueba de d20 o imponer desventaja a un ataque contra vos.',
  },
  war_caster: {
    id: 'war_caster',
    nameEs: 'Conjurador de guerra',
    category: 'general',
    abilityChoices: ['int', 'wis', 'cha'],
    summaryEs: '+1 INT/SAB/CAR y ventaja en salvaciones de Concentración.',
    descriptionEs:
      'Aumentás INT, SAB o CAR en +1 (máx. 20), tenés ventaja en tiradas de salvación de Constitución para mantener la concentración y podés realizar componentes somáticos con armas o escudo.',
  },
  observant: {
    id: 'observant',
    nameEs: 'Observador',
    category: 'general',
    abilityChoices: ['int', 'wis'],
    summaryEs: '+1 INT/SAB y pericia en Percepción o Investigación.',
    descriptionEs:
      'Aumentás INT o SAB en +1 (máx. 20), leés labios con facilidad y obtenés Pericia en Percepción o Investigación (+5 a detección pasiva).',
  },
  athlete: {
    id: 'athlete',
    nameEs: 'Atleta',
    category: 'general',
    abilityChoices: ['str', 'dex'],
    summaryEs: '+1 FUE/DES, levantarte de Derribado cuesta solo 5 pies.',
    descriptionEs:
      'Aumentás FUE o DES en +1 (máx. 20), obtenés velocidad de trepar igual a tu velocidad y levantarte del estado Derribado solo consume 5 pies de movimiento.',
  },
};

export function isSrdFeatId(value: string): value is SrdFeatId {
  return Object.prototype.hasOwnProperty.call(SRD_FEATS_521, value);
}

/**
 * Infers a `CharacterClassId` from an explicit `classId` or Spanish/English `className`.
 */
export function inferCharacterClassId(
  character: Pick<Character, 'classId' | 'className'>,
): CharacterClassId | null {
  if (character.classId) {
    return character.classId;
  }
  const normalized = character.className.trim().toLowerCase();
  if (normalized.includes('guerr') || normalized.includes('fight')) {
    return 'fighter';
  }
  if (normalized.includes('explor') || normalized.includes('rang')) {
    return 'ranger';
  }
  if (
    normalized.includes('pícar') ||
    normalized.includes('picar') ||
    normalized.includes('rogu')
  ) {
    return 'rogue';
  }
  if (normalized.includes('clér') || normalized.includes('cler')) {
    return 'cleric';
  }
  if (normalized.includes('mag') || normalized.includes('wiz')) {
    return 'wizard';
  }
  if (normalized.includes('bard')) {
    return 'bard';
  }
  return null;
}

/**
 * Returns the cumulative XP threshold required to reach `level + 1`, or `null` at level 20.
 */
export function getXpForNextLevel(level: number): number | null {
  const clamped = Math.trunc(level);
  if (clamped >= 20) return null;
  if (clamped < 1) return XP_THRESHOLDS_BY_LEVEL[2]!;
  return XP_THRESHOLDS_BY_LEVEL[clamped + 1] ?? null;
}

/**
 * Returns `true` if `character` has enough XP to reach the next level (max 20).
 */
export function canCharacterLevelUp(
  character: Pick<Character, 'level' | 'xp'>,
): boolean {
  if (character.level >= 20) return false;
  const threshold = getXpForNextLevel(character.level);
  if (threshold === null) return false;
  return (character.xp ?? 0) >= threshold;
}

/**
 * Calculates total XP awarded by defeated enemies in `combat` using explicit `xp`,
 * optional `bestiary` CR lookup, or combatant `cr`.
 */
export function calculateCombatXpReward(
  combat: CombatState | null | undefined,
  bestiary?: readonly AdventureCreature[],
): number {
  if (!combat) return 0;
  let total = 0;

  for (const combatant of combat.combatants) {
    if (combatant.kind !== 'enemy' || !combatant.defeated) continue;
    if (combatant.xp !== undefined) {
      total += combatant.xp;
      continue;
    }
    const bestiaryMatch = bestiary?.find(
      (entry) =>
        (combatant.creatureId !== undefined && entry.id === combatant.creatureId) ||
        entry.id === combatant.id ||
        entry.nameEs.trim().toLowerCase() === combatant.name.trim().toLowerCase(),
    );
    if (bestiaryMatch) {
      total += getXpForCr(bestiaryMatch.cr);
      continue;
    }
    if (combatant.cr !== undefined) {
      total += getXpForCr(combatant.cr);
    }
  }

  return total;
}

export function getNewSpellsCountOnLevelUp(
  classId: CharacterClassId,
  fromLevel: number,
  toLevel: number,
): { newCantrips: number; newSpells: number } {
  const spec = CLASS_PROGRESSION_SPECS[classId];
  const prev = spec.spellLearnCountsByLevel[fromLevel] ?? {
    cantrips: 0,
    spells: 0,
  };
  const next = spec.spellLearnCountsByLevel[toLevel] ?? prev;
  return {
    newCantrips: Math.max(0, next.cantrips - prev.cantrips),
    newSpells: Math.max(0, next.spells - prev.spells),
  };
}

// ---------- resolveAwardXp ----------

export const ResolveAwardXpInputSchema = z
  .object({
    sceneId: z.string().min(1).optional(),
    amount: z.number().int().min(1).max(1_000_000),
    actorIds: z.array(z.string().min(1)).min(1).optional(),
    splitAcrossParty: z.boolean().optional(),
    reason: z.string().min(1).max(300).optional(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type ResolveAwardXpInput = z.infer<typeof ResolveAwardXpInputSchema>;

export interface XpAwardEntry {
  actorId: string;
  actorName: string;
  xpBefore: number;
  xpGained: number;
  xpAfter: number;
  canLevelUp: boolean;
  nextLevelXp: number | null;
}

export type ResolveAwardXpResult =
  | {
      ok: true;
      awards: XpAwardEntry[];
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code: 'INVALID_INPUT' | 'INVALID_SCENE' | 'UNKNOWN_ACTOR';
      messageEs: string;
    };

export function resolveAwardXp(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveAwardXpResult {
  const parsed = ResolveAwardXpInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos al otorgar PX: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
    };
  }

  const input = parsed.data;
  const sceneId = input.sceneId ?? state.sceneId;
  if (
    input.sceneId !== undefined &&
    (input.sceneId !== state.sceneId || !state.scenes[input.sceneId])
  ) {
    return {
      ok: false,
      code: 'INVALID_SCENE',
      messageEs: `La escena "${input.sceneId}" no coincide con la escena activa ("${state.sceneId}").`,
    };
  }

  let targets: Character[];
  if (input.actorIds) {
    const uniqueIds = Array.from(new Set(input.actorIds));
    targets = [];
    for (const id of uniqueIds) {
      const char = state.characters[id];
      if (!char) {
        return {
          ok: false,
          code: 'UNKNOWN_ACTOR',
          messageEs: `No existe el personaje "${id}" en el estado actual.`,
        };
      }
      targets.push(char);
    }
  } else {
    targets = Object.values(state.characters).sort((a, b) =>
      a.id.localeCompare(b.id, 'en'),
    );
  }

  if (targets.length === 0) {
    return {
      ok: false,
      code: 'UNKNOWN_ACTOR',
      messageEs: 'No hay personajes activos en la campaña para recibir PX.',
    };
  }

  const perTargetXp = input.splitAcrossParty
    ? Math.floor(input.amount / targets.length)
    : input.amount;

  const xpChanges: NonNullable<GameStateDelta['xpChanges']> = [];
  const awards: XpAwardEntry[] = [];

  for (const char of targets) {
    const xpBefore = char.xp ?? 0;
    const xpAfter = xpBefore + perTargetXp;
    const nextLevelXp = getXpForNextLevel(char.level);
    xpChanges.push({
      actorId: char.id,
      before: xpBefore,
      after: xpAfter,
    });
    awards.push({
      actorId: char.id,
      actorName: char.name,
      xpBefore,
      xpGained: perTargetXp,
      xpAfter,
      canLevelUp: nextLevelXp !== null && xpAfter >= nextLevelXp,
      nextLevelXp,
    });
  }

  const nextSeq = state.lastSeq + 1;
  const stateDelta: GameStateDelta = { xpChanges };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'XP_AWARDED',
    source: 'engine',
    visibility: input.visibility ?? 'public',
    actor: targets.length === 1 ? targets[0]!.id : 'party',
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      sceneId,
      amount: input.amount,
      splitAcrossParty: Boolean(input.splitAcrossParty),
      reason: input.reason ?? null,
      awards,
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    awards,
    event,
    nextState,
  };
}

// ---------- resolveLevelUp ----------

export const LevelUpHpMethodSchema = z.enum(['average', 'roll']);
export type LevelUpHpMethod = z.infer<typeof LevelUpHpMethodSchema>;

export const ResolveLevelUpInputSchema = z
  .object({
    sceneId: z.string().min(1).optional(),
    actorId: z.string().min(1),
    hpMethod: LevelUpHpMethodSchema.default('average'),
    milestone: z.boolean().optional(),
    asi: z.record(AbilitySchema, z.number().int().min(1).max(2)).optional(),
    featId: z.string().min(1).optional(),
    featAbilityIncrease: AbilitySchema.optional(),
    newSpells: z.array(z.string().min(1)).optional(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type ResolveLevelUpInput = z.infer<typeof ResolveLevelUpInputSchema>;

export type LevelUpErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_SCENE'
  | 'UNKNOWN_ACTOR'
  | 'MAX_LEVEL_REACHED'
  | 'INSUFFICIENT_XP'
  | 'ASI_NOT_AVAILABLE'
  | 'UNKNOWN_FEAT'
  | 'DUPLICATE_FEAT'
  | 'NOT_A_SPELLCASTER';

export type ResolveLevelUpResult =
  | {
      ok: true;
      actorId: string;
      actorName: string;
      levelBefore: number;
      levelAfter: number;
      hpMethod: LevelUpHpMethod;
      hitDieRoll: number | null;
      hpGained: number;
      hpMaxBefore: number;
      hpMaxAfter: number;
      gainedFeatures: CharacterFeature[];
      featApplied: SrdFeatSpec | null;
      asiApplied: Partial<Record<Ability, number>> | null;
      newSpellsLearned: string[];
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code: LevelUpErrorCode;
      messageEs: string;
    };

function buildUpdatedSpellSlots(
  currentSlots: Record<string, SpellSlotPool>,
  targetMaxByLevel: Record<string, number>,
): Record<string, SpellSlotPool> {
  const next: Record<string, SpellSlotPool> = {};
  for (const [lvl, pool] of Object.entries(currentSlots)) {
    next[lvl] = { ...pool };
  }
  for (const [lvl, targetMax] of Object.entries(targetMaxByLevel)) {
    const prev = currentSlots[lvl];
    const gained = Math.max(0, targetMax - (prev?.max ?? 0));
    next[lvl] = {
      current: Math.min(targetMax, (prev?.current ?? 0) + gained),
      max: targetMax,
    };
  }
  return next;
}

export function resolveLevelUp(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveLevelUpResult {
  const parsed = ResolveLevelUpInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en subida de nivel: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
    };
  }

  const input = parsed.data;
  const sceneId = input.sceneId ?? state.sceneId;
  if (
    input.sceneId !== undefined &&
    (input.sceneId !== state.sceneId || !state.scenes[input.sceneId])
  ) {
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
      messageEs: `No existe el personaje "${input.actorId}" en el estado actual.`,
    };
  }

  if (actor.level >= 20) {
    return {
      ok: false,
      code: 'MAX_LEVEL_REACHED',
      messageEs: `${actor.name} ya alcanzó el nivel máximo (20).`,
    };
  }

  const levelBefore = actor.level;
  const levelAfter = levelBefore + 1;

  if (!input.milestone) {
    const requiredXp = getXpForNextLevel(levelBefore)!;
    const currentXp = actor.xp ?? 0;
    if (currentXp < requiredXp) {
      return {
        ok: false,
        code: 'INSUFFICIENT_XP',
        messageEs: `${actor.name} necesita ${requiredXp} PX para subir al nivel ${levelAfter} (actual: ${currentXp} PX).`,
      };
    }
  }

  const isAsiLevel = (ASI_LEVELS as readonly number[]).includes(levelAfter);
  if ((input.asi !== undefined || input.featId !== undefined) && !isAsiLevel) {
    return {
      ok: false,
      code: 'ASI_NOT_AVAILABLE',
      messageEs: `Las mejoras de característica o dotes solo se obtienen en los niveles ${ASI_LEVELS.join(', ')}.`,
    };
  }

  if (input.asi !== undefined && input.featId !== undefined) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs:
        'Elegí una mejora de característica (asi) O una dote (featId), no ambas a la vez.',
    };
  }

  if (input.featAbilityIncrease !== undefined && input.featId === undefined) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs:
        'featAbilityIncrease solo puede indicarse junto con una dote (featId).',
    };
  }

  const nextAbilities = { ...actor.abilities };
  let asiApplied: Partial<Record<Ability, number>> | null = null;
  let featApplied: SrdFeatSpec | null = null;

  if (input.asi) {
    const entries = Object.entries(input.asi) as Array<[Ability, number]>;
    const sum = entries.reduce((acc, [, v]) => acc + v, 0);
    if (sum !== 2 || entries.length < 1 || entries.length > 2) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        messageEs:
          'La mejora de característica (asi) debe sumar exactamente +2 (+2 a una característica o +1 a dos).',
      };
    }
    const applied: Partial<Record<Ability, number>> = {};
    for (const [ab, delta] of entries) {
      if (nextAbilities[ab] + delta > 20) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          messageEs: `La característica ${ab.toUpperCase()} no puede superar 20 mediante mejora de nivel.`,
        };
      }
      nextAbilities[ab] += delta;
      applied[ab] = delta;
    }
    asiApplied = applied;
  }

  if (input.featId) {
    const normalizedFeatId = input.featId.trim().toLowerCase();
    if (!isSrdFeatId(normalizedFeatId)) {
      return {
        ok: false,
        code: 'UNKNOWN_FEAT',
        messageEs: `Dote desconocida: "${input.featId}".`,
      };
    }
    const featSpec = SRD_FEATS_521[normalizedFeatId];
    if ((actor.features ?? []).some((f) => f.id === featSpec.id)) {
      return {
        ok: false,
        code: 'DUPLICATE_FEAT',
        messageEs: `${actor.name} ya posee la dote "${featSpec.nameEs}".`,
      };
    }
    if (input.featAbilityIncrease) {
      if (
        !featSpec.abilityChoices ||
        !featSpec.abilityChoices.includes(input.featAbilityIncrease)
      ) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          messageEs: `La dote "${featSpec.nameEs}" no permite aumentar ${input.featAbilityIncrease.toUpperCase()}.`,
        };
      }
      if (nextAbilities[input.featAbilityIncrease] + 1 > 20) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          messageEs: `${input.featAbilityIncrease.toUpperCase()} ya está en 20 y no puede aumentar más.`,
        };
      }
      nextAbilities[input.featAbilityIncrease] += 1;
      asiApplied = { [input.featAbilityIncrease]: 1 };
    }
    featApplied = featSpec;
  }

  const classId = inferCharacterClassId(actor);
  const classSpec = classId ? CLASS_PROGRESSION_SPECS[classId] : null;
  const hitDie: HitDieType = actor.hitDice?.die ?? classSpec?.hitDie ?? 'd8';
  const hitDieSides = Number(hitDie.slice(1));

  let baseHpGain: number;
  let hitDieRoll: number | null = null;
  if (input.hpMethod === 'roll') {
    const rolled = rollDice(`1${hitDie}`, ctx.rng);
    hitDieRoll = rolled.rolls[0] ?? 1;
    baseHpGain = hitDieRoll;
  } else {
    baseHpGain = Math.floor(hitDieSides / 2) + 1;
  }

  const conModBefore = getAbilityModifier(actor.abilities.con);
  const conModAfter = getAbilityModifier(nextAbilities.con);
  const perLevelHpGain = Math.max(1, baseHpGain + conModAfter);
  const retroactiveConBonus =
    conModAfter > conModBefore
      ? (conModAfter - conModBefore) * levelBefore
      : 0;

  const hadToughBefore = (actor.features ?? []).some((f) => f.id === 'tough');
  const gainedToughNow = featApplied?.id === 'tough';
  const toughHpBonus = gainedToughNow
    ? 2 * levelAfter
    : hadToughBefore
      ? 2
      : 0;

  const hasDwarvenToughness =
    actor.speciesId === 'hill_dwarf' ||
    (actor.features ?? []).some((f) => f.id === 'dwarven_toughness');
  const speciesHpBonus = hasDwarvenToughness ? 1 : 0;

  const hpGained =
    perLevelHpGain + retroactiveConBonus + toughHpBonus + speciesHpBonus;
  const hpMaxBefore = actor.hp.max;
  const hpMaxAfter = hpMaxBefore + hpGained;
  const hpCurrentBefore = actor.hp.current;
  const hpCurrentAfter = Math.min(hpMaxAfter, hpCurrentBefore + hpGained);

  const nextHitDice = {
    die: hitDie,
    current: (actor.hitDice?.current ?? levelBefore) + 1,
    max: levelAfter,
  };

  const isSpellcaster = Boolean(
    classSpec?.spellcastingAbility ||
      actor.spellcastingAbility ||
      Object.keys(actor.spellSlots).length > 0,
  );
  if (input.newSpells && input.newSpells.length > 0 && !isSpellcaster) {
    return {
      ok: false,
      code: 'NOT_A_SPELLCASTER',
      messageEs: `${actor.name} (${actor.className}) no posee lanzamiento de conjuros.`,
    };
  }

  let nextSpellSlots: Record<string, SpellSlotPool> | undefined;
  if (classSpec && classSpec.spellcastingAbility) {
    const targetSlots = classSpec.spellSlotsByLevel[levelAfter] ?? {};
    nextSpellSlots = buildUpdatedSpellSlots(actor.spellSlots, targetSlots);
  }

  const existingSpells = actor.knownSpells ?? [];
  const newSpellsLearned: string[] = [];
  let nextKnownSpells: string[] | undefined;
  if (input.newSpells && input.newSpells.length > 0) {
    const seenSpells = new Set(existingSpells);
    const merged = [...existingSpells];
    for (const sp of input.newSpells) {
      const normalized = sp.trim().toLowerCase();
      if (!seenSpells.has(normalized)) {
        seenSpells.add(normalized);
        merged.push(normalized);
        newSpellsLearned.push(normalized);
      }
    }
    nextKnownSpells = merged;
  }

  const existingFeatures = (actor.features ?? []).map((f) => ({ ...f }));
  const seenFeatureIds = new Set(existingFeatures.map((f) => f.id));
  const gainedFeatures: CharacterFeature[] = [];

  for (const tmpl of classSpec?.featuresByLevel[levelAfter] ?? []) {
    if (!seenFeatureIds.has(tmpl.id)) {
      seenFeatureIds.add(tmpl.id);
      const featEntry: CharacterFeature = {
        id: tmpl.id,
        nameEs: tmpl.nameEs,
        source: 'class',
        level: levelAfter,
        descriptionEs: tmpl.descriptionEs,
      };
      existingFeatures.push(featEntry);
      gainedFeatures.push(featEntry);
    }
  }

  if (featApplied && !seenFeatureIds.has(featApplied.id)) {
    seenFeatureIds.add(featApplied.id);
    const featEntry: CharacterFeature = {
      id: featApplied.id,
      nameEs: featApplied.nameEs,
      source: 'feat',
      level: levelAfter,
      descriptionEs: featApplied.descriptionEs,
    };
    existingFeatures.push(featEntry);
    gainedFeatures.push(featEntry);
  }

  let nextAc = actor.ac;
  const hasExplicitEquipmentState =
    actor.equippedArmorId !== undefined ||
    actor.shieldEquipped !== undefined ||
    actor.inventory.some((i) => i.equipped === true);
  if (nextAbilities.dex !== actor.abilities.dex && hasExplicitEquipmentState) {
    nextAc = computeCharacterAc({
      abilities: nextAbilities,
      inventory: actor.inventory,
      equippedArmorId: actor.equippedArmorId,
      shieldEquipped: actor.shieldEquipped,
    });
  }

  const charUpdate: CharacterUpdateDelta = {
    actorId: actor.id,
    level: levelAfter,
    abilities: nextAbilities,
    hpMax: hpMaxAfter,
    ...(nextAc !== actor.ac ? { ac: nextAc } : {}),
    hitDice: nextHitDice,
    ...(nextSpellSlots ? { spellSlots: nextSpellSlots } : {}),
    ...(nextKnownSpells ? { knownSpells: nextKnownSpells } : {}),
    features: existingFeatures,
  };

  const nextSeq = state.lastSeq + 1;
  const stateDelta: GameStateDelta = {
    characterUpdates: [charUpdate],
    hpChanges: [
      {
        actorId: actor.id,
        before: hpCurrentBefore,
        after: hpCurrentAfter,
      },
    ],
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'CHARACTER_LEVELED_UP',
    source: 'engine',
    visibility: input.visibility ?? 'public',
    actor: actor.id,
    checkId: null,
    declaredTotal: null,
    dieResults: hitDieRoll !== null ? [hitDieRoll] : null,
    payload: {
      sceneId,
      actorId: actor.id,
      actorName: actor.name,
      levelBefore,
      levelAfter,
      milestone: Boolean(input.milestone),
      hpMethod: input.hpMethod,
      hitDie,
      hitDieRoll,
      hpGained,
      hpMaxBefore,
      hpMaxAfter,
      toughHpBonus,
      retroactiveConBonus,
      speciesHpBonus,
      asiApplied,
      featApplied: featApplied
        ? { id: featApplied.id, nameEs: featApplied.nameEs }
        : null,
      gainedFeatures,
      newSpellsLearned,
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    actorId: actor.id,
    actorName: actor.name,
    levelBefore,
    levelAfter,
    hpMethod: input.hpMethod,
    hitDieRoll,
    hpGained,
    hpMaxBefore,
    hpMaxAfter,
    gainedFeatures,
    featApplied,
    asiApplied,
    newSpellsLearned,
    event,
    nextState,
  };
}

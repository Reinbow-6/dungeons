import { z } from 'zod';
import { StandardWeaponIdSchema, type StandardWeaponId } from './combat.js';
import {
  computeCharacterAc,
  isStandardArmorId,
  STANDARD_ARMORS,
  STANDARD_SHOP_ITEMS,
  type StandardArmorId,
} from './economy.js';
import { getAbilityModifier } from './modifiers.js';
import {
  CLASS_PROGRESSION_SPECS,
  type ClassProgressionSpec,
} from './progression.js';
import {
  AbilitiesBlockSchema,
  AbilitySchema,
  CharacterClassIdSchema,
  CharacterSchema,
  CharacterSpeciesIdSchema,
  createDefaultAuthority,
  SkillSchema,
  type AbilitiesBlock,
  type Ability,
  type Character,
  type CharacterClassId,
  type CharacterFeature,
  type CharacterSpeciesId,
  type InventoryItem,
  type ProficiencyTier,
  type Skill,
  type SpellSlotPool,
} from './types.js';

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

export const POINT_BUY_BUDGET = 27;

export const POINT_BUY_COSTS: Record<number, number> = {
  8: 0,
  9: 1,
  10: 2,
  11: 3,
  12: 4,
  13: 5,
  14: 7,
  15: 9,
};

export interface UpcomingClassSpec {
  id: string;
  nameEs: string;
  roleEs: string;
  status: 'coming_soon';
}

/**
 * Remaining 6 SRD 5.2.1 classes surfaced in the UI under "NUEVAS CLASES PRÓXIMAMENTE".
 */
export const UPCOMING_CLASSES_ES: readonly UpcomingClassSpec[] = [
  {
    id: 'barbarian',
    nameEs: 'Bárbaro',
    roleEs: 'Combatiente furioso de primera línea (d12)',
    status: 'coming_soon',
  },
  {
    id: 'druid',
    nameEs: 'Druida',
    roleEs: 'Guardiana primordial y metamorfosis natural',
    status: 'coming_soon',
  },
  {
    id: 'monk',
    nameEs: 'Monje',
    roleEs: 'Artista marcial disciplinado sin armadura',
    status: 'coming_soon',
  },
  {
    id: 'paladin',
    nameEs: 'Paladín',
    roleEs: 'Caballero sagrado de juramento y castigo divino',
    status: 'coming_soon',
  },
  {
    id: 'sorcerer',
    nameEs: 'Hechicero',
    roleEs: 'Canalizador innato de magia metamágica',
    status: 'coming_soon',
  },
  {
    id: 'warlock',
    nameEs: 'Brujo',
    roleEs: 'Conjurador de pacto sobrenatural y magia breve',
    status: 'coming_soon',
  },
];

export const CORE_CLASS_SPECS: readonly ClassProgressionSpec[] = Object.values(
  CLASS_PROGRESSION_SPECS,
);

export interface SpeciesTraitSpec {
  id: string;
  nameEs: string;
  descriptionEs: string;
}

export interface SpeciesSpec {
  id: CharacterSpeciesId;
  nameEs: string;
  sizeEs: string;
  speed: number;
  hpBonusPerLevel: number;
  resistances: readonly string[];
  bonusSkills: readonly Skill[];
  summaryEs: string;
  traits: readonly SpeciesTraitSpec[];
}

/**
 * Curated SRD 5.2.1 playable species catalog.
 */
export const SPECIES_SPECS: Record<CharacterSpeciesId, SpeciesSpec> = {
  human: {
    id: 'human',
    nameEs: 'Humano',
    sizeEs: 'Mediano',
    speed: 30,
    hpBonusPerLevel: 0,
    resistances: [],
    bonusSkills: [],
    summaryEs: 'Versátil, ingenioso y adaptable a cualquier senda.',
    traits: [
      {
        id: 'resourceful',
        nameEs: 'Ingenioso',
        descriptionEs:
          'Obtenés Inspiración Heroica cada vez que completás un descanso largo.',
      },
      {
        id: 'skillful',
        nameEs: 'Habilidoso',
        descriptionEs:
          'Entrenamiento amplio en habilidades y dominio de un idioma adicional.',
      },
    ],
  },
  wood_elf: {
    id: 'wood_elf',
    nameEs: 'Elfo del Bosque',
    sizeEs: 'Mediano',
    speed: 35,
    hpBonusPerLevel: 0,
    resistances: [],
    bonusSkills: ['perception'],
    summaryEs: 'Ágil explorador silvestre con 35 pies de velocidad y Visión en la oscuridad.',
    traits: [
      {
        id: 'darkvision_60',
        nameEs: 'Visión en la oscuridad (60 pies)',
        descriptionEs:
          'Ves en luz tenue como si fuera brillante y en oscuridad como luz tenue hasta 60 pies.',
      },
      {
        id: 'fey_ancestry',
        nameEs: 'Linaje feérico',
        descriptionEs:
          'Ventaja en salvaciones contra ser Hechizado y la magia no puede dormirte.',
      },
      {
        id: 'fleet_of_foot',
        nameEs: 'Pies veloces',
        descriptionEs: 'Tu velocidad base caminando aumenta a 35 pies.',
      },
    ],
  },
  high_elf: {
    id: 'high_elf',
    nameEs: 'Alto Elfo',
    sizeEs: 'Mediano',
    speed: 30,
    hpBonusPerLevel: 0,
    resistances: [],
    bonusSkills: ['perception'],
    summaryEs: 'Estudioso de linaje arcano con truco innato y sentidos agudos.',
    traits: [
      {
        id: 'darkvision_60',
        nameEs: 'Visión en la oscuridad (60 pies)',
        descriptionEs:
          'Ves en luz tenue y oscuridad hasta 60 pies en escala de grises.',
      },
      {
        id: 'fey_ancestry',
        nameEs: 'Linaje feérico',
        descriptionEs:
          'Ventaja en salvaciones contra ser Hechizado y la magia no puede dormirte.',
      },
      {
        id: 'high_elf_cantrip',
        nameEs: 'Magia élfica',
        descriptionEs:
          'Conocés un truco arcano de Mago (Descarga de fuego / Prestidigitación).',
      },
    ],
  },
  hill_dwarf: {
    id: 'hill_dwarf',
    nameEs: 'Enano de las Colinas',
    sizeEs: 'Mediano',
    speed: 30,
    hpBonusPerLevel: 1,
    resistances: ['poison'],
    bonusSkills: [],
    summaryEs: 'Resistencia al veneno, Visión en la oscuridad y +1 PG máximo por nivel.',
    traits: [
      {
        id: 'dwarven_resilience',
        nameEs: 'Resistencia enana',
        descriptionEs:
          'Tenés resistencia al daño de veneno y ventaja en salvaciones contra Envenenado.',
      },
      {
        id: 'dwarven_toughness',
        nameEs: 'Robustez enana',
        descriptionEs:
          'Tu máximo de Puntos de Golpe aumenta en 1 y vuelve a aumentar en +1 cada nivel.',
      },
      {
        id: 'darkvision_120',
        nameEs: 'Visión en la oscuridad (120 pies)',
        descriptionEs:
          'Ves en la oscuridad subterránea hasta 120 pies.',
      },
    ],
  },
  half_elf: {
    id: 'half_elf',
    nameEs: 'Semielfo',
    sizeEs: 'Mediano',
    speed: 30,
    hpBonusPerLevel: 0,
    resistances: [],
    bonusSkills: ['persuasion'],
    summaryEs: 'Diplomático versátil entre dos mundos con Linaje feérico.',
    traits: [
      {
        id: 'darkvision_60',
        nameEs: 'Visión en la oscuridad (60 pies)',
        descriptionEs:
          'Ves en penumbra y oscuridad hasta 60 pies.',
      },
      {
        id: 'fey_ancestry',
        nameEs: 'Linaje feérico',
        descriptionEs:
          'Ventaja en salvaciones contra ser Hechizado e inmunidad al sueño mágico.',
      },
      {
        id: 'skill_versatility',
        nameEs: 'Versatilidad social',
        descriptionEs:
          'Competencia adicional en Persuasión y facilidad para mediar entre facciones.',
      },
    ],
  },
  halfling: {
    id: 'halfling',
    nameEs: 'Mediano',
    sizeEs: 'Pequeño',
    speed: 30,
    hpBonusPerLevel: 0,
    resistances: [],
    bonusSkills: [],
    summaryEs: 'Afortunado, valiente y capaz de escabullirse tras aliados más grandes.',
    traits: [
      {
        id: 'halfling_lucky',
        nameEs: 'Suerte',
        descriptionEs:
          'Cuando sacás un 1 natural en un d20 podés volver a tirar el dado.',
      },
      {
        id: 'brave',
        nameEs: 'Valiente',
        descriptionEs:
          'Tenés ventaja en tiradas de salvación contra la condición Asustado.',
      },
      {
        id: 'nimble',
        nameEs: 'Agilidad mediana',
        descriptionEs:
          'Podés moverte a través del espacio de cualquier criatura de tamaño Mediano o mayor.',
      },
    ],
  },
  dragonborn: {
    id: 'dragonborn',
    nameEs: 'Dracónido',
    sizeEs: 'Mediano',
    speed: 30,
    hpBonusPerLevel: 0,
    resistances: ['fire'],
    bonusSkills: [],
    summaryEs: 'Orgulloso linaje dracónico con arma de aliento y resistencia elemental.',
    traits: [
      {
        id: 'breath_weapon',
        nameEs: 'Arma de aliento',
        descriptionEs:
          'Exhalás energía dracónica en cono o línea (1d10 elemental, escala con tu nivel).',
      },
      {
        id: 'draconic_resistance',
        nameEs: 'Resistencia elemental',
        descriptionEs: 'Tenés resistencia al tipo de daño de tu linaje dracónico.',
      },
      {
        id: 'darkvision_60',
        nameEs: 'Visión en la oscuridad (60 pies)',
        descriptionEs: 'Ves en la oscuridad hasta 60 pies.',
      },
    ],
  },
  tiefling: {
    id: 'tiefling',
    nameEs: 'Tiefling',
    sizeEs: 'Mediano',
    speed: 30,
    hpBonusPerLevel: 0,
    resistances: ['fire'],
    bonusSkills: [],
    summaryEs: 'Legado planar con resistencia al fuego y dones taumatúrgicos.',
    traits: [
      {
        id: 'hellish_resistance',
        nameEs: 'Resistencia infernal',
        descriptionEs: 'Tenés resistencia al daño por fuego.',
      },
      {
        id: 'darkvision_60',
        nameEs: 'Visión en la oscuridad (60 pies)',
        descriptionEs: 'Ves en penumbra y oscuridad hasta 60 pies.',
      },
      {
        id: 'fiendish_legacy',
        nameEs: 'Legado abisal/infernal',
        descriptionEs:
          'Conocés Taumaturgia y desbloqueás magia innata a niveles 3 y 5.',
      },
    ],
  },
};

export interface BackgroundSpec {
  id: string;
  nameEs: string;
  descriptionEs: string;
  recommendedAbilities: readonly [Ability, Ability, Ability];
  skills: readonly [Skill, Skill];
  startingGold: number;
  feature: {
    id: string;
    nameEs: string;
    descriptionEs: string;
  };
}

/**
 * Curated SRD 5.2.1 backgrounds granting 2 skill proficiencies, +2/+1 or +1/+1/+1 ability bonuses, and starting gold.
 */
export const BACKGROUND_SPECS: Record<string, BackgroundSpec> = {
  soldier: {
    id: 'soldier',
    nameEs: 'Soldado',
    descriptionEs: 'Veterano de marchas forzadas, guarniciones y asedios.',
    recommendedAbilities: ['str', 'dex', 'con'],
    skills: ['athletics', 'intimidation'],
    startingGold: 14,
    feature: {
      id: 'bg_soldier',
      nameEs: 'Disciplina marcial',
      descriptionEs:
        'Reconocés jerarquías militares, fortificaciones y señales de patrulla.',
    },
  },
  acolyte: {
    id: 'acolyte',
    nameEs: 'Acólito',
    descriptionEs: 'Servidor de un templo o cofradía sagrada versado en ritos.',
    recommendedAbilities: ['int', 'wis', 'cha'],
    skills: ['insight', 'religion'],
    startingGold: 8,
    feature: {
      id: 'bg_acolyte',
      nameEs: 'Refugio del templo',
      descriptionEs:
        'Podés solicitar auxilio básico, techo y curación ceremonial en santuarios afines.',
    },
  },
  criminal: {
    id: 'criminal',
    nameEs: 'Criminal',
    descriptionEs: 'Antiguo contrabandista, espía o ladrón de callejones.',
    recommendedAbilities: ['dex', 'con', 'int'],
    skills: ['sleight_of_hand', 'stealth'],
    startingGold: 16,
    feature: {
      id: 'bg_criminal',
      nameEs: 'Contactos del submundo',
      descriptionEs:
        'Sabés localizar peristas, mensajeros discretos y rutas clandestinas.',
    },
  },
  sage: {
    id: 'sage',
    nameEs: 'Sabio',
    descriptionEs: 'Investigador de archivos antiguos, grimorios y lenguas muertas.',
    recommendedAbilities: ['con', 'int', 'wis'],
    skills: ['arcana', 'history'],
    startingGold: 8,
    feature: {
      id: 'bg_sage',
      nameEs: 'Erudición de archivo',
      descriptionEs:
        'Sabés dónde encontrar tomos, crónicas o eruditos para respuestas difíciles.',
    },
  },
  guide: {
    id: 'guide',
    nameEs: 'Guía',
    descriptionEs: 'Baquiano de fronteras, ciénagas y pasos de montaña.',
    recommendedAbilities: ['dex', 'con', 'wis'],
    skills: ['stealth', 'survival'],
    startingGold: 5,
    feature: {
      id: 'bg_guide',
      nameEs: 'Sentido del rumbo',
      descriptionEs:
        'Orientás al grupo entre niebla o espesura y detectás refugios naturales.',
    },
  },
  entertainer: {
    id: 'entertainer',
    nameEs: 'Artista',
    descriptionEs: 'Trovador o acróbata acostumbrado a tabernas, plazas y cortes.',
    recommendedAbilities: ['str', 'dex', 'cha'],
    skills: ['acrobatics', 'performance'],
    startingGold: 11,
    feature: {
      id: 'bg_entertainer',
      nameEs: 'Aplauso de la posada',
      descriptionEs:
        'Conseguís hospedaje modesto y oídos dispuestos en cualquier asentamiento.',
    },
  },
  guard: {
    id: 'guard',
    nameEs: 'Guardia',
    descriptionEs: 'Centinela de murallas y caminos acostumbrado a vigilar de noche.',
    recommendedAbilities: ['str', 'int', 'wis'],
    skills: ['athletics', 'perception'],
    startingGold: 12,
    feature: {
      id: 'bg_guard',
      nameEs: 'Ojo de ronda',
      descriptionEs:
        'Detectás guardias apostados, contrabandistas y puestos de control locales.',
    },
  },
  merchant: {
    id: 'merchant',
    nameEs: 'Mercader',
    descriptionEs: 'Comerciante de caravanas acostumbrado al regateo y rutas de río.',
    recommendedAbilities: ['con', 'int', 'cha'],
    skills: ['animal_handling', 'persuasion'],
    startingGold: 22,
    feature: {
      id: 'bg_merchant',
      nameEs: 'Olfato comercial',
      descriptionEs:
        'Evaluás rápido el valor de mercancías, gremios locales y salvo-conductos.',
    },
  },
};

export interface ClassStartingKit {
  weaponId: StandardWeaponId;
  armorId: StandardArmorId | null;
  shield: boolean;
  extraItems: readonly InventoryItem[];
  bonusGold: number;
  defaultSpells: readonly string[];
}

export const CLASS_STARTING_KITS: Record<CharacterClassId, ClassStartingKit> = {
  fighter: {
    weaponId: 'longsword',
    armorId: 'chain-mail',
    shield: true,
    extraItems: [
      { itemId: 'handaxe', name: 'Hacha de mano', quantity: 2, equipped: false },
    ],
    bonusGold: 10,
    defaultSpells: [],
  },
  ranger: {
    weaponId: 'shortbow',
    armorId: 'leather',
    shield: false,
    extraItems: [
      { itemId: 'shortsword', name: 'Espada corta', quantity: 1, equipped: true },
      { itemId: 'arrows-20', name: 'Carcaj con 20 flechas', quantity: 1 },
    ],
    bonusGold: 10,
    defaultSpells: ['cure-wounds'],
  },
  rogue: {
    weaponId: 'shortsword',
    armorId: 'leather',
    shield: false,
    extraItems: [
      { itemId: 'dagger', name: 'Daga', quantity: 2, equipped: true },
      { itemId: 'thieves-tools', name: 'Herramientas de ladrón', quantity: 1 },
    ],
    bonusGold: 15,
    defaultSpells: [],
  },
  cleric: {
    weaponId: 'mace',
    armorId: 'scale-mail',
    shield: true,
    extraItems: [
      { itemId: 'holy-symbol', name: 'Símbolo sagrado', quantity: 1 },
    ],
    bonusGold: 10,
    defaultSpells: [
      'sacred-flame',
      'guidance',
      'cure-wounds',
      'bless',
      'guiding-bolt',
      'healing-word',
    ],
  },
  wizard: {
    weaponId: 'quarterstaff',
    armorId: null,
    shield: false,
    extraItems: [
      { itemId: 'spellbook', name: 'Libro de conjuros', quantity: 1 },
      { itemId: 'component-pouch', name: 'Bolsa de componentes', quantity: 1 },
    ],
    bonusGold: 10,
    defaultSpells: [
      'fire-bolt',
      'ray-of-frost',
      'magic-missile',
      'burning-hands',
      'shield',
      'sleep',
    ],
  },
  bard: {
    weaponId: 'rapier',
    armorId: 'leather',
    shield: false,
    extraItems: [
      { itemId: 'dagger', name: 'Daga', quantity: 1, equipped: true },
    ],
    bonusGold: 15,
    defaultSpells: [
      'guidance',
      'healing-word',
      'faerie-fire',
      'bane',
      'thunderwave',
    ],
  },
};

export interface PointBuyValidationResult {
  valid: boolean;
  pointsUsed: number;
  pointsRemaining: number;
  errorEs?: string;
}

/**
 * Validates SRD 5.2.1 27-point buy ability allocation (each score 8..15, exact 27-point total).
 */
export function validatePointBuy(
  abilities: AbilitiesBlock,
): PointBuyValidationResult {
  const scores = Object.entries(abilities) as Array<[Ability, number]>;
  let pointsUsed = 0;

  for (const [ab, score] of scores) {
    if (!Number.isInteger(score) || score < 8 || score > 15) {
      return {
        valid: false,
        pointsUsed,
        pointsRemaining: POINT_BUY_BUDGET - pointsUsed,
        errorEs: `Compra de puntos: ${ab.toUpperCase()} (${score}) debe estar entre 8 y 15 antes de aplicar el trasfondo.`,
      };
    }
    const cost = POINT_BUY_COSTS[score];
    if (cost === undefined) {
      return {
        valid: false,
        pointsUsed,
        pointsRemaining: POINT_BUY_BUDGET - pointsUsed,
        errorEs: `Valor inválido en ${ab.toUpperCase()}: ${score}.`,
      };
    }
    pointsUsed += cost;
  }

  const pointsRemaining = POINT_BUY_BUDGET - pointsUsed;
  if (pointsUsed > POINT_BUY_BUDGET) {
    return {
      valid: false,
      pointsUsed,
      pointsRemaining,
      errorEs: `Excediste el presupuesto de 27 puntos (usaste ${pointsUsed}).`,
    };
  }
  if (pointsUsed < POINT_BUY_BUDGET) {
    return {
      valid: false,
      pointsUsed,
      pointsRemaining,
      errorEs: `Faltan ${pointsRemaining} puntos por asignar en la compra de puntos (27 totales).`,
    };
  }

  return {
    valid: true,
    pointsUsed,
    pointsRemaining: 0,
  };
}

export interface StandardArrayValidationResult {
  valid: boolean;
  errorEs?: string;
}

/**
 * Validates that base abilities are a permutation of `[15, 14, 13, 12, 10, 8]`.
 */
export function validateStandardArray(
  abilities: AbilitiesBlock,
): StandardArrayValidationResult {
  const sorted = Object.values(abilities).slice().sort((a, b) => b - a);
  const expected = [...STANDARD_ARRAY];
  const matches =
    sorted.length === expected.length &&
    sorted.every((val, idx) => val === expected[idx]);

  if (!matches) {
    return {
      valid: false,
      errorEs: `La matriz estándar requiere asignar exactamente [15, 14, 13, 12, 10, 8] (recibido [${sorted.join(', ')}]).`,
    };
  }

  return { valid: true };
}

export interface BackgroundBonusValidationResult {
  valid: boolean;
  errorEs?: string;
}

/**
 * Validates SRD 5.2.1 background ability bonuses (`+2/+1` across 2 abilities OR `+1/+1/+1` across 3 abilities).
 */
export function validateBackgroundBonuses(
  bonuses: Partial<Record<Ability, number>>,
): BackgroundBonusValidationResult {
  const entries = Object.entries(bonuses).filter(
    ([, value]) => value !== undefined && value !== 0,
  ) as Array<[Ability, number]>;

  const total = entries.reduce((acc, [, v]) => acc + v, 0);
  if (total !== 3) {
    return {
      valid: false,
      errorEs:
        'Los bonificadores de trasfondo SRD 5.2.1 deben sumar +3 (+2/+1 o +1/+1/+1).',
    };
  }

  const values = entries.map(([, v]) => v).sort((a, b) => b - a);
  const isTwoOne =
    values.length === 2 && values[0] === 2 && values[1] === 1;
  const isTripleOne =
    values.length === 3 &&
    values[0] === 1 &&
    values[1] === 1 &&
    values[2] === 1;

  if (!isTwoOne && !isTripleOne) {
    return {
      valid: false,
      errorEs:
        'Los bonificadores de trasfondo deben ser +2 a una característica y +1 a otra, o +1 a tres características distintas.',
    };
  }

  return { valid: true };
}

export const AbilityGenerationMethodSchema = z.enum([
  'standard-array',
  'point-buy',
  'manual',
]);
export type AbilityGenerationMethod = z.infer<
  typeof AbilityGenerationMethodSchema
>;

export const CustomCharacterInputSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(60),
    playerName: z.string().trim().min(1).max(40).optional(),
    speciesId: CharacterSpeciesIdSchema,
    classId: CharacterClassIdSchema,
    backgroundId: z.string().min(1).optional(),
    backgroundEs: z.string().trim().min(1).max(60).optional(),
    abilityMethod: AbilityGenerationMethodSchema.default('standard-array'),
    baseAbilities: AbilitiesBlockSchema,
    backgroundBonuses: z
      .record(AbilitySchema, z.number().int().min(1).max(2))
      .optional(),
    chosenSkills: z.array(SkillSchema).min(1),
    expertiseSkills: z.array(SkillSchema).optional(),
    startingWeaponId: StandardWeaponIdSchema.optional(),
    startingArmorId: z.string().min(1).nullable().optional(),
    shieldEquipped: z.boolean().optional(),
    knownSpells: z.array(z.string().min(1)).optional(),
  })
  .strict();
export type CustomCharacterInput = z.infer<typeof CustomCharacterInputSchema>;

export type CharacterBuilderErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_ABILITIES'
  | 'INVALID_SKILLS'
  | 'INVALID_EQUIPMENT';

export type BuildCustomCharacterResult =
  | {
      ok: true;
      character: Character;
    }
  | {
      ok: false;
      code: CharacterBuilderErrorCode;
      messageEs: string;
    };

function slugifyCharacterId(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base ? `pc_${base.slice(0, 28)}` : 'pc_custom';
}

function getDefaultBackgroundBonuses(
  classSpec: ClassProgressionSpec,
): Partial<Record<Ability, number>> {
  const primary = classSpec.primaryAbilities[0] ?? 'str';
  const secondary =
    classSpec.primaryAbilities[1] ??
    (primary === 'con' ? 'dex' : 'con');
  return {
    [primary]: 2,
    [secondary]: 1,
  };
}

/**
 * Builds a complete, validated SRD 5.2.1 level-1 `Character` from custom builder choices.
 */
export function buildCustomCharacter(
  rawInput: unknown,
  mode: 'digital' | 'hybrid' = 'digital',
): BuildCustomCharacterResult {
  const parsed = CustomCharacterInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Datos inválidos al crear personaje: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
    };
  }

  const input = parsed.data;
  const classSpec = CLASS_PROGRESSION_SPECS[input.classId];
  const speciesSpec = SPECIES_SPECS[input.speciesId];
  const backgroundSpec = input.backgroundId
    ? BACKGROUND_SPECS[input.backgroundId.trim().toLowerCase()]
    : BACKGROUND_SPECS.soldier;
  if (input.backgroundId && !backgroundSpec && !input.backgroundEs) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Trasfondo desconocido "${input.backgroundId}".`,
    };
  }

  // 1. Validate base abilities
  if (input.abilityMethod === 'point-buy') {
    const pb = validatePointBuy(input.baseAbilities);
    if (!pb.valid) {
      return {
        ok: false,
        code: 'INVALID_ABILITIES',
        messageEs: pb.errorEs ?? 'Asignación de puntos inválida.',
      };
    }
  } else if (input.abilityMethod === 'standard-array') {
    const sa = validateStandardArray(input.baseAbilities);
    if (!sa.valid) {
      return {
        ok: false,
        code: 'INVALID_ABILITIES',
        messageEs: sa.errorEs ?? 'Matriz estándar inválida.',
      };
    }
  }

  // 2. Validate & apply SRD 5.2.1 background bonuses (+2/+1 or +1/+1/+1)
  const bonuses =
    input.backgroundBonuses ?? getDefaultBackgroundBonuses(classSpec);
  const bonusValidation = validateBackgroundBonuses(bonuses);
  if (!bonusValidation.valid) {
    return {
      ok: false,
      code: 'INVALID_ABILITIES',
      messageEs: bonusValidation.errorEs ?? 'Bonificadores de trasfondo inválidos.',
    };
  }

  const abilities: AbilitiesBlock = { ...input.baseAbilities };
  for (const [ab, delta] of Object.entries(bonuses) as Array<[Ability, number]>) {
    if (delta) {
      abilities[ab] = Math.min(20, abilities[ab] + delta);
    }
  }

  // 3. Validate class skills + merge background/species proficiencies
  const uniqueChosenSkills = Array.from(new Set(input.chosenSkills));
  if (uniqueChosenSkills.length !== classSpec.skillChoicesCount) {
    return {
      ok: false,
      code: 'INVALID_SKILLS',
      messageEs: `${classSpec.nameEs} debe elegir exactamente ${classSpec.skillChoicesCount} habilidades distintas.`,
    };
  }
  const invalidSkill = uniqueChosenSkills.find(
    (skill) => !classSpec.allowedSkills.includes(skill),
  );
  if (invalidSkill) {
    return {
      ok: false,
      code: 'INVALID_SKILLS',
      messageEs: `La habilidad "${invalidSkill}" no está disponible para la clase ${classSpec.nameEs}.`,
    };
  }

  const skillProficiencies: Partial<Record<Skill, ProficiencyTier>> = {};
  for (const skill of uniqueChosenSkills) {
    skillProficiencies[skill] = 'proficient';
  }
  for (const bgSkill of backgroundSpec?.skills ?? []) {
    skillProficiencies[bgSkill] = 'proficient';
  }
  for (const spSkill of speciesSpec.bonusSkills) {
    skillProficiencies[spSkill] = 'proficient';
  }

  if (input.expertiseSkills && input.expertiseSkills.length > 0) {
    if (input.classId !== 'rogue') {
      return {
        ok: false,
        code: 'INVALID_SKILLS',
        messageEs: 'Solo el Pícaro obtiene Pericia inicial en nivel 1.',
      };
    }
    const uniqueExp = Array.from(new Set(input.expertiseSkills));
    if (uniqueExp.length > 2) {
      return {
        ok: false,
        code: 'INVALID_SKILLS',
        messageEs: 'El Pícaro elige hasta 2 habilidades para Pericia en nivel 1.',
      };
    }
    for (const expSkill of uniqueExp) {
      if (skillProficiencies[expSkill] !== 'proficient') {
        return {
          ok: false,
          code: 'INVALID_SKILLS',
          messageEs: `Solo podés asignar Pericia a habilidades en las que seas competente ("${expSkill}").`,
        };
      }
      skillProficiencies[expSkill] = 'expertise';
    }
  }

  // 4. Starting equipment & AC calculation
  const kit = CLASS_STARTING_KITS[input.classId];
  const weaponId = input.startingWeaponId ?? kit.weaponId;
  const armorIdRaw =
    input.startingArmorId !== undefined ? input.startingArmorId : kit.armorId;
  const shieldEquipped = input.shieldEquipped ?? kit.shield;

  let equippedArmorId: StandardArmorId | null = null;
  if (armorIdRaw !== null) {
    const normalizedArmor = armorIdRaw.trim().toLowerCase();
    if (!isStandardArmorId(normalizedArmor) || normalizedArmor === 'shield') {
      return {
        ok: false,
        code: 'INVALID_EQUIPMENT',
        messageEs: `Armadura inicial desconocida: "${armorIdRaw}".`,
      };
    }
    const armorSpec = STANDARD_ARMORS[normalizedArmor];
    if (
      armorSpec.category !== 'shield' &&
      !classSpec.armorProficiencies.includes(armorSpec.category)
    ) {
      return {
        ok: false,
        code: 'INVALID_EQUIPMENT',
        messageEs: `La clase ${classSpec.nameEs} no tiene competencia con "${armorSpec.nameEs}".`,
      };
    }
    equippedArmorId = normalizedArmor;
  }

  if (shieldEquipped && !classSpec.armorProficiencies.includes('shield')) {
    return {
      ok: false,
      code: 'INVALID_EQUIPMENT',
      messageEs: `La clase ${classSpec.nameEs} no tiene competencia con escudos.`,
    };
  }

  const inventory: InventoryItem[] = [];
  const weaponShop = STANDARD_SHOP_ITEMS[weaponId];
  inventory.push({
    itemId: weaponId,
    name: weaponShop?.nameEs ?? weaponId,
    quantity: 1,
    equipped: true,
  });

  if (equippedArmorId) {
    const armorSpec = STANDARD_ARMORS[equippedArmorId];
    inventory.push({
      itemId: armorSpec.id,
      name: armorSpec.nameEs,
      quantity: 1,
      equipped: true,
    });
  }

  if (shieldEquipped) {
    inventory.push({
      itemId: 'shield',
      name: STANDARD_ARMORS.shield.nameEs,
      quantity: 1,
      equipped: true,
    });
  }

  for (const extra of kit.extraItems) {
    const existing = inventory.find((i) => i.itemId === extra.itemId);
    if (existing) {
      existing.quantity += extra.quantity;
    } else {
      inventory.push({ ...extra });
    }
  }

  if (!inventory.some((i) => i.itemId === 'rations')) {
    inventory.push({
      itemId: 'rations',
      name: 'Raciones de viaje',
      quantity: 3,
    });
  }

  const ac = computeCharacterAc({
    abilities,
    inventory,
    equippedArmorId,
    shieldEquipped,
  });

  // 5. Level-1 HP, hit dice, spell slots, features, starting gold (integer po)
  const hitDieSides = Number(classSpec.hitDie.slice(1));
  const conMod = getAbilityModifier(abilities.con);
  const hpMax = Math.max(
    1,
    hitDieSides + conMod + speciesSpec.hpBonusPerLevel,
  );

  const level1Slots = classSpec.spellSlotsByLevel[1] ?? {};
  const spellSlots: Record<string, SpellSlotPool> = Object.fromEntries(
    Object.entries(level1Slots).map(([lvl, max]) => [
      lvl,
      { current: max, max },
    ]),
  );

  const knownSpells = classSpec.spellcastingAbility
    ? Array.from(
        new Set(
          input.knownSpells && input.knownSpells.length > 0
            ? input.knownSpells.map((s) => s.trim().toLowerCase())
            : [...kit.defaultSpells],
        ),
      )
    : undefined;

  const features: CharacterFeature[] = [
    ...(classSpec.featuresByLevel[1] ?? []).map((f) => ({
      id: f.id,
      nameEs: f.nameEs,
      source: 'class' as const,
      level: 1,
      descriptionEs: f.descriptionEs,
    })),
    ...speciesSpec.traits.map((t) => ({
      id: t.id,
      nameEs: t.nameEs,
      source: 'species' as const,
      level: 1,
      descriptionEs: t.descriptionEs,
    })),
    ...(backgroundSpec
      ? [
          {
            id: backgroundSpec.feature.id,
            nameEs: backgroundSpec.feature.nameEs,
            source: 'background' as const,
            level: 1,
            descriptionEs: backgroundSpec.feature.descriptionEs,
          },
        ]
      : []),
  ];

  const startingGold = (backgroundSpec?.startingGold ?? 10) + kit.bonusGold;

  const rawCharacter: Character = {
    id: input.id ?? slugifyCharacterId(input.name),
    name: input.name,
    ...(input.playerName ? { playerName: input.playerName } : {}),
    species: speciesSpec.nameEs,
    speciesId: speciesSpec.id,
    className: classSpec.nameEs,
    classId: classSpec.id,
    backgroundEs: input.backgroundEs ?? backgroundSpec?.nameEs ?? 'Aventurero',
    level: 1,
    xp: 0,
    gold: startingGold,
    abilities,
    skillProficiencies,
    savingThrowProficiencies: [...classSpec.savingThrows],
    hp: {
      current: hpMax,
      max: hpMax,
      temp: 0,
    },
    ac,
    speed: speciesSpec.speed,
    conditions: [],
    exhaustionLevel: 0,
    inventory,
    equippedArmorId,
    shieldEquipped,
    spellSlots,
    ...(classSpec.spellcastingAbility
      ? { spellcastingAbility: classSpec.spellcastingAbility }
      : {}),
    ...(knownSpells ? { knownSpells } : {}),
    hitDice: {
      die: classSpec.hitDie,
      current: 1,
      max: 1,
    },
    concentratingOn: null,
    ...(speciesSpec.resistances.length > 0
      ? { resistances: [...speciesSpec.resistances] }
      : {}),
    features,
    authority: createDefaultAuthority(mode),
    rollAuthority: mode === 'hybrid' ? 'player-declared' : 'engine-rolled',
  };

  const validated = CharacterSchema.safeParse(rawCharacter);
  if (!validated.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Error interno al validar personaje: ${validated.error.issues[0]?.message ?? 'esquema inválido'}.`,
    };
  }

  return {
    ok: true,
    character: validated.data,
  };
}

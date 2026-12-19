import { z } from 'zod';
import { StandardWeaponIdSchema, weaponMasteryLabelEs, type StandardWeaponId } from './combat.js';
import {
  computeCharacterAc,
  isStandardArmorId,
  normalizeArmorId,
  STANDARD_ARMORS,
  STANDARD_SHOP_ITEMS,
  type StandardArmorId,
} from './economy.js';
import { getAbilityModifier } from './modifiers.js';
import {
  CLASS_PROGRESSION_SPECS,
  SRD_FEATS_521,
  type ClassComplexity,
  type ClassProgressionSpec,
  type SrdFeatId,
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

export const LIGHT_EQUIPMENT_BONUS_GOLD = 50;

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
  complexity: ClassComplexity;
  status: 'coming_soon';
}

/**
 * All 12 SRD 5.2.1 classes are now implemented in `CLASS_PROGRESSION_SPECS`.
 * Kept empty for backwards compatibility with existing imports.
 */
export const UPCOMING_CLASSES_ES: readonly UpcomingClassSpec[] = [];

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
  /** Oculta variantes/sub-especies heredadas del creador SRD 5.2.1 preservando compatibilidad. */
  legacy?: boolean;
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
    legacy: true,
    summaryEs: 'Ágil explorador silvestre con 10,5 m de velocidad y Visión en la oscuridad.',
    traits: [
      {
        id: 'darkvision_60',
        nameEs: 'Visión en la oscuridad (18 m)',
        descriptionEs:
          'Ves en luz tenue como si fuera brillante y en oscuridad como luz tenue hasta 18 m.',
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
        descriptionEs: 'Tu velocidad base caminando aumenta a 10,5 m.',
      },
    ],
  },
  elf: {
    id: 'elf',
    nameEs: 'Elfo',
    sizeEs: 'Mediano',
    speed: 30,
    hpBonusPerLevel: 0,
    resistances: [],
    bonusSkills: ['perception'],
    summaryEs: 'Linaje feérico, sentidos agudos, Visión en la oscuridad y truco innato.',
    traits: [
      {
        id: 'darkvision_60',
        nameEs: 'Visión en la oscuridad (18 m)',
        descriptionEs:
          'Ves en penumbra y oscuridad hasta 18 m.',
      },
      {
        id: 'fey_ancestry',
        nameEs: 'Linaje feérico',
        descriptionEs:
          'Ventaja en salvaciones contra ser Hechizado y la magia no puede dormirte.',
      },
      {
        id: 'high_elf_cantrip',
        nameEs: 'Linaje élfico',
        descriptionEs:
          'Conocés un truco mágico innato (Descarga de fuego / Prestidigitación / Luz).',
      },
    ],
  },
  dwarf: {
    id: 'dwarf',
    nameEs: 'Enano',
    sizeEs: 'Mediano',
    speed: 30,
    hpBonusPerLevel: 1,
    resistances: ['poison'],
    bonusSkills: [],
    summaryEs: 'Resistencia al veneno, Visión en la oscuridad (36 m) y +1 PG máximo por nivel.',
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
        nameEs: 'Visión en la oscuridad (36 m)',
        descriptionEs:
          'Ves en la oscuridad subterránea hasta 36 m.',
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
    legacy: true,
    summaryEs: 'Estudioso de linaje arcano con truco innato y sentidos agudos.',
    traits: [
      {
        id: 'darkvision_60',
        nameEs: 'Visión en la oscuridad (18 m)',
        descriptionEs:
          'Ves en luz tenue y oscuridad hasta 18 m en escala de grises.',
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
    nameEs: 'Enano',
    sizeEs: 'Mediano',
    speed: 30,
    hpBonusPerLevel: 1,
    resistances: ['poison'],
    bonusSkills: [],
    legacy: true,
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
        nameEs: 'Visión en la oscuridad (36 m)',
        descriptionEs:
          'Ves en la oscuridad subterránea hasta 36 m.',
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
    legacy: true,
    summaryEs: 'Diplomático versátil entre dos mundos con Linaje feérico.',
    traits: [
      {
        id: 'darkvision_60',
        nameEs: 'Visión en la oscuridad (18 m)',
        descriptionEs:
          'Ves en penumbra y oscuridad hasta 18 m.',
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
        nameEs: 'Visión en la oscuridad (18 m)',
        descriptionEs: 'Ves en la oscuridad hasta 18 m.',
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
        nameEs: 'Visión en la oscuridad (18 m)',
        descriptionEs: 'Ves en penumbra y oscuridad hasta 18 m.',
      },
      {
        id: 'fiendish_legacy',
        nameEs: 'Legado abisal/infernal',
        descriptionEs:
          'Conocés Taumaturgia y desbloqueás magia innata a niveles 3 y 5.',
      },
    ],
  },
  gnome: {
    id: 'gnome',
    nameEs: 'Gnomo',
    sizeEs: 'Pequeño',
    speed: 30,
    hpBonusPerLevel: 0,
    resistances: [],
    bonusSkills: [],
    summaryEs: 'Mente aguda e ingeniosa con Visión en la oscuridad y Astucia gnómica.',
    traits: [
      {
        id: 'darkvision_60',
        nameEs: 'Visión en la oscuridad (18 m)',
        descriptionEs: 'Ves en penumbra y oscuridad hasta 18 m.',
      },
      {
        id: 'gnomish_cunning',
        nameEs: 'Astucia gnómica',
        descriptionEs:
          'Tenés ventaja en tiradas de salvación de Inteligencia, Sabiduría y Carisma.',
      },
    ],
  },
  goliath: {
    id: 'goliath',
    nameEs: 'Goliat',
    sizeEs: 'Mediano',
    speed: 35,
    hpBonusPerLevel: 0,
    resistances: [],
    bonusSkills: [],
    summaryEs: 'Descendiente de gigantes con 10,5 m de velocidad y vigor sobrenatural.',
    traits: [
      {
        id: 'giant_ancestry',
        nameEs: 'Linaje gigante',
        descriptionEs:
          'Canalizás dones elementales o de fuerza heredados de los gigantes.',
      },
      {
        id: 'powerful_build',
        nameEs: 'Constitución poderosa',
        descriptionEs:
          'Ventaja al liberarte de Apresado y capacidad de carga de tamaño Grande.',
      },
    ],
  },
  orc: {
    id: 'orc',
    nameEs: 'Orco',
    sizeEs: 'Mediano',
    speed: 30,
    hpBonusPerLevel: 0,
    resistances: [],
    bonusSkills: [],
    summaryEs: 'Guerrero incansable con Impulso de adrenalina y Resistencia implacable.',
    traits: [
      {
        id: 'darkvision_120',
        nameEs: 'Visión en la oscuridad (36 m)',
        descriptionEs: 'Ves en penumbra y oscuridad hasta 36 m.',
      },
      {
        id: 'adrenaline_rush',
        nameEs: 'Impulso de adrenalina',
        descriptionEs:
          'Podés usar Correr como Acción Adicional y ganar Puntos de Golpe temporales.',
      },
      {
        id: 'relentless_endurance',
        nameEs: 'Resistencia implacable',
        descriptionEs:
          'Una vez por descanso largo, al caer a 0 PG sin morir quedás en 1 PG.',
      },
    ],
  },
};

export const PLAYABLE_SPECIES_SPECS: readonly SpeciesSpec[] = Object.values(
  SPECIES_SPECS,
).filter((s) => !s.legacy);

export interface BackgroundSpec {
  id: string;
  nameEs: string;
  descriptionEs: string;
  recommendedAbilities: readonly [Ability, Ability, Ability];
  skills: readonly [Skill, Skill];
  originFeatId: SrdFeatId;
  startingGold: number;
  feature: {
    id: string;
    nameEs: string;
    descriptionEs: string;
  };
}

/**
 * Curated SRD 5.2.1 backgrounds granting 2 skill proficiencies, +2/+1 or +1/+1/+1 ability bonuses, Origin Feat, and starting gold.
 */
export const BACKGROUND_SPECS: Record<string, BackgroundSpec> = {
  soldier: {
    id: 'soldier',
    nameEs: 'Soldado',
    descriptionEs: 'Veterano de marchas forzadas, guarniciones y asedios.',
    recommendedAbilities: ['str', 'dex', 'con'],
    skills: ['athletics', 'intimidation'],
    originFeatId: 'savage_attacker',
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
    originFeatId: 'magic_initiate',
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
    originFeatId: 'alert',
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
    originFeatId: 'magic_initiate',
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
    originFeatId: 'magic_initiate',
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
    originFeatId: 'musician',
    startingGold: 11,
    feature: {
      id: 'bg_entertainer',
      nameEs: 'Aplauso de la posada',
      descriptionEs:
        'Conseguís hospedaje modesto y oídos dispuestos en cualquier asentamiento.',
    },
  },
  haunted_one: {
    id: 'haunted_one',
    nameEs: 'Atormentado',
    descriptionEs:
      'Marcado por un horror indecible que nadie más comprende; cargas con cicatrices ocultas.',
    recommendedAbilities: ['int', 'wis', 'cha'],
    skills: ['investigation', 'religion'],
    originFeatId: 'tough',
    startingGold: 10,
    feature: {
      id: 'bg_haunted_one',
      nameEs: 'Corazón de las tinieblas',
      descriptionEs:
        'Quienes te miran a los ojos perciben el horror que enfrentaste: los plebeyos te ofrecen refugio o ayuda básica salvo que pongas en riesgo sus vidas.',
    },
  },
  guard: {
    id: 'guard',
    nameEs: 'Guardia',
    descriptionEs: 'Centinela de murallas y caminos acostumbrado a vigilar de noche.',
    recommendedAbilities: ['str', 'int', 'wis'],
    skills: ['athletics', 'perception'],
    originFeatId: 'alert',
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
    originFeatId: 'lucky',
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
  allowedStartingArmorIds: readonly StandardArmorId[];
  allowsStartingShield: boolean;
  extraItems: readonly InventoryItem[];
  bonusGold: number;
  defaultSpells: readonly string[];
}

export const CLASS_STARTING_KITS: Record<CharacterClassId, ClassStartingKit> = {
  fighter: {
    weaponId: 'longsword',
    armorId: 'chain-mail',
    shield: true,
    allowedStartingArmorIds: ['chain-mail', 'leather', 'studded-leather'],
    allowsStartingShield: true,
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
    allowedStartingArmorIds: ['leather', 'studded-leather', 'scale-mail'],
    allowsStartingShield: false,
    extraItems: [
      { itemId: 'shortsword', name: 'Espada corta', quantity: 1, equipped: true },
      { itemId: 'arrows-20', name: 'Carcaj con 20 flechas', quantity: 1 },
    ],
    bonusGold: 10,
    defaultSpells: ['hunters-mark', 'cure-wounds'],
  },
  rogue: {
    weaponId: 'shortsword',
    armorId: 'leather',
    shield: false,
    allowedStartingArmorIds: ['leather', 'studded-leather'],
    allowsStartingShield: false,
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
    allowedStartingArmorIds: ['scale-mail', 'chain-shirt', 'leather'],
    allowsStartingShield: true,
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
    allowedStartingArmorIds: [],
    allowsStartingShield: false,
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
    allowedStartingArmorIds: ['leather', 'studded-leather'],
    allowsStartingShield: false,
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
  barbarian: {
    weaponId: 'greataxe',
    armorId: null,
    shield: false,
    allowedStartingArmorIds: [],
    allowsStartingShield: false,
    extraItems: [
      { itemId: 'handaxe', name: 'Hacha de mano', quantity: 4, equipped: false },
    ],
    bonusGold: 15,
    defaultSpells: [],
  },
  druid: {
    weaponId: 'quarterstaff',
    armorId: 'leather',
    shield: true,
    allowedStartingArmorIds: ['leather', 'studded-leather'],
    allowsStartingShield: true,
    extraItems: [
      { itemId: 'druidic-focus', name: 'Foco druídico', quantity: 1 },
    ],
    bonusGold: 9,
    defaultSpells: [
      'produce-flame',
      'guidance',
      'cure-wounds',
      'entangle',
      'healing-word',
      'faerie-fire',
    ],
  },
  monk: {
    weaponId: 'spear',
    armorId: null,
    shield: false,
    allowedStartingArmorIds: [],
    allowsStartingShield: false,
    extraItems: [
      { itemId: 'dagger', name: 'Daga', quantity: 5, equipped: false },
    ],
    bonusGold: 11,
    defaultSpells: [],
  },
  paladin: {
    weaponId: 'longsword',
    armorId: 'chain-mail',
    shield: true,
    allowedStartingArmorIds: ['chain-mail', 'scale-mail', 'leather'],
    allowsStartingShield: true,
    extraItems: [
      { itemId: 'holy-symbol', name: 'Símbolo sagrado', quantity: 1 },
    ],
    bonusGold: 9,
    defaultSpells: ['bless', 'cure-wounds'],
  },
  sorcerer: {
    weaponId: 'quarterstaff',
    armorId: null,
    shield: false,
    allowedStartingArmorIds: [],
    allowsStartingShield: false,
    extraItems: [
      { itemId: 'dagger', name: 'Daga', quantity: 2, equipped: false },
      { itemId: 'arcane-focus', name: 'Foco arcano', quantity: 1 },
    ],
    bonusGold: 28,
    defaultSpells: [
      'fire-bolt',
      'ray-of-frost',
      'chill-touch',
      'prestidigitation',
      'burning-hands',
      'shield',
    ],
  },
  warlock: {
    weaponId: 'quarterstaff',
    armorId: 'leather',
    shield: false,
    allowedStartingArmorIds: ['leather', 'studded-leather'],
    allowsStartingShield: false,
    extraItems: [
      { itemId: 'dagger', name: 'Daga', quantity: 2, equipped: false },
      { itemId: 'arcane-focus', name: 'Foco arcano', quantity: 1 },
    ],
    bonusGold: 15,
    defaultSpells: ['eldritch-blast', 'chill-touch', 'hex', 'hellish-rebuke'],
  },
};

export const FightingStyleIdSchema = z.enum([
  'defense',
  'dueling',
  'archery',
  'great_weapon',
]);
export type FightingStyleId = z.infer<typeof FightingStyleIdSchema>;

export const FIGHTING_STYLE_SPECS: Record<
  FightingStyleId,
  { id: FightingStyleId; nameEs: string; descriptionEs: string }
> = {
  defense: {
    id: 'defense',
    nameEs: 'Defensa',
    descriptionEs: '+1 a tu CA mientras lleves armadura equipada.',
  },
  dueling: {
    id: 'dueling',
    nameEs: 'Duelista',
    descriptionEs: '+2 al daño con armas cuerpo a cuerpo a una mano.',
  },
  archery: {
    id: 'archery',
    nameEs: 'Tiro con arco',
    descriptionEs: '+2 a las tiradas de ataque con armas a distancia.',
  },
  great_weapon: {
    id: 'great_weapon',
    nameEs: 'Armas a dos manos',
    descriptionEs:
      'En armas pesadas (Espadón / Hacha grande), los 1 y 2 en dados de daño cuentan como 3.',
  },
};

export const DivineOrderIdSchema = z.enum(['protector', 'thaumaturge']);
export type DivineOrderId = z.infer<typeof DivineOrderIdSchema>;

export const DIVINE_ORDER_SPECS: Record<
  DivineOrderId,
  { id: DivineOrderId; nameEs: string; descriptionEs: string }
> = {
  protector: {
    id: 'protector',
    nameEs: 'Protector',
    descriptionEs:
      'Competencia con armaduras pesadas y armas marciales para sostener el frente.',
  },
  thaumaturge: {
    id: 'thaumaturge',
    nameEs: 'Taumaturgo',
    descriptionEs:
      'Conocés 1 truco adicional (Taumaturgia por defecto) y sumás tu mod. de Sabiduría (mín. +1) a Arcanos y Religión.',
  },
};

export const HighElfCantripIdSchema = z.enum([
  'fire-bolt',
  'ray-of-frost',
  'prestidigitation',
  'chill-touch',
]);
export type HighElfCantripId = z.infer<typeof HighElfCantripIdSchema>;

/**
 * Etiqueta ES de la propiedad de maestría de cada arma. Fuente única: el catálogo
 * de `combat.ts` (misma tabla que usa el motor para aplicar la propiedad).
 */
export const WEAPON_MASTERY_BY_WEAPON: Record<StandardWeaponId, string> =
  Object.fromEntries(
    StandardWeaponIdSchema.options.map((weaponId) => [
      weaponId,
      weaponMasteryLabelEs(weaponId),
    ]),
  ) as Record<StandardWeaponId, string>;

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
    chosenSkills: z
      .array(SkillSchema)
      .min(1, 'Elegí al menos una habilidad inicial.'),
    expertiseSkills: z.array(SkillSchema).optional(),
    equipmentChoice: z.enum(['kit', 'light-gold']).optional(),
    startingWeaponId: StandardWeaponIdSchema.optional(),
    startingArmorId: z.string().min(1).nullable().optional(),
    shieldEquipped: z.boolean().optional(),
    knownSpells: z.array(z.string().min(1)).optional(),
    fightingStyleId: FightingStyleIdSchema.optional(),
    weaponMasteries: z.array(StandardWeaponIdSchema).optional(),
    divineOrder: DivineOrderIdSchema.optional(),
    highElfCantrip: HighElfCantripIdSchema.optional(),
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

  // 4. Starting equipment & level-1 class/species choices
  const kit = CLASS_STARTING_KITS[input.classId];
  const weaponId = input.startingWeaponId ?? kit.weaponId;
  const armorIdRaw =
    input.equipmentChoice === 'light-gold'
      ? null
      : input.startingArmorId !== undefined
        ? input.startingArmorId
        : kit.armorId;
  const shieldEquipped =
    input.equipmentChoice === 'light-gold'
      ? false
      : (input.shieldEquipped ?? kit.shield);
  const divineOrder: DivineOrderId | undefined =
    input.classId === 'cleric' ? (input.divineOrder ?? 'protector') : undefined;
  const fightingStyleId: FightingStyleId | undefined =
    input.classId === 'fighter'
      ? (input.fightingStyleId ?? 'dueling')
      : undefined;

  const effectiveArmorProficiencies =
    divineOrder === 'protector' && !classSpec.armorProficiencies.includes('heavy')
      ? [...classSpec.armorProficiencies, 'heavy' as const]
      : classSpec.armorProficiencies;
  const effectiveAllowedArmorIds: readonly StandardArmorId[] =
    divineOrder === 'protector' &&
    !kit.allowedStartingArmorIds.includes('chain-mail')
      ? [...kit.allowedStartingArmorIds, 'chain-mail']
      : kit.allowedStartingArmorIds;

  let equippedArmorId: StandardArmorId | null = null;
  if (armorIdRaw !== null) {
    const normalizedArmor = normalizeArmorId(armorIdRaw);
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
      !effectiveArmorProficiencies.includes(armorSpec.category)
    ) {
      return {
        ok: false,
        code: 'INVALID_EQUIPMENT',
        messageEs: `La clase ${classSpec.nameEs} no tiene competencia con "${armorSpec.nameEs}".`,
      };
    }
    if (!effectiveAllowedArmorIds.includes(normalizedArmor)) {
      return {
        ok: false,
        code: 'INVALID_EQUIPMENT',
        messageEs: `"${armorSpec.nameEs}" no forma parte del equipo inicial legal de ${classSpec.nameEs} a nivel 1.`,
      };
    }
    equippedArmorId = normalizedArmor;
  }

  if (
    shieldEquipped &&
    (!effectiveArmorProficiencies.includes('shield') || !kit.allowsStartingShield)
  ) {
    return {
      ok: false,
      code: 'INVALID_EQUIPMENT',
      messageEs: !effectiveArmorProficiencies.includes('shield')
        ? `La clase ${classSpec.nameEs} no tiene competencia con escudos.`
        : `El paquete inicial de ${classSpec.nameEs} a nivel 1 no incluye escudo (podés comprarlo luego en tienda).`,
    };
  }

  const maxWeaponMasteries =
    input.classId === 'fighter'
      ? 3
      : input.classId === 'barbarian' ||
          input.classId === 'paladin' ||
          input.classId === 'rogue' ||
          input.classId === 'ranger'
        ? 2
        : 0;
  let weaponMasteries: StandardWeaponId[] | undefined;
  if (input.weaponMasteries && input.weaponMasteries.length > 0) {
    if (maxWeaponMasteries === 0) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        messageEs: `La clase ${classSpec.nameEs} no obtiene Maestría con armas en nivel 1.`,
      };
    }
    const uniqueMasteries = Array.from(new Set(input.weaponMasteries));
    if (uniqueMasteries.length > maxWeaponMasteries) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        messageEs: `${classSpec.nameEs} domina hasta ${maxWeaponMasteries} maestrías con armas en nivel 1.`,
      };
    }
    weaponMasteries = uniqueMasteries;
  } else if (maxWeaponMasteries > 0) {
    const defaultFallbacksByClass: Partial<
      Record<CharacterClassId, readonly StandardWeaponId[]>
    > = {
      fighter: ['handaxe', 'shortbow', 'longsword'],
      barbarian: ['handaxe', 'greataxe'],
      paladin: ['shortsword', 'mace'],
      rogue: ['dagger', 'shortsword'],
      ranger: ['shortsword', 'shortbow'],
    };
    const defaults: StandardWeaponId[] = [
      weaponId,
      ...(defaultFallbacksByClass[input.classId] ?? []),
    ];
    weaponMasteries = Array.from(new Set(defaults)).slice(0, maxWeaponMasteries);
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

  // 5. Level-1 HP, hit dice, spell slots, features, AC, starting gold (integer po)
  const originFeatSpec = backgroundSpec
    ? SRD_FEATS_521[backgroundSpec.originFeatId]
    : undefined;
  const hitDieSides = Number(classSpec.hitDie.slice(1));
  const conMod = getAbilityModifier(abilities.con);
  const originToughBonus = originFeatSpec?.id === 'tough' ? 2 : 0;
  const hpMax = Math.max(
    1,
    hitDieSides + conMod + speciesSpec.hpBonusPerLevel + originToughBonus,
  );

  const level1Slots = classSpec.spellSlotsByLevel[1] ?? {};
  const spellSlots: Record<string, SpellSlotPool> = Object.fromEntries(
    Object.entries(level1Slots).map(([lvl, max]) => [
      lvl,
      { current: max, max },
    ]),
  );

  const baseClassSpells = classSpec.spellcastingAbility
    ? [
        ...(input.knownSpells && input.knownSpells.length > 0
          ? input.knownSpells.map((s) => s.trim().toLowerCase())
          : kit.defaultSpells),
        ...(divineOrder === 'thaumaturge' ? ['thaumaturgy'] : []),
      ]
    : [];
  const racialSpells: string[] = [
    ...(input.speciesId === 'elf' || input.speciesId === 'high_elf'
      ? [input.highElfCantrip ?? 'fire-bolt']
      : []),
    ...(input.speciesId === 'tiefling' ? ['thaumaturgy'] : []),
  ];
  const mergedSpellList = [
    ...(input.classId === 'ranger' ? ['hunters-mark'] : []),
    ...baseClassSpells,
    ...racialSpells,
  ];
  const knownSpells =
    mergedSpellList.length > 0 ? Array.from(new Set(mergedSpellList)) : undefined;
  const effectiveSpellcastingAbility: Ability | undefined =
    classSpec.spellcastingAbility ??
    (input.speciesId === 'elf' || input.speciesId === 'high_elf'
      ? 'int'
      : input.speciesId === 'tiefling'
        ? 'cha'
        : undefined);

  const chaMod = getAbilityModifier(abilities.cha);
  const featureUses: NonNullable<Character['featureUses']> = {
    ...(input.classId === 'ranger'
      ? { favored_enemy: { current: 2, max: 2, recharge: 'long' as const } }
      : input.classId === 'fighter'
        ? { second_wind: { current: 2, max: 2, recharge: 'short' as const } }
        : input.classId === 'bard'
          ? {
              bardic_inspiration: {
                current: Math.max(1, chaMod),
                max: Math.max(1, chaMod),
                recharge: 'long' as const,
              },
            }
          : input.classId === 'wizard'
            ? { arcane_recovery: { current: 1, max: 1, recharge: 'long' as const } }
            : input.classId === 'barbarian'
              ? { rage: { current: 2, max: 2, recharge: 'long' as const } }
              : input.classId === 'paladin'
                ? { lay_on_hands: { current: 5, max: 5, recharge: 'long' as const } }
                : input.classId === 'sorcerer'
                  ? { innate_sorcery: { current: 2, max: 2, recharge: 'long' as const } }
                  : {}),
    ...(input.speciesId === 'dragonborn'
      ? { breath_weapon: { current: 2, max: 2, recharge: 'long' as const } }
      : {}),
    ...(originFeatSpec?.id === 'lucky'
      ? { lucky: { current: 2, max: 2, recharge: 'long' as const } }
      : {}),
  };
  const hasFeatureUses = Object.keys(featureUses).length > 0;

  const features: CharacterFeature[] = [
    ...(classSpec.featuresByLevel[1] ?? []).map((f) => {
      if (f.id === 'fighting_style' && fightingStyleId) {
        const styleSpec = FIGHTING_STYLE_SPECS[fightingStyleId];
        return {
          id: `fighting_style:${styleSpec.id}`,
          nameEs: `Estilo de combate: ${styleSpec.nameEs}`,
          source: 'class' as const,
          level: 1,
          descriptionEs: styleSpec.descriptionEs,
        };
      }
      if (f.id === 'divine_order' && divineOrder) {
        const orderSpec = DIVINE_ORDER_SPECS[divineOrder];
        return {
          id: `divine_order:${orderSpec.id}`,
          nameEs: `Orden divina: ${orderSpec.nameEs}`,
          source: 'class' as const,
          level: 1,
          descriptionEs: orderSpec.descriptionEs,
        };
      }
      if (f.id === 'weapon_mastery' && weaponMasteries) {
        const summary = weaponMasteries
          .map(
            (w) =>
              `${STANDARD_SHOP_ITEMS[w]?.nameEs ?? w} (${WEAPON_MASTERY_BY_WEAPON[w]})`,
          )
          .join(', ');
        return {
          id: f.id,
          nameEs: f.nameEs,
          source: 'class' as const,
          level: 1,
          descriptionEs: `Dominás las maestrías: ${summary}.`,
        };
      }
      return {
        id: f.id,
        nameEs: f.nameEs,
        source: 'class' as const,
        level: 1,
        descriptionEs: f.descriptionEs,
      };
    }),
    ...speciesSpec.traits.map((t) => {
      if (t.id === 'high_elf_cantrip' && input.highElfCantrip) {
        return {
          id: t.id,
          nameEs: t.nameEs,
          source: 'species' as const,
          level: 1,
          descriptionEs: `Truco innato elegido: ${input.highElfCantrip} (aptitud INT).`,
        };
      }
      return {
        id: t.id,
        nameEs: t.nameEs,
        source: 'species' as const,
        level: 1,
        descriptionEs: t.descriptionEs,
      };
    }),
    ...(backgroundSpec
      ? [
          {
            id: backgroundSpec.feature.id,
            nameEs: backgroundSpec.feature.nameEs,
            source: 'background' as const,
            level: 1,
            descriptionEs: backgroundSpec.feature.descriptionEs,
          },
          ...(originFeatSpec
            ? [
                {
                  id: originFeatSpec.id,
                  nameEs: originFeatSpec.nameEs,
                  source: 'feat' as const,
                  level: 1,
                  descriptionEs: originFeatSpec.descriptionEs,
                },
              ]
            : []),
        ]
      : []),
  ];

  const ac = computeCharacterAc({
    abilities,
    inventory,
    equippedArmorId,
    shieldEquipped,
    classId: classSpec.id,
    features,
  });

  const startingGold =
    (backgroundSpec?.startingGold ?? 10) +
    kit.bonusGold +
    (input.equipmentChoice === 'light-gold' ? LIGHT_EQUIPMENT_BONUS_GOLD : 0);

  const rawCharacter: Character = {
    id: input.id ?? slugifyCharacterId(input.name),
    name: input.name,
    ...(input.playerName ? { playerName: input.playerName } : {}),
    species: speciesSpec.nameEs,
    speciesId: speciesSpec.id,
    className: classSpec.nameEs,
    classId: classSpec.id,
    ...(backgroundSpec ? { backgroundId: backgroundSpec.id } : {}),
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
    ...(effectiveSpellcastingAbility
      ? { spellcastingAbility: effectiveSpellcastingAbility }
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
    ...(hasFeatureUses ? { featureUses } : {}),
    ...(weaponMasteries ? { weaponMasteries } : {}),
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

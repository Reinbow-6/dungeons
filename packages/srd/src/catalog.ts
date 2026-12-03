import type { Ability, Condition5e, Skill } from '@dungeons/rules';
import { AGUAS_QUIETAS_BESTIARY } from './aguas-quietas-bestiary.js';
import conditionsRaw from './data/5e-SRD-Conditions.json' with { type: 'json' };
import equipmentRaw from './data/5e-SRD-Equipment.json' with { type: 'json' };
import manifestRaw from './data/manifest.json' with { type: 'json' };
import monstersRaw from './data/5e-SRD-Monsters.json' with { type: 'json' };
import skillsRaw from './data/5e-SRD-Skills.json' with { type: 'json' };
import spellsRaw from './data/5e-SRD-Spells.json' with { type: 'json' };
import {
  CONDITION_521_RULES,
  resolveSrdConflict,
  SRD_VERSION,
} from './overrides-521.js';
import {
  SrdManifestSchema,
  type AguasQuietasCreatureStatBlock,
  type SrdCondition,
  type SrdEquipment,
  type SrdLookupResult,
  type SrdManifest,
  type SrdMonster,
  type SrdRuleCategory,
  type SrdSkill,
  type SrdSpell,
} from './schemas.js';
import {
  CONDITION_TRANSLATIONS_ES,
  EQUIPMENT_TRANSLATIONS_ES,
  MONSTER_TRANSLATIONS_ES,
  SKILL_TRANSLATIONS_ES,
  SPELL_TRANSLATIONS_ES,
} from './translations-es.js';

export const SRD_MANIFEST: SrdManifest = SrdManifestSchema.parse(manifestRaw);

function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const CONDITIONS: SrdCondition[] = (
  conditionsRaw as unknown as Array<{
    index: string;
    name: string;
    description: string;
  }>
).map((raw) => {
  const idx = raw.index as Condition5e;
  const tr = CONDITION_TRANSLATIONS_ES[idx];
  const normalized: SrdCondition = {
    index: idx,
    name: raw.name,
    nameEs: tr?.nameEs ?? raw.name,
    description: raw.description,
    descriptionEs: tr?.descriptionEs ?? raw.description,
    rulesetVersion: SRD_VERSION,
    mechanicalMeta: CONDITION_521_RULES[idx] ?? {},
  };
  return resolveSrdConflict(normalized).resolved;
});

const SKILLS: SrdSkill[] = (
  skillsRaw as unknown as Array<{
    index: string;
    name: string;
    description: string;
    ability_score: { index: string };
  }>
).map((raw) => {
  const tr = SKILL_TRANSLATIONS_ES[raw.index];
  const ruleSkill = raw.index.replace(/-/g, '_') as Skill;
  return {
    index: raw.index,
    ruleSkill,
    name: raw.name,
    nameEs: tr?.nameEs ?? raw.name,
    ability: raw.ability_score.index as Ability,
    description: raw.description,
    descriptionEs: tr?.descriptionEs ?? raw.description,
    rulesetVersion: SRD_VERSION,
  };
});

const SRD_COST_PATTERN = /^\s*([+-]?\d+(?:\.\d+)?)\s*(cp|sp|gp|pp)\s*$/i;

/**
 * Parses an SRD cost string (e.g. "50 gp", "5 sp", "2 cp", "1 pp") into an
 * integer amount of gold pieces (`po`), rounding any sub-1 po cost up to at
 * least 1 po. Returns `null` if unparseable or <= 0.
 */
export function parseSrdCostToGold(costText: string | null): number | null {
  if (typeof costText !== 'string') return null;
  const match = SRD_COST_PATTERN.exec(costText);
  if (!match) return null;

  const qty = Number(match[1]);
  const unit = match[2]?.toLowerCase();
  if (!Number.isFinite(qty) || qty <= 0 || !unit) return null;

  switch (unit) {
    case 'gp':
      return Math.max(1, Math.round(qty));
    case 'pp':
      return Math.max(1, Math.round(qty * 10));
    case 'sp':
      return Math.max(1, Math.round(qty / 10));
    case 'cp':
      return Math.max(1, Math.round(qty / 100));
    default:
      return null;
  }
}

const EQUIPMENT_CATEGORY_ES: Record<string, string> = {
  'Adventuring Gear': 'Equipo de aventura',
  "Artisan's Tools": 'Herramientas de artesano',
  Tools: 'Herramientas',
  'Holy Symbols': 'Símbolos sagrados',
  Ammunition: 'Munición',
  'Musical Instruments': 'Instrumentos musicales',
  'Martial Melee Weapons': 'Armas cuerpo a cuerpo marciales',
  'Martial Weapons': 'Armas marciales',
  'Melee Weapons': 'Armas cuerpo a cuerpo',
  Weapons: 'Armas',
  'Martial Ranged Weapons': 'Armas a distancia marciales',
  'Ranged Weapons': 'Armas a distancia',
  Armor: 'Armadura',
  'Medium Armor': 'Armadura media',
  'Equipment Packs': 'Paquetes de equipo',
  'Heavy Armor': 'Armadura pesada',
  'Simple Melee Weapons': 'Armas cuerpo a cuerpo simples',
  'Simple Weapons': 'Armas simples',
  'Arcane Foci': 'Focos arcanos',
  'Simple Ranged Weapons': 'Armas a distancia simples',
  'Gaming Sets': 'Juegos',
  'Other Tools': 'Otras herramientas',
  'Light Armor': 'Armadura ligera',
  'Druidic Foci': 'Focos druídicos',
  Shields: 'Escudos',
};

const PRIMARY_CATEGORY_PRIORITY = [
  'Shields',
  'Light Armor',
  'Medium Armor',
  'Heavy Armor',
  'Armor',
  'Simple Melee Weapons',
  'Simple Ranged Weapons',
  'Martial Melee Weapons',
  'Martial Ranged Weapons',
  'Simple Weapons',
  'Martial Weapons',
  'Melee Weapons',
  'Ranged Weapons',
  'Weapons',
  'Ammunition',
  'Equipment Packs',
  'Holy Symbols',
  'Arcane Foci',
  'Druidic Foci',
  "Artisan's Tools",
  'Musical Instruments',
  'Gaming Sets',
  'Other Tools',
  'Tools',
  'Adventuring Gear',
] as const;

const DAMAGE_TYPE_ES: Record<string, string> = {
  slashing: 'cortante',
  piercing: 'perforante',
  bludgeoning: 'contundente',
  acid: 'ácido',
  cold: 'frío',
  fire: 'fuego',
  force: 'fuerza',
  lightning: 'relámpago',
  necrotic: 'necrótico',
  poison: 'veneno',
  psychic: 'psíquico',
  radiant: 'radiante',
  thunder: 'trueno',
};

const EQUIPMENT_NAME_FALLBACK_ES: Record<string, string> = {
  acid: 'Ácido',
  'alchemists-fire': 'Fuego de alquimista',
  'alchemists-supplies': 'Suministros de alquimista',
  amulet: 'Amuleto',
  antitoxin: 'Antitoxina',
  backpack: 'Mochila',
  bagpipes: 'Gaita',
  'ball-bearings': 'Bolas de metal',
  barrel: 'Barril',
  basket: 'Cesta',
  battleaxe: 'Hacha de batalla',
  bedroll: 'Saco de dormir',
  bell: 'Campana',
  blanket: 'Manta',
  'block-and-tackle': 'Polipasto',
  blowgun: 'Cerbatana',
  book: 'Libro',
  bolts: 'Virotes',
  'bottle-glass': 'Botella de vidrio',
  breastplate: 'Coraza',
  'brewers-supplies': 'Suministros de cervecero',
  bucket: 'Cubo',
  'bullets-firearm': 'Balas de arma de fuego',
  'bullets-sling': 'Balas de honda',
  'burglars-pack': 'Paquete de ladrón',
  'calligraphers-supplies': 'Suministros de calígrafo',
  caltrops: 'Abrojos',
  candle: 'Vela',
  'carpenters-tools': 'Herramientas de carpintero',
  'cartographer-tools': 'Herramientas de cartógrafo',
  'case-crossbow-bolt': 'Estuche para virotes',
  'case-map-or-scroll': 'Estuche para mapas o pergaminos',
  chain: 'Cadena',
  'chain-mail': 'Cota de malla',
  chest: 'Cofre',
  'climbers-kit': 'Equipo de escalada',
  'clothes-fine': 'Ropas finas',
  'clothes-travelers': 'Ropas de viajero',
  club: 'Garrote',
  'cobblers-tools': 'Herramientas de zapatero',
  'component-pouch': 'Bolsa de componentes',
  'cooks-utensils': 'Utensilios de cocina',
  costume: 'Disfraz',
  crowbar: 'Palanca',
  crystal: 'Cristal',
  dart: 'Dardo',
  dice: 'Dados',
  'diplomat-pack': 'Paquete de diplomático',
  'disguise-kit': 'Kit de disfraz',
  dragonchess: 'Ajedrez dragón',
  drum: 'Tambor',
  dulcimer: 'Dulcémele',
  'dungeoneer-pack': 'Paquete de explorador de mazmorras',
  emblem: 'Emblema',
  'entertainers-pack': 'Paquete de artista',
  'explorers-pack': 'Paquete de explorador',
  flail: 'Mangual',
  flask: 'Frasco',
  flute: 'Flauta',
  'forgery-kit': 'Kit de falsificación',
  glaive: 'Guja',
  'glassblowers-tools': 'Herramientas de soplador de vidrio',
  'grappling-hook': 'Garfio de escalada',
  greataxe: 'Gran hacha',
  greatclub: 'Garrote grande',
  greatsword: 'Espadón',
  halberd: 'Alabarda',
  'half-plate-armor': 'Semiplacas',
  'hand-crossbow': 'Ballesta de mano',
  handaxe: 'Hacha de mano',
  'heavy-crossbow': 'Ballesta pesada',
  'herbalism-kit': 'Kit de herboristería',
  'hide-armor': 'Armadura de pieles',
  'holy-water': 'Agua bendita',
  horn: 'Cuerno',
  'hunting-trap': 'Trampa de caza',
  ink: 'Tinta',
  'ink-pen': 'Pluma de escribir',
  javelin: 'Jabalina',
  'jewelers-tools': 'Herramientas de joyero',
  jug: 'Jarra',
  ladder: 'Escalera de mano',
  lamp: 'Lámpara',
  lance: 'Lanza de caballería',
  'lantern-bullseye': 'Linterna de ojo de buey',
  'lantern-hooded': 'Linterna con capucha',
  'leatherworkers-tools': 'Herramientas de peletero',
  'light-crossbow': 'Ballesta ligera',
  'light-hammer': 'Martillo ligero',
  lock: 'Cerradura',
  lute: 'Laúd',
  lyre: 'Lira',
  mace: 'Maza',
  'magnifying-glass': 'Lupa',
  manacles: 'Grilletes',
  'masons-tools': 'Herramientas de albañil',
  map: 'Mapa',
  mirror: 'Espejo',
  maul: 'Maza a dos manos',
  morningstar: 'Lucero del alba',
  musket: 'Mosquete',
  'navigators-tools': 'Herramientas de navegante',
  needles: 'Agujas de cerbatana',
  net: 'Red',
  oil: 'Aceite',
  orb: 'Orbe',
  'padded-armor': 'Armadura acolchada',
  'painters-supplies': 'Suministros de pintor',
  'pan-flute': 'Flauta de pan',
  paper: 'Papel',
  parchment: 'Pergamino',
  perfume: 'Perfume',
  pike: 'Pica',
  pistol: 'Pistola',
  'poisoners-kit': 'Kit de envenenador',
  'plate-armor': 'Armadura de placas',
  'playing-cards': 'Baraja de cartas',
  'poison-basic': 'Veneno básico',
  pole: 'Pértiga',
  'pot-iron': 'Olla de hierro',
  'potters-tools': 'Herramientas de alfarero',
  pouch: 'Bolsa',
  'priests-pack': 'Paquete de sacerdote',
  quarterstaff: 'Bastón',
  quiver: 'Aljaba',
  'ram-portable': 'Ariete portátil',
  rapier: 'Estoque',
  reliquary: 'Relicario',
  'ring-mail': 'Cota de anillas',
  robe: 'Túnica',
  rod: 'Vara',
  sack: 'Saco',
  'scale-mail': 'Cota de escamas',
  'scholars-pack': 'Paquete de erudito',
  scimitar: 'Cimitarra',
  shawm: 'Chirimía',
  shovel: 'Pala',
  sickle: 'Hoz',
  'signal-whistle': 'Silbato de señales',
  sling: 'Honda',
  'smiths-tools': 'Herramientas de herrero',
  spear: 'Lanza',
  spellbook: 'Libro de conjuros',
  'spell-scroll-cantrip': 'Pergamino de conjuro (truco)',
  'spell-scroll-level-1': 'Pergamino de conjuro (nivel 1)',
  'spikes-iron': 'Clavos de hierro',
  'splint-armor': 'Armadura de bandas',
  'sprig-of-mistletoe': 'Ramita de muérdago',
  spyglass: 'Catalejo',
  staff: 'Báculo',
  string: 'Cordel',
  tent: 'Tienda de campaña',
  'three-dragon-ante': 'Apuesta de los Tres Dragones',
  tinderbox: 'Yesquero',
  'tinkers-tools': 'Herramientas de manitas',
  trident: 'Tridente',
  vial: 'Vial',
  viol: 'Viola',
  wand: 'Varita',
  warhammer: 'Martillo de guerra',
  'war-pick': 'Pico de guerra',
  waterskin: 'Odre',
  'weavers-tools': 'Herramientas de tejedor',
  whip: 'Látigo',
  'woodcarvers-tools': 'Herramientas de tallista',
  'yew-wand': 'Varita de tejo',
};

function translateEquipmentCategoryEs(category: string): string {
  return EQUIPMENT_CATEGORY_ES[category] ?? category;
}

function translateCategoriesEs(categories: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const cat of categories) {
    const translated = translateEquipmentCategoryEs(cat);
    if (!seen.has(translated)) {
      seen.add(translated);
      result.push(translated);
    }
  }
  return result;
}

function pickPrimaryCategoryEs(categories: readonly string[]): string {
  for (const candidate of PRIMARY_CATEGORY_PRIORITY) {
    if (categories.includes(candidate)) {
      return translateEquipmentCategoryEs(candidate);
    }
  }
  const first = categories[0];
  return first ? translateEquipmentCategoryEs(first) : 'Equipo de aventura';
}

function translateDamageTypeEs(damageType: string | null): string | null {
  if (!damageType) return null;
  return DAMAGE_TYPE_ES[damageType.toLowerCase()] ?? damageType;
}

function formatEquipmentSummaryEs(params: {
  categoryEs: string;
  damageDice: string | null;
  damageTypeEs: string | null;
  armorClassBase: number | null;
  isShield: boolean;
  goldPrice: number | null;
  costText: string | null;
}): string {
  const {
    categoryEs,
    damageDice,
    damageTypeEs,
    armorClassBase,
    isShield,
    goldPrice,
    costText,
  } = params;
  return [
    categoryEs,
    damageDice
      ? `Daño: ${damageDice}${damageTypeEs ? ` ${damageTypeEs}` : ''}`
      : null,
    armorClassBase !== null
      ? isShield
        ? `CA: +${armorClassBase}`
        : `CA base: ${armorClassBase}`
      : null,
    goldPrice !== null
      ? `Precio: ${goldPrice} po`
      : costText
        ? `Precio: ${costText}`
        : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

interface RawEquipment {
  index: string;
  name: string;
  equipment_categories?: Array<{ name: string }>;
  cost?: { quantity: number; unit: string };
  weight?: number;
  damage?: { damage_dice?: string; damage_type?: { index?: string } };
  armor_class?: { base?: number };
  description?: string;
}

const EQUIPMENT: SrdEquipment[] = (equipmentRaw as unknown as RawEquipment[]).map(
  (raw) => {
  const tr = EQUIPMENT_TRANSLATIONS_ES[raw.index];
  const categories = (raw.equipment_categories ?? []).map((c) => c.name);
  const costText = raw.cost ? `${raw.cost.quantity} ${raw.cost.unit}` : null;
  const damageDice = raw.damage?.damage_dice ?? null;
  const damageType = raw.damage?.damage_type?.index ?? null;
  const armorClassBase = raw.armor_class?.base ?? null;
  const fallbackDesc =
    raw.description ??
    [
      categories.join(', '),
      damageDice
        ? `Damage: ${damageDice} ${damageType ?? ''}`.trim()
        : null,
      armorClassBase !== undefined && armorClassBase !== null
        ? `Base AC: ${armorClassBase}`
        : null,
      costText ? `Cost: ${costText}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  const fallbackDescEs =
    raw.description ??
    formatEquipmentSummaryEs({
      categoryEs: pickPrimaryCategoryEs(categories),
      damageDice,
      damageTypeEs: translateDamageTypeEs(damageType),
      armorClassBase,
      isShield: categories.includes('Shields'),
      goldPrice: parseSrdCostToGold(costText),
      costText,
    });

  return {
    index: raw.index,
    name: raw.name,
    nameEs: tr?.nameEs ?? EQUIPMENT_NAME_FALLBACK_ES[raw.index] ?? raw.name,
    categories,
    costText,
    weight: typeof raw.weight === 'number' ? raw.weight : null,
    damageDice,
    damageType,
    armorClassBase,
    description: fallbackDesc,
    descriptionEs: tr?.descriptionEs ?? fallbackDescEs,
    rulesetVersion: SRD_VERSION,
  };
});

interface RawSpell {
  index: string;
  name: string;
  level: number;
  school?: { name?: string };
  classes?: Array<{ index?: string; name?: string }>;
  casting_time?: string;
  ritual?: boolean;
  range?: string;
  components?: string[];
  duration?: string;
  concentration?: boolean;
  attack_type?: string;
  damage?: {
    damage_type?: { index?: string };
    damage_at_slot_level?: Record<string, string>;
  };
  description: string;
}

const SPELLS: SrdSpell[] = (spellsRaw as unknown as RawSpell[]).map((raw) => {
  const tr = SPELL_TRANSLATIONS_ES[raw.index];
  const attackType =
    raw.attack_type === 'melee' || raw.attack_type === 'ranged'
      ? raw.attack_type
      : null;
  return {
    index: raw.index,
    name: raw.name,
    nameEs: tr?.nameEs ?? raw.name,
    level: raw.level,
    school: raw.school?.name ?? 'Unknown',
    classes: (raw.classes ?? [])
      .map((c) => c.index ?? c.name?.toLowerCase() ?? '')
      .filter(Boolean),
    castingTime: raw.casting_time ?? 'Action',
    ritual: Boolean(raw.ritual),
    range: raw.range ?? 'Self',
    components: raw.components ?? [],
    duration: raw.duration ?? 'Instantaneous',
    concentration: Boolean(raw.concentration),
    attackType,
    damageType: raw.damage?.damage_type?.index ?? null,
    damageAtSlotLevel: raw.damage?.damage_at_slot_level ?? null,
    description: raw.description,
    descriptionEs: tr?.descriptionEs ?? raw.description,
    rulesetVersion: SRD_VERSION,
  };
});

interface RawMonster {
  index: string;
  name: string;
  size: string;
  type: string;
  alignment: string;
  armor_class?: Array<{ value: number }>;
  hit_points: number;
  hit_dice: string;
  challenge_rating: number;
  xp?: number;
  speed?: Record<string, string | boolean | undefined>;
  strength: number;
  dexterity: number;
  constitution: number;
  intelligence: number;
  wisdom: number;
  charisma: number;
  damage_vulnerabilities?: string[];
  damage_resistances?: string[];
  damage_immunities?: string[];
  condition_immunities?: Array<{ index?: string; name?: string }>;
}

const MONSTERS: SrdMonster[] = (monstersRaw as unknown as RawMonster[]).map(
  (raw) => {
    const tr = MONSTER_TRANSLATIONS_ES[raw.index];
    const speedText = Object.entries(raw.speed ?? {})
      .filter(([, v]) => typeof v === 'string')
      .map(([k, v]) => `${k} ${v}`)
      .join(', ');

  return {
    index: raw.index,
    name: raw.name,
    nameEs: tr?.nameEs ?? raw.name,
    size: raw.size,
    type: raw.type,
    alignment: raw.alignment,
    ac: raw.armor_class?.[0]?.value ?? 10,
    hp: raw.hit_points,
    hitDice: raw.hit_dice,
    challengeRating: raw.challenge_rating,
    xp: raw.xp ?? 0,
    speedText,
    abilities: {
      str: raw.strength,
      dex: raw.dexterity,
      con: raw.constitution,
      int: raw.intelligence,
      wis: raw.wisdom,
      cha: raw.charisma,
    },
    damageVulnerabilities: raw.damage_vulnerabilities ?? [],
    damageResistances: raw.damage_resistances ?? [],
    damageImmunities: raw.damage_immunities ?? [],
    conditionImmunities: (raw.condition_immunities ?? []).map(
      (c) => c.index ?? c.name ?? '',
    ),
    rulesetVersion: SRD_VERSION,
  };
});

const CONDITIONS_BY_INDEX = new Map(CONDITIONS.map((c) => [c.index, c]));
const SKILLS_BY_INDEX = new Map(SKILLS.map((s) => [s.index, s]));
const EQUIPMENT_BY_INDEX = new Map(EQUIPMENT.map((e) => [e.index, e]));
const SPELLS_BY_INDEX = new Map(SPELLS.map((s) => [s.index, s]));
const MONSTERS_BY_INDEX = new Map(MONSTERS.map((m) => [m.index, m]));

export function listConditions(): readonly SrdCondition[] {
  return CONDITIONS;
}

export function getCondition(index: string): SrdCondition | undefined {
  return CONDITIONS_BY_INDEX.get(index as Condition5e);
}

export function listSkills(): readonly SrdSkill[] {
  return SKILLS;
}

export function getSkill(index: string): SrdSkill | undefined {
  const normalized = index.replace(/_/g, '-');
  return SKILLS_BY_INDEX.get(normalized);
}

export function listEquipment(): readonly SrdEquipment[] {
  return EQUIPMENT;
}

export function getEquipment(index: string): SrdEquipment | undefined {
  return EQUIPMENT_BY_INDEX.get(index);
}

export interface PurchasableSrdItem {
  index: string;
  name: string;
  nameEs: string;
  categoryEs: string;
  categoriesEs: string[];
  goldPrice: number;
  costText: string;
  weight: number | null;
  damageDice: string | null;
  damageType: string | null;
  damageTypeEs: string | null;
  armorClassBase: number | null;
  descriptionEs: string;
  rulesetVersion: '5.2.1';
}

const PURCHASABLE_EQUIPMENT: PurchasableSrdItem[] = EQUIPMENT.flatMap(
  (item) => {
    const goldPrice = parseSrdCostToGold(item.costText);
    if (goldPrice === null || item.costText === null) return [];

    const categoryEs = pickPrimaryCategoryEs(item.categories);
    const categoriesEs = translateCategoriesEs(item.categories);
    const damageTypeEs = translateDamageTypeEs(item.damageType);
    const tr = EQUIPMENT_TRANSLATIONS_ES[item.index];
    const descriptionEs =
      tr?.descriptionEs ??
      formatEquipmentSummaryEs({
        categoryEs,
        damageDice: item.damageDice,
        damageTypeEs,
        armorClassBase: item.armorClassBase,
        isShield: item.categories.includes('Shields'),
        goldPrice,
        costText: item.costText,
      });

    return [
      {
        index: item.index,
        name: item.name,
        nameEs: item.nameEs,
        categoryEs,
        categoriesEs,
        goldPrice,
        costText: item.costText,
        weight: item.weight,
        damageDice: item.damageDice,
        damageType: item.damageType,
        damageTypeEs,
        armorClassBase: item.armorClassBase,
        descriptionEs,
        rulesetVersion: item.rulesetVersion,
      },
    ];
  },
).sort(
  (a, b) =>
    a.nameEs.localeCompare(b.nameEs, 'es') || a.index.localeCompare(b.index),
);

/**
 * Lists SRD 5.2.1 equipment items that have a valid purchasable price in
 * integer gold pieces (`po`), with Spanish names/categories and combat metadata.
 */
export function listPurchasableSrdEquipment(
  limit?: number,
): PurchasableSrdItem[] {
  if (limit === undefined) {
    return [...PURCHASABLE_EQUIPMENT];
  }
  const normalizedLimit = Number.isFinite(limit)
    ? Math.max(0, Math.floor(limit))
    : 0;
  return PURCHASABLE_EQUIPMENT.slice(0, normalizedLimit);
}

export function listSpells(): readonly SrdSpell[] {
  return SPELLS;
}

export function getSpell(index: string): SrdSpell | undefined {
  return SPELLS_BY_INDEX.get(index);
}

export function listMonsters(): readonly SrdMonster[] {
  return MONSTERS;
}

export function getMonster(index: string): SrdMonster | undefined {
  return MONSTERS_BY_INDEX.get(index);
}

export function listAguasQuietasCreatures(): readonly AguasQuietasCreatureStatBlock[] {
  return AGUAS_QUIETAS_BESTIARY;
}

export function getAguasQuietasCreature(
  id: string,
): AguasQuietasCreatureStatBlock | undefined {
  return AGUAS_QUIETAS_BESTIARY.find((c) => c.id === id);
}

export interface LookupRulesInput {
  query: string;
  category?: SrdRuleCategory;
  limit?: number;
}

function scoreMatch(
  q: string,
  index: string,
  name: string,
  nameEs: string,
  extra = '',
): number {
  const nIdx = normalizeSearchText(index);
  const nName = normalizeSearchText(name);
  const nEs = normalizeSearchText(nameEs);
  const nExtra = normalizeSearchText(extra);

  if (nIdx === q || nName === q || nEs === q) return 100;
  if (nEs.startsWith(q) || nName.startsWith(q) || nIdx.startsWith(q)) return 80;
  if (nEs.includes(q) || nName.includes(q) || nIdx.includes(q)) return 60;
  if (nExtra.includes(q)) return 25;
  return 0;
}

/**
 * Accent-insensitive Spanish + English lookup across SRD 5.2.1 rules
 * and Aguas Quietas bestiary creatures.
 */
export function lookupRules(input: LookupRulesInput): SrdLookupResult[] {
  const q = normalizeSearchText(input.query);
  if (!q) return [];
  const limit = Math.max(1, Math.min(50, input.limit ?? 10));

  const scored: Array<{ score: number; item: SrdLookupResult }> = [];
  const allow = (cat: SrdRuleCategory) =>
    !input.category || input.category === cat;

  if (allow('condition')) {
    for (const c of CONDITIONS) {
      const score = scoreMatch(q, c.index, c.name, c.nameEs, c.descriptionEs);
      if (score > 0) {
        scored.push({
          score,
          item: {
            category: 'condition',
            index: c.index,
            name: c.name,
            nameEs: c.nameEs,
            summaryEs: c.descriptionEs,
            rulesetVersion: SRD_VERSION,
          },
        });
      }
    }
  }

  if (allow('skill')) {
    for (const s of SKILLS) {
      const score = scoreMatch(q, s.index, s.name, s.nameEs, s.descriptionEs);
      if (score > 0) {
        scored.push({
          score,
          item: {
            category: 'skill',
            index: s.index,
            name: s.name,
            nameEs: s.nameEs,
            summaryEs: `${s.ability.toUpperCase()} — ${s.descriptionEs}`,
            rulesetVersion: SRD_VERSION,
          },
        });
      }
    }
  }

  if (allow('equipment')) {
    for (const e of EQUIPMENT) {
      const score = scoreMatch(q, e.index, e.name, e.nameEs, e.descriptionEs);
      if (score > 0) {
        scored.push({
          score,
          item: {
            category: 'equipment',
            index: e.index,
            name: e.name,
            nameEs: e.nameEs,
            summaryEs: e.descriptionEs,
            rulesetVersion: SRD_VERSION,
          },
        });
      }
    }
  }

  if (allow('spell')) {
    for (const sp of SPELLS) {
      const score = scoreMatch(
        q,
        sp.index,
        sp.name,
        sp.nameEs,
        sp.descriptionEs,
      );
      if (score > 0) {
        scored.push({
          score,
          item: {
            category: 'spell',
            index: sp.index,
            name: sp.name,
            nameEs: sp.nameEs,
            summaryEs: `Nivel ${sp.level} · ${sp.castingTime} · ${sp.descriptionEs}`,
            rulesetVersion: SRD_VERSION,
          },
        });
      }
    }
  }

  if (allow('monster')) {
    for (const creature of AGUAS_QUIETAS_BESTIARY) {
      const score = scoreMatch(
        q,
        creature.id,
        creature.srdBaseIndex,
        creature.nameEs,
        creature.traitsEs.join(' '),
      );
      if (score > 0) {
        scored.push({
          score: score + 5, // Prefer campaign bestiary entries on exact match
          item: {
            category: 'monster',
            index: creature.id,
            name: creature.srdBaseIndex,
            nameEs: creature.nameEs,
            summaryEs: `CR ${creature.cr} · CA ${creature.ac} · PG ${creature.hp} · ${creature.speedTextEs}`,
            rulesetVersion: SRD_VERSION,
          },
        });
      }
    }

    for (const m of MONSTERS) {
      const score = scoreMatch(q, m.index, m.name, m.nameEs, m.type);
      if (score > 0) {
        scored.push({
          score,
          item: {
            category: 'monster',
            index: m.index,
            name: m.name,
            nameEs: m.nameEs,
            summaryEs: `CR ${m.challengeRating} · CA ${m.ac} · PG ${m.hp} (${m.hitDice})`,
            rulesetVersion: SRD_VERSION,
          },
        });
      }
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}

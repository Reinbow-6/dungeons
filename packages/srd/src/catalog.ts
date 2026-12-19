import {
  AbilitySchema,
  AGUAS_QUIETAS_PACK,
  CORE_SPELLS_521,
  SkillSchema,
  type Ability,
  type AdventureCreature,
  type Condition5e,
  type Skill,
} from '@dungeons/rules';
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
  proficiency_bonus?: number;
  proficiencies?: Array<{
    value?: number;
    proficiency?: { index?: string; name?: string };
  }>;
  damage_vulnerabilities?: string[];
  damage_resistances?: string[];
  damage_immunities?: string[];
  condition_immunities?: Array<{ index?: string; name?: string }>;
  actions?: Array<{ name?: string; desc?: string }>;
  special_abilities?: Array<{ name?: string; desc?: string }>;
}

const MONSTERS: SrdMonster[] = (monstersRaw as unknown as RawMonster[]).map(
  (raw) => {
    const tr = MONSTER_TRANSLATIONS_ES[raw.index];
    const speedText = Object.entries(raw.speed ?? {})
      .filter(([, v]) => typeof v === 'string')
      .map(([k, v]) => `${k} ${v}`)
      .join(', ');

    const savingThrows: Partial<Record<Ability, number>> = {};
    const skills: Partial<Record<Skill, number>> = {};
    for (const entry of raw.proficiencies ?? []) {
      const idx = entry.proficiency?.index;
      const val = entry.value;
      if (typeof idx !== 'string' || typeof val !== 'number' || !Number.isFinite(val)) {
        continue;
      }
      if (idx.startsWith('saving-throw-')) {
        const abilityRaw = idx.slice('saving-throw-'.length);
        const parsedAbility = AbilitySchema.safeParse(abilityRaw);
        if (parsedAbility.success) {
          savingThrows[parsedAbility.data] = Math.trunc(val);
        }
      } else if (idx.startsWith('skill-')) {
        const skillRaw = idx.slice('skill-'.length).replace(/-/g, '_');
        const parsedSkill = SkillSchema.safeParse(skillRaw);
        if (parsedSkill.success) {
          skills[parsedSkill.data] = Math.trunc(val);
        }
      }
    }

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
    ...(typeof raw.proficiency_bonus === 'number' && Number.isFinite(raw.proficiency_bonus)
      ? { proficiencyBonus: Math.trunc(raw.proficiency_bonus) }
      : {}),
    ...(Object.keys(savingThrows).length > 0 ? { savingThrows } : {}),
    ...(Object.keys(skills).length > 0 ? { skills } : {}),
    damageVulnerabilities: raw.damage_vulnerabilities ?? [],
    damageResistances: raw.damage_resistances ?? [],
    damageImmunities: raw.damage_immunities ?? [],
    conditionImmunities: (raw.condition_immunities ?? []).map(
      (c) => c.index ?? c.name ?? '',
    ),
    actions: (raw.actions ?? [])
      .filter((a): a is { name: string; desc: string } =>
        Boolean(a.name && a.desc),
      )
      .map((a) => ({ name: a.name, desc: a.desc })),
    specialAbilities: (raw.special_abilities ?? [])
      .filter((a): a is { name: string; desc: string } =>
        Boolean(a.name && a.desc),
      )
      .map((a) => ({ name: a.name, desc: a.desc })),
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

/**
 * Returns the canonical Spanish display name for any spell slug/id across
 * `CORE_SPELLS_521` and the full SRD 5.2.1 catalog.
 */
export function spellDisplayName(id: string): string {
  const trimmed = id.trim();
  if (!trimmed) return id;
  const slug = trimmed.toLowerCase().replace(/[\s_]+/g, '-');
  return (
    CORE_SPELLS_521[slug]?.nameEs ??
    SPELLS_BY_INDEX.get(slug)?.nameEs ??
    SPELL_TRANSLATIONS_ES[slug]?.nameEs ??
    trimmed
  );
}

export interface SpellMatchSuggestion {
  index: string;
  name: string;
  nameEs: string;
}

export type SpellQueryResolution =
  | {
      ok: true;
      spell: SrdSpell;
      matchedBy: 'exact' | 'alias' | 'prefix' | 'fuzzy';
      knownByCaster: boolean;
    }
  | {
      ok: false;
      reason: 'empty' | 'ambiguous' | 'unknown';
      suggestions: SpellMatchSuggestion[];
    };

const SPELL_STOP_WORDS = new Set([
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'de',
  'del',
  'al',
  'the',
  'of',
  'a',
  'an',
]);

function normalizeSpellKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stripSpellArticles(normalized: string): string {
  const kept = normalized
    .split(/\s+/)
    .filter((t) => t.length > 0 && !SPELL_STOP_WORDS.has(t));
  return kept.length > 0 ? kept.join(' ') : normalized;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1]! + 1,
        prev[j]! + 1,
        prev[j - 1]! + cost,
      );
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j]!;
    }
  }
  return prev[b.length]!;
}

const HAND_CURATED_SPELL_ALIASES: Record<string, string> = {
  escudo: 'shield',
  'escudo magico': 'shield',
  'misil magico': 'magic-missile',
  'misiles magicos': 'magic-missile',
  'proyectiles magicos': 'magic-missile',
  'fuego de hadas': 'faerie-fire',
  'fuego hadas': 'faerie-fire',
  'rayo de fuego': 'fire-bolt',
  curar: 'cure-wounds',
  'palabra curativa': 'healing-word',
  'palabra sanadora': 'healing-word',
  'guia divina': 'guidance',
  bendecir: 'bless',
  maldecir: 'bane',
  sueno: 'sleep',
  inmovilizar: 'hold-person',
  'paso de niebla': 'misty-step',
  'mano magica': 'mage-hand',
  'saeta guiadora': 'guiding-bolt',
  'rayo congelante': 'ray-of-frost',
  'toque gelido': 'chill-touch',
};

interface IndexedSpellSearchEntry {
  spell: SrdSpell;
  normIndex: string;
  normName: string;
  normNameEs: string;
  noArtName: string;
  noArtNameEs: string;
}

const SPELL_SEARCH_INDEX: IndexedSpellSearchEntry[] = SPELLS.map((spell) => {
  const normIndex = normalizeSpellKey(spell.index);
  const normName = normalizeSpellKey(spell.name);
  const normNameEs = normalizeSpellKey(spell.nameEs);
  return {
    spell,
    normIndex,
    normName,
    normNameEs,
    noArtName: stripSpellArticles(normName),
    noArtNameEs: stripSpellArticles(normNameEs),
  };
});

export const SPELL_ALIASES_ES_EN: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const entry of SPELL_SEARCH_INDEX) {
    map[entry.normIndex] = entry.spell.index;
    map[entry.normName] = entry.spell.index;
    map[entry.normNameEs] = entry.spell.index;
    if (entry.noArtName && !(entry.noArtName in map)) {
      map[entry.noArtName] = entry.spell.index;
    }
    if (entry.noArtNameEs && !(entry.noArtNameEs in map)) {
      map[entry.noArtNameEs] = entry.spell.index;
    }
  }
  for (const [alias, target] of Object.entries(HAND_CURATED_SPELL_ALIASES)) {
    if (SPELLS_BY_INDEX.has(target)) {
      map[normalizeSpellKey(alias)] = target;
    }
  }
  return map;
})();

function toSuggestion(spell: SrdSpell): SpellMatchSuggestion {
  return { index: spell.index, name: spell.name, nameEs: spell.nameEs };
}

type SpellPoolMatch =
  | {
      ok: true;
      spell: SrdSpell;
      matchedBy: 'exact' | 'alias' | 'prefix' | 'fuzzy';
    }
  | { ok: false; ambiguous: SpellMatchSuggestion[] };

/**
 * Tiers 1-2 (NO fuzzy): slug/nombre normalizado exacto o alias (incluye el
 * nombre sin artículos). Devuelve el primer hit: nunca es ambiguo.
 */
function matchSpellExactOrAlias(
  pool: readonly IndexedSpellSearchEntry[],
  rawSlug: string,
  queryNorm: string,
  queryNoArt: string,
): SpellPoolMatch {
  // 1. Exact slug / normalized English or Spanish name
  for (const entry of pool) {
    if (entry.spell.index === rawSlug) {
      return { ok: true, spell: entry.spell, matchedBy: 'exact' };
    }
  }
  for (const entry of pool) {
    if (entry.normIndex === queryNorm || entry.normName === queryNorm || entry.normNameEs === queryNorm) {
      return { ok: true, spell: entry.spell, matchedBy: 'exact' };
    }
  }

  // 2. Article-stripped or explicit alias match
  const poolIndexSet = new Set(pool.map((e) => e.spell.index));
  const aliasTarget =
    SPELL_ALIASES_ES_EN[queryNorm] ?? SPELL_ALIASES_ES_EN[queryNoArt];
  if (aliasTarget && poolIndexSet.has(aliasTarget)) {
    const sp = SPELLS_BY_INDEX.get(aliasTarget);
    if (sp) return { ok: true, spell: sp, matchedBy: 'alias' };
  }
  for (const entry of pool) {
    if (entry.noArtNameEs === queryNoArt || entry.noArtName === queryNoArt) {
      return { ok: true, spell: entry.spell, matchedBy: 'alias' };
    }
  }

  return { ok: false, ambiguous: [] };
}

/** Tier 3 (NO fuzzy): prefijo único de al menos 3 caracteres. */
function matchSpellPrefix(
  pool: readonly IndexedSpellSearchEntry[],
  queryNorm: string,
  queryNoArt: string,
): SpellPoolMatch {
  if (queryNorm.length >= 3) {
    const prefixMatches = pool.filter(
      (entry) =>
        entry.normNameEs.startsWith(queryNorm) ||
        entry.normName.startsWith(queryNorm) ||
        entry.normIndex.startsWith(queryNorm) ||
        (queryNoArt.length >= 3 && entry.noArtNameEs.startsWith(queryNoArt)),
    );
    if (prefixMatches.length === 1) {
      return { ok: true, spell: prefixMatches[0]!.spell, matchedBy: 'prefix' };
    }
    if (prefixMatches.length > 1) {
      return {
        ok: false,
        ambiguous: prefixMatches.slice(0, 5).map((m) => toSuggestion(m.spell)),
      };
    }
  }

  return { ok: false, ambiguous: [] };
}

/** Tier 4 (fuzzy): Levenshtein acotado sobre índice y nombres. */
function matchSpellFuzzy(
  pool: readonly IndexedSpellSearchEntry[],
  queryNorm: string,
  queryNoArt: string,
): SpellPoolMatch {
  // Fuzzy match (Levenshtein distance <= 2 for len >= 4, <= 1 for len === 3)
  const maxDist = queryNorm.length >= 4 ? 2 : queryNorm.length === 3 ? 1 : 0;
  if (maxDist > 0) {
    let bestDist = Infinity;
    let bestEntries: IndexedSpellSearchEntry[] = [];
    for (const entry of pool) {
      const candidates = [entry.normIndex, entry.normName, entry.normNameEs, entry.noArtNameEs];
      let dMin = Infinity;
      for (const cand of candidates) {
        if (Math.abs(cand.length - queryNorm.length) > maxDist + 3) continue;
        const d1 = levenshteinDistance(queryNorm, cand);
        const d2 = queryNoArt !== queryNorm ? levenshteinDistance(queryNoArt, cand) : d1;
        const d = Math.min(d1, d2);
        if (d < dMin) dMin = d;
      }
      if (dMin <= maxDist) {
        if (dMin < bestDist) {
          bestDist = dMin;
          bestEntries = [entry];
        } else if (dMin === bestDist) {
          bestEntries.push(entry);
        }
      }
    }
    if (bestEntries.length === 1) {
      return { ok: true, spell: bestEntries[0]!.spell, matchedBy: 'fuzzy' };
    }
    if (bestEntries.length > 1) {
      return {
        ok: false,
        ambiguous: bestEntries.slice(0, 5).map((m) => toSuggestion(m.spell)),
      };
    }
  }

  return { ok: false, ambiguous: [] };
}

/**
 * Resolves a Spanish/English spell query (exact, unaccented, article-stripped,
 * alias, unique prefix, or Levenshtein <= 2 fuzzy) against the SRD catalog,
 * prioritizing `knownSpells` when provided.
 */
export function resolveSpellQuery(
  rawQuery: string,
  knownSpells?: readonly string[],
): SpellQueryResolution {
  const trimmed = rawQuery.trim();
  const queryNorm = normalizeSpellKey(trimmed);
  if (!queryNorm) {
    return { ok: false, reason: 'empty', suggestions: [] };
  }
  const rawSlug = trimmed.toLowerCase().replace(/[\s_]+/g, '-');
  const queryNoArt = stripSpellArticles(queryNorm);

  const knownSet = new Set(
    (knownSpells ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean),
  );
  const knownPool =
    knownSet.size > 0
      ? SPELL_SEARCH_INDEX.filter((e) => knownSet.has(e.spell.index))
      : [];

  interface SpellPool {
    entries: readonly IndexedSpellSearchEntry[];
    known: boolean;
  }

  const pools: SpellPool[] = [];
  if (knownPool.length > 0) pools.push({ entries: knownPool, known: true });
  pools.push({ entries: SPELL_SEARCH_INDEX, known: false });

  const resolveFromPool = (
    pool: SpellPool,
    match: Extract<SpellPoolMatch, { ok: true }>,
  ): SpellQueryResolution => ({
    ok: true,
    spell: match.spell,
    matchedBy: match.matchedBy,
    knownByCaster:
      pool.known || knownSet.size === 0 || knownSet.has(match.spell.index),
  });

  // Prioridad: un match NO-fuzzy (exacto/alias/prefijo) siempre le gana a un
  // fuzzy, entre pools. Orden: exacto/alias conocido -> exacto/alias global ->
  // prefijo conocido -> prefijo global -> fuzzy conocido -> fuzzy global.
  for (const pool of pools) {
    const match = matchSpellExactOrAlias(pool.entries, rawSlug, queryNorm, queryNoArt);
    if (match.ok) return resolveFromPool(pool, match);
  }

  let ambiguous: SpellMatchSuggestion[] = [];
  for (const pool of pools) {
    const match = matchSpellPrefix(pool.entries, queryNorm, queryNoArt);
    if (match.ok) return resolveFromPool(pool, match);
    if (ambiguous.length === 0 && match.ambiguous.length > 0) {
      ambiguous = match.ambiguous;
    }
  }

  if (ambiguous.length > 0) {
    return {
      ok: false,
      reason: 'ambiguous',
      suggestions: ambiguous.slice(0, 3),
    };
  }

  for (const pool of pools) {
    const match = matchSpellFuzzy(pool.entries, queryNorm, queryNoArt);
    if (match.ok) return resolveFromPool(pool, match);
  }

  // Fallback suggestions ranked by edit distance / substring overlap
  const scored = SPELL_SEARCH_INDEX.map((entry) => {
    const d = Math.min(
      levenshteinDistance(queryNorm, entry.normNameEs),
      levenshteinDistance(queryNorm, entry.normName),
      levenshteinDistance(queryNorm, entry.normIndex),
    );
    const containsBonus =
      entry.normNameEs.includes(queryNorm) || entry.normName.includes(queryNorm)
        ? -5
        : 0;
    const knownBonus = knownSet.has(entry.spell.index) ? -1 : 0;
    return { entry, score: d + containsBonus + knownBonus };
  })
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((x) => toSuggestion(x.entry.spell));

  return {
    ok: false,
    reason: 'unknown',
    suggestions: scored,
  };
}

export function listMonsters(): readonly SrdMonster[] {
  return MONSTERS;
}

export function getMonster(index: string): SrdMonster | undefined {
  return MONSTERS_BY_INDEX.get(index);
}

export function listAguasQuietasCreatures(): readonly AdventureCreature[] {
  return AGUAS_QUIETAS_PACK.bestiary;
}

export function getAguasQuietasCreature(
  id: string,
): AdventureCreature | undefined {
  return AGUAS_QUIETAS_PACK.bestiary.find((c) => c.id === id);
}

export type LookupRulesMode = 'summary' | 'full';

export interface LookupRulesInput {
  query: string;
  category?: SrdRuleCategory;
  limit?: number;
  /** Lookup determinista por índice exacto (`poisoned`, `goblin`, `fireball`). */
  index?: string;
  /** `summary` (default, resumen corto) o `full` (descripción completa, ataques y rasgos). */
  mode?: LookupRulesMode;
}

export interface LookupRulesOutcome {
  results: SrdLookupResult[];
  /** Sugerencia cuando no hubo resultados (typo o término desconocido). */
  hintEs?: string;
}

export interface LookupRulesOptions {
  /**
   * Bestiario de la campaña activa. Default: el del `AdventurePack` built-in de
   * Aguas Quietas. El pack es la única fuente: `packages/srd` ya no hardcodea
   * criaturas (PACK-03).
   */
  campaignCreatures?: readonly AdventureCreature[];
}

const SUMMARY_MAX_CHARS = 260;
const FULL_MAX_CHARS = 1600;

/** Palabras que no aportan a la búsqueda y romperían el AND de tokens. */
const LOOKUP_STOPWORDS_ES = new Set([
  'contra',
  'para',
  'como',
  'pero',
  'sobre',
  'entre',
  'desde',
  'hasta',
  'cuando',
  'donde',
  'este',
  'esta',
  'estos',
  'estas',
  'esos',
  'esas',
  'del',
  'las',
  'los',
  'una',
  'uno',
  'por',
  'que',
  'con',
  'sin',
  'sus',
  'mas',
  'muy',
  'ser',
  'hace',
]);

/** Frases en español que no coinciden con ningún `nameEs` del catálogo. */
const LOOKUP_PHRASE_ALIASES_ES: Record<string, string> = {
  'salvar contra miedo': 'frightened',
  'salvacion contra miedo': 'frightened',
  'tirada de salvacion contra miedo': 'frightened',
  'miedo': 'frightened',
  'veneno': 'poisoned',
  'venenos': 'poisoned',
  'toxina': 'poisoned',
  'fatiga': 'exhaustion',
  'cansancio': 'exhaustion',
};

/** Sinónimos ES por índice de catálogo (se suman al texto buscable). */
const LOOKUP_SYNONYMS_ES: Record<string, readonly string[]> = {
  poisoned: ['veneno', 'venenos', 'toxina', 'envenenar'],
  frightened: ['miedo', 'temor', 'pavor', 'asustado'],
  exhaustion: ['fatiga', 'cansancio', 'agotado'],
  grappled: ['agarre', 'presa', 'sujetar'],
  restrained: ['atado', 'inmovilizado', 'atar'],
  stunned: ['aturdido', 'aturdimiento', 'aturdir'],
  prone: ['derribado', 'tumbado', 'caido'],
  invisible: ['invisibilidad', 'oculto'],
  charmed: ['encanto', 'hechizo'],
  blinded: ['ciego', 'ceguera'],
  deafened: ['sordo', 'sordera'],
  paralyzed: ['paralisis', 'paralizado'],
  petrified: ['petrificado', 'piedra'],
  incapacitated: ['incapacitado', 'inutilizado'],
  concentration: ['concentracion', 'concentrarse'],
  advantage: ['ventaja'],
  disadvantage: ['desventaja', 'desventajas'],
  healing: ['curacion', 'curar', 'sanar'],
  'saving-throw': ['salvacion', 'salvar'],
};

function tokenizeSearchQuery(q: string): string[] {
  const tokens = q
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !LOOKUP_STOPWORDS_ES.has(t));
  return Array.from(new Set(tokens));
}

function truncateEs(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function buildLookupHint(
  rawQuery: string,
  campaignCreatures: readonly AdventureCreature[],
): string {
  const q = normalizeSearchText(rawQuery);
  let best: { index: string; nameEs: string; dist: number } | null = null;
  const consider = (index: string, nameEs: string) => {
    const dist = Math.min(
      levenshteinDistance(q, normalizeSearchText(index)),
      levenshteinDistance(q, normalizeSearchText(nameEs)),
    );
    if (!best || dist < best.dist) best = { index, nameEs, dist };
  };

  for (const c of CONDITIONS) consider(c.index, c.nameEs);
  for (const s of SKILLS) consider(s.index, s.nameEs);
  for (const e of EQUIPMENT) consider(e.index, e.nameEs);
  for (const sp of SPELLS) consider(sp.index, sp.nameEs);
  for (const m of MONSTERS) consider(m.index, m.nameEs);
  for (const c of campaignCreatures) consider(c.id, c.nameEs);

  const candidate = best as { index: string; nameEs: string; dist: number } | null;
  if (candidate && candidate.dist <= 3) {
    return `No encontré «${rawQuery}». ¿Quisiste decir «${candidate.nameEs}» (${candidate.index})? También podés probar con el nombre en inglés o con una sola palabra clave.`;
  }
  return `No encontré «${rawQuery}» en las reglas SRD 5.2.1. Probá con una sola palabra clave (condición, conjuro, equipo o criatura) o el nombre en inglés.`;
}

function scoreMatch(
  q: string,
  tokens: readonly string[],
  index: string,
  name: string,
  nameEs: string,
  extra = '',
  synonyms: readonly string[] = [],
): number {
  const nIdx = normalizeSearchText(index);
  const nName = normalizeSearchText(name);
  const nEs = normalizeSearchText(nameEs);
  const nExtra = normalizeSearchText(extra);
  const nSyn = normalizeSearchText(synonyms.join(' '));

  if (nIdx === q || nName === q || nEs === q) return 100;
  if (nSyn.split(' ').includes(q)) return 100;
  if (nEs.startsWith(q) || nName.startsWith(q) || nIdx.startsWith(q)) return 80;
  if (nEs.includes(q) || nName.includes(q) || nIdx.includes(q)) return 60;

  if (tokens.length > 0) {
    const named = `${nIdx} ${nName} ${nEs} ${nSyn}`;
    const haystack = `${named} ${nExtra}`;
    if (tokens.every((t) => haystack.includes(t))) {
      const inName = tokens.filter((t) => named.includes(t)).length;
      return 40 + Math.min(12, inName * 4);
    }
  }

  if (nExtra.includes(q)) return 25;
  return 0;
}

function lookupItem(
  category: SrdRuleCategory,
  index: string,
  name: string,
  nameEs: string,
  summarySource: string,
  detailsSource: string | undefined,
  mode: LookupRulesMode,
): SrdLookupResult {
  return {
    category,
    index,
    name,
    nameEs,
    summaryEs: truncateEs(summarySource, SUMMARY_MAX_CHARS),
    ...(mode === 'full' && detailsSource
      ? { detailsEs: truncateEs(detailsSource, FULL_MAX_CHARS) }
      : {}),
    rulesetVersion: SRD_VERSION,
  };
}

function describeSrdMonster(m: SrdMonster): { summary: string; details: string } {
  const summary = `CR ${m.challengeRating} · CA ${m.ac} · PG ${m.hp} (${m.hitDice}) · ${m.speedText}`;
  const actions = (m.actions ?? [])
    .map((a) => `${a.name}: ${a.desc}`)
    .join(' ');
  const traits = (m.specialAbilities ?? [])
    .map((a) => `${a.name}: ${a.desc}`)
    .join(' ');
  const details = [
    summary,
    traits ? `Rasgos: ${traits}` : '',
    actions ? `Ataques: ${actions}` : '',
    `FUE ${m.abilities.str} · DES ${m.abilities.dex} · CON ${m.abilities.con} · INT ${m.abilities.int} · SAB ${m.abilities.wis} · CAR ${m.abilities.cha}`,
  ]
    .filter(Boolean)
    .join(' ');
  return { summary, details };
}

function describeCampaignCreature(
  c: AdventureCreature,
): { summary: string; details: string } {
  const attacks = c.attacks
    .map((a) => `${a.nameEs} (${a.kind === 'ranged' ? 'a distancia' : 'cuerpo a cuerpo'} +${a.attackBonus}, ${a.damageDice} ${a.damageType})`)
    .join('; ');
  const summary = `CR ${c.cr} · CA ${c.ac} · PG ${c.hp} · ${c.speedTextEs}. Ataques: ${attacks}.`;
  const details = [
    summary,
    c.traitsEs.length > 0 ? `Rasgos: ${c.traitsEs.join(' ')}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return { summary, details };
}

/** Colecciones consultadas por índice cuando la categoría no viene forzada. */
const LOOKUP_CATEGORY_ORDER = [
  'condition',
  'skill',
  'equipment',
  'spell',
  'monster',
] as const satisfies readonly SrdRuleCategory[];

/**
 * Busca un índice dentro de UNA colección. Separar por categoría evita que un
 * índice compartido (p. ej. `shield` como escudo y como conjuro) quede tapado
 * por la categoría que se consulta primero.
 */
function findLookupByCategory(
  category: SrdRuleCategory,
  key: string,
  mode: LookupRulesMode,
  campaignCreatures: readonly AdventureCreature[],
): SrdLookupResult | null {
  switch (category) {
    case 'condition': {
      const condition = CONDITIONS.find((c) => c.index === key);
      if (!condition) return null;
      return lookupItem(
        'condition',
        condition.index,
        condition.name,
        condition.nameEs,
        condition.descriptionEs,
        condition.descriptionEs,
        mode,
      );
    }
    case 'skill': {
      const skill = SKILLS.find((s) => s.index === key);
      if (!skill) return null;
      const base = `${skill.ability.toUpperCase()} — ${skill.descriptionEs}`;
      return lookupItem('skill', skill.index, skill.name, skill.nameEs, base, base, mode);
    }
    case 'equipment': {
      const equipment = EQUIPMENT.find((e) => e.index === key);
      if (!equipment) return null;
      return lookupItem(
        'equipment',
        equipment.index,
        equipment.name,
        equipment.nameEs,
        equipment.descriptionEs,
        equipment.descriptionEs,
        mode,
      );
    }
    case 'spell': {
      const spell = SPELLS.find((s) => s.index === key);
      if (!spell) return null;
      const base = `Nivel ${spell.level} · ${spell.castingTime} · ${spell.descriptionEs}`;
      return lookupItem('spell', spell.index, spell.name, spell.nameEs, base, base, mode);
    }
    case 'monster': {
      const campaignCreature = campaignCreatures.find((c) => c.id === key);
      if (campaignCreature) {
        const described = describeCampaignCreature(campaignCreature);
        return lookupItem(
          'monster',
          campaignCreature.id,
          campaignCreature.srdBaseIndex ?? campaignCreature.id,
          campaignCreature.nameEs,
          described.summary,
          described.details,
          mode,
        );
      }
      const monster = MONSTERS.find((m) => m.index === key);
      if (monster) {
        const described = describeSrdMonster(monster);
        return lookupItem(
          'monster',
          monster.index,
          monster.name,
          monster.nameEs,
          described.summary,
          described.details,
          mode,
        );
      }
      return null;
    }
    default:
      return null;
  }
}

function findLookupByIndex(
  index: string,
  mode: LookupRulesMode,
  campaignCreatures: readonly AdventureCreature[],
  preferredCategory?: SrdRuleCategory,
): SrdLookupResult | null {
  const key = index.trim().toLowerCase();
  if (preferredCategory) {
    const preferred = findLookupByCategory(
      preferredCategory,
      key,
      mode,
      campaignCreatures,
    );
    if (preferred) return preferred;
  }
  for (const category of LOOKUP_CATEGORY_ORDER) {
    const found = findLookupByCategory(category, key, mode, campaignCreatures);
    if (found) return found;
  }
  return null;
}

/**
 * Búsqueda con metadatos: resultados, `hintEs` cuando no hay matches y modo
 * `summary | full`. Usada por el tool `lookup_rules` (LOOK-01).
 */
export function lookupRulesDetailed(
  input: LookupRulesInput,
  options: LookupRulesOptions = {},
): LookupRulesOutcome {
  const mode: LookupRulesMode = input.mode === 'full' ? 'full' : 'summary';
  const limit = Math.max(1, Math.min(50, input.limit ?? 10));
  const campaignCreatures =
    options.campaignCreatures ?? AGUAS_QUIETAS_PACK.bestiary;

  if (input.index && input.index.trim().length > 0) {
    // Con categoría explícita se busca primero en esa colección: un índice
    // compartido (`shield` = escudo y conjuro) debe resolverse como se pidió.
    const found = findLookupByIndex(
      input.index,
      mode,
      campaignCreatures,
      input.category,
    );
    if (!found) {
      return {
        results: [],
        hintEs: buildLookupHint(input.index, campaignCreatures),
      };
    }
    if (input.category && input.category !== found.category) {
      return {
        results: [],
        hintEs: `«${input.index}» existe como ${found.category}, no como ${input.category}.`,
      };
    }
    return { results: [found] };
  }

  const q = normalizeSearchText(input.query ?? '');
  if (!q) {
    return {
      results: [],
      hintEs: 'Escribí al menos una palabra clave (condición, conjuro, equipo o criatura).',
    };
  }
  const tokens = tokenizeSearchQuery(q);
  const aliasTarget = LOOKUP_PHRASE_ALIASES_ES[q];

  const scored: Array<{ score: number; item: SrdLookupResult }> = [];
  const allow = (cat: SrdRuleCategory) =>
    !input.category || input.category === cat;
  const aliasBoost = (index: string) => (aliasTarget === index ? 100 : 0);

  if (allow('condition')) {
    for (const c of CONDITIONS) {
      const score = Math.max(
        aliasBoost(c.index),
        scoreMatch(q, tokens, c.index, c.name, c.nameEs, c.descriptionEs, LOOKUP_SYNONYMS_ES[c.index]),
      );
      if (score > 0) {
        scored.push({
          score,
          item: lookupItem(
            'condition',
            c.index,
            c.name,
            c.nameEs,
            c.descriptionEs,
            c.descriptionEs,
            mode,
          ),
        });
      }
    }
  }

  if (allow('skill')) {
    for (const s of SKILLS) {
      const base = `${s.ability.toUpperCase()} — ${s.descriptionEs}`;
      const score = Math.max(
        aliasBoost(s.index),
        scoreMatch(q, tokens, s.index, s.name, s.nameEs, base, LOOKUP_SYNONYMS_ES[s.index]),
      );
      if (score > 0) {
        scored.push({
          score,
          item: lookupItem('skill', s.index, s.name, s.nameEs, base, base, mode),
        });
      }
    }
  }

  if (allow('equipment')) {
    for (const e of EQUIPMENT) {
      const score = Math.max(
        aliasBoost(e.index),
        scoreMatch(q, tokens, e.index, e.name, e.nameEs, e.descriptionEs, LOOKUP_SYNONYMS_ES[e.index]),
      );
      if (score > 0) {
        scored.push({
          score,
          item: lookupItem(
            'equipment',
            e.index,
            e.name,
            e.nameEs,
            e.descriptionEs,
            e.descriptionEs,
            mode,
          ),
        });
      }
    }
  }

  if (allow('spell')) {
    for (const sp of SPELLS) {
      const base = `Nivel ${sp.level} · ${sp.castingTime} · ${sp.descriptionEs}`;
      const score = Math.max(
        aliasBoost(sp.index),
        scoreMatch(q, tokens, sp.index, sp.name, sp.nameEs, base, LOOKUP_SYNONYMS_ES[sp.index]),
      );
      if (score > 0) {
        scored.push({
          score,
          item: lookupItem('spell', sp.index, sp.name, sp.nameEs, base, base, mode),
        });
      }
    }
  }

  if (allow('monster')) {
    for (const creature of campaignCreatures) {
      const described = describeCampaignCreature(creature);
      const score = Math.max(
        aliasBoost(creature.id),
        scoreMatch(
          q,
          tokens,
          creature.id,
          creature.srdBaseIndex ?? creature.id,
          creature.nameEs,
          `${described.summary} ${creature.traitsEs.join(' ')}`,
          LOOKUP_SYNONYMS_ES[creature.id],
        ),
      );
      if (score > 0) {
        scored.push({
          score: score + 5,
          item: lookupItem(
            'monster',
            creature.id,
            creature.srdBaseIndex ?? creature.id,
            creature.nameEs,
            described.summary,
            described.details,
            mode,
          ),
        });
      }
    }

    for (const m of MONSTERS) {
      const described = describeSrdMonster(m);
      const score = Math.max(
        aliasBoost(m.index),
        scoreMatch(
          q,
          tokens,
          m.index,
          m.name,
          m.nameEs,
          `${m.type} ${described.details}`,
          LOOKUP_SYNONYMS_ES[m.index],
        ),
      );
      if (score > 0) {
        scored.push({
          score,
          item: lookupItem(
            'monster',
            m.index,
            m.name,
            m.nameEs,
            described.summary,
            described.details,
            mode,
          ),
        });
      }
    }
  }

  if (scored.length === 0) {
    return { results: [], hintEs: buildLookupHint(input.query, campaignCreatures) };
  }

  return {
    results: scored
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((entry) => entry.item),
  };
}

/**
 * Accent-insensitive Spanish + English lookup across SRD 5.2.1 rules
 * and Aguas Quietas bestiary creatures.
 */
export function lookupRules(
  input: LookupRulesInput,
  options: LookupRulesOptions = {},
): SrdLookupResult[] {
  return lookupRulesDetailed(input, options).results;
}

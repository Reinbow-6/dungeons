import {
  BACKGROUND_SPECS,
  CLASS_PROGRESSION_SPECS,
  CLASS_STARTING_KITS,
  CORE_SPELLS_521,
  SPECIES_SPECS,
  STANDARD_ARRAY,
  StandardWeaponIdSchema,
  type AbilitiesBlock,
  type Ability,
  type CharacterClassId,
  type CharacterSpeciesId,
  type ClassComplexity,
  type HighElfCantripId,
  type Skill,
  type StandardWeaponId,
} from "@dungeons/rules";
import { listSpells, spellDisplayName } from "@dungeons/srd";

export type WizardStep = 1 | 2 | 3;
export type BonusPattern = "two-one" | "one-one-one";
export type EquipmentChoice = "kit" | "light-gold";
export type ComplexityFilter = "all" | ClassComplexity;

export const COMPLEXITY_SORT_ORDER: Record<ClassComplexity, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

export const ABILITY_ORDER: readonly Ability[] = [
  "str",
  "dex",
  "con",
  "int",
  "wis",
  "cha",
];

export const ABILITY_META: Record<Ability, { shortEs: string; nameEs: string }> =
  {
    str: { shortEs: "FUE", nameEs: "Fuerza" },
    dex: { shortEs: "DES", nameEs: "Destreza" },
    con: { shortEs: "CON", nameEs: "Constitución" },
    int: { shortEs: "INT", nameEs: "Inteligencia" },
    wis: { shortEs: "SAB", nameEs: "Sabiduría" },
    cha: { shortEs: "CAR", nameEs: "Carisma" },
  };

export const SKILL_NAMES_ES: Record<Skill, string> = {
  acrobatics: "Acrobacias",
  animal_handling: "Trato con Animales",
  arcana: "Arcano",
  athletics: "Atletismo",
  deception: "Engaño",
  history: "Historia",
  insight: "Perspicacia",
  intimidation: "Intimidación",
  investigation: "Investigación",
  medicine: "Medicina",
  nature: "Naturaleza",
  perception: "Percepción",
  performance: "Interpretación",
  persuasion: "Persuasión",
  religion: "Religión",
  sleight_of_hand: "Juego de Manos",
  stealth: "Sigilo",
  survival: "Supervivencia",
};

export const HIGH_ELF_CANTRIP_OPTIONS: ReadonlyArray<{
  id: HighElfCantripId;
  label: string;
}> = [
  { id: "fire-bolt", label: "Descarga de fuego" },
  { id: "ray-of-frost", label: "Rayo de escarcha" },
  { id: "prestidigitation", label: "Prestidigitación" },
  { id: "chill-touch", label: "Toque helado" },
];

export const WEAPON_MASTERY_MAX_BY_CLASS: Partial<
  Record<CharacterClassId, number>
> = {
  fighter: 3,
  barbarian: 2,
  paladin: 2,
  rogue: 2,
  ranger: 2,
};

export function getMaxWeaponMasteriesForClass(
  classId: CharacterClassId,
): number {
  return WEAPON_MASTERY_MAX_BY_CLASS[classId] ?? 0;
}

export function getDefaultWeaponMasteries(
  classId: CharacterClassId,
): StandardWeaponId[] {
  const max = getMaxWeaponMasteriesForClass(classId);
  if (max === 0) return [];
  const kitWeapon = CLASS_STARTING_KITS[classId].weaponId;
  const fallbacks: readonly StandardWeaponId[] =
    classId === "fighter"
      ? ["handaxe", "shortbow", "longsword"]
      : classId === "barbarian"
        ? ["handaxe", "greataxe"]
        : classId === "rogue"
          ? ["shortsword", "dagger"]
          : classId === "ranger"
            ? ["shortbow", "shortsword"]
            : ["shortsword", "mace"];
  return Array.from(new Set<StandardWeaponId>([kitWeapon, ...fallbacks])).slice(
    0,
    max,
  );
}

export const WEAPON_OPTIONS: readonly StandardWeaponId[] =
  StandardWeaponIdSchema.options.filter(
    (id) => id !== "torch" && id !== "unarmed",
  );

export interface RolledPool {
  dice: [number, number, number, number];
  droppedIndex: number;
  total: number;
}

export interface SpellOption {
  id: string;
  nameEs: string;
  level: number;
  isCoreEngine: boolean;
}

export function formatMod(mod: number): string {
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

export function buildRecommendedStandardArray(
  classId: CharacterClassId,
): AbilitiesBlock {
  const spec = CLASS_PROGRESSION_SPECS[classId];
  const priority: Ability[] = [];
  for (const ab of spec.primaryAbilities) {
    if (!priority.includes(ab)) priority.push(ab);
  }
  if (!priority.includes("con")) priority.push("con");
  for (const ab of ABILITY_ORDER) {
    if (!priority.includes(ab)) priority.push(ab);
  }
  const result: AbilitiesBlock = {
    str: 10,
    dex: 10,
    con: 10,
    int: 10,
    wis: 10,
    cha: 10,
  };
  priority.forEach((ab, idx) => {
    result[ab] = STANDARD_ARRAY[idx] ?? 8;
  });
  return result;
}

export function pickInitialSkills(
  classId: CharacterClassId,
  backgroundId: string,
  speciesId: CharacterSpeciesId,
): Skill[] {
  const classSpec = CLASS_PROGRESSION_SPECS[classId];
  const bgSkills = new Set<Skill>(BACKGROUND_SPECS[backgroundId]?.skills ?? []);
  const spSkills = new Set<Skill>(SPECIES_SPECS[speciesId].bonusSkills);

  const nonOverlapping = classSpec.allowedSkills.filter(
    (skill) => !bgSkills.has(skill) && !spSkills.has(skill),
  );
  const picked: Skill[] = [];
  for (const skill of [...nonOverlapping, ...classSpec.allowedSkills]) {
    if (!picked.includes(skill)) {
      picked.push(skill);
    }
    if (picked.length >= classSpec.skillChoicesCount) break;
  }
  return picked;
}

export function buildRecommendedBonuses(
  backgroundId: string,
  pattern: BonusPattern,
): Partial<Record<Ability, number>> {
  const rec = BACKGROUND_SPECS[backgroundId]?.recommendedAbilities ?? [
    "str",
    "dex",
    "con",
  ];
  if (pattern === "one-one-one") {
    return { [rec[0]]: 1, [rec[1]]: 1, [rec[2]]: 1 };
  }
  return { [rec[0]]: 2, [rec[1]]: 1 };
}

export function inferBonusPattern(
  bonuses: Partial<Record<Ability, number>> | undefined,
): BonusPattern {
  if (!bonuses) return "two-one";
  const values = Object.values(bonuses).filter(
    (v): v is number => typeof v === "number" && v > 0,
  );
  if (values.length === 3 && values.every((v) => v === 1)) {
    return "one-one-one";
  }
  return "two-one";
}

export function roll4d6DropLowestSet(): RolledPool[] {
  const pools: RolledPool[] = [];
  for (let i = 0; i < 6; i += 1) {
    const dice: [number, number, number, number] = [
      Math.floor(Math.random() * 6) + 1,
      Math.floor(Math.random() * 6) + 1,
      Math.floor(Math.random() * 6) + 1,
      Math.floor(Math.random() * 6) + 1,
    ];
    let minIdx = 0;
    for (let d = 1; d < 4; d += 1) {
      if ((dice[d] ?? 6) < (dice[minIdx] ?? 6)) {
        minIdx = d;
      }
    }
    const total =
      dice[0] + dice[1] + dice[2] + dice[3] - (dice[minIdx] ?? 0);
    pools.push({ dice, droppedIndex: minIdx, total });
  }
  return pools.sort((a, b) => b.total - a.total);
}

export function assignValuesByClassPriority(
  valuesDesc: readonly number[],
  classId: CharacterClassId,
): AbilitiesBlock {
  const spec = CLASS_PROGRESSION_SPECS[classId];
  const priority: Ability[] = [];
  for (const ab of spec.primaryAbilities) {
    if (!priority.includes(ab)) priority.push(ab);
  }
  if (!priority.includes("con")) priority.push("con");
  for (const ab of ABILITY_ORDER) {
    if (!priority.includes(ab)) priority.push(ab);
  }
  const sorted = [...valuesDesc].sort((a, b) => b - a);
  const block: AbilitiesBlock = {
    str: 10,
    dex: 10,
    con: 10,
    int: 10,
    wis: 10,
    cha: 10,
  };
  priority.forEach((ab, idx) => {
    block[ab] = sorted[idx] ?? 10;
  });
  return block;
}

export function getStarterSpellOptions(classId: CharacterClassId): {
  cantrips: SpellOption[];
  level1: SpellOption[];
  byId: Map<string, SpellOption>;
} {
  const spec = CLASS_PROGRESSION_SPECS[classId];
  if (!spec.spellcastingAbility) {
    return { cantrips: [], level1: [], byId: new Map() };
  }

  const byId = new Map<string, SpellOption>();
  const srdSpells = listSpells();

  for (const sp of srdSpells) {
    if (sp.level > 1) continue;
    if (!sp.classes.includes(classId)) continue;
    const core = CORE_SPELLS_521[sp.index];
    byId.set(sp.index, {
      id: sp.index,
      nameEs: spellDisplayName(sp.index),
      level: sp.level,
      isCoreEngine: Boolean(core),
    });
  }

  for (const defaultSlug of CLASS_STARTING_KITS[classId].defaultSpells) {
    if (byId.has(defaultSlug)) continue;
    const core = CORE_SPELLS_521[defaultSlug];
    if (core && core.level <= 1) {
      byId.set(defaultSlug, {
        id: core.id,
        nameEs: spellDisplayName(core.id),
        level: core.level,
        isCoreEngine: true,
      });
    }
  }

  const sortFn = (a: SpellOption, b: SpellOption) => {
    if (a.isCoreEngine !== b.isCoreEngine) return a.isCoreEngine ? -1 : 1;
    return a.nameEs.localeCompare(b.nameEs, "es");
  };

  const cantrips = Array.from(byId.values())
    .filter((s) => s.level === 0)
    .sort(sortFn);
  const level1 = Array.from(byId.values())
    .filter((s) => s.level === 1)
    .sort(sortFn);

  return { cantrips, level1, byId };
}

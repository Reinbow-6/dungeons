"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  BACKGROUND_SPECS,
  buildCustomCharacter,
  CLASS_PROGRESSION_SPECS,
  CLASS_STARTING_KITS,
  computeCharacterAc,
  CORE_CLASS_SPECS,
  CORE_SPELLS_521,
  DIVINE_ORDER_SPECS,
  FIGHTING_STYLE_SPECS,
  getAbilityModifier,
  isWeaponProficientForClass,
  LIGHT_EQUIPMENT_BONUS_GOLD,
  POINT_BUY_BUDGET,
  POINT_BUY_COSTS,
  PLAYABLE_SPECIES_SPECS,
  SPECIES_SPECS,
  SRD_FEATS_521,
  STANDARD_ARMORS,
  STANDARD_ARRAY,
  STANDARD_SHOP_ITEMS,
  StandardWeaponIdSchema,
  UPCOMING_CLASSES_ES,
  validateBackgroundBonuses,
  validatePointBuy,
  validateStandardArray,
  WEAPON_MASTERY_BY_WEAPON,
  CustomCharacterInputSchema,
  type AbilitiesBlock,
  type Ability,
  type AbilityGenerationMethod,
  type CharacterClassId,
  type CharacterSpeciesId,
  type ClassComplexity,
  type CustomCharacterInput,
  type DivineOrderId,
  type FightingStyleId,
  type HighElfCantripId,
  type Skill,
  type StandardWeaponId,
} from "@dungeons/rules";
import { listSpells, spellDisplayName } from "@dungeons/srd";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookOpenIcon,
  CheckIcon,
  CoinsIcon,
  DicesIcon,
  InfoIcon,
  RotateCcwIcon,
  ShieldIcon,
  SparklesIcon,
  SwordsIcon,
  UserPlusIcon,
  XIcon,
} from "lucide-react";
import * as React from "react";

import { DieIcon } from "@/components/game/die-icon";
import { ElderberryIcon } from "@/components/game/elderberry-icon";
import { SpellCard } from "@/components/game/spell-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, formatFeetAsMeters } from "@/lib/utils";

type WizardStep = 1 | 2 | 3;
type BonusPattern = "two-one" | "one-one-one";
type EquipmentChoice = "kit" | "light-gold";
type ComplexityFilter = "all" | ClassComplexity;

const COMPLEXITY_SORT_ORDER: Record<ClassComplexity, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

const ABILITY_ORDER: readonly Ability[] = [
  "str",
  "dex",
  "con",
  "int",
  "wis",
  "cha",
];

const ABILITY_META: Record<Ability, { shortEs: string; nameEs: string }> = {
  str: { shortEs: "FUE", nameEs: "Fuerza" },
  dex: { shortEs: "DES", nameEs: "Destreza" },
  con: { shortEs: "CON", nameEs: "Constitución" },
  int: { shortEs: "INT", nameEs: "Inteligencia" },
  wis: { shortEs: "SAB", nameEs: "Sabiduría" },
  cha: { shortEs: "CAR", nameEs: "Carisma" },
};

const SKILL_NAMES_ES: Record<Skill, string> = {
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

const HIGH_ELF_CANTRIP_OPTIONS: ReadonlyArray<{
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

function getDefaultWeaponMasteries(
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

const WEAPON_OPTIONS: readonly StandardWeaponId[] =
  StandardWeaponIdSchema.options.filter(
    (id) => id !== "torch" && id !== "unarmed",
  );

interface RolledPool {
  dice: [number, number, number, number];
  droppedIndex: number;
  total: number;
}

interface SpellOption {
  id: string;
  nameEs: string;
  level: number;
  isCoreEngine: boolean;
}

function formatMod(mod: number): string {
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

function buildRecommendedStandardArray(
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

function pickInitialSkills(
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

function buildRecommendedBonuses(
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

function inferBonusPattern(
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

function roll4d6DropLowestSet(): RolledPool[] {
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

function assignValuesByClassPriority(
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

function getStarterSpellOptions(classId: CharacterClassId): {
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

export interface CharacterCreatorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialCustom?: CustomCharacterInput | null;
  initialPlayerName?: string;
  initialStep?: WizardStep;
  inline?: boolean;
  mode?: "digital" | "hybrid";
  busy?: boolean;
  onConfirm: (
    customInput: CustomCharacterInput,
    playerName?: string,
  ) => void | Promise<void>;
}

const STEP_TABS: ReadonlyArray<{ step: WizardStep; title: string }> = [
  { step: 1, title: "1. Identidad, Especie y Clase" },
  { step: 2, title: "2. Atributos" },
  { step: 3, title: "3. Habilidades, Conjuros y Equipo" },
];

export function CharacterCreatorDialog({
  open,
  onOpenChange,
  initialCustom = null,
  initialPlayerName = "",
  initialStep = 1,
  inline = false,
  mode = "digital",
  busy = false,
  onConfirm,
}: CharacterCreatorDialogProps) {
  const contentKey = `${initialCustom?.id ?? "new"}:${initialCustom?.name ?? ""}:${initialPlayerName}`;

  const content = (
    <CharacterCreatorContent
      key={contentKey}
      initialCustom={initialCustom}
      initialPlayerName={initialPlayerName}
      initialStep={initialStep}
      inline={inline}
      mode={mode}
      busy={busy}
      onClose={() => onOpenChange(false)}
      onConfirm={onConfirm}
    />
  );

  if (inline) {
    if (!open) return null;
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="character-creator-dialog-title"
        className="flex flex-col rounded-none border border-border bg-background text-xs text-foreground"
      >
        {content}
      </div>
    );
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup
          role="dialog"
          aria-modal="true"
          aria-labelledby="character-creator-dialog-title"
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[92vh] w-[min(96vw,64rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-background text-xs text-foreground shadow-2xl outline-none transition-all duration-200 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0"
        >
          {content}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function CharacterCreatorContent({
  initialCustom,
  initialPlayerName,
  initialStep,
  inline,
  mode,
  busy,
  onClose,
  onConfirm,
}: {
  initialCustom: CustomCharacterInput | null;
  initialPlayerName: string;
  initialStep: WizardStep;
  inline: boolean;
  mode: "digital" | "hybrid";
  busy: boolean;
  onClose: () => void;
  onConfirm: (
    customInput: CustomCharacterInput,
    playerName?: string,
  ) => void | Promise<void>;
}) {
  const isEditing = Boolean(initialCustom);
  const defaultClassId: CharacterClassId = initialCustom?.classId ?? "fighter";
  const defaultSpeciesId: CharacterSpeciesId =
    initialCustom?.speciesId ?? "human";
  const defaultBackgroundId =
    initialCustom?.backgroundId && BACKGROUND_SPECS[initialCustom.backgroundId]
      ? initialCustom.backgroundId
      : "soldier";

  const [step, setStep] = React.useState<WizardStep>(initialStep);
  const [name, setName] = React.useState<string>(initialCustom?.name ?? "");
  const [playerName, setPlayerName] = React.useState<string>(
    initialCustom?.playerName ?? initialPlayerName ?? "",
  );
  const [speciesId, setSpeciesId] =
    React.useState<CharacterSpeciesId>(defaultSpeciesId);
  const [classId, setClassId] =
    React.useState<CharacterClassId>(defaultClassId);
  const [complexityFilter, setComplexityFilter] =
    React.useState<ComplexityFilter>("all");

  const [abilityMethod, setAbilityMethod] =
    React.useState<AbilityGenerationMethod>(
      initialCustom?.abilityMethod ?? "standard-array",
    );
  const [baseAbilities, setBaseAbilities] = React.useState<AbilitiesBlock>(
    () =>
      initialCustom?.baseAbilities
        ? { ...initialCustom.baseAbilities }
        : buildRecommendedStandardArray(defaultClassId),
  );
  const [rolledPools, setRolledPools] = React.useState<RolledPool[] | null>(
    null,
  );

  const [backgroundId, setBackgroundId] =
    React.useState<string>(defaultBackgroundId);
  const [bonusPattern, setBonusPattern] = React.useState<BonusPattern>(() =>
    inferBonusPattern(initialCustom?.backgroundBonuses),
  );
  const [backgroundBonuses, setBackgroundBonuses] = React.useState<
    Partial<Record<Ability, number>>
  >(() =>
    initialCustom?.backgroundBonuses
      ? { ...initialCustom.backgroundBonuses }
      : buildRecommendedBonuses(defaultBackgroundId, "two-one"),
  );

  const [chosenSkills, setChosenSkills] = React.useState<Skill[]>(() =>
    initialCustom?.chosenSkills
      ? [...initialCustom.chosenSkills]
      : pickInitialSkills(defaultClassId, defaultBackgroundId, defaultSpeciesId),
  );
  const [expertiseSkills, setExpertiseSkills] = React.useState<Skill[]>(() =>
    initialCustom?.expertiseSkills ? [...initialCustom.expertiseSkills] : [],
  );

  const [knownSpells, setKnownSpells] = React.useState<string[]>(() => {
    if (initialCustom?.knownSpells) return [...initialCustom.knownSpells];
    return [...CLASS_STARTING_KITS[defaultClassId].defaultSpells];
  });
  const [spellSearch, setSpellSearch] = React.useState<string>("");

  const [equipmentChoice, setEquipmentChoice] = React.useState<EquipmentChoice>(
    () => {
      if (initialCustom?.equipmentChoice) return initialCustom.equipmentChoice;
      if (
        initialCustom &&
        initialCustom.startingArmorId === null &&
        !initialCustom.shieldEquipped &&
        CLASS_STARTING_KITS[defaultClassId].armorId !== null
      ) {
        return "light-gold";
      }
      return "kit";
    },
  );
  const [startingWeaponId, setStartingWeaponId] =
    React.useState<StandardWeaponId>(
      initialCustom?.startingWeaponId ??
        CLASS_STARTING_KITS[defaultClassId].weaponId,
    );
  const [startingArmorId, setStartingArmorId] = React.useState<string | null>(
    initialCustom?.startingArmorId !== undefined
      ? initialCustom.startingArmorId
      : CLASS_STARTING_KITS[defaultClassId].armorId,
  );
  const [shieldEquipped, setShieldEquipped] = React.useState<boolean>(
    initialCustom?.shieldEquipped !== undefined
      ? initialCustom.shieldEquipped
      : CLASS_STARTING_KITS[defaultClassId].shield,
  );
  const [fightingStyleId, setFightingStyleId] = React.useState<FightingStyleId>(
    initialCustom?.fightingStyleId ?? "defense",
  );
  const [weaponMasteries, setWeaponMasteries] = React.useState<
    StandardWeaponId[]
  >(
    initialCustom?.weaponMasteries
      ? [...initialCustom.weaponMasteries]
      : getDefaultWeaponMasteries(defaultClassId),
  );
  const [divineOrder, setDivineOrder] = React.useState<DivineOrderId>(
    initialCustom?.divineOrder ?? "protector",
  );
  const [highElfCantrip, setHighElfCantrip] =
    React.useState<HighElfCantripId>(
      initialCustom?.highElfCantrip ?? "fire-bolt",
    );

  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const speciesSpec = SPECIES_SPECS[speciesId];
  const classSpec = CLASS_PROGRESSION_SPECS[classId];
  const maxWeaponMasteries = getMaxWeaponMasteriesForClass(classId);
  const backgroundSpec =
    BACKGROUND_SPECS[backgroundId] ?? BACKGROUND_SPECS.soldier;
  const startingKit = CLASS_STARTING_KITS[classId];

  // Computed final abilities (base + background bonuses, capped at 20)
  const finalAbilities: AbilitiesBlock = React.useMemo(() => {
    const out: AbilitiesBlock = { ...baseAbilities };
    for (const ab of ABILITY_ORDER) {
      const bonus = backgroundBonuses[ab] ?? 0;
      out[ab] = Math.min(20, out[ab] + bonus);
    }
    return out;
  }, [baseAbilities, backgroundBonuses]);

  const conMod = getAbilityModifier(finalAbilities.con);
  const hitDieSides = Number(classSpec.hitDie.slice(1));
  const originFeatSpec = SRD_FEATS_521[backgroundSpec.originFeatId];
  const previewHp = Math.max(
    1,
    hitDieSides +
      conMod +
      speciesSpec.hpBonusPerLevel +
      (originFeatSpec?.id === "tough" ? 2 : 0),
  );
  const previewAc = computeCharacterAc({
    abilities: finalAbilities,
    inventory: [],
    equippedArmorId: equipmentChoice === "kit" ? startingArmorId : null,
    shieldEquipped: equipmentChoice === "kit" ? shieldEquipped : false,
    classId,
    features:
      classId === "fighter"
        ? [
            {
              id: `fighting_style:${fightingStyleId}`,
              nameEs: "Estilo",
              source: "class",
              level: 1,
              descriptionEs: "",
            },
          ]
        : [],
  });
  const kitGoldPo = backgroundSpec.startingGold + startingKit.bonusGold;
  const lightGoldPo = kitGoldPo + LIGHT_EQUIPMENT_BONUS_GOLD;
  const startingGoldPo =
    equipmentChoice === "light-gold" ? lightGoldPo : kitGoldPo;

  // Live validations
  const pointBuyCheck = validatePointBuy(baseAbilities);
  const standardArrayCheck = validateStandardArray(baseAbilities);
  const manualCheckValid = ABILITY_ORDER.every((ab) => {
    const val = baseAbilities[ab];
    return Number.isInteger(val) && val >= 3 && val <= 18;
  });

  const abilitiesValid =
    abilityMethod === "point-buy"
      ? pointBuyCheck.valid
      : abilityMethod === "standard-array"
        ? standardArrayCheck.valid
        : manualCheckValid;

  const bonusValidation = validateBackgroundBonuses(backgroundBonuses);
  const step1Valid = name.trim().length > 0;
  const step2Valid = abilitiesValid && bonusValidation.valid;

  const autoGrantedSkills = React.useMemo(() => {
    const map = new Map<Skill, string>();
    for (const sk of backgroundSpec.skills) {
      map.set(sk, `Trasfondo (${backgroundSpec.nameEs})`);
    }
    for (const sk of speciesSpec.bonusSkills) {
      const prev = map.get(sk);
      map.set(
        sk,
        prev ? `${prev} + Especie` : `Especie (${speciesSpec.nameEs})`,
      );
    }
    return map;
  }, [backgroundSpec, speciesSpec]);

  const proficientSkillSet = React.useMemo(() => {
    const set = new Set<Skill>(chosenSkills);
    for (const sk of backgroundSpec.skills) set.add(sk);
    for (const sk of speciesSpec.bonusSkills) set.add(sk);
    return set;
  }, [chosenSkills, backgroundSpec.skills, speciesSpec.bonusSkills]);

  const skillsValid = chosenSkills.length === classSpec.skillChoicesCount;

  const spellCatalog = React.useMemo(
    () => getStarterSpellOptions(classId),
    [classId],
  );
  const baseLevel1SpellQuota = classSpec.spellLearnCountsByLevel[1] ?? {
    cantrips: 0,
    spells: 0,
  };
  const level1SpellQuota = {
    cantrips:
      baseLevel1SpellQuota.cantrips +
      (classId === "cleric" && divineOrder === "thaumaturge" ? 1 : 0),
    spells: baseLevel1SpellQuota.spells,
  };

  const selectedCantripCount = knownSpells.filter(
    (id) => spellCatalog.byId.get(id)?.level === 0,
  ).length;
  const selectedLevel1SpellCount = knownSpells.filter(
    (id) => spellCatalog.byId.get(id)?.level === 1,
  ).length;

  const allowedArmors = React.useMemo(
    () =>
      Object.values(STANDARD_ARMORS).filter((armor) => {
        if (armor.category === "shield") return false;
        const hasHeavyCleric =
          classId === "cleric" && divineOrder === "protector";
        const profOk =
          classSpec.armorProficiencies.includes(armor.category) ||
          (hasHeavyCleric && armor.category === "heavy");
        const kitOk =
          startingKit.allowedStartingArmorIds.includes(armor.id) ||
          (hasHeavyCleric && armor.id === "chain-mail");
        return profOk && kitOk;
      }),
    [classId, classSpec.armorProficiencies, divineOrder, startingKit.allowedStartingArmorIds],
  );
  const canUseShield =
    classSpec.armorProficiencies.includes("shield") &&
    startingKit.allowsStartingShield;

  const candidateInput = React.useMemo((): CustomCharacterInput => {
    const trimmedName = name.trim();
    const trimmedPlayer = playerName.trim();
    const effectiveWeapon: StandardWeaponId =
      equipmentChoice === "kit" ? startingWeaponId : "dagger";
    const effectiveArmor = equipmentChoice === "kit" ? startingArmorId : null;
    const effectiveShield =
      equipmentChoice === "kit" && canUseShield ? shieldEquipped : false;

    const cleanBonuses: Partial<Record<Ability, number>> = {};
    for (const ab of ABILITY_ORDER) {
      const val = backgroundBonuses[ab];
      if (val === 1 || val === 2) {
        cleanBonuses[ab] = val;
      }
    }

    const base: CustomCharacterInput = {
      ...(initialCustom?.id ? { id: initialCustom.id } : {}),
      name: trimmedName,
      ...(trimmedPlayer ? { playerName: trimmedPlayer } : {}),
      speciesId,
      classId,
      backgroundId: backgroundSpec.id,
      backgroundEs: backgroundSpec.nameEs,
      abilityMethod,
      baseAbilities,
      backgroundBonuses: cleanBonuses,
      chosenSkills,
      ...(classId === "rogue" && expertiseSkills.length > 0
        ? { expertiseSkills }
        : {}),
      equipmentChoice,
      startingWeaponId: effectiveWeapon,
      startingArmorId: effectiveArmor,
      shieldEquipped: effectiveShield,
      ...(classSpec.spellcastingAbility
        ? { knownSpells: knownSpells.length > 0 ? knownSpells : undefined }
        : {}),
      ...(classId === "fighter" ? { fightingStyleId } : {}),
      ...(maxWeaponMasteries > 0 && weaponMasteries.length > 0
        ? { weaponMasteries: weaponMasteries.slice(0, maxWeaponMasteries) }
        : {}),
      ...(classId === "cleric" ? { divineOrder } : {}),
      ...(speciesId === "elf" || speciesId === "high_elf"
        ? { highElfCantrip }
        : {}),
    };
    return base;
  }, [
    initialCustom,
    name,
    playerName,
    speciesId,
    classId,
    backgroundSpec.id,
    backgroundSpec.nameEs,
    abilityMethod,
    baseAbilities,
    backgroundBonuses,
    chosenSkills,
    expertiseSkills,
    equipmentChoice,
    startingWeaponId,
    startingArmorId,
    canUseShield,
    shieldEquipped,
    classSpec.spellcastingAbility,
    knownSpells,
    fightingStyleId,
    maxWeaponMasteries,
    weaponMasteries,
    divineOrder,
    highElfCantrip,
  ]);

  const dryRunResult = React.useMemo(() => {
    const schemaCheck = CustomCharacterInputSchema.safeParse(candidateInput);
    if (!schemaCheck.success) {
      return {
        ok: false as const,
        messageEs:
          schemaCheck.error.issues[0]?.message ??
          "Completá los campos requeridos antes de confirmar.",
      };
    }
    const built = buildCustomCharacter(schemaCheck.data, mode);
    if (!built.ok) {
      return { ok: false as const, messageEs: built.messageEs };
    }
    return {
      ok: true as const,
      input: schemaCheck.data,
      character: built.character,
    };
  }, [candidateInput, mode]);

  // Handlers
  function handleSelectClass(nextClassId: CharacterClassId) {
    if (nextClassId === classId) return;
    setClassId(nextClassId);
    const nextKit = CLASS_STARTING_KITS[nextClassId];
    setChosenSkills(pickInitialSkills(nextClassId, backgroundId, speciesId));
    setExpertiseSkills([]);
    setKnownSpells([...nextKit.defaultSpells]);
    setStartingWeaponId(nextKit.weaponId);
    setStartingArmorId(nextKit.armorId);
    setShieldEquipped(nextKit.shield);
    setWeaponMasteries(getDefaultWeaponMasteries(nextClassId));
    if (abilityMethod === "standard-array") {
      setBaseAbilities(buildRecommendedStandardArray(nextClassId));
    }
    setSubmitError(null);
  }

  function handleToggleWeaponMastery(wId: StandardWeaponId) {
    if (maxWeaponMasteries <= 0) return;
    setWeaponMasteries((prev) => {
      if (prev.includes(wId)) {
        return prev.length > 1 ? prev.filter((id) => id !== wId) : prev;
      }
      if (prev.length >= maxWeaponMasteries) return prev;
      return [...prev, wId];
    });
  }

  function handleSelectDivineOrder(nextOrder: DivineOrderId) {
    setDivineOrder(nextOrder);
    if (nextOrder === "thaumaturge" && startingArmorId === "chain-mail") {
      setStartingArmorId("scale-mail");
    }
  }

  function handleSelectSpecies(nextSpeciesId: CharacterSpeciesId) {
    setSpeciesId(nextSpeciesId);
    setSubmitError(null);
  }

  function handleSelectBackground(nextBgId: string) {
    setBackgroundId(nextBgId);
    setBackgroundBonuses(buildRecommendedBonuses(nextBgId, bonusPattern));
    setSubmitError(null);
  }

  function handleChangeAbilityMethod(nextMethod: AbilityGenerationMethod) {
    setAbilityMethod(nextMethod);
    if (nextMethod === "standard-array" && !validateStandardArray(baseAbilities).valid) {
      setBaseAbilities(buildRecommendedStandardArray(classId));
    } else if (nextMethod === "point-buy") {
      const pb = validatePointBuy(baseAbilities);
      if (!pb.valid && pb.pointsUsed > POINT_BUY_BUDGET) {
        setBaseAbilities(buildRecommendedStandardArray(classId));
      } else {
        const clamped: AbilitiesBlock = { ...baseAbilities };
        for (const ab of ABILITY_ORDER) {
          clamped[ab] = Math.max(8, Math.min(15, clamped[ab]));
        }
        if (validatePointBuy(clamped).pointsUsed > POINT_BUY_BUDGET) {
          setBaseAbilities(buildRecommendedStandardArray(classId));
        } else {
          setBaseAbilities(clamped);
        }
      }
    }
    setSubmitError(null);
  }

  function handleStandardArraySelect(targetAb: Ability, newVal: number) {
    setBaseAbilities((prev) => {
      const oldVal = prev[targetAb];
      if (oldVal === newVal) return prev;
      const otherAb = ABILITY_ORDER.find(
        (ab) => ab !== targetAb && prev[ab] === newVal,
      );
      return {
        ...prev,
        [targetAb]: newVal,
        ...(otherAb ? { [otherAb]: oldVal } : {}),
      };
    });
  }

  function handlePointBuyStep(ab: Ability, delta: 1 | -1) {
    setBaseAbilities((prev) => {
      const current = prev[ab];
      const next = current + delta;
      if (next < 8 || next > 15) return prev;
      const currentCost = POINT_BUY_COSTS[current] ?? 0;
      const nextCost = POINT_BUY_COSTS[next] ?? 0;
      const candidate = { ...prev, [ab]: next };
      const pb = validatePointBuy(candidate);
      if (delta > 0 && nextCost - currentCost > pointBuyCheck.pointsRemaining) {
        return prev;
      }
      if (pb.pointsUsed > POINT_BUY_BUDGET) return prev;
      return candidate;
    });
  }

  function handleRoll4d6() {
    const pools = roll4d6DropLowestSet();
    setRolledPools(pools);
    setBaseAbilities(
      assignValuesByClassPriority(
        pools.map((p) => p.total),
        classId,
      ),
    );
  }

  function handleManualAbilityChange(ab: Ability, raw: string) {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(3, Math.min(18, parsed));
    setBaseAbilities((prev) => ({ ...prev, [ab]: clamped }));
  }

  function handleChangeBonusPattern(nextPattern: BonusPattern) {
    setBonusPattern(nextPattern);
    setBackgroundBonuses(buildRecommendedBonuses(backgroundId, nextPattern));
  }

  function handleAssignBonusTwoOne(ab: Ability, value: 2 | 1) {
    setBackgroundBonuses((prev) => {
      const currentTwo = ABILITY_ORDER.find((k) => prev[k] === 2);
      const currentOne = ABILITY_ORDER.find((k) => prev[k] === 1);
      if (value === 2) {
        if (currentTwo === ab) return prev;
        const next: Partial<Record<Ability, number>> = { [ab]: 2 };
        if (currentOne && currentOne !== ab) {
          next[currentOne] = 1;
        } else if (currentTwo && currentTwo !== ab) {
          next[currentTwo] = 1;
        } else {
          const fallback = ABILITY_ORDER.find((k) => k !== ab) ?? "con";
          next[fallback] = 1;
        }
        return next;
      }
      if (currentOne === ab) return prev;
      const next: Partial<Record<Ability, number>> = { [ab]: 1 };
      if (currentTwo && currentTwo !== ab) {
        next[currentTwo] = 2;
      } else if (currentOne && currentOne !== ab) {
        next[currentOne] = 2;
      } else {
        const fallback = ABILITY_ORDER.find((k) => k !== ab) ?? "str";
        next[fallback] = 2;
      }
      return next;
    });
  }

  function handleToggleBonusTripleOne(ab: Ability) {
    setBackgroundBonuses((prev) => {
      const next: Partial<Record<Ability, number>> = { ...prev };
      if (next[ab] === 1) {
        delete next[ab];
        return next;
      }
      const activeCount = ABILITY_ORDER.filter((k) => next[k] === 1).length;
      if (activeCount >= 3) return prev;
      next[ab] = 1;
      return next;
    });
  }

  function handleToggleSkill(skill: Skill) {
    setChosenSkills((prev) => {
      if (prev.includes(skill)) {
        const filtered = prev.filter((s) => s !== skill);
        setExpertiseSkills((expPrev) =>
          expPrev.filter(
            (s) => s !== skill || autoGrantedSkills.has(s),
          ),
        );
        return filtered;
      }
      if (prev.length >= classSpec.skillChoicesCount) {
        return prev;
      }
      return [...prev, skill];
    });
  }

  function handleToggleExpertise(skill: Skill) {
    if (classId !== "rogue" || !proficientSkillSet.has(skill)) return;
    setExpertiseSkills((prev) => {
      if (prev.includes(skill)) return prev.filter((s) => s !== skill);
      if (prev.length >= 2) return prev;
      return [...prev, skill];
    });
  }

  function handleToggleSpell(spell: SpellOption) {
    setKnownSpells((prev) => {
      if (prev.includes(spell.id)) {
        return prev.filter((id) => id !== spell.id);
      }
      if (spell.level === 0) {
        const maxCantrips = Math.max(1, level1SpellQuota.cantrips);
        if (selectedCantripCount >= maxCantrips) return prev;
      } else {
        const maxLvl1 = Math.max(1, level1SpellQuota.spells);
        if (selectedLevel1SpellCount >= maxLvl1) return prev;
      }
      return [...prev, spell.id];
    });
  }

  async function handleConfirmSubmit() {
    if (busy || submitting) return;
    if (!dryRunResult.ok) {
      setSubmitError(dryRunResult.messageEs);
      return;
    }

    const parsed = CustomCharacterInputSchema.safeParse(dryRunResult.input);
    if (!parsed.success) {
      setSubmitError(
        parsed.error.issues[0]?.message ??
          "Completá los campos requeridos antes de confirmar.",
      );
      return;
    }

    setSubmitError(null);
    setSubmitting(true);
    try {
      const cleanPlayer = playerName.trim();
      await onConfirm(parsed.data, cleanPlayer || undefined);
      onClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "No se pudo confirmar el personaje.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const sortedClasses = React.useMemo(
    () =>
      [...CORE_CLASS_SPECS].sort((a, b) => {
        const diff =
          COMPLEXITY_SORT_ORDER[a.complexity] -
          COMPLEXITY_SORT_ORDER[b.complexity];
        if (diff !== 0) return diff;
        return a.nameEs.localeCompare(b.nameEs, "es");
      }),
    [],
  );
  const filteredClasses = React.useMemo(
    () =>
      complexityFilter === "all"
        ? sortedClasses
        : sortedClasses.filter((cls) => cls.complexity === complexityFilter),
    [complexityFilter, sortedClasses],
  );

  const normalizedSpellSearch = spellSearch.trim().toLowerCase();
  const filteredCantrips = spellCatalog.cantrips.filter(
    (s) =>
      !normalizedSpellSearch ||
      s.nameEs.toLowerCase().includes(normalizedSpellSearch) ||
      s.id.includes(normalizedSpellSearch),
  );
  const filteredLevel1Spells = spellCatalog.level1.filter(
    (s) =>
      !normalizedSpellSearch ||
      s.nameEs.toLowerCase().includes(normalizedSpellSearch) ||
      s.id.includes(normalizedSpellSearch),
  );

  return (
    <>
      {/* Header */}
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-card/90 px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <UserPlusIcon className="size-4 text-primary" />
            {inline ? (
              <h2
                id="character-creator-dialog-title"
                className="font-serif text-base font-semibold tracking-tight text-foreground"
              >
                {isEditing
                  ? "Editar personaje personalizado"
                  : "Creador de personaje"}
              </h2>
            ) : (
              <Dialog.Title
                id="character-creator-dialog-title"
                className="font-serif text-base font-semibold tracking-tight text-foreground"
              >
                {isEditing
                  ? "Editar personaje personalizado"
                  : "Creador de personaje"}
              </Dialog.Title>
            )}
          </div>
          {inline ? (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Asistente de nivel 1 · Atributos, habilidades, conjuros y equipo inicial
            </p>
          ) : (
            <Dialog.Description className="mt-0.5 text-[11px] text-muted-foreground">
              Asistente de nivel 1 · Atributos, habilidades, conjuros y equipo inicial
            </Dialog.Description>
          )}
        </div>
        {inline ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Cerrar creador de personaje"
            onClick={onClose}
            className="rounded-none border border-border/70 text-muted-foreground hover:text-foreground"
          >
            <XIcon className="size-4" />
          </Button>
        ) : (
          <Dialog.Close
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Cerrar creador de personaje"
                className="rounded-none border border-border/70 text-muted-foreground hover:text-foreground"
              >
                <XIcon className="size-4" />
              </Button>
            }
          />
        )}
      </div>

      {/* Step Navigation Bar */}
      <div className="grid shrink-0 grid-cols-3 border-b border-border bg-muted/35">
        {STEP_TABS.map((item) => {
          const isCurrent = step === item.step;
          const isReachable =
            item.step === 1 ||
            (item.step === 2 && step1Valid) ||
            (item.step === 3 && step1Valid && step2Valid);
          return (
            <button
              key={item.step}
              type="button"
              disabled={!isReachable}
              onClick={() => {
                if (isReachable) setStep(item.step);
              }}
              className={cn(
                "flex items-center justify-center gap-1.5 border-r border-border px-3 py-2 text-[11px] font-medium transition-colors last:border-r-0 disabled:cursor-not-allowed disabled:opacity-45",
                isCurrent
                  ? "border-b-2 border-b-primary bg-background text-primary"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
              )}
            >
              <span className="truncate">{item.title}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {step === 1 && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="flex flex-col gap-4 lg:col-span-8">
              {/* Identity */}
              <section className="rounded-none border border-border bg-card/70 p-3.5">
                <h3 className="mb-2.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Identidad del héroe
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-foreground">
                      Nombre del personaje *
                    </span>
                    <Input
                      value={name}
                      maxLength={60}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ej. Aldric Valen"
                      className="h-8 rounded-none border border-border bg-background text-xs"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Nombre del jugador (opcional)
                    </span>
                    <Input
                      value={playerName}
                      maxLength={40}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="Ej. Ezequiel"
                      className="h-8 rounded-none border border-border bg-background text-xs"
                    />
                  </label>
                </div>
                {!step1Valid && (
                  <p className="mt-2 text-[11px] text-amber-600 dark:text-amber-400">
                    Ingresá un nombre para tu personaje antes de continuar al
                    Paso 2.
                  </p>
                )}
              </section>

              {/* Species Selector */}
              <section className="rounded-none border border-border bg-card/70 p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Especie ({PLAYABLE_SPECIES_SPECS.length} disponibles)
                  </h3>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {speciesSpec.nameEs} · {formatFeetAsMeters(speciesSpec.speed)}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {PLAYABLE_SPECIES_SPECS.map((sp) => {
                    const selected = sp.id === speciesId;
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => handleSelectSpecies(sp.id)}
                        className={cn(
                          "flex flex-col gap-1 rounded-none border p-2.5 text-left transition-colors",
                          selected
                            ? "border-primary border-l-2 border-l-primary bg-primary/[0.08]"
                            : "border-border bg-background/60 hover:border-foreground/35",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            {sp.nameEs}
                          </span>
                          <span className="rounded-none border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {sp.sizeEs} · {formatFeetAsMeters(sp.speed)}
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug text-muted-foreground">
                          {sp.summaryEs}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Class Selector (12 classes) */}
              <section className="rounded-none border border-border bg-card/70 p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Clase inicial ({CORE_CLASS_SPECS.length} clases)
                  </h3>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {classSpec.nameEs} · {classSpec.hitDie}
                  </span>
                </div>

                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border border-border bg-background/70 px-2.5 py-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Complejidad:
                    </span>
                    <div
                      role="group"
                      aria-label="Filtrar clases por complejidad"
                      className="inline-flex border border-border bg-secondary"
                    >
                      {(
                        [
                          { id: "all", label: "Todas" },
                          { id: "low", label: "Fácil" },
                          { id: "medium", label: "Promedio" },
                          { id: "high", label: "Compleja" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={complexityFilter === opt.id}
                          onClick={() => setComplexityFilter(opt.id)}
                          className={cn(
                            "border-r border-border px-2.5 py-1 text-[11px] font-medium transition-colors last:border-r-0",
                            complexityFilter === opt.id
                              ? "bg-primary text-primary-foreground"
                              : "bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    {filteredClasses.length} de {CORE_CLASS_SPECS.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {filteredClasses.map((cls, idx) => {
                    const selected = cls.id === classId;
                    const prevTier =
                      idx > 0 ? filteredClasses[idx - 1]?.complexity : null;
                    const showTierHeader =
                      complexityFilter === "all" && cls.complexity !== prevTier;
                    const tierLabel =
                      cls.complexity === "low"
                        ? "Fácil"
                        : cls.complexity === "medium"
                          ? "Promedio"
                          : "Compleja";
                    return (
                      <React.Fragment key={cls.id}>
                        {showTierHeader && (
                          <div className="col-span-full mt-1 flex items-center gap-2 first:mt-0">
                            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                              {tierLabel}
                            </span>
                            <span className="h-px flex-1 bg-border/60" />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSelectClass(cls.id)}
                          className={cn(
                            "flex flex-col gap-1.5 rounded-none border p-2.5 text-left transition-colors",
                            selected
                              ? "border-primary border-l-2 border-l-primary bg-primary/[0.08]"
                              : "border-border bg-background/60 hover:border-foreground/35",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
                              <ElderberryIcon
                                name={cls.id}
                                className={cn(
                                  "size-4 shrink-0",
                                  selected
                                    ? "text-primary"
                                    : "text-muted-foreground",
                                )}
                              />
                              <span className="truncate">{cls.nameEs}</span>
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              {cls.spellcastingAbility && (
                                <span
                                  title="Clase lanzadora de conjuros"
                                  className="inline-flex items-center gap-1 rounded-none border border-dice/40 bg-dice/10 px-1.5 py-0.5 text-[10px] font-medium text-dice"
                                >
                                  <BookOpenIcon className="size-3 shrink-0" />
                                  <span>Conjuros</span>
                                </span>
                              )}
                              <span
                                title={`Dado de puntos de golpe: ${cls.hitDie}`}
                                className="inline-flex items-center gap-1 rounded-none border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground"
                              >
                                <DieIcon
                                  die={cls.hitDie}
                                  className="size-3 shrink-0"
                                />
                                <span>{cls.hitDie}</span>
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] leading-snug text-muted-foreground">
                            {cls.shortDescEs}
                          </p>
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>

                {/* Clear bordered notice card: NUEVAS CLASES PRÓXIMAMENTE (only if any) */}
                {UPCOMING_CLASSES_ES.length > 0 && (
                <div className="mt-3 rounded-none border border-amber-500/45 border-l-2 border-l-amber-500 bg-amber-500/[0.06] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <SparklesIcon className="size-3.5 text-amber-600 dark:text-amber-400" />
                      <h4 className="font-mono text-[11px] font-bold tracking-wider text-amber-800 uppercase dark:text-amber-300">
                        NUEVAS CLASES PRÓXIMAMENTE
                      </h4>
                    </div>
                    <span className="rounded-none border border-amber-500/35 bg-background/60 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-700 dark:text-amber-300">
                      {UPCOMING_CLASSES_ES.length} clases en desarrollo
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {UPCOMING_CLASSES_ES.map((upcoming) => (
                      <div
                        key={upcoming.id}
                        className="flex flex-col rounded-none border border-border/70 bg-background/65 px-2.5 py-1.5 opacity-85"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-foreground">
                            {upcoming.nameEs}
                          </span>
                          <span className="font-mono text-[9.5px] uppercase text-muted-foreground">
                            Próximamente
                          </span>
                        </div>
                        <span className="text-[10.5px] text-muted-foreground">
                          {upcoming.roleEs}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                )}
              </section>
            </div>

            {/* Live Stats Preview Column */}
            <aside className="flex flex-col gap-3 lg:col-span-4">
              <div className="rounded-none border border-border bg-card/85 p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Vista previa de nivel 1
                  </h3>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-foreground">
                    <ElderberryIcon
                      name={classSpec.id}
                      className="size-3.5 text-primary"
                    />
                    <span>{classSpec.nameEs}</span>
                  </span>
                </div>
                <div className="mb-3 grid grid-cols-2 gap-2">
                  <div className="rounded-none border border-border bg-background/70 p-2">
                    <span className="text-[10px] uppercase text-muted-foreground">
                      Dado de golpe
                    </span>
                    <p className="mt-0.5 flex items-center gap-1.5 font-mono text-sm font-bold tabular-nums text-foreground">
                      <DieIcon
                        die={classSpec.hitDie}
                        className="size-3.5 text-muted-foreground"
                      />
                      <span>1{classSpec.hitDie}</span>
                    </p>
                  </div>
                  <div className="rounded-none border border-border bg-background/70 p-2">
                    <span className="text-[10px] uppercase text-muted-foreground">
                      Velocidad
                    </span>
                    <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-foreground">
                      {formatFeetAsMeters(speciesSpec.speed)}
                    </p>
                  </div>
                  <div className="rounded-none border border-border bg-background/70 p-2">
                    <span className="text-[10px] uppercase text-muted-foreground">
                      PG base Nv. 1
                    </span>
                    <p className="mt-0.5 flex items-center gap-1.5 font-mono text-sm font-bold tabular-nums text-success">
                      <DieIcon die={classSpec.hitDie} className="size-3.5" />
                      <span>{previewHp} PG</span>
                    </p>
                  </div>
                  <div className="rounded-none border border-border bg-background/70 p-2">
                    <span className="text-[10px] uppercase text-muted-foreground">
                      Salvaciones
                    </span>
                    <p className="font-mono text-xs font-semibold text-foreground">
                      {classSpec.savingThrows
                        .map((ab) => ABILITY_META[ab].shortEs)
                        .join(" · ")}
                    </p>
                  </div>
                </div>

                <div className="mb-3 flex flex-col gap-1 border-t border-border pt-2.5 text-[11px]">
                  <p>
                    <span className="font-medium text-foreground">
                      Armaduras:
                    </span>{" "}
                    <span className="text-muted-foreground">
                      {classSpec.armorSummaryEs}
                    </span>
                  </p>
                  <p>
                    <span className="font-medium text-foreground">Armas:</span>{" "}
                    <span className="text-muted-foreground">
                      {classSpec.weaponSummaryEs}
                    </span>
                  </p>
                  <p>
                    <span className="font-medium text-foreground">
                      Habilidades de clase:
                    </span>{" "}
                    <span className="text-muted-foreground">
                      Elegís {classSpec.skillChoicesCount} en el Paso 3
                    </span>
                  </p>
                </div>

                <div className="border-t border-border pt-2.5">
                  <h4 className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Rasgos de clase (Nv. 1)
                  </h4>
                  <div className="flex flex-col gap-1.5">
                    {(classSpec.featuresByLevel[1] ?? []).map((feat) => (
                      <div
                        key={feat.id}
                        className="rounded-none border border-border/70 bg-background/60 p-2"
                      >
                        <p className="font-semibold text-foreground">
                          {feat.nameEs}
                        </p>
                        <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                          {feat.descriptionEs}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-3 border-t border-border pt-2.5">
                  <h4 className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Rasgos de especie ({speciesSpec.nameEs})
                  </h4>
                  <div className="flex flex-col gap-1.5">
                    {speciesSpec.traits.map((trait) => (
                      <div
                        key={trait.id}
                        className="rounded-none border border-border/70 bg-background/60 p-2"
                      >
                        <p className="font-semibold text-foreground">
                          {trait.nameEs}
                        </p>
                        <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                          {trait.descriptionEs}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </aside>
          </div>
        )}

        {step === 2 && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left: Method + Base Scores + Background Bonus Assignment */}
            <div className="flex flex-col gap-4 lg:col-span-7">
              <section className="rounded-none border border-border bg-card/70 p-3.5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Generación de atributos base
                  </h3>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        { id: "standard-array", label: "Arreglo estándar" },
                        { id: "point-buy", label: "Point Buy (27 pts)" },
                        { id: "manual", label: "4d6 (descarta menor)" },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => handleChangeAbilityMethod(tab.id)}
                        className={cn(
                          "rounded-none border px-2.5 py-1 text-[11px] font-medium transition-colors",
                          abilityMethod === tab.id
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Method Status Banner */}
                {abilityMethod === "standard-array" && (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-none border border-border bg-background/70 px-3 py-2">
                    <span className="text-[11px] text-muted-foreground">
                      Valores fijos:{" "}
                      <strong className="font-mono text-foreground">
                        {STANDARD_ARRAY.join(" · ")}
                      </strong>
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="rounded-none"
                      onClick={() =>
                        setBaseAbilities(
                          buildRecommendedStandardArray(classId),
                        )
                      }
                    >
                      <RotateCcwIcon className="size-3" />
                      Sugerir para {classSpec.nameEs}
                    </Button>
                  </div>
                )}

                {abilityMethod === "point-buy" && (
                  <div
                    className={cn(
                      "mb-3 flex flex-wrap items-center justify-between gap-2 rounded-none border px-3 py-2",
                      pointBuyCheck.valid
                        ? "border-emerald-500/40 bg-emerald-500/10"
                        : "border-amber-500/40 bg-amber-500/10",
                    )}
                  >
                    <span className="font-mono text-[11px] font-medium">
                      Puntos usados: {pointBuyCheck.pointsUsed} /{" "}
                      {POINT_BUY_BUDGET} · Restantes:{" "}
                      {pointBuyCheck.pointsRemaining}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="rounded-none"
                      onClick={() =>
                        setBaseAbilities(
                          buildRecommendedStandardArray(classId),
                        )
                      }
                    >
                      Equilibrar 27 pts
                    </Button>
                  </div>
                )}

                {abilityMethod === "manual" && (
                  <div className="mb-3 flex flex-col gap-2 rounded-none border border-border bg-background/70 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">
                        Tirá 4d6 descartando el menor o ingresá valores de tu
                        mesa física (3–18).
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        className="rounded-none"
                        onClick={handleRoll4d6}
                      >
                        <DicesIcon className="size-3" />
                        Tirar 4d6 (descarta menor)
                      </Button>
                    </div>
                    {rolledPools && (
                      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                        {rolledPools.map((pool, idx) => (
                          <div
                            key={idx}
                            className="flex flex-col items-center rounded-none border border-border bg-card px-1.5 py-1 text-center"
                          >
                            <span className="font-mono text-xs font-bold text-primary">
                              {pool.total}
                            </span>
                            <span className="font-mono text-[9.5px] text-muted-foreground">
                              {pool.dice.map((d, dIdx) => (
                                <span
                                  key={dIdx}
                                  className={cn(
                                    dIdx === pool.droppedIndex
                                      ? "line-through opacity-45"
                                      : "",
                                    dIdx > 0 ? "ml-0.5" : "",
                                  )}
                                >
                                  {d}
                                </span>
                              ))}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Bonus pattern toggle */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-y border-border py-2">
                  <div>
                    <p className="text-[11px] font-medium text-foreground">
                      Bonificadores de trasfondo (+3 totales)
                    </p>
                    <p className="text-[10.5px] text-muted-foreground">
                      Elegí +2/+1 en dos atributos o +1/+1/+1 en tres atributos
                      distintos.
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => handleChangeBonusPattern("two-one")}
                      className={cn(
                        "rounded-none border px-2 py-1 font-mono text-[10.5px] font-medium",
                        bonusPattern === "two-one"
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      +2 / +1
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangeBonusPattern("one-one-one")}
                      className={cn(
                        "rounded-none border px-2 py-1 font-mono text-[10.5px] font-medium",
                        bonusPattern === "one-one-one"
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      +1 / +1 / +1
                    </button>
                  </div>
                </div>

                {/* 6 Abilities Table */}
                <div className="flex flex-col divide-y divide-border/70 border border-border bg-background/65">
                  {ABILITY_ORDER.map((ab) => {
                    const base = baseAbilities[ab];
                    const bonus = backgroundBonuses[ab] ?? 0;
                    const total = Math.min(20, base + bonus);
                    const mod = getAbilityModifier(total);
                    const isPrimary = classSpec.primaryAbilities.includes(ab);

                    return (
                      <div
                        key={ab}
                        className="grid grid-cols-12 items-center gap-2 px-3 py-2"
                      >
                        <div className="col-span-4 flex flex-col">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-bold text-foreground">
                              {ABILITY_META[ab].shortEs}
                            </span>
                            <span className="truncate text-[11px] text-muted-foreground">
                              {ABILITY_META[ab].nameEs}
                            </span>
                          </div>
                          {isPrimary && (
                            <span className="font-mono text-[9.5px] text-primary">
                              Principal de clase
                            </span>
                          )}
                        </div>

                        {/* Base selector */}
                        <div className="col-span-4 flex items-center justify-center gap-1">
                          {abilityMethod === "standard-array" && (
                            <select
                              aria-label={`Valor base de ${ABILITY_META[ab].nameEs}`}
                              value={base}
                              onChange={(e) =>
                                handleStandardArraySelect(
                                  ab,
                                  Number(e.target.value),
                                )
                              }
                              className="h-7 w-20 rounded-none border border-border bg-background px-2 font-mono text-xs"
                            >
                              {STANDARD_ARRAY.map((val) => (
                                <option key={val} value={val}>
                                  {val}
                                </option>
                              ))}
                            </select>
                          )}

                          {abilityMethod === "point-buy" && (
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="outline"
                                className="rounded-none"
                                aria-label={`Reducir ${ABILITY_META[ab].nameEs}`}
                                disabled={base <= 8}
                                onClick={() => handlePointBuyStep(ab, -1)}
                              >
                                -
                              </Button>
                              <span className="w-7 text-center font-mono text-xs font-semibold tabular-nums">
                                {base}
                              </span>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="outline"
                                className="rounded-none"
                                aria-label={`Aumentar ${ABILITY_META[ab].nameEs}`}
                                disabled={
                                  base >= 15 ||
                                  (POINT_BUY_COSTS[base + 1] ?? 99) -
                                    (POINT_BUY_COSTS[base] ?? 0) >
                                    pointBuyCheck.pointsRemaining
                                }
                                onClick={() => handlePointBuyStep(ab, 1)}
                              >
                                +
                              </Button>
                            </div>
                          )}

                          {abilityMethod === "manual" && (
                            <input
                              type="number"
                              min={3}
                              max={18}
                              value={base}
                              aria-label={`Valor manual de ${ABILITY_META[ab].nameEs}`}
                              onChange={(e) =>
                                handleManualAbilityChange(ab, e.target.value)
                              }
                              className="h-7 w-16 rounded-none border border-border bg-background px-2 text-center font-mono text-xs"
                            />
                          )}
                        </div>

                        {/* Background bonus toggles */}
                        <div className="col-span-2 flex items-center justify-center gap-1">
                          {bonusPattern === "two-one" ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleAssignBonusTwoOne(ab, 2)}
                                className={cn(
                                  "rounded-none border px-1.5 py-0.5 font-mono text-[10px]",
                                  bonus === 2
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                                )}
                              >
                                +2
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAssignBonusTwoOne(ab, 1)}
                                className={cn(
                                  "rounded-none border px-1.5 py-0.5 font-mono text-[10px]",
                                  bonus === 1
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                                )}
                              >
                                +1
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleToggleBonusTripleOne(ab)}
                              className={cn(
                                "rounded-none border px-2 py-0.5 font-mono text-[10px]",
                                bonus === 1
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-background text-muted-foreground hover:text-foreground",
                              )}
                            >
                              +1
                            </button>
                          )}
                        </div>

                        {/* Live total + mod */}
                        <div className="col-span-2 flex items-center justify-end gap-1.5 font-mono tabular-nums">
                          <span className="text-xs font-bold text-foreground">
                            {total}
                          </span>
                          <span className="rounded-none border border-border bg-muted/60 px-1.5 py-0.5 text-[10.5px] font-semibold text-primary">
                            {formatMod(mod)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(!abilitiesValid || !bonusValidation.valid) && (
                  <div className="mt-2.5 rounded-none border border-amber-500/45 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                    {!abilitiesValid
                      ? abilityMethod === "point-buy"
                        ? pointBuyCheck.errorEs
                        : abilityMethod === "standard-array"
                          ? standardArrayCheck.errorEs
                          : "Cada atributo base manual debe ser un entero entre 3 y 18."
                      : bonusValidation.errorEs}
                  </div>
                )}
              </section>
            </div>

            {/* Right: Background Selector */}
            <div className="flex flex-col gap-3 lg:col-span-5">
              <section className="rounded-none border border-border bg-card/70 p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Trasfondo
                  </h3>
                  <span className="font-mono text-[10px] text-primary">
                    +{backgroundSpec.startingGold} po base
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {Object.values(BACKGROUND_SPECS).map((bg) => {
                    const selected = bg.id === backgroundSpec.id;
                    return (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() => handleSelectBackground(bg.id)}
                        className={cn(
                          "flex flex-col gap-1 rounded-none border p-2.5 text-left transition-colors",
                          selected
                            ? "border-primary border-l-2 border-l-primary bg-primary/[0.08]"
                            : "border-border bg-background/60 hover:border-foreground/35",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            {bg.nameEs}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {bg.skills.map((s) => SKILL_NAMES_ES[s]).join(" · ")}{" "}
                            · {bg.startingGold} po
                          </span>
                        </div>
                        <p className="text-[10.5px] leading-snug text-muted-foreground">
                          {bg.descriptionEs}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 rounded-none border border-border bg-background/70 p-2.5">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Rasgo de trasfondo: {backgroundSpec.feature.nameEs}
                  </p>
                  <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                    {backgroundSpec.feature.descriptionEs}
                  </p>
                  {originFeatSpec && (
                    <div className="mt-2 rounded-none border border-primary/30 bg-primary/[0.06] px-2 py-1.5">
                      <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
                        Dote de origen: {originFeatSpec.nameEs}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-foreground/85">
                        {originFeatSpec.summaryEs}
                      </p>
                    </div>
                  )}
                  <p className="mt-2 font-mono text-[10.5px] text-emerald-600 dark:text-emerald-400">
                    PG estimados Nv. 1 con CON {finalAbilities.con}: {previewHp}{" "}
                    PG
                  </p>
                </div>
              </section>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="flex flex-col gap-4 lg:col-span-7">
              {/* Skills */}
              <section className="rounded-none border border-border bg-card/70 p-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Habilidades de {classSpec.nameEs}
                  </h3>
                  <span
                    className={cn(
                      "rounded-none border px-2 py-0.5 font-mono text-[10.5px] font-semibold",
                      skillsValid
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                    )}
                  >
                    {chosenSkills.length} / {classSpec.skillChoicesCount}{" "}
                    elegidas
                  </span>
                </div>

                <p className="mb-2.5 text-[11px] text-muted-foreground">
                  Competencias automáticas por origen:{" "}
                  {Array.from(autoGrantedSkills.entries())
                    .map(([sk, source]) => `${SKILL_NAMES_ES[sk]} (${source})`)
                    .join(" · ")}
                </p>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {classSpec.allowedSkills.map((skill) => {
                    const checked = chosenSkills.includes(skill);
                    const autoOrigin = autoGrantedSkills.get(skill);
                    const disabled =
                      !checked &&
                      chosenSkills.length >= classSpec.skillChoicesCount;

                    return (
                      <label
                        key={skill}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-2 rounded-none border px-2.5 py-2 transition-colors",
                          checked
                            ? "border-primary bg-primary/[0.08]"
                            : "border-border bg-background/60 hover:border-foreground/35",
                          disabled && "cursor-not-allowed opacity-50",
                        )}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => handleToggleSkill(skill)}
                            className="size-3.5 rounded-none accent-primary"
                          />
                          <span className="font-medium text-foreground">
                            {SKILL_NAMES_ES[skill]}
                          </span>
                        </span>
                        {autoOrigin && (
                          <span className="rounded-none border border-border bg-muted px-1 py-0.5 font-mono text-[9.5px] text-muted-foreground">
                            Ya otorgada
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>

                {/* Rogue Level-1 Expertise */}
                {classId === "rogue" && (
                  <div className="mt-3 border-t border-border pt-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                        Pericia de Pícaro (doble competencia · máx. 2)
                      </span>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {expertiseSkills.length} / 2
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from(proficientSkillSet).map((skill) => {
                        const isExp = expertiseSkills.includes(skill);
                        const disabled = !isExp && expertiseSkills.length >= 2;
                        return (
                          <button
                            key={skill}
                            type="button"
                            disabled={disabled}
                            onClick={() => handleToggleExpertise(skill)}
                            className={cn(
                              "rounded-none border px-2 py-1 text-[11px] transition-colors disabled:opacity-45",
                              isExp
                                ? "border-amber-500/60 bg-amber-500/15 font-semibold text-amber-700 dark:text-amber-300"
                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {isExp ? "◆ " : "○ "}
                            {SKILL_NAMES_ES[skill]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Fighter Level-1 Fighting Style */}
                {classId === "fighter" && (
                  <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
                    <div>
                      <span className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-primary">
                        Estilo de combate (Guerrero Nv. 1)
                      </span>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {Object.values(FIGHTING_STYLE_SPECS).map((st) => {
                          const active = st.id === fightingStyleId;
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setFightingStyleId(st.id)}
                              className={cn(
                                "flex flex-col gap-0.5 rounded-none border p-2 text-left transition-colors",
                                active
                                  ? "border-primary bg-primary/[0.08]"
                                  : "border-border bg-background/60 hover:border-foreground/35",
                              )}
                            >
                              <span className="font-semibold text-foreground">
                                {st.nameEs}
                              </span>
                              <span className="text-[10px] leading-snug text-muted-foreground">
                                {st.descriptionEs}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Level-1 Weapon Mastery (Fighter, Barbarian, Paladin, Rogue, Ranger) */}
                {maxWeaponMasteries > 0 && (
                  <div className="mt-3 border-t border-border pt-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-primary">
                        Maestría con armas (elegí hasta {maxWeaponMasteries})
                      </span>
                      <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                        {weaponMasteries.length} / {maxWeaponMasteries}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {WEAPON_OPTIONS.map((wId) => {
                        const active = weaponMasteries.includes(wId);
                        const disabled =
                          !active && weaponMasteries.length >= maxWeaponMasteries;
                        const weaponLabel =
                          STANDARD_SHOP_ITEMS[wId]?.nameEs ?? wId;
                        return (
                          <button
                            key={wId}
                            type="button"
                            disabled={disabled}
                            onClick={() => handleToggleWeaponMastery(wId)}
                            className={cn(
                              "rounded-none border px-2 py-1 text-[11px] transition-colors disabled:opacity-45",
                              active
                                ? "border-primary bg-primary/15 font-semibold text-primary"
                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {weaponLabel} ({WEAPON_MASTERY_BY_WEAPON[wId]})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Cleric Level-1 Divine Order */}
                {classId === "cleric" && (
                  <div className="mt-3 border-t border-border pt-3">
                    <span className="mb-1.5 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-primary">
                      Orden divina (Clérigo Nv. 1)
                    </span>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {Object.values(DIVINE_ORDER_SPECS).map((ord) => {
                        const active = ord.id === divineOrder;
                        return (
                          <button
                            key={ord.id}
                            type="button"
                            onClick={() => handleSelectDivineOrder(ord.id)}
                            className={cn(
                              "flex flex-col gap-0.5 rounded-none border p-2 text-left transition-colors",
                              active
                                ? "border-primary bg-primary/[0.08]"
                                : "border-border bg-background/60 hover:border-foreground/35",
                            )}
                          >
                            <span className="font-semibold text-foreground">
                              {ord.nameEs}
                            </span>
                            <span className="text-[10px] leading-snug text-muted-foreground">
                              {ord.descriptionEs}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Elf Racial Cantrip */}
                {(speciesId === "elf" || speciesId === "high_elf") && (
                  <div className="mt-3 border-t border-border pt-3">
                    <span className="mb-1.5 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                      Magia élfica · Truco racial (INT)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {HIGH_ELF_CANTRIP_OPTIONS.map((opt) => {
                        const active = opt.id === highElfCantrip;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setHighElfCantrip(opt.id)}
                            className={cn(
                              "rounded-none border px-2.5 py-1 text-[11px] transition-colors",
                              active
                                ? "border-indigo-500/60 bg-indigo-500/15 font-semibold text-indigo-700 dark:text-indigo-300"
                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Starter Cantrips / Spells */}
              {classSpec.spellcastingAbility && (
                <section className="rounded-none border border-border bg-card/70 p-3.5">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <BookOpenIcon className="size-3.5 text-indigo-500" />
                      <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                        Trucos y conjuros iniciales
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {level1SpellQuota.cantrips > 0
                          ? `Trucos: ${selectedCantripCount}/${level1SpellQuota.cantrips} · `
                          : ""}
                        Nv.1: {selectedLevel1SpellCount}/
                        {level1SpellQuota.spells}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="rounded-none"
                        onClick={() =>
                          setKnownSpells([...startingKit.defaultSpells])
                        }
                      >
                        Sugeridos
                      </Button>
                    </div>
                  </div>

                  <Input
                    value={spellSearch}
                    onChange={(e) => setSpellSearch(e.target.value)}
                    placeholder="Filtrar conjuros por nombre..."
                    className="mb-2.5 h-7 rounded-none border border-border bg-background text-xs"
                  />

                  <div className="flex max-h-[26rem] flex-col gap-3 overflow-y-auto pr-1">
                    {filteredCantrips.length > 0 && (
                      <div>
                        <p className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                          Trucos (Nivel 0)
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {filteredCantrips.map((spell) => {
                            const selected = knownSpells.includes(spell.id);
                            const maxC = Math.max(1, level1SpellQuota.cantrips);
                            const disabled =
                              !selected && selectedCantripCount >= maxC;
                            return (
                              <SpellCard
                                key={spell.id}
                                slug={spell.id}
                                selected={selected}
                                disabled={disabled}
                                footer={
                                  <>
                                    <span className="font-mono text-[10px] text-muted-foreground">
                                      Uso libre
                                    </span>
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant={selected ? "default" : "outline"}
                                      disabled={disabled}
                                      className="rounded-none"
                                      onClick={() => handleToggleSpell(spell)}
                                    >
                                      {selected ? "Elegido ✓" : "Elegir"}
                                    </Button>
                                  </>
                                }
                              />
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {filteredLevel1Spells.length > 0 && (
                      <div>
                        <p className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                          Conjuros de Nivel 1
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {filteredLevel1Spells.map((spell) => {
                            const selected = knownSpells.includes(spell.id);
                            const maxS = Math.max(1, level1SpellQuota.spells);
                            const disabled =
                              !selected && selectedLevel1SpellCount >= maxS;
                            return (
                              <SpellCard
                                key={spell.id}
                                slug={spell.id}
                                selected={selected}
                                disabled={disabled}
                                footer={
                                  <>
                                    <span className="font-mono text-[10px] text-muted-foreground">
                                      Espacio Nv. 1
                                    </span>
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant={selected ? "default" : "outline"}
                                      disabled={disabled}
                                      className="rounded-none"
                                      onClick={() => handleToggleSpell(spell)}
                                    >
                                      {selected ? "Elegido ✓" : "Elegir"}
                                    </Button>
                                  </>
                                }
                              />
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>

            {/* Right: Starting Equipment Kit vs Gold + Final Summary */}
            <div className="flex flex-col gap-3 lg:col-span-5">
              <section className="rounded-none border border-border bg-card/70 p-3.5">
                <h3 className="mb-2.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Equipo inicial y oro (po)
                </h3>

                <div className="mb-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEquipmentChoice("kit")}
                    className={cn(
                      "flex flex-col gap-1 rounded-none border p-2.5 text-left",
                      equipmentChoice === "kit"
                        ? "border-primary border-l-2 border-l-primary bg-primary/[0.08]"
                        : "border-border bg-background/60 hover:border-foreground/35",
                    )}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                      <SwordsIcon className="size-3.5 text-primary" />
                      <span>Kit de clase</span>
                    </div>
                    <span className="text-[10.5px] text-muted-foreground">
                      Arma, armadura permitida y {kitGoldPo} po
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEquipmentChoice("light-gold")}
                    className={cn(
                      "flex flex-col gap-1 rounded-none border p-2.5 text-left",
                      equipmentChoice === "light-gold"
                        ? "border-primary border-l-2 border-l-primary bg-primary/[0.08]"
                        : "border-border bg-background/60 hover:border-foreground/35",
                    )}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                      <CoinsIcon className="size-3.5 text-amber-500" />
                      <span>Ligero + {lightGoldPo} po</span>
                    </div>
                    <span className="text-[10.5px] text-muted-foreground">
                      Sin armadura inicial; +{LIGHT_EQUIPMENT_BONUS_GOLD} po extra para comprar en Tienda
                    </span>
                  </button>
                </div>

                {equipmentChoice === "kit" ? (
                  <div className="flex flex-col gap-2.5">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-foreground">
                        Arma principal
                      </span>
                      <select
                        value={startingWeaponId}
                        onChange={(e) =>
                          setStartingWeaponId(
                            e.target.value as StandardWeaponId,
                          )
                        }
                        className="h-8 rounded-none border border-border bg-background px-2 text-xs"
                      >
                        {WEAPON_OPTIONS.map((wId) => {
                          const item = STANDARD_SHOP_ITEMS[wId];
                          const proficient = isWeaponProficientForClass(
                            classId,
                            classId === "cleric" ? divineOrder : null,
                            wId,
                          );
                          return (
                            <option key={wId} value={wId}>
                              {item?.nameEs ?? wId}
                              {proficient ? "" : " · sin competencia"}
                            </option>
                          );
                        })}
                      </select>
                      {!isWeaponProficientForClass(
                        classId,
                        classId === "cleric" ? divineOrder : null,
                        startingWeaponId,
                      ) && (
                        <span className="text-[10px] text-amber-600 dark:text-amber-400">
                          Sin competencia con esta arma: no sumás el bonificador
                          de competencia al ataque (Orden divina Protector suma
                          las marciales).
                        </span>
                      )}
                    </label>

                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-foreground">
                        Armadura inicial
                      </span>
                      <select
                        value={startingArmorId ?? ""}
                        onChange={(e) =>
                          setStartingArmorId(e.target.value || null)
                        }
                        className="h-8 rounded-none border border-border bg-background px-2 text-xs"
                      >
                        <option value="">Sin armadura (CA 10 + DES)</option>
                        {allowedArmors.map((armor) => (
                          <option key={armor.id} value={armor.id}>
                            {armor.nameEs} (CA base {armor.baseAc})
                          </option>
                        ))}
                      </select>
                    </label>

                    {canUseShield && (
                      <label className="flex cursor-pointer items-center justify-between rounded-none border border-border bg-background/60 px-2.5 py-2">
                        <span className="flex items-center gap-2 text-[11px] font-medium">
                          <ShieldIcon className="size-3.5 text-sky-500" />
                          Equipar Escudo (+2 CA)
                        </span>
                        <input
                          type="checkbox"
                          checked={shieldEquipped}
                          onChange={(e) => setShieldEquipped(e.target.checked)}
                          className="size-3.5 rounded-none accent-primary"
                        />
                      </label>
                    )}

                    <div className="rounded-none border border-border/70 bg-background/60 p-2 text-[10.5px] text-muted-foreground">
                      <span className="font-medium text-foreground">
                        Incluido en el paquete:
                      </span>{" "}
                      {[
                        ...startingKit.extraItems.map(
                          (i) => `${i.name} ×${i.quantity}`,
                        ),
                        "Raciones de viaje ×3",
                      ].join(", ")}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-none border border-amber-500/35 bg-amber-500/[0.06] p-2.5 text-[11px] text-muted-foreground">
                    <p className="font-semibold text-foreground">
                      Bolsa inicial: {startingGoldPo} po (piezas de oro)
                    </p>
                    <p className="mt-1">
                      Comenzás con Daga, tus enseres básicos de{" "}
                      {classSpec.nameEs} y toda tu bolsa de{" "}
                      <strong className="text-foreground">
                        {startingGoldPo} po
                      </strong>{" "}
                      lista para comprar equipamiento en la Tienda al iniciar la
                      campaña.
                    </p>
                  </div>
                )}
              </section>

              {/* Final Build Preview */}
              <section className="rounded-none border border-border bg-card/85 p-3.5">
                <h3 className="mb-2 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Resumen del personaje
                </h3>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-none border border-border bg-background/70 p-2">
                    <span className="text-[10px] uppercase text-muted-foreground">
                      PG Máx
                    </span>
                    <p className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                      {previewHp}
                    </p>
                  </div>
                  <div className="rounded-none border border-border bg-background/70 p-2">
                    <span className="text-[10px] uppercase text-muted-foreground">
                      CA
                    </span>
                    <p className="font-mono text-sm font-bold text-sky-600 dark:text-sky-400">
                      {previewAc}
                    </p>
                  </div>
                  <div className="rounded-none border border-border bg-background/70 p-2">
                    <span className="text-[10px] uppercase text-muted-foreground">
                      Oro
                    </span>
                    <p className="font-mono text-sm font-bold text-amber-600 dark:text-amber-400">
                      {startingGoldPo} po
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  {name.trim() || "Sin nombre"} · {speciesSpec.nameEs} ·{" "}
                  {classSpec.nameEs} Nv. 1 · {backgroundSpec.nameEs}
                </p>
                {!dryRunResult.ok && (
                  <div className="mt-2 flex items-start gap-1.5 rounded-none border border-rose-500/40 bg-rose-500/10 p-2 text-[11px] text-rose-700 dark:text-rose-300">
                    <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
                    <span>{dryRunResult.messageEs}</span>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {submitError && (
          <div className="mt-3 rounded-none border border-rose-500/45 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
            {submitError}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-card/85 px-5 py-3">
        <div>
          {step > 1 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-none"
              disabled={busy || submitting}
              onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
            >
              <ArrowLeftIcon className="size-3.5" />
              Anterior
            </Button>
          ) : inline ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-none"
              disabled={busy || submitting}
              onClick={onClose}
            >
              Cancelar
            </Button>
          ) : (
            <Dialog.Close
              render={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-none"
                  disabled={busy || submitting}
                >
                  Cancelar
                </Button>
              }
            />
          )}
        </div>

        <div className="flex items-center gap-2">
          {step < 3 ? (
            <Button
              type="button"
              size="sm"
              className="rounded-none"
              disabled={
                (step === 1 && !step1Valid) || (step === 2 && !step2Valid)
              }
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
            >
              Siguiente
              <ArrowRightIcon className="size-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="rounded-none"
              disabled={busy || submitting || !dryRunResult.ok}
              onClick={() => void handleConfirmSubmit()}
            >
              <CheckIcon className="size-3.5" />
              {submitting || busy
                ? "Guardando..."
                : isEditing
                  ? "Guardar cambios"
                  : "Confirmar personaje"}
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

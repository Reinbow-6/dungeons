"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  ASI_LEVELS,
  CLASS_PROGRESSION_SPECS,
  CORE_SPELLS_521,
  SRD_FEATS_521,
  canCharacterLevelUp,
  getAbilityModifier,
  getDefaultSubclassId,
  getNewSpellsCountOnLevelUp,
  getProficiencyBonus,
  getSubclassesForClass,
  getXpForNextLevel,
  inferCharacterClassId,
  type Ability,
  type Character,
  type CharacterClassId,
  type Skill,
  type SrdFeatId,
} from "@dungeons/rules";
import { getSpell, listSpells, spellDisplayName } from "@dungeons/srd";
import {
  ArrowUpCircleIcon,
  BookOpenIcon,
  CheckIcon,
  DicesIcon,
  HeartPulseIcon,
  InfoIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface LevelUpConfirmPayload {
  actorId: string;
  hpMethod: "average" | "roll";
  asiIncreases?: Partial<Record<Ability, number>>;
  featId?: string;
  featAbilityIncrease?: Ability;
  subclassId?: string;
  fightingStyleId?: "defense" | "dueling" | "archery" | "great_weapon_fighting";
  expertiseSkills?: Skill[];
  bonusSkills?: Skill[];
  invocations?: string[];
  metamagic?: string[];
  learnSpells?: string[];
  milestone?: boolean;
}

const LV2_FIGHTING_STYLES: ReadonlyArray<{
  id: "defense" | "dueling" | "archery" | "great_weapon_fighting";
  nameEs: string;
}> = [
  { id: "defense", nameEs: "Defensa (+1 CA con armadura)" },
  { id: "dueling", nameEs: "Duelista (+2 daño a una mano)" },
  { id: "archery", nameEs: "Tiro con arco (+2 ataque a distancia)" },
  { id: "great_weapon_fighting", nameEs: "Armas grandes (1–2 cuentan como 3)" },
];

const EXPERTISE_SKILL_OPTIONS: ReadonlyArray<{ id: Skill; labelEs: string }> = [
  { id: "perception", labelEs: "Percepción" },
  { id: "stealth", labelEs: "Sigilo" },
  { id: "investigation", labelEs: "Investigación" },
  { id: "arcana", labelEs: "Conocimiento arcano" },
  { id: "persuasion", labelEs: "Persuasión" },
  { id: "athletics", labelEs: "Atletismo" },
  { id: "insight", labelEs: "Perspicacia" },
  { id: "survival", labelEs: "Supervivencia" },
];

const INVOCATION_OPTIONS = [
  { id: "agonizing_blast", labelEs: "Explosión agonizante (+CAR en Descarga)" },
  { id: "armor_of_shadows", labelEs: "Armadura de sombras" },
  { id: "devils_sight", labelEs: "Vista del diablo (36 m)" },
] as const;

const METAMAGIC_OPTIONS = [
  { id: "quickened_spell", labelEs: "Conjuro acelerado (2 pts)" },
  { id: "empowered_spell", labelEs: "Conjuro potenciado (1 pt)" },
  { id: "careful_spell", labelEs: "Conjuro cuidadoso (1 pt)" },
] as const;

export interface LevelUpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  character: Character | null;
  busy?: boolean;
  canUseMilestone?: boolean;
  inline?: boolean;
  onConfirm: (payload: LevelUpConfirmPayload) => Promise<void>;
}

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

type AsiDistributionMode = "plus-two" | "plus-one-one";
type ProgressionChoiceTab = "asi" | "feat";

interface LearnableSpellOption {
  id: string;
  nameEs: string;
  level: number;
  summaryEs: string;
  isCoreEngine: boolean;
}

function formatMod(mod: number): string {
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

export function getLearnableSpells(params: {
  classId: CharacterClassId;
  maxSlotLevel: number;
  alreadyKnown: readonly string[];
  includeCantrips: boolean;
  includeLeveled: boolean;
}): LearnableSpellOption[] {
  const knownSet = new Set(params.alreadyKnown.map((s) => s.toLowerCase()));
  const options: LearnableSpellOption[] = [];
  const seen = new Set<string>();

  for (const sp of listSpells()) {
    if (!sp.classes.includes(params.classId)) continue;
    if (knownSet.has(sp.index.toLowerCase())) continue;
    if (sp.level === 0 && !params.includeCantrips) continue;
    if (sp.level > 0 && (!params.includeLeveled || sp.level > params.maxSlotLevel)) {
      continue;
    }
    const core = CORE_SPELLS_521[sp.index];
    seen.add(sp.index);
    options.push({
      id: sp.index,
      nameEs: spellDisplayName(sp.index),
      level: sp.level,
      summaryEs: core?.summaryEs ?? sp.descriptionEs,
      isCoreEngine: Boolean(core),
    });
  }

  for (const core of Object.values(CORE_SPELLS_521)) {
    if (seen.has(core.id) || knownSet.has(core.id.toLowerCase())) continue;
    const srdEntry = getSpell(core.id);
    if (!srdEntry || !srdEntry.classes.includes(params.classId)) continue;
    if (core.level === 0 && !params.includeCantrips) continue;
    if (
      core.level > 0 &&
      (!params.includeLeveled || core.level > params.maxSlotLevel)
    ) {
      continue;
    }
    options.push({
      id: core.id,
      nameEs: spellDisplayName(core.id),
      level: core.level,
      summaryEs: core.summaryEs,
      isCoreEngine: true,
    });
  }

  return options.sort((a, b) => {
    if (a.level !== b.level) return a.level - b.level;
    if (a.isCoreEngine !== b.isCoreEngine) return a.isCoreEngine ? -1 : 1;
    return a.nameEs.localeCompare(b.nameEs, "es");
  });
}

function pickInitialAsiMode(character: Character): {
  mode: AsiDistributionMode;
  increases: Partial<Record<Ability, number>>;
} {
  const classId = inferCharacterClassId(character);
  const primaries = classId
    ? CLASS_PROGRESSION_SPECS[classId].primaryAbilities
    : [];
  const candidates: Ability[] = [...primaries, "con", ...ABILITY_ORDER];
  const plusTwoTarget = candidates.find(
    (ab) => character.abilities[ab] <= 18,
  );
  if (plusTwoTarget) {
    return { mode: "plus-two", increases: { [plusTwoTarget]: 2 } };
  }
  const oneTargets = ABILITY_ORDER.filter(
    (ab) => character.abilities[ab] <= 19,
  ).slice(0, 2);
  if (oneTargets.length === 2) {
    return {
      mode: "plus-one-one",
      increases: { [oneTargets[0]!]: 1, [oneTargets[1]!]: 1 },
    };
  }
  return { mode: "plus-two", increases: {} };
}

export function LevelUpDialog({
  open,
  onOpenChange,
  character,
  busy = false,
  canUseMilestone = true,
  inline = false,
  onConfirm,
}: LevelUpDialogProps) {
  if (!character) return null;

  const content = (
    <LevelUpContent
      key={`${character.id}:${character.level}`}
      character={character}
      busy={busy}
      canUseMilestone={canUseMilestone}
      inline={inline}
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
        aria-labelledby="level-up-dialog-title"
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
          aria-labelledby="level-up-dialog-title"
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(95vw,52rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-background text-xs text-foreground shadow-2xl outline-none transition-all duration-200 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0"
        >
          {content}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function LevelUpContent({
  character,
  busy,
  canUseMilestone,
  inline,
  onClose,
  onConfirm,
}: {
  character: Character;
  busy: boolean;
  canUseMilestone: boolean;
  inline: boolean;
  onClose: () => void;
  onConfirm: (payload: LevelUpConfirmPayload) => Promise<void>;
}) {
  const currentLevel = character.level;
  const isMaxLevel = currentLevel >= 20;
  const targetLevel = Math.min(20, currentLevel + 1);
  const currentXp = character.xp ?? 0;
  const requiredXp = getXpForNextLevel(currentLevel);
  const hasEnoughXp = canCharacterLevelUp(character);

  const classId = inferCharacterClassId(character);
  const classSpec = classId ? CLASS_PROGRESSION_SPECS[classId] : null;
  const hitDie = character.hitDice?.die ?? classSpec?.hitDie ?? "d8";
  const hitDieSides = Number(hitDie.slice(1));
  const avgDieValue = Math.floor(hitDieSides / 2) + 1;

  const asiLevels = (classSpec?.asiLevels ?? ASI_LEVELS) as readonly number[];
  const isAsiLevel = asiLevels.includes(targetLevel);
  const existingFeatureIds = React.useMemo(
    () => new Set((character.features ?? []).map((f) => f.id)),
    [character.features],
  );

  const [hpMethod, setHpMethod] = React.useState<"average" | "roll">("average");
  const [milestone, setMilestone] = React.useState<boolean>(false);

  const initialAsi = React.useMemo(
    () => pickInitialAsiMode(character),
    [character],
  );
  const [progressionTab, setProgressionTab] =
    React.useState<ProgressionChoiceTab>("asi");
  const [asiMode, setAsiMode] = React.useState<AsiDistributionMode>(
    initialAsi.mode,
  );
  const [asiIncreases, setAsiIncreases] = React.useState<
    Partial<Record<Ability, number>>
  >(initialAsi.increases);

  const firstAvailableFeat = React.useMemo(() => {
    return (
      Object.values(SRD_FEATS_521).find((f) => !existingFeatureIds.has(f.id))
        ?.id ?? null
    );
  }, [existingFeatureIds]);

  const [selectedFeatId, setSelectedFeatId] = React.useState<SrdFeatId | null>(
    firstAvailableFeat,
  );
  const [featAbilityIncrease, setFeatAbilityIncrease] = React.useState<
    Ability | undefined
  >(() => {
    if (!firstAvailableFeat) return undefined;
    const choices = SRD_FEATS_521[firstAvailableFeat].abilityChoices;
    return choices?.find((ab) => character.abilities[ab] < 20);
  });

  const [selectedSpells, setSelectedSpells] = React.useState<string[]>([]);
  const [spellSearch, setSpellSearch] = React.useState<string>("");
  const subclassOptions = React.useMemo(
    () => (classId ? getSubclassesForClass(classId) : []),
    [classId],
  );
  const [selectedSubclassId, setSelectedSubclassId] = React.useState<string>(
    () => (classId ? getDefaultSubclassId(classId) : ""),
  );
  const [selectedFightingStyle, setSelectedFightingStyle] = React.useState<
    "defense" | "dueling" | "archery" | "great_weapon_fighting"
  >("defense");
  const [selectedExpertise, setSelectedExpertise] = React.useState<Skill[]>([]);
  const [selectedInvocations, setSelectedInvocations] = React.useState<string[]>(
    ["agonizing_blast"],
  );
  const [selectedMetamagic, setSelectedMetamagic] = React.useState<string[]>([
    "quickened_spell",
  ]);
  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const lv2ExpertiseMax =
    targetLevel === 2
      ? classId === "bard"
        ? 2
        : classId === "ranger" || classId === "wizard"
          ? 1
          : 0
      : 0;

  const selectedFeat = selectedFeatId ? SRD_FEATS_521[selectedFeatId] : null;

  // Effective abilities preview after ASI or Feat
  const nextAbilities = React.useMemo(() => {
    const out = { ...character.abilities };
    if (isAsiLevel) {
      if (progressionTab === "asi") {
        for (const ab of ABILITY_ORDER) {
          const inc = asiIncreases[ab] ?? 0;
          out[ab] = Math.min(20, out[ab] + inc);
        }
      } else if (
        progressionTab === "feat" &&
        selectedFeat?.abilityChoices &&
        featAbilityIncrease &&
        selectedFeat.abilityChoices.includes(featAbilityIncrease)
      ) {
        out[featAbilityIncrease] = Math.min(20, out[featAbilityIncrease] + 1);
      }
    }
    return out;
  }, [
    character.abilities,
    isAsiLevel,
    progressionTab,
    asiIncreases,
    selectedFeat,
    featAbilityIncrease,
  ]);

  // Live HP gain breakdown matching packages/rules/src/progression.ts
  const conModBefore = getAbilityModifier(character.abilities.con);
  const conModAfter = getAbilityModifier(nextAbilities.con);
  const avgPerLevelGain = Math.max(1, avgDieValue + conModAfter);
  const retroactiveConBonus =
    conModAfter > conModBefore
      ? (conModAfter - conModBefore) * currentLevel
      : 0;
  const hadToughBefore = existingFeatureIds.has("tough");
  const gainedToughNow =
    isAsiLevel && progressionTab === "feat" && selectedFeatId === "tough";
  const toughHpBonus = gainedToughNow
    ? 2 * targetLevel
    : hadToughBefore
      ? 2
      : 0;
  const hasDwarvenToughness =
    character.speciesId === "dwarf" ||
    character.speciesId === "hill_dwarf" ||
    existingFeatureIds.has("dwarven_toughness");
  const speciesHpBonus = hasDwarvenToughness ? 1 : 0;
  const totalAverageHpGain =
    avgPerLevelGain + retroactiveConBonus + toughHpBonus + speciesHpBonus;

  // Proficiency & Features & Spell Slots
  const pbBefore = getProficiencyBonus(currentLevel);
  const pbAfter = getProficiencyBonus(targetLevel);
  const gainedClassFeatures = classSpec?.featuresByLevel[targetLevel] ?? [];

  const prevSlots = classSpec?.spellSlotsByLevel[currentLevel] ?? {};
  const nextSlots = classSpec?.spellSlotsByLevel[targetLevel] ?? {};
  const slotLevels = Array.from(
    new Set([...Object.keys(prevSlots), ...Object.keys(nextSlots)]),
  ).sort((a, b) => Number(a) - Number(b));

  const isSpellcaster = Boolean(
    classSpec?.spellcastingAbility ||
      character.spellcastingAbility ||
      Object.keys(character.spellSlots).length > 0,
  );
  const spellQuota =
    classId && isSpellcaster
      ? getNewSpellsCountOnLevelUp(classId, currentLevel, targetLevel)
      : { newCantrips: 0, newSpells: 0 };

  const maxSlotLevel = slotLevels.reduce((max, key) => {
    const count = nextSlots[key] ?? 0;
    return count > 0 ? Math.max(max, Number(key)) : max;
  }, 1);

  const learnableSpells =
    !classId ||
    !isSpellcaster ||
    (spellQuota.newCantrips === 0 && spellQuota.newSpells === 0)
      ? []
      : getLearnableSpells({
          classId,
          maxSlotLevel,
          alreadyKnown: character.knownSpells ?? [],
          includeCantrips: spellQuota.newCantrips > 0,
          includeLeveled: spellQuota.newSpells > 0,
        });

  const selectedCantripCount = selectedSpells.filter((id) => {
    const found = learnableSpells.find((s) => s.id === id);
    return found?.level === 0;
  }).length;
  const selectedLeveledCount = selectedSpells.filter((id) => {
    const found = learnableSpells.find((s) => s.id === id);
    return found ? found.level > 0 : false;
  }).length;

  // ASI validation
  const asiEntries = Object.entries(asiIncreases).filter(
    ([, v]) => typeof v === "number" && v > 0,
  ) as Array<[Ability, number]>;
  const asiSum = asiEntries.reduce((acc, [, v]) => acc + v, 0);
  const asiValid =
    !isAsiLevel ||
    (progressionTab === "asi"
      ? asiSum === 2 &&
        asiEntries.every(([ab, d]) => character.abilities[ab] + d <= 20)
      : Boolean(
          selectedFeatId && !existingFeatureIds.has(selectedFeatId),
        ));

  const xpRequirementMet = hasEnoughXp || (canUseMilestone && milestone);
  const canConfirm = !isMaxLevel && xpRequirementMet && asiValid;

  const xpPercent =
    requiredXp && requiredXp > 0
      ? Math.min(100, Math.round((currentXp / requiredXp) * 100))
      : 100;

  function handleChangeAsiMode(nextMode: AsiDistributionMode) {
    setAsiMode(nextMode);
    if (nextMode === "plus-two") {
      const target = ABILITY_ORDER.find(
        (ab) => character.abilities[ab] <= 18,
      );
      setAsiIncreases(target ? { [target]: 2 } : {});
    } else {
      const targets = ABILITY_ORDER.filter(
        (ab) => character.abilities[ab] <= 19,
      ).slice(0, 2);
      const next: Partial<Record<Ability, number>> = {};
      for (const ab of targets) next[ab] = 1;
      setAsiIncreases(next);
    }
  }

  function handleSelectPlusTwo(ab: Ability) {
    if (character.abilities[ab] + 2 > 20) return;
    setAsiIncreases({ [ab]: 2 });
  }

  function handleTogglePlusOne(ab: Ability) {
    if (character.abilities[ab] + 1 > 20) return;
    setAsiIncreases((prev) => {
      const next = { ...prev };
      if (next[ab] === 1) {
        delete next[ab];
        return next;
      }
      const activeCount = ABILITY_ORDER.filter((k) => next[k] === 1).length;
      if (activeCount >= 2) return prev;
      next[ab] = 1;
      return next;
    });
  }

  function handleSelectFeat(featId: SrdFeatId) {
    if (existingFeatureIds.has(featId)) return;
    setSelectedFeatId(featId);
    const choices = SRD_FEATS_521[featId].abilityChoices;
    setFeatAbilityIncrease(
      choices?.find((ab) => character.abilities[ab] < 20),
    );
  }

  function handleToggleLearnSpell(option: LearnableSpellOption) {
    setSelectedSpells((prev) => {
      if (prev.includes(option.id)) {
        return prev.filter((id) => id !== option.id);
      }
      if (option.level === 0) {
        if (selectedCantripCount >= spellQuota.newCantrips) return prev;
      } else if (selectedLeveledCount >= spellQuota.newSpells) {
        return prev;
      }
      return [...prev, option.id];
    });
  }

  async function handleSubmit() {
    if (!canConfirm || busy || submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const payload: LevelUpConfirmPayload = {
        actorId: character.id,
        hpMethod,
        ...(canUseMilestone && milestone && !hasEnoughXp
          ? { milestone: true }
          : {}),
      };

      if (isAsiLevel) {
        if (progressionTab === "asi") {
          payload.asiIncreases = asiIncreases;
        } else if (selectedFeatId) {
          payload.featId = selectedFeatId;
          if (
            selectedFeat?.abilityChoices &&
            featAbilityIncrease &&
            character.abilities[featAbilityIncrease] < 20
          ) {
            payload.featAbilityIncrease = featAbilityIncrease;
          }
        }
      }

      if (selectedSpells.length > 0) {
        payload.learnSpells = selectedSpells;
      }
      if (targetLevel === 3 && selectedSubclassId) {
        payload.subclassId = selectedSubclassId;
      }
      if (
        targetLevel === 2 &&
        (classId === "paladin" || classId === "ranger")
      ) {
        payload.fightingStyleId = selectedFightingStyle;
      }
      if (lv2ExpertiseMax > 0 && selectedExpertise.length > 0) {
        payload.expertiseSkills = selectedExpertise.slice(0, lv2ExpertiseMax);
      }
      if (targetLevel === 2 && classId === "warlock" && selectedInvocations.length > 0) {
        payload.invocations = selectedInvocations;
      }
      if (targetLevel === 2 && classId === "sorcerer" && selectedMetamagic.length > 0) {
        payload.metamagic = selectedMetamagic;
      }

      await onConfirm(payload);
      onClose();
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : "No se pudo completar la subida de nivel.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const normalizedSearch = spellSearch.trim().toLowerCase();
  const visibleSpells = learnableSpells.filter(
    (sp) =>
      !normalizedSearch ||
      sp.nameEs.toLowerCase().includes(normalizedSearch) ||
      sp.id.includes(normalizedSearch),
  );

  return (
    <>
      {/* Header */}
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-card/90 px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ArrowUpCircleIcon className="size-4 text-primary" />
            {inline ? (
              <h2
                id="level-up-dialog-title"
                className="font-serif text-base font-semibold tracking-tight text-foreground"
              >
                Subir de nivel · {character.name}
              </h2>
            ) : (
              <Dialog.Title
                id="level-up-dialog-title"
                className="font-serif text-base font-semibold tracking-tight text-foreground"
              >
                Subir de nivel · {character.name}
              </Dialog.Title>
            )}
          </div>
          {inline ? (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {character.className} ({character.species}) ·{" "}
              {isMaxLevel
                ? "Nivel máximo alcanzado (20)"
                : `Nivel ${currentLevel} → Nivel ${targetLevel}`}
            </p>
          ) : (
            <Dialog.Description className="mt-0.5 text-[11px] text-muted-foreground">
              {character.className} ({character.species}) ·{" "}
              {isMaxLevel
                ? "Nivel máximo alcanzado (20)"
                : `Nivel ${currentLevel} → Nivel ${targetLevel}`}
            </Dialog.Description>
          )}
        </div>
        {inline ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Cerrar subida de nivel"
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
                aria-label="Cerrar subida de nivel"
                className="rounded-none border border-border/70 text-muted-foreground hover:text-foreground"
              >
                <XIcon className="size-4" />
              </Button>
            }
          />
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <div className="flex flex-col gap-4">
          {/* XP Progress vs Threshold */}
          <section className="rounded-none border border-border bg-card/75 p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Experiencia (PX)
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                {requiredXp !== null
                  ? `${currentXp.toLocaleString("es-AR")} / ${requiredXp.toLocaleString("es-AR")} PX`
                  : `${currentXp.toLocaleString("es-AR")} PX (Máx.)`}
              </span>
            </div>

            <div className="h-2.5 w-full rounded-none border border-border bg-background">
              <div
                className={cn(
                  "h-full transition-all",
                  hasEnoughXp ? "bg-emerald-500" : "bg-amber-500",
                )}
                style={{ width: `${xpPercent}%` }}
              />
            </div>

            {!isMaxLevel && !hasEnoughXp && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-none border border-amber-500/45 bg-amber-500/10 px-3 py-2">
                <span className="text-[11px] text-amber-800 dark:text-amber-300">
                  Faltan{" "}
                  <strong className="font-mono">
                    {((requiredXp ?? 0) - currentXp).toLocaleString("es-AR")}
                  </strong>{" "}
                  PX para el umbral oficial de Nivel {targetLevel}.
                </span>
                {canUseMilestone && (
                  <label className="flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={milestone}
                      onChange={(e) => setMilestone(e.target.checked)}
                      className="size-3.5 rounded-none accent-primary"
                    />
                    <span>Subir por Hito (Milestone)</span>
                  </label>
                )}
              </div>
            )}
          </section>

          {!isMaxLevel && (
            <>
              {/* HP Method + Key Stats Preview */}
              <section className="rounded-none border border-border bg-card/75 p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <HeartPulseIcon className="size-3.5 text-rose-500" />
                    <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Puntos de golpe (Dado {hitDie})
                    </h3>
                  </div>
                  <span className="font-mono text-[10.5px] text-muted-foreground">
                    Competencia: +{pbBefore}
                    {pbAfter !== pbBefore ? ` → +${pbAfter}` : ""} · DG:{" "}
                    {targetLevel}
                    {hitDie}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setHpMethod("average")}
                    className={cn(
                      "flex flex-col gap-1 rounded-none border p-3 text-left transition-colors",
                      hpMethod === "average"
                        ? "border-primary border-l-2 border-l-primary bg-primary/[0.08]"
                        : "border-border bg-background/60 hover:border-foreground/35",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-foreground">
                        Promedio fijo
                      </span>
                      <span className="rounded-none border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                        +{totalAverageHpGain} PG
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {avgDieValue} (promedio de {hitDie}) +{" "}
                      {formatMod(conModAfter)} CON
                      {retroactiveConBonus > 0
                        ? ` + ${retroactiveConBonus} CON retroactivo`
                        : ""}
                      {toughHpBonus > 0 ? ` + ${toughHpBonus} Duro` : ""}
                      {speciesHpBonus > 0
                        ? ` + ${speciesHpBonus} Robustez`
                        : ""}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHpMethod("roll")}
                    className={cn(
                      "flex flex-col gap-1 rounded-none border p-3 text-left transition-colors",
                      hpMethod === "roll"
                        ? "border-primary border-l-2 border-l-primary bg-primary/[0.08]"
                        : "border-border bg-background/60 hover:border-foreground/35",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-semibold text-foreground">
                        <DicesIcon className="size-3.5 text-primary" />
                        Tirar dado (1{hitDie})
                      </span>
                      <span className="rounded-none border border-border bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-foreground">
                        1–{hitDieSides} + {formatMod(conModAfter)}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      El motor tira 1{hitDie} al confirmar (mínimo 1 PG por
                      nivel + bonos de CON/Duro/especie).
                    </p>
                  </button>
                </div>
              </section>

              {/* ASI / Feat Picker when targetLevel is in the class's asiLevels */}
              {isAsiLevel && (
                <section className="rounded-none border border-border bg-card/75 p-3.5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <SparklesIcon className="size-3.5 text-amber-500" />
                      <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                        Mejora de Nivel {targetLevel} (ASI o Dote)
                      </h3>
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setProgressionTab("asi")}
                        className={cn(
                          "rounded-none border px-2.5 py-1 text-[11px] font-medium",
                          progressionTab === "asi"
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Mejora de atributos (+2)
                      </button>
                      <button
                        type="button"
                        onClick={() => setProgressionTab("feat")}
                        className={cn(
                          "rounded-none border px-2.5 py-1 text-[11px] font-medium",
                          progressionTab === "feat"
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Elegir Dote (SRD 5.2.1)
                      </button>
                    </div>
                  </div>

                  {progressionTab === "asi" ? (
                    <div className="flex flex-col gap-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-muted-foreground">
                          Repartí +2 puntos sin superar el límite de 20.
                        </span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => handleChangeAsiMode("plus-two")}
                            className={cn(
                              "rounded-none border px-2 py-0.5 font-mono text-[10.5px]",
                              asiMode === "plus-two"
                                ? "border-primary bg-primary/15 text-primary"
                                : "border-border bg-background text-muted-foreground",
                            )}
                          >
                            +2 a uno
                          </button>
                          <button
                            type="button"
                            onClick={() => handleChangeAsiMode("plus-one-one")}
                            className={cn(
                              "rounded-none border px-2 py-0.5 font-mono text-[10.5px]",
                              asiMode === "plus-one-one"
                                ? "border-primary bg-primary/15 text-primary"
                                : "border-border bg-background text-muted-foreground",
                            )}
                          >
                            +1 / +1 a dos
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {ABILITY_ORDER.map((ab) => {
                          const current = character.abilities[ab];
                          const delta = asiIncreases[ab] ?? 0;
                          const after = Math.min(20, current + delta);
                          const maxed =
                            asiMode === "plus-two"
                              ? current + 2 > 20
                              : current + 1 > 20;
                          const isSelected = delta > 0;
                          const disabled =
                            !isSelected &&
                            (maxed ||
                              (asiMode === "plus-one-one" && asiSum >= 2));

                          return (
                            <button
                              key={ab}
                              type="button"
                              disabled={disabled}
                              onClick={() =>
                                asiMode === "plus-two"
                                  ? handleSelectPlusTwo(ab)
                                  : handleTogglePlusOne(ab)
                              }
                              className={cn(
                                "flex flex-col gap-1 rounded-none border p-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                                isSelected
                                  ? "border-primary bg-primary/[0.08]"
                                  : "border-border bg-background/60 hover:border-foreground/35",
                              )}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-mono text-[11px] font-bold">
                                  {ABILITY_META[ab].shortEs}
                                </span>
                                <span className="font-mono text-[10.5px] text-primary">
                                  {isSelected
                                    ? `+${delta}`
                                    : current >= 20
                                      ? "Máx. 20"
                                      : "—"}
                                </span>
                              </div>
                              <div className="font-mono text-xs tabular-nums">
                                {current}
                                {isSelected ? (
                                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                    {" "}
                                    → {after} ({formatMod(getAbilityModifier(after))})
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">
                                    {" "}
                                    ({formatMod(getAbilityModifier(current))})
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {Object.values(SRD_FEATS_521).map((feat) => {
                          const alreadyOwned = existingFeatureIds.has(feat.id);
                          const selected = selectedFeatId === feat.id;
                          return (
                            <button
                              key={feat.id}
                              type="button"
                              disabled={alreadyOwned}
                              onClick={() => handleSelectFeat(feat.id)}
                              className={cn(
                                "flex flex-col gap-1 rounded-none border p-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                                selected
                                  ? "border-primary border-l-2 border-l-primary bg-primary/[0.08]"
                                  : "border-border bg-background/60 hover:border-foreground/35",
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-foreground">
                                  {feat.nameEs}
                                </span>
                                <span className="rounded-none border border-border bg-muted px-1 py-0.5 font-mono text-[9.5px] uppercase text-muted-foreground">
                                  {alreadyOwned
                                    ? "Ya adquirida"
                                    : feat.category === "origin"
                                      ? "Origen"
                                      : "General"}
                                </span>
                              </div>
                              <p className="text-[10.5px] text-primary">
                                {feat.summaryEs}
                              </p>
                              <p className="text-[10.5px] leading-snug text-muted-foreground">
                                {feat.descriptionEs}
                              </p>
                            </button>
                          );
                        })}
                      </div>

                      {selectedFeat?.abilityChoices && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-none border border-border bg-background/70 px-3 py-2">
                          <span className="text-[11px] font-medium text-foreground">
                            Bono +1 de {selectedFeat.nameEs}:
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {selectedFeat.abilityChoices.map((ab) => {
                              const maxed = character.abilities[ab] >= 20;
                              const active = featAbilityIncrease === ab;
                              return (
                                <button
                                  key={ab}
                                  type="button"
                                  disabled={maxed}
                                  onClick={() => setFeatAbilityIncrease(ab)}
                                  className={cn(
                                    "rounded-none border px-2 py-0.5 font-mono text-[10.5px] disabled:opacity-45",
                                    active
                                      ? "border-primary bg-primary text-primary-foreground"
                                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                                  )}
                                >
                                  {ABILITY_META[ab].shortEs} (
                                  {character.abilities[ab]} →{" "}
                                  {Math.min(20, character.abilities[ab] + 1)})
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Level 2 class choices */}
              {targetLevel === 2 &&
                (classId === "paladin" ||
                  classId === "ranger" ||
                  classId === "bard" ||
                  classId === "wizard" ||
                  classId === "warlock" ||
                  classId === "sorcerer") && (
                  <section className="rounded-none border border-border bg-card/75 p-3.5">
                    <h3 className="mb-2.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Elecciones de Nivel 2
                    </h3>
                    {(classId === "paladin" || classId === "ranger") && (
                      <div className="mb-2.5">
                        <p className="mb-1.5 text-[11px] font-medium text-foreground">
                          Estilo de combate
                        </p>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {LV2_FIGHTING_STYLES.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setSelectedFightingStyle(st.id)}
                              className={cn(
                                "rounded-none border px-2.5 py-1.5 text-left text-[11px]",
                                selectedFightingStyle === st.id
                                  ? "border-primary bg-primary/[0.08] font-medium text-foreground"
                                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {st.nameEs}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {lv2ExpertiseMax > 0 && (
                      <div className="mb-2.5">
                        <p className="mb-1.5 text-[11px] font-medium text-foreground">
                          Pericia (elegí hasta {lv2ExpertiseMax})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {EXPERTISE_SKILL_OPTIONS.map((sk) => {
                            const active = selectedExpertise.includes(sk.id);
                            return (
                              <button
                                key={sk.id}
                                type="button"
                                onClick={() =>
                                  setSelectedExpertise((prev) =>
                                    prev.includes(sk.id)
                                      ? prev.filter((x) => x !== sk.id)
                                      : prev.length < lv2ExpertiseMax
                                        ? [...prev, sk.id]
                                        : [...prev.slice(1), sk.id],
                                  )
                                }
                                className={cn(
                                  "rounded-none border px-2 py-1 text-[11px]",
                                  active
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                                )}
                              >
                                {sk.labelEs}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {classId === "warlock" && (
                      <div>
                        <p className="mb-1.5 text-[11px] font-medium text-foreground">
                          Invocación sobrenatural
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {INVOCATION_OPTIONS.map((inv) => {
                            const active = selectedInvocations.includes(inv.id);
                            return (
                              <button
                                key={inv.id}
                                type="button"
                                onClick={() =>
                                  setSelectedInvocations((prev) =>
                                    prev.includes(inv.id)
                                      ? prev.filter((x) => x !== inv.id)
                                      : [...prev, inv.id],
                                  )
                                }
                                className={cn(
                                  "rounded-none border px-2 py-1 text-[11px]",
                                  active
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                                )}
                              >
                                {inv.labelEs}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {classId === "sorcerer" && (
                      <div>
                        <p className="mb-1.5 text-[11px] font-medium text-foreground">
                          Metamagia
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {METAMAGIC_OPTIONS.map((mm) => {
                            const active = selectedMetamagic.includes(mm.id);
                            return (
                              <button
                                key={mm.id}
                                type="button"
                                onClick={() =>
                                  setSelectedMetamagic((prev) =>
                                    prev.includes(mm.id)
                                      ? prev.filter((x) => x !== mm.id)
                                      : [...prev, mm.id],
                                  )
                                }
                                className={cn(
                                  "rounded-none border px-2 py-1 text-[11px]",
                                  active
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                                )}
                              >
                                {mm.labelEs}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </section>
                )}

              {/* Level 3 Subclass Selector */}
              {targetLevel === 3 && subclassOptions.length > 0 && (
                <section className="rounded-none border border-border bg-card/75 p-3.5">
                  <div className="mb-2.5 flex items-center gap-1.5">
                    <SparklesIcon className="size-3.5 text-primary" />
                    <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Elegir Subclase (SRD 5.2.1 · Nv. 3)
                    </h3>
                  </div>
                  <div className="flex flex-col gap-2">
                    {subclassOptions.map((sub) => {
                      const active = selectedSubclassId === sub.id;
                      const lv3Feats = sub.featuresByLevel[3] ?? [];
                      const lv3Spells = sub.bonusSpellsByLevel?.[3] ?? [];
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setSelectedSubclassId(sub.id)}
                          className={cn(
                            "rounded-none border p-3 text-left transition-colors",
                            active
                              ? "border-primary border-l-2 border-l-primary bg-primary/[0.08]"
                              : "border-border bg-background/60 hover:border-foreground/35",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">
                              {sub.nameEs}
                            </span>
                            {active && (
                              <span className="rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary">
                                Seleccionada
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {sub.summaryEs}
                          </p>
                          {lv3Feats.length > 0 && (
                            <p className="mt-1.5 font-mono text-[10px] text-foreground/80">
                              Rasgos: {lv3Feats.map((f) => f.nameEs).join(" · ")}
                            </p>
                          )}
                          {lv3Spells.length > 0 && (
                            <p className="mt-0.5 font-mono text-[10px] text-indigo-600 dark:text-indigo-300">
                              Conjuros bonus:{" "}
                              {lv3Spells.map((id) => spellDisplayName(id)).join(", ")}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* New Features & Spell Slots Preview */}
              {(gainedClassFeatures.length > 0 || slotLevels.length > 0) && (
                <section className="rounded-none border border-border bg-card/75 p-3.5">
                  <h3 className="mb-2.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Nuevos rasgos y espacios de conjuro (Nv. {targetLevel})
                  </h3>

                  {slotLevels.length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {slotLevels.map((lvl) => {
                        const beforeCount = prevSlots[lvl] ?? 0;
                        const afterCount = nextSlots[lvl] ?? beforeCount;
                        const increased = afterCount > beforeCount;
                        return (
                          <span
                            key={lvl}
                            className={cn(
                              "rounded-none border px-2 py-0.5 font-mono text-[10.5px]",
                              increased
                                ? "border-indigo-500/50 bg-indigo-500/15 font-semibold text-indigo-700 dark:text-indigo-300"
                                : "border-border bg-background text-muted-foreground",
                            )}
                          >
                            Nv.{lvl}: {beforeCount} → {afterCount}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {gainedClassFeatures.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      {gainedClassFeatures.map((feat) => (
                        <div
                          key={feat.id}
                          className="rounded-none border border-border/75 bg-background/60 p-2.5"
                        >
                          <p className="font-semibold text-foreground">
                            {feat.nameEs}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                            {feat.descriptionEs}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      Sin rasgos de clase nuevos en este nivel (mejoran tus PG,
                      dados de golpe y progresión mágica).
                    </p>
                  )}
                </section>
              )}

              {/* Spell Picker */}
              {learnableSpells.length > 0 && (
                <section className="rounded-none border border-border bg-card/75 p-3.5">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <BookOpenIcon className="size-3.5 text-indigo-500" />
                      <h3 className="font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                        Aprender nuevos conjuros
                      </h3>
                    </div>
                    <span className="font-mono text-[10.5px] text-muted-foreground">
                      {spellQuota.newCantrips > 0
                        ? `Trucos: ${selectedCantripCount}/${spellQuota.newCantrips} · `
                        : ""}
                      Conjuros: {selectedLeveledCount}/{spellQuota.newSpells}
                    </span>
                  </div>

                  <Input
                    value={spellSearch}
                    onChange={(e) => setSpellSearch(e.target.value)}
                    placeholder="Buscar conjuro disponible..."
                    className="mb-2.5 h-7 rounded-none border border-border bg-background text-xs"
                  />

                  <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                    {visibleSpells.map((spell) => {
                      const checked = selectedSpells.includes(spell.id);
                      const disabled =
                        !checked &&
                        (spell.level === 0
                          ? selectedCantripCount >= spellQuota.newCantrips
                          : selectedLeveledCount >= spellQuota.newSpells);
                      return (
                        <button
                          key={spell.id}
                          type="button"
                          disabled={disabled}
                          onClick={() => handleToggleLearnSpell(spell)}
                          className={cn(
                            "flex flex-col gap-0.5 rounded-none border px-2.5 py-1.5 text-left transition-colors disabled:opacity-45",
                            checked
                              ? "border-indigo-500/60 bg-indigo-500/12"
                              : "border-border bg-background/60 hover:border-foreground/35",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium text-foreground">
                              {spell.nameEs}
                            </span>
                            <span className="shrink-0 font-mono text-[9.5px] text-muted-foreground">
                              {spell.level === 0 ? "Truco" : `Nv.${spell.level}`}
                            </span>
                          </div>
                          <span className="line-clamp-1 text-[10px] text-muted-foreground">
                            {spell.summaryEs}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}

          {!asiValid && (
            <div className="flex items-center gap-1.5 rounded-none border border-amber-500/45 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
              <InfoIcon className="size-3.5 shrink-0" />
              <span>
                Completá la selección de Mejora de atributos (+2 totales sin
                superar 20) o elegí una Dote disponible.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-none border border-rose-500/45 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-card/85 px-5 py-3">
        {inline ? (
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

        <Button
          type="button"
          size="sm"
          className="rounded-none"
          disabled={!canConfirm || busy || submitting}
          onClick={() => void handleSubmit()}
        >
          <CheckIcon className="size-3.5" />
          {submitting || busy
            ? "Aplicando subida..."
            : `Confirmar Nivel ${targetLevel}`}
        </Button>
      </div>
    </>
  );
}

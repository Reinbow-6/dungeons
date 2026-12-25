"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  XP_THRESHOLDS_BY_LEVEL,
  canCharacterLevelUp,
  deriveCharacterAttacks,
  getAbilityModifier,
  getCheckModifier,
  getEffectiveAc,
  getEffectiveSpeed,
  getProficiencyBonus,
  getSavingThrowModifier,
  getSpellcastingStats,
  getXpForNextLevel,
  SKILL_TO_ABILITY,
  SUBCLASS_SPECS,
  type Character,
  type GameEvent,
  type RulesetProfile,
} from "@dungeons/rules";
import {
  ArrowUpCircleIcon,
  BookmarkPlusIcon,
  DownloadIcon,
  MoonIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import * as React from "react";

import {
  DossierCombateTab,
  DossierEquipoTab,
  DossierMagiaTab,
  DossierPerfilTab,
  DossierRasgosTab,
} from "@/components/game/character-sheet-tabs";
import { DieIcon, parseDieType } from "@/components/game/die-icon";
import {
  EditorialPortraitSlot,
  resolveClassIconSlug,
} from "@/components/game/editorial-slot";
import { ElderberryIcon } from "@/components/game/elderberry-icon";
import { getHpBarColor } from "@/components/game/game-sidebar-spell-tile";
import { Button } from "@/components/ui/button";
import { downloadJsonFile, slugifyFilename } from "@/lib/game/browser-files";
import {
  ABILITY_META,
  ABILITY_ORDER,
  CONDITION_LABELS_ES,
  SKILL_NAMES_ES,
  SKILL_ORDER,
  formatMod,
  getArmorSummaryEs,
  getDossierProfile,
  getDossierRegCode,
  getFeatureResourceLabelEs,
  getPrimaryAbilitiesForCharacter,
  getSpeciesTraitsSummary,
} from "@/lib/game/character-dossier";
import { serializeCharacterExport } from "@/lib/game/character-exchange";
import type { StoredMemoryFact } from "@/lib/game/store";
import { cn, formatFeetAsMeters } from "@/lib/utils";

type DossierTab = "combate" | "magia" | "equipo" | "rasgos" | "perfil";

export interface CharacterSheetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  character: Character | null;
  characters?: Character[];
  onSelectCharacter?: (actorId: string) => void;
  ruleset: RulesetProfile;
  campaignId?: string | null;
  events?: readonly GameEvent[];
  memoryFacts?: readonly StoredMemoryFact[];
  combatActive?: boolean;
  showDevEventLog?: boolean;
  canUseMilestone?: boolean;
  economyBusy?: boolean;
  onOpenLevelUp?: (actorId: string) => void;
  onSaveToLibrary?: (character: Character) => Promise<void>;
  onQuickAction?: (prompt: string) => void;
  onQuickEquipToggle?: (itemId: string, equipped: boolean) => Promise<void>;
}

export function CharacterSheetDialog({
  open,
  onOpenChange,
  character,
  characters = [],
  onSelectCharacter,
  ruleset,
  campaignId = null,
  events = [],
  memoryFacts = [],
  combatActive = false,
  showDevEventLog = false,
  canUseMilestone = false,
  economyBusy = false,
  onOpenLevelUp,
  onSaveToLibrary,
  onQuickAction,
  onQuickEquipToggle,
}: CharacterSheetDialogProps) {
  const [activeTab, setActiveTab] = React.useState<DossierTab>("combate");
  const [onlyProficientSkills, setOnlyProficientSkills] = React.useState(false);

  if (!character) return null;

  const { effectiveAc, baseAc } = getEffectiveAc(character);
  const { effectiveSpeed, baseSpeed } = getEffectiveSpeed(character);
  const pb = getProficiencyBonus(character.level);
  const initiativeMod = getAbilityModifier(character.abilities.dex);
  const attacks = deriveCharacterAttacks(character);
  const spellStats = getSpellcastingStats(character);
  const spellSlotEntries = Object.entries(character.spellSlots).sort(
    ([a], [b]) => Number(a) - Number(b),
  );
  const featureUseEntries = Object.entries(character.featureUses ?? {});
  const isHybrid = character.rollAuthority === "player-declared";
  const currentXp = character.xp ?? 0;
  const nextLevelXp = getXpForNextLevel(character.level);
  const baseLevelXp = XP_THRESHOLDS_BY_LEVEL[character.level] ?? 0;
  const xpSpan =
    nextLevelXp !== null ? Math.max(1, nextLevelXp - baseLevelXp) : 1;
  const xpPct =
    nextLevelXp === null
      ? 100
      : Math.max(
          0,
          Math.min(100, Math.round(((currentXp - baseLevelXp) / xpSpan) * 100)),
        );
  const canLevelUp = canCharacterLevelUp(character);
  const goldPo = character.gold ?? 0;
  const hpPct =
    character.hp.max > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round((character.hp.current / character.hp.max) * 100),
          ),
        )
      : 0;
  const profile = getDossierProfile(character);
  const regCode = getDossierRegCode(character);
  const primaryAbilities = new Set(getPrimaryAbilitiesForCharacter(character));
  const classIcon = resolveClassIconSlug(character.className);
  const speciesSummary = getSpeciesTraitsSummary(character);
  const passivePerception =
    10 + getCheckModifier(character, "perception", ruleset).totalMod;
  const passiveInvestigation =
    10 + getCheckModifier(character, "investigation", ruleset).totalMod;
  const passiveInsight =
    10 + getCheckModifier(character, "insight", ruleset).totalMod;
  const isDead =
    character.hp.current <= 0 && (character.deathSaves?.failures ?? 0) >= 3;
  const hasConditions =
    character.conditions.length > 0 ||
    (character.exhaustionLevel ?? 0) > 0 ||
    (character.activeEffects?.length ?? 0) > 0 ||
    Boolean(character.concentratingOn);

  const visibleSkills = onlyProficientSkills
    ? SKILL_ORDER.filter(
        (sk) => (character.skillProficiencies[sk] ?? "none") !== "none",
      )
    : SKILL_ORDER;

  const headerRimStyle = profile
    ? ({
        backgroundImage: `linear-gradient(105deg, var(--card) 0%, var(--card) 62%, color-mix(in oklch, ${profile.rimOklch} 8%, var(--card)) 100%)`,
      } as React.CSSProperties)
    : undefined;

  const tabs: ReadonlyArray<{
    id: DossierTab;
    label: string;
    shortLabel?: string;
    count?: number;
  }> = [
    { id: "combate", label: "Combate", count: attacks.length },
    {
      id: "magia",
      label: "Magia",
      count: character.knownSpells?.length ?? 0,
    },
    { id: "equipo", label: "Equipo", count: character.inventory.length },
    { id: "rasgos", label: "Rasgos", count: character.features?.length ?? 0 },
    { id: "perfil", label: "Perfil y Crónica", shortLabel: "Perfil" },
  ];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup
          aria-labelledby="character-sheet-modal-title"
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[92vh] w-[min(96vw,70rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-card text-foreground shadow-2xl outline-none transition-all duration-200 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0"
        >
          {/* File folio topbar */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar px-4 py-2">
            <div className="flex min-w-0 items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em]">
              <span className="truncate text-primary">
                Dossier de Aventurero
              </span>
              <span className="hidden text-muted-foreground sm:inline">
                · {regCode} · SRD 5.2.1
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {onSaveToLibrary && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void onSaveToLibrary(character)}
                  className="rounded-none"
                  title="Guardar copia en tu biblioteca personal"
                >
                  <BookmarkPlusIcon className="size-3" />
                  <span className="hidden sm:inline">Guardar</span>
                </Button>
              )}
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() =>
                  downloadJsonFile(
                    `${slugifyFilename(character.name)}.character.json`,
                    serializeCharacterExport(character),
                  )
                }
                className="rounded-none"
                title="Exportar ficha a JSON"
              >
                <DownloadIcon className="size-3" />
                <span className="hidden sm:inline">Exportar JSON</span>
              </Button>
              <Dialog.Close
                aria-label="Cerrar ficha expandida"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-none border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <XIcon className="size-4" />
              </Dialog.Close>
            </div>
          </div>

          {/* Party switcher */}
          {characters.length > 1 && onSelectCharacter && (
            <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border bg-muted/40 px-4 py-1.5">
              {characters.map((member) => {
                const selected = member.id === character.id;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => onSelectCharacter(member.id)}
                    className={cn(
                      "rounded-none border px-2.5 py-0.5 text-xs font-medium transition-colors",
                      selected
                        ? "border-primary/45 border-l-2 border-l-primary bg-primary/[0.08] text-foreground dark:bg-primary/[0.14]"
                        : "border-border bg-background/70 text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {member.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* Scrollable Dossier */}
          <div className="flex-1 overflow-y-auto">
            {/* Hero Header */}
            <header
              style={headerRimStyle}
              className="relative grid grid-cols-[88px_minmax(0,1fr)] gap-3 overflow-hidden border-b border-border p-4 sm:grid-cols-[112px_minmax(0,1.25fr)_minmax(264px,1fr)] sm:gap-4"
            >
              {classIcon && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-4 -right-3 text-primary opacity-[0.055]"
                >
                  <ElderberryIcon name={classIcon} className="size-44" />
                </div>
              )}

              <EditorialPortraitSlot
                characterClass={character.className}
                level={character.level}
                label="4:5"
                rimColor={profile?.rimOklch}
                className="w-full"
              />

              <div className="relative z-10 flex min-w-0 flex-col justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Dialog.Title
                      id="character-sheet-modal-title"
                      className="font-serif text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                    >
                      {character.name}
                    </Dialog.Title>
                    <span
                      className={cn(
                        "rounded-none border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase",
                        isHybrid
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-success/40 bg-success/10 text-success",
                      )}
                    >
                      {isHybrid ? "Manual" : "Auto"}
                    </span>
                    {isDead && (
                      <span className="rounded-none border border-destructive/45 bg-destructive/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-destructive">
                        Muerto
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {character.species} ·{" "}
                    <strong className="font-semibold text-foreground">
                      {character.className}
                      {character.subclassId &&
                      character.subclassId in SUBCLASS_SPECS
                        ? ` (${SUBCLASS_SPECS[character.subclassId as keyof typeof SUBCLASS_SPECS].nameEs})`
                        : ""}{" "}
                      Nv. {character.level}
                    </strong>
                    {character.backgroundEs
                      ? ` · ${character.backgroundEs}`
                      : ""}
                    {character.playerName
                      ? ` · Jugador: ${character.playerName}`
                      : ""}
                  </p>
                </div>

                {profile && (
                  <blockquote className="border-l-2 border-l-primary/70 pl-2.5 font-serif text-sm italic leading-snug text-foreground/90">
                    {profile.mottoEs}
                  </blockquote>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-none border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-muted-foreground">
                    Comp. +{pb}
                  </span>
                  <span className="rounded-none border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-muted-foreground">
                    Inic. {formatMod(initiativeMod)}
                  </span>
                  <span
                    className="rounded-none border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-muted-foreground"
                    title={
                      effectiveSpeed !== baseSpeed
                        ? `Velocidad base: ${formatFeetAsMeters(baseSpeed)}`
                        : undefined
                    }
                  >
                    Vel. {formatFeetAsMeters(effectiveSpeed)}
                  </span>
                  {character.resistances?.map((res) => (
                    <span
                      key={res}
                      className="rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary"
                    >
                      Res. {res}
                    </span>
                  ))}
                </div>
              </div>

              {/* Vitals box */}
              <div className="relative z-10 col-span-2 flex flex-col justify-between gap-2 border border-border bg-background p-3 sm:col-span-1">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Puntos de golpe
                    </span>
                    <span className="font-mono text-lg font-bold leading-none tabular-nums text-foreground">
                      {character.hp.current}
                      <span className="font-medium text-muted-foreground">
                        /{character.hp.max}
                      </span>
                      {character.hp.temp > 0 && (
                        <span className="ml-1 text-xs text-dice">
                          +{character.hp.temp}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-muted">
                    <div
                      className={cn(
                        "h-full transition-all",
                        getHpBarColor(character.hp.current, character.hp.max),
                      )}
                      style={{ width: `${hpPct}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-4 divide-x divide-border border border-border bg-card text-center">
                  <div
                    className="flex flex-col items-center justify-center px-1 py-1.5"
                    title={
                      effectiveAc !== baseAc
                        ? `CA base ${baseAc} · ${getArmorSummaryEs(character)}`
                        : getArmorSummaryEs(character)
                    }
                  >
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                      CA
                    </span>
                    <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                      {effectiveAc}
                    </span>
                  </div>
                  <div className="flex flex-col items-center justify-center px-1 py-1.5">
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                      Inic
                    </span>
                    <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                      {formatMod(initiativeMod)}
                    </span>
                  </div>
                  <div className="flex flex-col items-center justify-center px-1 py-1.5">
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                      DG
                    </span>
                    <span className="font-mono text-sm font-bold tabular-nums text-dice">
                      {character.hitDice
                        ? `${character.hitDice.current}/${character.hitDice.max}`
                        : "1/1"}
                    </span>
                  </div>
                  <div className="flex flex-col items-center justify-center px-1 py-1.5">
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                      Oro
                    </span>
                    <span className="font-mono text-sm font-bold tabular-nums text-primary">
                      {goldPo.toLocaleString("es-AR")}
                    </span>
                  </div>
                </div>

                {onQuickAction && !combatActive && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={isDead}
                      className="h-7 rounded-none text-[11px]"
                      onClick={() => {
                        onOpenChange(false);
                        onQuickAction("/descanso corto");
                      }}
                    >
                      <MoonIcon className="size-3 text-success" />
                      <span>Corto</span>
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={isDead}
                      className="h-7 rounded-none text-[11px]"
                      onClick={() => {
                        onOpenChange(false);
                        onQuickAction("/descanso largo");
                      }}
                    >
                      <MoonIcon className="size-3 text-dice" />
                      <span>Largo</span>
                    </Button>
                  </div>
                )}
              </div>
            </header>

            {/* Unified 6 Abilities + Saves Strip */}
            <section
              aria-label="Características y tiradas de salvación"
              className="grid grid-cols-3 divide-x divide-y divide-border border-b border-border bg-background md:grid-cols-6 md:divide-y-0"
            >
              {ABILITY_ORDER.map((ab) => {
                const score = character.abilities[ab];
                const mod = getAbilityModifier(score);
                const isSaveProf =
                  character.savingThrowProficiencies.includes(ab);
                const saveBreakdown = getSavingThrowModifier(
                  character,
                  ab,
                  ruleset,
                );
                const isPrimary = primaryAbilities.has(ab);

                return (
                  <div
                    key={ab}
                    className={cn(
                      "flex flex-col gap-1.5 px-2.5 py-2",
                      isPrimary &&
                        "border-t-2 border-t-primary bg-primary/[0.06] dark:bg-primary/[0.14]",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          "font-mono text-[10px] font-semibold uppercase tracking-[0.12em]",
                          isPrimary ? "text-primary" : "text-muted-foreground",
                        )}
                      >
                        {ABILITY_META[ab].shortEs}
                      </span>
                      <span className="border border-border bg-card px-1.5 py-0 font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
                        {score}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 divide-x divide-border border border-border bg-card text-center">
                      <div className="px-1 py-1">
                        <div className="font-mono text-sm font-bold tabular-nums leading-tight text-foreground">
                          {formatMod(mod)}
                        </div>
                        <div className="font-mono text-[10px] uppercase text-muted-foreground">
                          Mod
                        </div>
                      </div>
                      <div
                        className={cn(
                          "px-1 py-1",
                          isSaveProf &&
                            "bg-primary/[0.08] dark:bg-primary/[0.15]",
                        )}
                        title={
                          isSaveProf
                            ? `Competente en salvación de ${ABILITY_META[ab].nameEs}`
                            : `Salvación de ${ABILITY_META[ab].nameEs}`
                        }
                      >
                        <div
                          className={cn(
                            "flex items-center justify-center gap-0.5 font-mono text-sm font-bold tabular-nums leading-tight",
                            isSaveProf ? "text-primary" : "text-foreground",
                          )}
                        >
                          <span>{formatMod(saveBreakdown.totalMod)}</span>
                          {saveBreakdown.grantsAdvantage && (
                            <span className="text-[10px] text-success">V</span>
                          )}
                          {saveBreakdown.imposesDisadvantage && (
                            <span className="text-[10px] text-destructive">
                              D
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] uppercase text-muted-foreground">
                          {isSaveProf ? "●" : "○"} Salv
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>

            {/* 3-Column Dossier Body */}
            <div className="grid grid-cols-1 min-[960px]:grid-cols-[224px_minmax(0,1fr)_224px] xl:grid-cols-[244px_minmax(0,1fr)_244px]">
              {/* Left Column: Skills + Senses */}
              <aside className="order-2 flex flex-col divide-y divide-border border-t border-border bg-sidebar min-[960px]:order-1 min-[960px]:border-t-0 min-[960px]:border-r">
                <section className="flex flex-col gap-2 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      <span className="text-primary" aria-hidden="true">
                        —
                      </span>
                      Habilidades
                    </span>
                    <button
                      type="button"
                      onClick={() => setOnlyProficientSkills((prev) => !prev)}
                      className="rounded-none border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-primary/45 hover:text-foreground"
                    >
                      {onlyProficientSkills ? "Ver 18" : "Solo comp."}
                    </button>
                  </div>
                  <div className="flex flex-col divide-y divide-border/60">
                    {visibleSkills.map((skill) => {
                      const tier =
                        character.skillProficiencies[skill] ?? "none";
                      const ab = SKILL_TO_ABILITY[skill];
                      const breakdown = getCheckModifier(
                        character,
                        skill,
                        ruleset,
                      );
                      const isProf = tier !== "none";
                      return (
                        <div
                          key={skill}
                          className={cn(
                            "grid grid-cols-[14px_minmax(0,1fr)_28px_32px] items-center gap-1.5 px-1 py-1 text-xs",
                            isProf &&
                              "bg-primary/[0.06] dark:bg-primary/[0.12]",
                          )}
                        >
                          <span
                            className={cn(
                              "text-center font-mono text-[10px]",
                              isProf
                                ? "font-bold text-primary"
                                : "text-muted-foreground/50",
                            )}
                            title={
                              tier === "expertise"
                                ? "Pericia (×2)"
                                : tier === "proficient"
                                  ? "Competente"
                                  : "Sin competencia"
                            }
                          >
                            {tier === "expertise"
                              ? "◆"
                              : tier === "proficient"
                                ? "●"
                                : "○"}
                          </span>
                          <span
                            className={cn(
                              "truncate",
                              isProf
                                ? "font-semibold text-foreground"
                                : "text-foreground/90",
                            )}
                          >
                            {SKILL_NAMES_ES[skill]}
                          </span>
                          <span className="text-right font-mono text-[10px] text-muted-foreground">
                            {ABILITY_META[ab].shortEs}
                          </span>
                          <span
                            className={cn(
                              "text-right font-mono text-xs font-semibold tabular-nums",
                              isProf ? "text-primary" : "text-foreground",
                            )}
                          >
                            {formatMod(breakdown.totalMod)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="flex flex-col gap-1.5 p-3">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    <span className="mr-1 text-primary" aria-hidden="true">
                      —
                    </span>
                    Sentidos y pasivas
                  </span>
                  <div className="flex items-center justify-between border border-border bg-card px-2 py-1 text-[11px]">
                    <span className="text-muted-foreground">
                      Percepción pasiva
                    </span>
                    <span className="font-mono font-bold tabular-nums text-foreground">
                      {passivePerception}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border border-border bg-card px-2 py-1 text-[11px]">
                    <span className="text-muted-foreground">
                      Investigación pasiva
                    </span>
                    <span className="font-mono font-bold tabular-nums text-foreground">
                      {passiveInvestigation}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border border-border bg-card px-2 py-1 text-[11px]">
                    <span className="text-muted-foreground">
                      Perspicacia pasiva
                    </span>
                    <span className="font-mono font-bold tabular-nums text-foreground">
                      {passiveInsight}
                    </span>
                  </div>
                  {speciesSummary.sizeEs && (
                    <p className="pt-1 text-[11px] text-muted-foreground">
                      · Tamaño {speciesSummary.sizeEs} · Vel.{" "}
                      {speciesSummary.speedMeters}
                    </p>
                  )}
                </section>
              </aside>

              {/* Center Column: Tabs */}
              <div className="order-1 flex min-w-0 flex-col bg-card min-[960px]:order-2">
                <div
                  role="tablist"
                  aria-label="Secciones del dossier"
                  className="flex flex-nowrap overflow-x-auto border-b border-border bg-background [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  {tabs.map((tab) => {
                    const selected = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setActiveTab(tab.id)}
                        className={cn(
                          "relative inline-flex shrink-0 items-center gap-1 border-r border-border/60 px-2.5 py-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:gap-1.5 sm:px-3.5",
                          selected
                            ? "bg-card text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary after:content-['']"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                        )}
                      >
                        {tab.shortLabel ? (
                          <>
                            <span className="sm:hidden">{tab.shortLabel}</span>
                            <span className="hidden sm:inline">{tab.label}</span>
                          </>
                        ) : (
                          <span>{tab.label}</span>
                        )}
                        {typeof tab.count === "number" && tab.count > 0 && (
                          <span className="font-mono text-[10px] tabular-nums opacity-70">
                            {tab.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex-1 p-4">
                  {activeTab === "combate" && (
                    <DossierCombateTab
                      character={character}
                      attacks={attacks}
                      spellStats={spellStats}
                    />
                  )}
                  {activeTab === "magia" && (
                    <DossierMagiaTab
                      character={character}
                      spellStats={spellStats}
                    />
                  )}
                  {activeTab === "equipo" && (
                    <DossierEquipoTab
                      character={character}
                      effectiveAc={effectiveAc}
                      goldPo={goldPo}
                      economyBusy={economyBusy}
                      onQuickEquipToggle={onQuickEquipToggle}
                    />
                  )}
                  {activeTab === "rasgos" && (
                    <DossierRasgosTab character={character} />
                  )}
                  {activeTab === "perfil" && (
                    <DossierPerfilTab
                      character={character}
                      campaignId={campaignId}
                      events={events}
                      memoryFacts={memoryFacts}
                    />
                  )}
                </div>
              </div>

              {/* Right Column: Resources, Defenses, Progression, Signature */}
              <aside className="order-3 flex flex-col divide-y divide-border border-t border-border bg-sidebar min-[960px]:border-t-0 min-[960px]:border-l">
                <section className="flex flex-col gap-2 p-3">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    <span className="mr-1 text-primary" aria-hidden="true">
                      —
                    </span>
                    Recursos
                  </span>

                  {spellSlotEntries.map(([lvl, pool]) => (
                    <div
                      key={`slot-${lvl}`}
                      className="flex flex-col gap-1 border border-border bg-card px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-foreground">
                          Espacios Nv.{lvl}
                        </span>
                        <span className="font-mono font-bold tabular-nums text-dice">
                          {pool.current}/{pool.max}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {Array.from({ length: pool.max }, (_, idx) => (
                          <span
                            key={idx}
                            aria-hidden="true"
                            className={cn(
                              "h-1.5 flex-1 border border-dice/60",
                              idx < pool.current ? "bg-dice" : "bg-transparent",
                            )}
                          />
                        ))}
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        Recarga: Descanso largo
                      </span>
                    </div>
                  ))}

                  {featureUseEntries.map(([key, pool]) => (
                    <div
                      key={`use-${key}`}
                      className="flex flex-col gap-1 border border-border bg-card px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-medium text-foreground">
                          {getFeatureResourceLabelEs(character, key)}
                        </span>
                        <span className="shrink-0 font-mono font-bold tabular-nums text-primary">
                          {pool.current}/{pool.max}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {Array.from({ length: pool.max }, (_, idx) => (
                          <span
                            key={idx}
                            aria-hidden="true"
                            className={cn(
                              "h-1.5 flex-1 border border-primary/55",
                              idx < pool.current
                                ? "bg-primary"
                                : "bg-transparent",
                            )}
                          />
                        ))}
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        Recarga:{" "}
                        {pool.recharge === "short"
                          ? "Descanso corto"
                          : "Descanso largo"}
                      </span>
                    </div>
                  ))}

                  {character.hitDice && (
                    <div className="flex flex-col gap-1 border border-border bg-card px-2.5 py-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1 font-medium text-foreground">
                          <DieIcon
                            die={parseDieType(character.hitDice.die)}
                            className="size-3 text-dice"
                          />
                          Dados de golpe ({character.hitDice.die})
                        </span>
                        <span className="font-mono font-bold tabular-nums text-dice">
                          {character.hitDice.current}/{character.hitDice.max}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        Recarga: Descanso largo
                      </span>
                    </div>
                  )}
                </section>

                <section className="flex flex-col gap-1.5 p-3 text-[11px]">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    <span className="mr-1 text-primary" aria-hidden="true">
                      —
                    </span>
                    Defensas y estado
                  </span>
                  <div className="text-muted-foreground">
                    <strong className="font-medium text-foreground">
                      Resistencias:
                    </strong>{" "}
                    {character.resistances && character.resistances.length > 0
                      ? character.resistances.join(", ")
                      : "Ninguna"}
                  </div>
                  <div className="text-muted-foreground">
                    <strong className="font-medium text-foreground">
                      Armadura:
                    </strong>{" "}
                    {getArmorSummaryEs(character)}
                  </div>
                  {hasConditions ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {(character.exhaustionLevel ?? 0) > 0 && (
                        <span className="rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          Agotamiento Nv.{character.exhaustionLevel}
                        </span>
                      )}
                      {character.conditions.map((c) => (
                        <span
                          key={c}
                          className="rounded-none border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive"
                        >
                          {CONDITION_LABELS_ES[c] ?? c}
                        </span>
                      ))}
                      {character.concentratingOn && (
                        <span className="inline-flex items-center gap-1 rounded-none border border-dice/40 bg-dice/10 px-1.5 py-0.5 text-[10px] font-medium text-dice">
                          <SparklesIcon className="size-2.5" />
                          {character.concentratingOn}
                        </span>
                      )}
                      {character.activeEffects?.map((eff) => (
                        <span
                          key={eff.id}
                          className="rounded-none border border-success/35 bg-success/10 px-1.5 py-0.5 text-[10px] text-success"
                        >
                          {eff.labelEs}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-muted-foreground">
                      <strong className="font-medium text-foreground">
                        Condiciones:
                      </strong>{" "}
                      Ninguna activa
                    </div>
                  )}
                </section>

                <section className="flex flex-col gap-2 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      <span className="mr-1 text-primary" aria-hidden="true">
                        —
                      </span>
                      Progresión
                    </span>
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-foreground">
                      Nv. {character.level}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden bg-muted">
                    <div
                      className={cn(
                        "h-full transition-all",
                        canLevelUp ? "bg-success" : "bg-primary",
                      )}
                      style={{ width: `${xpPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
                    <span>{currentXp.toLocaleString("es-AR")} PX</span>
                    <span>
                      {nextLevelXp !== null
                        ? `Próx: ${nextLevelXp.toLocaleString("es-AR")}`
                        : "Máx."}
                    </span>
                  </div>
                  {(canLevelUp || (showDevEventLog && canUseMilestone)) &&
                    onOpenLevelUp &&
                    character.level < 20 && (
                      <Button
                        type="button"
                        size="xs"
                        variant={canLevelUp ? "default" : "outline"}
                        onClick={() => onOpenLevelUp(character.id)}
                        className="h-7 w-full gap-1 rounded-none text-[11px]"
                      >
                        <ArrowUpCircleIcon className="size-3" />
                        <span>
                          {canLevelUp
                            ? `Subir a Nv. ${character.level + 1}`
                            : "Subir por hito"}
                        </span>
                      </Button>
                    )}
                </section>

                {profile && (
                  <section className="flex flex-col gap-1.5 p-3">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      <span className="mr-1 text-primary" aria-hidden="true">
                        —
                      </span>
                      Firma del personaje
                    </span>
                    <p className="font-serif text-xs italic leading-relaxed text-foreground">
                      {profile.mottoEs}
                    </p>
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      {profile.signatureEs}
                    </p>
                  </section>
                )}
              </aside>
            </div>
          </div>

          {/* Footer */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-sidebar px-4 py-2">
            <span className="font-mono text-[10px] text-muted-foreground">
              SRD 5.2.1 · {ruleset}
              {character.hitDice ? ` · Dado ${character.hitDice.die}` : ""}
            </span>
            <Dialog.Close
              render={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-none"
                >
                  Cerrar
                </Button>
              }
            />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

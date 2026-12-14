"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  CORE_SPELLS_521,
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
  isStandardArmorId,
  resolveEquippedArmorId,
  resolveShieldEquipped,
  SKILL_TO_ABILITY,
  type Ability,
  type Character,
  type CharacterFeatureSource,
  type RulesetProfile,
  type Skill,
} from "@dungeons/rules";
import { getSpell, spellDisplayName } from "@dungeons/srd";
import {
  ArrowUpCircleIcon,
  AwardIcon,
  BackpackIcon,
  BookOpenIcon,
  CoinsIcon,
  HeartPulseIcon,
  ShieldIcon,
  SparklesIcon,
  SwordsIcon,
  XIcon,
} from "lucide-react";

import { Avatar } from "@/components/game/avatar";
import { DieIcon, parseDieType } from "@/components/game/die-icon";
import {
  resolveSpellIconMeta,
  SpellEffectIcon,
  SpellSchoolIcon,
} from "@/components/game/spell-icons";
import { Button } from "@/components/ui/button";
import { cn, formatFeetAsMeters } from "@/lib/utils";

const ABILITY_ORDER: Ability[] = ["str", "dex", "con", "int", "wis", "cha"];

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

const SKILL_ORDER = (Object.keys(SKILL_TO_ABILITY) as Skill[]).sort((a, b) =>
  SKILL_NAMES_ES[a].localeCompare(SKILL_NAMES_ES[b], "es"),
);

const CONDITION_LABELS_ES: Record<string, string> = {
  blinded: "Cegado",
  charmed: "Hechizado",
  deafened: "Ensordecido",
  frightened: "Asustado",
  grappled: "Agarrado",
  incapacitated: "Incapacitado",
  invisible: "Invisible",
  paralyzed: "Paralizado",
  petrified: "Petrificado",
  poisoned: "Envenenado",
  prone: "Derribado",
  restrained: "Apresado",
  stunned: "Aturdido",
  unconscious: "Inconsciente",
  exhaustion: "Agotamiento",
};

const FEATURE_SOURCE_LABEL_ES: Record<CharacterFeatureSource, string> = {
  class: "Clase",
  species: "Especie",
  feat: "Dote",
  background: "Trasfondo",
};

function formatMod(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export interface CharacterSheetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  character: Character | null;
  characters?: Character[];
  onSelectCharacter?: (actorId: string) => void;
  ruleset: RulesetProfile;
  onOpenLevelUp?: (actorId: string) => void;
}

export function CharacterSheetDialog({
  open,
  onOpenChange,
  character,
  characters = [],
  onSelectCharacter,
  ruleset,
  onOpenLevelUp,
}: CharacterSheetDialogProps) {
  if (!character) return null;

  const { effectiveAc, baseAc } = getEffectiveAc(character);
  const { effectiveSpeed, baseSpeed } = getEffectiveSpeed(character);
  const pb = getProficiencyBonus(character.level);
  const initiativeMod = getAbilityModifier(character.abilities.dex);
  const attacks = deriveCharacterAttacks(character);
  const spellStats = getSpellcastingStats(character);
  const spellSlotEntries = Object.entries(character.spellSlots);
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
  const equippedArmorId = resolveEquippedArmorId(character);
  const shieldEquipped = resolveShieldEquipped(character);
  const features = character.features ?? [];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup
          aria-labelledby="character-sheet-modal-title"
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(94vw,56rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-background text-foreground shadow-2xl outline-none transition-all duration-200 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0"
        >
          {/* Header */}
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-card/90 px-5 py-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar
                id={character.id}
                name={character.name}
                size="md"
                active
              />
              <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Dialog.Title
                  id="character-sheet-modal-title"
                  className="font-serif text-lg font-semibold tracking-tight text-primary"
                >
                  {character.name}
                </Dialog.Title>
                <span
                  className={cn(
                    "rounded-none border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase",
                    isHybrid
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                  )}
                >
                  {isHybrid ? "Manual" : "Auto"}
                </span>
                {character.hp.current <= 0 &&
                  (character.deathSaves?.failures ?? 0) >= 3 && (
                    <span className="rounded-none border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-rose-700 dark:text-rose-300">
                      Muerto
                    </span>
                  )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {character.species} · {character.className} Nv. {character.level}
                {character.backgroundEs ? ` · ${character.backgroundEs}` : ""}
                {character.playerName ? ` · Jugador: ${character.playerName}` : ""}
              </p>
              </div>
            </div>
            <Dialog.Close
              aria-label="Cerrar ficha expandida"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-none border border-border/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <XIcon className="size-4" />
            </Dialog.Close>
          </div>

          {/* Party switcher */}
          {characters.length > 1 && onSelectCharacter && (
            <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border bg-muted/35 px-5 py-2">
              {characters.map((member) => {
                const selected = member.id === character.id;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => onSelectCharacter(member.id)}
                    className={cn(
                      "rounded-none border px-2.5 py-1 text-xs font-medium transition-colors",
                      selected
                        ? "border-primary/50 bg-primary/15 text-primary"
                        : "border-border/70 bg-background/70 text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {member.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* Scrollable RPG Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4">
            {/* Top Vitals Strip */}
            <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-none border border-border bg-card/85 p-2.5">
                <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                  <HeartPulseIcon className="size-3 text-rose-500" />
                  <span>Puntos de golpe</span>
                </div>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                  {character.hp.current} / {character.hp.max}
                  {character.hp.temp > 0 ? ` (+${character.hp.temp})` : ""}
                </p>
                {character.hitDice && (
                  <p className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums text-muted-foreground">
                    <DieIcon
                      die={parseDieType(character.hitDice.die)}
                      className="size-3 text-dice"
                    />
                    <span>
                      DG: {character.hitDice.current}/{character.hitDice.max}{" "}
                      {character.hitDice.die}
                    </span>
                  </p>
                )}
              </div>

              <div className="rounded-none border border-border bg-card/85 p-2.5">
                <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                  <ShieldIcon className="size-3 text-sky-500" />
                  <span>Clase Armadura</span>
                </div>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                  {effectiveAc}
                  {effectiveAc !== baseAc && (
                    <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                      (base {baseAc})
                    </span>
                  )}
                </p>
              </div>

              <div className="rounded-none border border-border bg-card/85 p-2.5">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Iniciativa
                </span>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                  {formatMod(initiativeMod)}
                </p>
              </div>

              <div className="rounded-none border border-border bg-card/85 p-2.5">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Velocidad
                </span>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                  {formatFeetAsMeters(effectiveSpeed)}
                  {effectiveSpeed !== baseSpeed && (
                    <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                      ({baseSpeed})
                    </span>
                  )}
                </p>
              </div>

              <div className="rounded-none border border-border bg-card/85 p-2.5">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Competencia
                </span>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                  +{pb}
                </p>
              </div>

              <div className="rounded-none border border-border bg-card/85 p-2.5">
                <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                  <CoinsIcon className="size-3 text-amber-500" />
                  <span>Oro</span>
                </div>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                  {goldPo.toLocaleString("es-AR")} po
                </p>
              </div>
            </div>

            {/* XP / Nivel Bar */}
            <div className="mb-4 flex flex-col gap-1.5 rounded-none border border-border bg-card/85 px-3 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-foreground">
                    Nivel {character.level}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {nextLevelXp !== null
                      ? `${currentXp.toLocaleString("es-AR")} / ${nextLevelXp.toLocaleString("es-AR")} PX`
                      : `${currentXp.toLocaleString("es-AR")} PX · Nivel máx.`}
                  </span>
                </div>
                {canLevelUp && onOpenLevelUp && (
                  <Button
                    type="button"
                    size="xs"
                    onClick={() => onOpenLevelUp(character.id)}
                    className="h-6 gap-1 rounded-none px-2 text-[11px]"
                  >
                    <ArrowUpCircleIcon className="size-3" />
                    <span>Subir a Nv. {character.level + 1}</span>
                  </Button>
                )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-none bg-muted">
                <div
                  className={cn(
                    "h-full rounded-none transition-all",
                    canLevelUp ? "bg-emerald-500" : "bg-amber-500",
                  )}
                  style={{ width: `${xpPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              {/* Left Column: Abilities, Saves, Conditions */}
              <div className="flex flex-col gap-4 md:col-span-5">
                <section className="rounded-none border border-border bg-card/80 p-3">
                  <h3 className="mb-2.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Atributos
                  </h3>
                  <div className="grid grid-cols-3 gap-2">
                    {ABILITY_ORDER.map((ab) => {
                      const score = character.abilities[ab];
                      const mod = getAbilityModifier(score);
                      return (
                        <div
                          key={ab}
                          className="flex flex-col items-center rounded-none border border-border/80 bg-background/70 px-2 py-2 text-center"
                        >
                          <span className="text-[10px] font-semibold tracking-wider text-muted-foreground">
                            {ABILITY_META[ab].shortEs}
                          </span>
                          <span className="font-mono text-base font-bold tabular-nums text-foreground">
                            {formatMod(mod)}
                          </span>
                          <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                            {score}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="rounded-none border border-border bg-card/80 p-3">
                  <h3 className="mb-2 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Tiradas de salvación
                  </h3>
                  <div className="flex flex-col divide-y divide-border/60">
                    {ABILITY_ORDER.map((ab) => {
                      const isProf =
                        character.savingThrowProficiencies.includes(ab);
                      const breakdown = getSavingThrowModifier(
                        character,
                        ab,
                        ruleset,
                      );
                      return (
                        <div
                          key={ab}
                          className="flex items-center justify-between py-1.5 text-xs"
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className={cn(
                                "font-mono text-[11px]",
                                isProf
                                  ? "text-primary"
                                  : "text-muted-foreground/50",
                              )}
                              title={isProf ? "Competente" : "Sin competencia"}
                            >
                              {isProf ? "●" : "○"}
                            </span>
                            <span className="font-medium">
                              {ABILITY_META[ab].nameEs}
                            </span>
                          </span>
                          <span className="flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums">
                            {breakdown.grantsAdvantage && (
                              <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                V
                              </span>
                            )}
                            {breakdown.imposesDisadvantage && (
                              <span className="text-[10px] text-rose-600 dark:text-rose-400">
                                D
                              </span>
                            )}
                            <span>{formatMod(breakdown.totalMod)}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {(character.conditions.length > 0 ||
                  (character.exhaustionLevel ?? 0) > 0 ||
                  (character.activeEffects?.length ?? 0) > 0 ||
                  character.concentratingOn) && (
                  <section className="rounded-none border border-border bg-card/80 p-3">
                    <h3 className="mb-2 flex items-center gap-1.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      <SparklesIcon className="size-3.5 text-amber-500" />
                      <span>Estados y efectos</span>
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {(character.exhaustionLevel ?? 0) > 0 && (
                        <span className="rounded-none border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          Agotamiento Nv.{character.exhaustionLevel}
                        </span>
                      )}
                      {character.conditions.map((c) => (
                        <span
                          key={c}
                          className="rounded-none border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300"
                        >
                          {CONDITION_LABELS_ES[c] ?? c}
                        </span>
                      ))}
                      {character.concentratingOn && (
                        <span className="rounded-none border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                          Concentración: {character.concentratingOn}
                        </span>
                      )}
                      {character.activeEffects?.map((eff) => (
                        <span
                          key={eff.id}
                          className="rounded-none border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-700 dark:text-emerald-300"
                        >
                          {eff.labelEs}
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {features.length > 0 && (
                  <section className="rounded-none border border-border bg-card/80 p-3">
                    <h3 className="mb-2 flex items-center gap-1.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      <AwardIcon className="size-3.5 text-amber-500" />
                      <span>Rasgos y dotes ({features.length})</span>
                    </h3>
                    <div className="flex flex-col gap-2">
                      {features.map((feat) => {
                        const poolKey = feat.id.split(":")[0] ?? feat.id;
                        const pool =
                          character.featureUses?.[feat.id] ??
                          character.featureUses?.[poolKey];
                        return (
                          <div
                            key={`${feat.source}:${feat.id}:${feat.level}`}
                            className="rounded-none border border-border/70 bg-background/60 p-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-semibold text-foreground">
                                {feat.nameEs}
                              </span>
                              <div className="flex items-center gap-1">
                                {pool && (
                                  <span className="rounded-none border border-indigo-500/35 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-indigo-700 dark:text-indigo-300">
                                    {pool.current}/{pool.max} ·{" "}
                                    {pool.recharge === "short" ? "corto" : "largo"}
                                  </span>
                                )}
                                <span className="rounded-none border border-border bg-muted px-1.5 py-0.5 font-mono text-[9.5px] text-muted-foreground">
                                  {FEATURE_SOURCE_LABEL_ES[feat.source]} · Nv.{feat.level}
                                </span>
                              </div>
                            </div>
                            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                              {feat.descriptionEs}
                            </p>
                          </div>
                        );
                      })}
                      {character.weaponMasteries &&
                        character.weaponMasteries.length > 0 && (
                          <div className="rounded-none border border-border/70 bg-background/60 px-2 py-1.5 text-[11px] text-muted-foreground">
                            <span className="font-medium text-foreground">
                              Maestrías con armas:
                            </span>{" "}
                            {character.weaponMasteries.join(", ")}
                          </div>
                        )}
                    </div>
                  </section>
                )}
              </div>

              {/* Right Column: 18 Skills, Attacks, Spellbook, Inventory */}
              <div className="flex flex-col gap-4 md:col-span-7">
                <section className="rounded-none border border-border bg-card/80 p-3">
                  <h3 className="mb-2 flex items-center gap-1.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    <DieIcon die="d20" className="size-3.5 text-dice" />
                    <span>Habilidades (18)</span>
                  </h3>
                  <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                    {SKILL_ORDER.map((skill) => {
                      const tier =
                        character.skillProficiencies[skill] ?? "none";
                      const ab = SKILL_TO_ABILITY[skill];
                      const breakdown = getCheckModifier(
                        character,
                        skill,
                        ruleset,
                      );
                      return (
                        <div
                          key={skill}
                          className="flex items-center justify-between border-b border-border/50 py-1 text-xs"
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={cn(
                                "shrink-0 font-mono text-[10px]",
                                tier === "expertise"
                                  ? "text-amber-500"
                                  : tier === "proficient"
                                    ? "text-primary"
                                    : "text-muted-foreground/45",
                              )}
                              title={
                                tier === "expertise"
                                  ? "Pericia (×2)"
                                  : tier === "proficient"
                                    ? "Competencia"
                                    : "Sin competencia"
                              }
                            >
                              {tier === "expertise"
                                ? "◆"
                                : tier === "proficient"
                                  ? "●"
                                  : "○"}
                            </span>
                            <span className="truncate font-medium">
                              {SKILL_NAMES_ES[skill]}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                              {ABILITY_META[ab].shortEs}
                            </span>
                          </span>
                          <span className="ml-2 shrink-0 font-mono text-xs font-semibold tabular-nums">
                            {formatMod(breakdown.totalMod)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="rounded-none border border-border bg-card/80 p-3">
                  <h3 className="mb-2 flex items-center gap-1.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    <SwordsIcon className="size-3.5 text-rose-500" />
                    <span>Ataques y combate</span>
                  </h3>
                  <div className="flex flex-col gap-1.5">
                    {attacks.map((atk) => (
                      <div
                        key={atk.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-none border border-border/70 bg-background/70 px-2.5 py-1.5 text-xs"
                      >
                        <span className="font-medium text-foreground">
                          {atk.nameEs}
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                          <span>{formatMod(atk.attackBonus)} al impacto ·</span>
                          <DieIcon
                            die={parseDieType(atk.damageDice)}
                            className="size-3.5 text-dice"
                          />
                          <span className="text-foreground">
                            {atk.damageDice}
                          </span>
                          <span>{atk.damageType}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                {(spellStats ||
                  spellSlotEntries.length > 0 ||
                  (character.knownSpells?.length ?? 0) > 0) && (
                  <section className="rounded-none border border-border bg-card/80 p-3">
                    <h3 className="mb-2 flex items-center gap-1.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      <BookOpenIcon className="size-3.5 text-indigo-500" />
                      <span>Grimorio y conjuros</span>
                    </h3>
                    {spellStats && (
                      <div className="mb-2 flex flex-wrap gap-2 font-mono text-[11px] text-muted-foreground">
                        <span className="rounded-none border border-border px-2 py-0.5">
                          Aptitud: {ABILITY_META[spellStats.ability].shortEs}
                        </span>
                        <span className="rounded-none border border-border px-2 py-0.5 text-foreground">
                          CD salvación: {spellStats.spellSaveDc}
                        </span>
                        <span className="rounded-none border border-border px-2 py-0.5 text-foreground">
                          Ataque conjuro:{" "}
                          {formatMod(spellStats.spellAttackBonus)}
                        </span>
                      </div>
                    )}
                    {spellSlotEntries.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {spellSlotEntries.map(([lvl, slot]) => (
                          <span
                            key={lvl}
                            className="rounded-none border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 font-mono text-[11px] text-indigo-700 dark:text-indigo-300"
                          >
                            Nv.{lvl}: {slot.current}/{slot.max}
                          </span>
                        ))}
                      </div>
                    )}
                    {character.knownSpells &&
                      character.knownSpells.length > 0 && (
                        <div className="flex flex-col gap-1">
                          {character.knownSpells.map((slug) => {
                            const spec = CORE_SPELLS_521[slug];
                            const spellLevel = spec?.level ?? getSpell(slug)?.level;
                            const iconMeta = resolveSpellIconMeta(slug);
                            return (
                              <div
                                key={slug}
                                className="flex items-center justify-between gap-2 rounded-none border border-border/60 bg-background/60 px-2.5 py-1 text-xs"
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <SpellSchoolIcon
                                    school={iconMeta.school}
                                    className="size-3.5 shrink-0 text-dice"
                                  />
                                  <span className="truncate font-medium">
                                    {spellDisplayName(slug)}
                                  </span>
                                  <span className="hidden text-[10px] text-muted-foreground sm:inline">
                                    {iconMeta.schoolLabelEs}
                                  </span>
                                </span>
                                <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                                  <SpellEffectIcon
                                    effect={iconMeta.effect}
                                    className="size-3 text-muted-foreground"
                                  />
                                  <span>
                                    {spellLevel !== undefined
                                      ? spellLevel === 0
                                        ? "Truco"
                                        : `Nv.${spellLevel}`
                                      : slug}
                                  </span>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                  </section>
                )}

                <section className="rounded-none border border-border bg-card/80 p-3">
                  <h3 className="mb-2 flex items-center gap-1.5 font-serif text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    <BackpackIcon className="size-3.5 text-emerald-500" />
                    <span>Equipo e inventario ({character.inventory.length})</span>
                  </h3>
                  {character.inventory.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Mochila vacía.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {character.inventory.map((item) => {
                        const normalizedId = item.itemId.trim().toLowerCase();
                        const isArmorOrShield = isStandardArmorId(normalizedId);
                        const isEquipped =
                          item.quantity > 0 &&
                          (normalizedId === "shield"
                            ? shieldEquipped
                            : isArmorOrShield
                              ? equippedArmorId === normalizedId
                              : Boolean(item.equipped));
                        return (
                          <div
                            key={item.itemId}
                            className="flex items-center justify-between gap-2 rounded-none border border-border/60 bg-background/60 px-2.5 py-1 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate">{item.name}</span>
                              {isEquipped && (
                                <span className="shrink-0 rounded-none border border-emerald-500/40 bg-emerald-500/15 px-1 py-0.5 font-mono text-[9.5px] font-medium text-emerald-700 dark:text-emerald-300">
                                  [Equipado]
                                </span>
                              )}
                            </div>
                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                              ×{item.quantity}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-card/75 px-5 py-2.5">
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

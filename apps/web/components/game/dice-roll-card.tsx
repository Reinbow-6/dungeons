"use client";

import { spellDisplayName } from "@dungeons/srd";
import {
  CheckCircle2Icon,
  SkullIcon,
  SparklesIcon,
  XCircleIcon,
} from "lucide-react";

import type { ModifierBreakdownItem } from "@/agent/types";
import {
  ElderberryIcon,
  elderberryIconUrl,
  hasElderberrySpellIcon,
} from "@/components/game/elderberry-icon";
import {
  DieIcon,
  parseDieType,
  type DieType,
} from "@/components/game/die-icon";
import { cn } from "@/lib/utils";
import type { ChatMessagePart, DmToolPart } from "@/tools";

export type DiceRollToolPart = Extract<
  DmToolPart,
  | { type: "tool-resolve_check" }
  | { type: "tool-resolve_save" }
  | { type: "tool-declare_check" }
  | { type: "tool-investigate" }
  | { type: "tool-death_save" }
>;

export type ResolvedDiceRollToolPart = Extract<
  DiceRollToolPart,
  { state: "output-available" }
>;

export function isDiceRollToolPart(
  part: ChatMessagePart,
): part is ResolvedDiceRollToolPart {
  return (
    (part.type === "tool-resolve_check" ||
      part.type === "tool-resolve_save" ||
      part.type === "tool-declare_check" ||
      part.type === "tool-investigate" ||
      part.type === "tool-death_save") &&
    part.state === "output-available"
  );
}

const SKILL_LABELS_ES: Record<string, string> = {
  acrobatics: "Acrobacias",
  animal_handling: "Trato con animales",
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
  sleight_of_hand: "Juego de manos",
  stealth: "Sigilo",
  survival: "Supervivencia",
  initiative: "Iniciativa",
  str: "Fuerza",
  dex: "Destreza",
  con: "Constitución",
  int: "Inteligencia",
  wis: "Sabiduría",
  cha: "Carisma",
};

function labelSkill(raw?: string): string {
  if (!raw) return "Prueba";
  return SKILL_LABELS_ES[raw] ?? raw;
}

function formatMod(mod: number): string {
  return mod >= 0 ? `+ ${mod}` : `- ${Math.abs(mod)}`;
}

/** Glifo del chip de categoría: dado propio, silueta Elderberry o lucide. */
type CategoryGlyph =
  | { kind: "die"; die: DieType }
  | { kind: "elderberry"; name: string }
  | { kind: "sparkles" }
  | { kind: "skull" };

interface RollCategory {
  label: string;
  glyphs: CategoryGlyph[];
}

interface DamageViewModel {
  applied: number;
  type?: string;
  rolls: number[];
  expression?: string;
  target?: string;
}

interface HealingViewModel {
  applied: number;
  target?: string;
}

interface DeathSavesViewModel {
  successes: number;
  failures: number;
  stable: boolean;
}

interface RollViewModel {
  title: string;
  category: RollCategory;
  dcText?: string;
  isHybrid?: boolean;
  rolls: number[];
  naturalRoll: number | null;
  modifier: number | null;
  breakdown?: ModifierBreakdownItem[];
  total: number;
  success: boolean;
  statusLabel: string;
  damage?: DamageViewModel;
  healing?: HealingViewModel;
  deathSaves?: DeathSavesViewModel;
  clues?: Array<{ id: string; titleEs: string }>;
}

const D20_GLYPH: CategoryGlyph = { kind: "die", die: "d20" };

/**
 * Dado de la fila de daño: el tipo que declara la expresión (`1d8+3` → d8) y,
 * sin expresión en el payload (ataques y conjuros declarados no la traen), d8
 * como convención de dado de daño.
 */
function parseDamageDieType(expression?: string): DieType {
  return expression ? parseDieType(expression) : "d8";
}

function parseDamageModifier(expression?: string): number | null {
  if (!expression) return null;
  const trimmed = expression.trim();
  const diceMatch = /^\d+d\d+(?:\s*([+-]\s*\d+))?$/i.exec(trimmed);
  if (!diceMatch) return null;
  if (!diceMatch[1]) return 0;
  return Number(diceMatch[1].replace(/\s+/g, ""));
}

/** Chip de DAÑO: silueta Elderberry del tipo si existe; si no, la cara del dado. */
function damageGlyphs(
  damageType?: string,
  expression?: string,
): CategoryGlyph[] {
  if (damageType && elderberryIconUrl(damageType)) {
    return [{ kind: "elderberry", name: damageType }];
  }
  return [{ kind: "die", die: parseDamageDieType(expression) }];
}

function buildRollViewModel(part: DiceRollToolPart): RollViewModel | null {
  if (part.state !== "output-available") return null;

  switch (part.type) {
    case "tool-resolve_check": {
      const out = part.output;
      if (!out.ok || out.total === undefined) return null;
      const nat = out.naturalRoll ?? null;
      const isCrit = nat === 20;
      const isFumble = nat === 1;
      return {
        title: labelSkill(out.skill ?? part.input?.skill),
        category: { label: "HABILIDAD", glyphs: [D20_GLYPH] },
        dcText: out.dc !== undefined ? `CD ${out.dc}` : undefined,
        rolls: out.rolls ?? (nat !== null ? [nat] : []),
        naturalRoll: nat,
        modifier: out.modifier ?? null,
        breakdown: out.breakdown,
        total: out.total,
        success: Boolean(out.success),
        statusLabel: isCrit
          ? "¡Crítico!"
          : isFumble
            ? "Pifia"
            : out.success
              ? "Éxito"
              : "Fallo",
      };
    }

    case "tool-resolve_save": {
      const out = part.output;
      if (!out.ok || out.total === undefined) return null;
      const nat = out.naturalRoll ?? null;
      const ability = out.ability ?? part.input?.ability;
      return {
        title: ability ? labelSkill(ability) : "Salvación",
        category: { label: "SALVACIÓN", glyphs: [D20_GLYPH] },
        dcText: out.dc !== undefined ? `CD ${out.dc}` : undefined,
        rolls: out.rolls ?? (nat !== null ? [nat] : []),
        naturalRoll: nat,
        modifier: out.modifier ?? null,
        breakdown: out.breakdown,
        total: out.total,
        success: Boolean(out.success),
        statusLabel: nat === 20 ? "¡Crítico!" : out.success ? "Superada" : "Fallida",
      };
    }

    case "tool-declare_check": {
      const out = part.output;
      if (out.ok === false) return null;
      const purpose = out.purpose ?? "check";
      const isInvestigate = purpose === "investigate";
      const isSave = purpose === "save";
      const isAttack = purpose === "attack";
      const isSpell = purpose === "spell";
      const isInitiative = purpose === "initiative";
      const isDamage = purpose === "damage";
      const isDeathSave = purpose === "death_save";
      const isShortRest = purpose === "short_rest";
      const clueCount = out.unlockedClues?.length ?? 0;
      const spellSlug = part.input?.spellId ?? out.skill;
      const spellTitle =
        out.spellNameEs ?? out.attackNameEs ?? spellDisplayName(out.skill);
      const hasDamage =
        out.damageApplied !== undefined && out.damageApplied > 0;
      const hasHealing =
        out.healingApplied !== undefined && out.healingApplied > 0;
      // Daño puro y descanso corto no tiran d20: sin cara de dado en el cuerpo
      // (los dados reales viven en la fila de daño / en el estado).
      const hideFace =
        isDamage || isShortRest || (isSpell && out.naturalRoll === 0);

      let title: string;
      let category: RollCategory;
      if (isAttack) {
        const glyphs: CategoryGlyph[] = [D20_GLYPH];
        if (out.damageType && elderberryIconUrl(out.damageType)) {
          glyphs.push({ kind: "elderberry", name: out.damageType });
        }
        title = out.attackNameEs ?? out.skill;
        category = { label: "ATAQUE", glyphs };
      } else if (isSpell) {
        title = spellTitle;
        category = {
          label: "MAGIA",
          glyphs: hasElderberrySpellIcon(spellSlug)
            ? [{ kind: "elderberry", name: spellSlug }]
            : [{ kind: "sparkles" }],
        };
      } else if (isSave) {
        title = labelSkill(out.skill);
        category = { label: "SALVACIÓN", glyphs: [D20_GLYPH] };
      } else if (isInvestigate) {
        title = labelSkill(out.skill);
        category = { label: "INVESTIGACIÓN", glyphs: [D20_GLYPH] };
      } else if (isInitiative) {
        title = "Iniciativa";
        category = { label: "INICIATIVA", glyphs: [D20_GLYPH] };
      } else if (isDamage) {
        title = out.targetName ?? "Daño";
        category = {
          label: "DAÑO",
          glyphs: damageGlyphs(out.damageType, out.diceExpression),
        };
      } else if (isDeathSave) {
        title = "Salvación de muerte";
        category = { label: "MUERTE", glyphs: [{ kind: "skull" }] };
      } else if (isShortRest) {
        title = "Descanso corto";
        category = { label: "DESCANSO", glyphs: [D20_GLYPH] };
      } else {
        title = labelSkill(out.skill);
        category = { label: "HABILIDAD", glyphs: [D20_GLYPH] };
      }

      return {
        title,
        category,
        dcText: isAttack
          ? `CA ${out.dc}`
          : isSpell
            ? out.hit !== undefined
              ? `CA ${out.dc}`
              : out.dc > 0
                ? `CD ${out.dc}`
                : undefined
            : isInitiative
              ? undefined
              : isDeathSave
                ? "CD 10"
                : isShortRest
                  ? "Dados de Golpe"
                  : `CD ${out.dc}`,
        isHybrid: true,
        rolls: out.dieResults,
        naturalRoll: hideFace ? null : out.naturalRoll,
        modifier: hideFace ? null : out.expectedModifier,
        breakdown: out.breakdown,
        total: out.declaredTotal,
        success: out.success,
        damage: hasDamage
          ? {
              applied: out.damageApplied ?? 0,
              type: out.damageType,
              rolls: out.damageRolls ?? [],
              expression: out.diceExpression,
              target: out.targetName,
            }
          : undefined,
        healing: hasHealing
          ? { applied: out.healingApplied ?? 0, target: out.targetName }
          : undefined,
        statusLabel: isAttack
          ? out.isCritical
            ? `CRÍTICO · ${out.damageApplied ?? 0} daño`
            : out.hit
              ? `Impacto · ${out.damageApplied ?? 0} daño`
              : "Fallo"
          : isSpell
            ? out.isCritical
              ? hasDamage
                ? `CRÍTICO · ${out.damageApplied} daño`
                : "¡Crítico!"
              : hasDamage
                ? `Impacto · ${out.damageApplied} daño`
                : hasHealing
                  ? `+${out.healingApplied} PG`
                  : out.hit === false || !out.success
                    ? "Fallo"
                    : "Resuelto"
            : isInitiative
              ? `Inic. ${out.declaredTotal}`
              : isDamage
                ? `${out.damageApplied ?? out.declaredTotal} daño`
                : isShortRest
                  ? `+${out.declaredTotal} PG`
                  : isInvestigate
                    ? clueCount > 0
                      ? `${clueCount} pista(s)`
                      : out.success
                        ? "Éxito"
                        : "Sin pistas"
                    : out.naturalRoll === 20
                      ? "¡Crítico!"
                      : out.naturalRoll === 1
                        ? "Pifia"
                        : out.success
                          ? isSave
                            ? "Superada"
                            : "Éxito"
                          : isSave
                            ? "Fallida"
                            : "Fallo",
        clues: out.unlockedClues?.map((c) => ({ id: c.id, titleEs: c.titleEs })),
      };
    }

    case "tool-investigate": {
      const out = part.output;
      if (!out.ok || out.total === undefined) return null;
      const clueCount = out.unlockedClues?.length ?? 0;
      return {
        title: labelSkill(part.input?.skill ?? "investigation"),
        category: { label: "INVESTIGACIÓN", glyphs: [D20_GLYPH] },
        dcText: "Escena",
        rolls: out.naturalRoll !== undefined ? [out.naturalRoll] : [],
        naturalRoll: out.naturalRoll ?? null,
        modifier: out.modifier ?? null,
        breakdown: out.breakdown,
        total: out.total,
        success: clueCount > 0,
        statusLabel:
          clueCount > 0 ? `${clueCount} pista(s)` : "Sin pistas nuevas",
        clues: out.unlockedClues?.map((c) => ({ id: c.id, titleEs: c.titleEs })),
      };
    }

    case "tool-death_save": {
      const out = part.output;
      if (!out.ok || out.naturalRoll === undefined) return null;
      const ok = out.naturalRoll >= 10;
      return {
        title: "Salvación de muerte",
        category: { label: "MUERTE", glyphs: [{ kind: "skull" }] },
        dcText: "CD 10",
        rolls: [out.naturalRoll],
        naturalRoll: out.naturalRoll,
        modifier: null,
        total: out.naturalRoll,
        success: ok,
        statusLabel:
          out.naturalRoll === 20
            ? "¡NAT 20!"
            : out.naturalRoll === 1
              ? "2 Fallos"
              : ok
                ? "Éxito"
                : "Fallo",
        deathSaves: out.deathSavesAfter,
      };
    }
  }
}

function CategoryGlyphIcon({ glyph }: { glyph: CategoryGlyph }) {
  switch (glyph.kind) {
    case "die":
      return <DieIcon die={glyph.die} className="size-3.5 text-dice" />;
    case "elderberry":
      return (
        <ElderberryIcon name={glyph.name} className="size-3.5 text-dice" />
      );
    case "sparkles":
      return <SparklesIcon className="size-3.5 text-dice" />;
    case "skull":
      return <SkullIcon className="size-3.5 text-dice" />;
  }
}

function DamageRow({ damage }: { damage: DamageViewModel }) {
  const die = parseDamageDieType(damage.expression);
  const parsedMod = parseDamageModifier(damage.expression);
  const diceSum = damage.rolls.reduce((acc, v) => acc + v, 0);
  const showsExactMath =
    damage.rolls.length > 0 &&
    parsedMod !== null &&
    diceSum + parsedMod === damage.applied;

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border/70 bg-secondary/25 px-3.5 py-1.5">
      {damage.rolls.map((roll, idx) => (
        <span key={idx} className="relative size-7 shrink-0">
          <DieIcon die={die} className="absolute inset-0 size-full text-dice" />
          <span className="absolute left-1/2 top-[54%] -translate-x-1/2 -translate-y-1/2 font-mono text-[10px] font-bold tabular-nums">
            {roll}
          </span>
        </span>
      ))}
      {showsExactMath ? (
        <span className="font-mono text-[11px] tabular-nums text-foreground/90">
          {parsedMod !== 0 ? `${formatMod(parsedMod)} = ` : "= "}
          <span className="font-semibold">{damage.applied}</span>
          {damage.expression && (
            <span className="ml-1.5 text-[10px] text-muted-foreground">
              ({damage.expression})
            </span>
          )}
        </span>
      ) : (
        <span className="font-mono text-[11px] tabular-nums text-foreground/90">
          {damage.expression ? `${damage.expression} → ` : "→ "}
          <span className="font-semibold">{damage.applied}</span>
        </span>
      )}
      {damage.type && (
        <span className="inline-flex items-center gap-1 rounded-none border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
          <ElderberryIcon name={damage.type} className="size-3" />
          {damage.type}
        </span>
      )}
      {damage.target && (
        <span className="font-mono text-[10px] text-muted-foreground">
          {`→ ${damage.target}`}
        </span>
      )}
    </div>
  );
}

function HealingRow({ healing }: { healing: HealingViewModel }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-success/30 bg-success/10 px-3.5 py-1.5">
      <span className="font-mono text-[11px] font-semibold tabular-nums text-success">
        {`+${healing.applied} PG`}
      </span>
      {healing.target && (
        <span className="font-mono text-[10px] text-muted-foreground">
          {`→ ${healing.target}`}
        </span>
      )}
    </div>
  );
}

function DeathSavesRow({ saves }: { saves: DeathSavesViewModel }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border/70 bg-secondary/25 px-3.5 py-1.5">
      <span className="flex items-center gap-1 font-mono text-[10px] text-success">
        Éxitos
        {[0, 1, 2].map((idx) => (
          <span
            key={idx}
            className={cn(
              "size-2 border border-success/55",
              idx < saves.successes && "bg-success",
            )}
          />
        ))}
      </span>
      <span className="flex items-center gap-1 font-mono text-[10px] text-destructive">
        Fallos
        {[0, 1, 2].map((idx) => (
          <span
            key={idx}
            className={cn(
              "size-2 border border-destructive/55",
              idx < saves.failures && "bg-destructive",
            )}
          />
        ))}
      </span>
      {saves.failures === 2 && !saves.stable && (
        <span className="w-full text-[10px] font-semibold text-destructive">
          Un fallo más y muere.
        </span>
      )}
    </div>
  );
}

export function DiceRollCard({ part }: { part: DiceRollToolPart }) {
  const vm = buildRollViewModel(part);
  if (!vm) return null;

  const isCritical = vm.naturalRoll === 20;
  const isFumble = vm.naturalRoll === 1;
  const rollsTitle =
    vm.rolls.length > 1 ? `Dados lanzados: [${vm.rolls.join(", ")}]` : undefined;

  return (
    <div className="my-1.5 flex justify-center">
      <div
        className={cn(
          "w-full max-w-md overflow-hidden rounded-none border border-border border-l-2 bg-card",
          isCritical
            ? "border-l-primary"
            : vm.success
              ? "border-l-success"
              : "border-l-destructive",
        )}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border bg-secondary/45 px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {vm.category.glyphs.map((glyph, idx) => (
                <CategoryGlyphIcon key={`${glyph.kind}-${idx}`} glyph={glyph} />
              ))}
              {vm.category.label}
            </span>
            <span className="truncate font-serif text-sm font-semibold tracking-tight text-card-foreground">
              {vm.title}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {vm.isHybrid && (
              <span className="rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary">
                MANUAL
              </span>
            )}
            {vm.dcText && (
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {vm.dcText}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            {vm.naturalRoll !== null && (
              <span className="relative size-11 shrink-0" title={rollsTitle}>
                <DieIcon
                  die="d20"
                  className="absolute inset-0 size-full text-dice"
                />
                <span
                  className={cn(
                    "absolute left-1/2 top-[54%] -translate-x-1/2 -translate-y-1/2 font-mono text-sm font-bold tabular-nums",
                    isCritical && "text-primary",
                    isFumble && "text-destructive",
                  )}
                >
                  {vm.naturalRoll}
                </span>
              </span>
            )}
            {vm.naturalRoll !== null && vm.modifier !== null && (
              <>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {`${vm.naturalRoll} ${formatMod(vm.modifier)} =`}
                </span>
                <div className="h-5 w-px bg-border" />
              </>
            )}
            <span className="font-mono text-xl font-bold tabular-nums text-card-foreground">
              {vm.total}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {vm.success ? (
              <>
                <CheckCircle2Icon className="size-4 text-success" />
                <span className="text-xs font-semibold text-success">
                  {vm.statusLabel}
                </span>
              </>
            ) : (
              <>
                <XCircleIcon className="size-4 text-destructive" />
                <span className="text-xs font-semibold text-destructive">
                  {vm.statusLabel}
                </span>
              </>
            )}
          </div>
        </div>

        {vm.breakdown && vm.breakdown.length > 0 && (
          <div className="flex flex-wrap gap-1 border-t border-border/70 bg-secondary/20 px-3.5 py-1.5 font-mono text-[10px] tabular-nums">
            {vm.breakdown.map((item, idx) => (
              <span
                key={`${item.slug}-${idx}`}
                className={cn(
                  "rounded-none border px-1.5 py-0.5",
                  item.ignored
                    ? "border-border/60 bg-muted/40 text-muted-foreground line-through opacity-60"
                    : item.value >= 0
                      ? "border-border bg-background/80 text-foreground"
                      : "border-destructive/30 bg-destructive/10 text-destructive",
                )}
                title={
                  item.ignored
                    ? `Anulado por apilamiento (${item.type})`
                    : `${item.labelEs} (${item.type})`
                }
              >
                {`${item.labelEs} ${formatMod(item.value)}${item.diceExpression ? ` (${item.diceExpression})` : ""}`}
              </span>
            ))}
          </div>
        )}

        {vm.damage && vm.damage.applied > 0 && <DamageRow damage={vm.damage} />}
        {vm.healing && vm.healing.applied > 0 && (
          <HealingRow healing={vm.healing} />
        )}
        {vm.deathSaves && <DeathSavesRow saves={vm.deathSaves} />}
      </div>
    </div>
  );
}

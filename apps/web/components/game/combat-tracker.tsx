"use client";

import { getEffectiveAc, type Combatant, type CombatState } from "@dungeons/rules";
import { ChevronRight, Shield, Skull, Swords } from "lucide-react";

import { findNextCombatantIndex } from "@/components/game/combat-ribbon";
import { formatFeetAsMeters } from "@/lib/utils";

function getHpBarColor(c: Combatant): string {
  if (c.kind === "enemy") return "bg-destructive";
  if (c.hp.current <= 0) return "bg-destructive";
  const ratio = c.hp.max > 0 ? c.hp.current / c.hp.max : 0;
  if (ratio > 0.5) return "bg-success";
  if (ratio > 0.25) return "bg-primary";
  return "bg-destructive";
}

function getKindBadge(kind: Combatant["kind"]): {
  label: string;
  className: string;
} {
  if (kind === "pc") {
    return {
      label: "PJ",
      className: "border-primary/40 bg-primary/10 text-primary",
    };
  }
  if (kind === "ally") {
    return {
      label: "Aliado",
      className: "border-success/40 bg-success/10 text-success",
    };
  }
  if (kind === "neutral") {
    return {
      label: "Neutral",
      className: "border-border bg-muted text-muted-foreground",
    };
  }
  return {
    label: "Enemigo",
    className: "border-border bg-background text-destructive",
  };
}

export function CombatTracker({
  combat,
  onNextTurn,
  advancingTurn = false,
}: {
  combat: CombatState | null | undefined;
  onNextTurn?: () => void;
  advancingTurn?: boolean;
}) {
  if (!combat || !combat.active) {
    return null;
  }

  const activeCombatant = combat.combatants[combat.turnIndex];
  const nextIndex = findNextCombatantIndex(combat);

  return (
    <section
      aria-label="Rastreador de combate"
      className="flex flex-col gap-2.5 rounded-none border border-border border-l-2 border-l-destructive bg-card p-3"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <div className="flex items-center gap-1.5">
          <Swords className="size-3.5 text-destructive" />
          <h3 className="font-serif text-sm font-semibold tracking-tight">Combate activo</h3>
        </div>
        <div className="flex items-center gap-1.5">
          {onNextTurn && (
            <button
              type="button"
              disabled={advancingTurn}
              onClick={onNextTurn}
              title="Avanzar al siguiente turno sin llamar al narrador"
              className="rounded-none border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted disabled:opacity-50"
            >
              {advancingTurn ? "Pasando…" : "Pasar turno"}
            </button>
          )}
          <span className="rounded-none border border-border bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-foreground">
            Ronda {combat.round}
          </span>
        </div>
      </div>

      {activeCombatant && !activeCombatant.defeated && (
        <div className="flex flex-col gap-1.5 rounded-none border border-border bg-muted/70 px-2 py-1.5 text-[11px]">
          <div className="flex items-center gap-1.5">
            <ChevronRight className="size-3.5 shrink-0 text-primary" />
            <span className="text-muted-foreground">Turno actual:</span>
            <span className="truncate font-semibold text-foreground">
              {activeCombatant.name}
            </span>
          </div>
          <div
            aria-label="Economía de acciones del turno"
            className="grid grid-cols-4 gap-1 font-mono text-[10px]"
          >
            <span
              className={
                activeCombatant.actionUsed
                  ? "rounded-none border border-border bg-background/40 px-1 py-0.5 text-center text-muted-foreground line-through opacity-70"
                  : "rounded-none border border-emerald-500/35 bg-emerald-500/10 px-1 py-0.5 text-center font-medium text-emerald-700 dark:text-emerald-300"
              }
            >
              Acción
            </span>
            <span
              className={
                activeCombatant.bonusActionUsed
                  ? "rounded-none border border-border bg-background/40 px-1 py-0.5 text-center text-muted-foreground line-through opacity-70"
                  : "rounded-none border border-amber-500/35 bg-amber-500/10 px-1 py-0.5 text-center font-medium text-amber-700 dark:text-amber-300"
              }
            >
              Adicional
            </span>
            <span
              className={
                activeCombatant.reactionUsed
                  ? "rounded-none border border-border bg-background/40 px-1 py-0.5 text-center text-muted-foreground line-through opacity-70"
                  : "rounded-none border border-sky-500/35 bg-sky-500/10 px-1 py-0.5 text-center font-medium text-sky-700 dark:text-sky-300"
              }
            >
              Reacción
            </span>
            <span
              title={`Movimiento disponible: ${formatFeetAsMeters(activeCombatant.movementRemaining ?? activeCombatant.speed ?? 30)}`}
              className="rounded-none border border-border bg-background/70 px-1 py-0.5 text-center tabular-nums text-foreground"
            >
              Mov {activeCombatant.movementRemaining ?? activeCombatant.speed ?? 30}p
            </span>
          </div>
        </div>
      )}

      <ul className="flex flex-col gap-1.5">
        {combat.combatants.map((c, idx) => {
          const isCurrentTurn = idx === combat.turnIndex && !c.defeated;
          const isNextTurn = idx === nextIndex && !c.defeated;
          const isEnemy = c.kind === "enemy";
          const hpPercent =
            c.hp.max > 0
              ? Math.max(0, Math.min(100, Math.round((c.hp.current / c.hp.max) * 100)))
              : 0;
          const kindBadge = getKindBadge(c.kind);
          const effAc = getEffectiveAc(c);
          const acModified = effAc.effectiveAc !== c.ac;
          const acTooltip = acModified
            ? effAc.breakdown
                .filter((b) => !b.ignored)
                .map((b) => `${b.labelEs} ${b.value >= 0 ? `+${b.value}` : b.value}`)
                .join(" · ")
            : `Clase de Armadura ${c.ac}`;

          return (
            <li
              key={c.id}
              className={[
                "flex flex-col gap-1.5 rounded-none border px-2.5 py-2 transition-colors",
                isCurrentTurn
                  ? "border-primary/40 border-l-2 border-l-primary bg-primary/[0.06] dark:bg-primary/[0.14]"
                  : "border-border bg-muted/20",
                c.defeated ? "opacity-60" : "",
              ].join(" ")}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="inline-flex size-5 shrink-0 items-center justify-center rounded-none border border-border bg-muted font-mono text-[10px] font-semibold tabular-nums"
                    title={`Iniciativa ${c.initiative}`}
                  >
                    {c.initiative}
                  </span>
                  {isEnemy && !c.defeated && (
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full bg-destructive"
                    />
                  )}
                  <span
                    className={[
                      "truncate font-medium",
                      c.defeated
                        ? "line-through text-muted-foreground"
                        : isEnemy
                          ? "text-destructive"
                          : "text-foreground",
                    ].join(" ")}
                  >
                    {c.name}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <span
                    className={`rounded-none border px-1.5 py-0.5 text-[10px] font-medium ${kindBadge.className}`}
                  >
                    {kindBadge.label}
                  </span>
                  {isCurrentTurn && (
                    <span className="rounded-none bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                      Turno
                    </span>
                  )}
                  {isNextTurn && (
                    <span className="rounded-none border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      Siguiente
                    </span>
                  )}
                  {c.defeated && (
                    <span className="inline-flex items-center gap-0.5 rounded-none border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                      <Skull className="size-2.5" />
                      Derrotado
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-none bg-muted">
                  <div
                    className={`h-full rounded-none transition-all ${getHpBarColor(c)}`}
                    style={{ width: `${hpPercent}%` }}
                  />
                </div>
                <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums">
                  {c.hp.current}/{c.hp.max} PG
                </span>
                <span
                  className={[
                    "inline-flex shrink-0 items-center gap-0.5 rounded-none border px-1 py-0.5 font-mono text-[10px]",
                    acModified
                      ? "border-sky-500/40 bg-sky-500/10 font-semibold text-sky-700 dark:text-sky-300"
                      : "border-border bg-background text-muted-foreground",
                  ].join(" ")}
                  title={acTooltip}
                >
                  <Shield className="size-2.5" />
                  CA {effAc.effectiveAc}
                </span>
              </div>

              {(c.vulnerabilities.length > 0 ||
                c.immunities.length > 0 ||
                (c.resistances && c.resistances.length > 0) ||
                (c.conditions && c.conditions.length > 0) ||
                (c.activeEffects && c.activeEffects.length > 0) ||
                (!isCurrentTurn && !c.defeated && c.reactionUsed)) && (
                <div className="flex flex-wrap gap-1 border-t border-border/60 pt-1 text-[10px] text-muted-foreground">
                  {!isCurrentTurn && !c.defeated && c.reactionUsed && (
                    <span className="rounded-none border border-border bg-muted/60 px-1 py-0.5 font-mono text-muted-foreground">
                      Reacción usada
                    </span>
                  )}
                  {c.activeEffects &&
                    c.activeEffects.map((ef) => (
                      <span
                        key={ef.id}
                        className="rounded-none border border-sky-500/30 bg-sky-500/10 px-1 py-0.5 font-mono text-sky-700 dark:text-sky-300"
                        title={ef.concentrationSpell ? `Concentración: ${ef.concentrationSpell}` : ef.labelEs}
                      >
                        {ef.labelEs}
                        {ef.remainingRounds !== null ? ` · ${ef.remainingRounds}r` : ""}
                      </span>
                    ))}
                  {c.vulnerabilities.length > 0 && (
                    <span className="rounded-none border border-amber-500/25 bg-amber-500/10 px-1 py-0.5 text-amber-700 dark:text-amber-300">
                      Vuln: {c.vulnerabilities.join(", ")}
                    </span>
                  )}
                  {c.resistances && c.resistances.length > 0 && (
                    <span className="rounded-none border border-indigo-500/25 bg-indigo-500/10 px-1 py-0.5 text-indigo-700 dark:text-indigo-300">
                      Res: {c.resistances.join(", ")}
                    </span>
                  )}
                  {c.immunities.length > 0 && (
                    <span className="rounded-none border border-border bg-muted px-1 py-0.5">
                      Inmune: {c.immunities.join(", ")}
                    </span>
                  )}
                  {c.conditions && c.conditions.length > 0 && (
                    <span className="rounded-none border border-rose-500/25 bg-rose-500/10 px-1 py-0.5 text-rose-700 dark:text-rose-300">
                      Cond: {c.conditions.join(", ")}
                    </span>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

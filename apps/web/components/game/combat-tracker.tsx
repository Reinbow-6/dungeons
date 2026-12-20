"use client";

import {
  getEffectiveAc,
  type Character,
  type Combatant,
  type CombatState,
  type RulesetProfile,
} from "@dungeons/rules";
import {
  ChevronDown,
  ChevronRight,
  Crosshair,
  Shield,
  Skull,
  Swords,
} from "lucide-react";
import * as React from "react";

import { findNextCombatantIndex } from "@/components/game/combat-ribbon";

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
  characters,
  ruleset,
  onNextTurn,
  advancingTurn = false,
  selectedTargetId = null,
  onSelectTarget,
}: {
  combat: CombatState | null | undefined;
  characters?: Record<string, Character>;
  ruleset?: RulesetProfile;
  onNextTurn?: () => void;
  advancingTurn?: boolean;
  selectedTargetId?: string | null;
  onSelectTarget?: (combatant: Combatant) => void;
}) {
  const [collapsed, setCollapsed] = React.useState(false);

  if (!combat || !combat.active) {
    return null;
  }

  const activeCombatant = combat.combatants[combat.turnIndex];
  const nextIndex = findNextCombatantIndex(combat, { characters, ruleset });
  const selectedTarget = selectedTargetId
    ? combat.combatants.find((c) => c.id === selectedTargetId && !c.defeated)
    : undefined;

  return (
    <section
      aria-label="Rastreador de combate"
      className="flex flex-col gap-2.5 rounded-none border border-border border-l-2 border-l-destructive bg-card p-3"
    >
      <div
        className={[
          "flex items-center justify-between gap-2",
          collapsed ? "" : "border-b border-border pb-2",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((prev) => !prev)}
          className="flex min-w-0 items-center gap-1.5 rounded-none text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Swords className="size-3.5 shrink-0 text-destructive" />
          <h3 className="truncate font-serif text-sm font-semibold tracking-tight">
            Combate activo
          </h3>
          {collapsed ? (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          )}
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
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

      {collapsed ? (
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-muted-foreground">
          {activeCombatant && !activeCombatant.defeated && (
            <span className="truncate">
              Turno:{" "}
              <strong className="font-semibold text-foreground">
                {activeCombatant.name}
              </strong>
            </span>
          )}
          {selectedTarget && (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-destructive">
              <Crosshair className="size-2.5" aria-hidden="true" />
              {selectedTarget.name}
            </span>
          )}
        </div>
      ) : (
        <>

      {activeCombatant && !activeCombatant.defeated && (
        <div className="flex items-center gap-1.5 rounded-none border border-border bg-muted/70 px-2 py-1.5 text-[11px]">
          <ChevronRight className="size-3.5 shrink-0 text-primary" />
          <span className="text-muted-foreground">Turno actual:</span>
          <span className="truncate font-semibold text-foreground">
            {activeCombatant.name}
          </span>
        </div>
      )}

      <ul className="flex flex-col gap-1.5">
        {combat.combatants.map((c, idx) => {
          const isCurrentTurn = idx === combat.turnIndex && !c.defeated;
          const isNextTurn = idx === nextIndex && !c.defeated;
          const isEnemy = c.kind === "enemy";
          const canTarget = Boolean(onSelectTarget) && isEnemy && !c.defeated;
          const isTargeted =
            isEnemy && !c.defeated && selectedTargetId === c.id;
          const hpPercent =
            c.hp.max > 0
              ? Math.max(0, Math.min(100, Math.round((c.hp.current / c.hp.max) * 100)))
              : 0;
          const kindBadge = getKindBadge(c.kind);
          const pc =
            c.kind === "pc" ? characters?.[c.actorId ?? c.id] : undefined;
          const tempHp = pc?.hp.temp ?? 0;
          const effAc = getEffectiveAc(c);
          const acModified = effAc.effectiveAc !== c.ac;
          const acTooltip = acModified
            ? effAc.breakdown
                .filter((b) => !b.ignored)
                .map((b) => `${b.labelEs} ${b.value >= 0 ? `+${b.value}` : b.value}`)
                .join(" · ")
            : `Clase de Armadura ${c.ac}`;

          const rowContent = (
            <>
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
                  {isTargeted && (
                    <span className="inline-flex items-center gap-0.5 rounded-none border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                      <Crosshair className="size-2.5" aria-hidden="true" />
                      Objetivo
                    </span>
                  )}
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
                  {c.hp.current}/{c.hp.max}
                  {tempHp > 0 ? (
                    <span className="ml-0.5 text-dice">+{tempHp}</span>
                  ) : null}{" "}
                  PG
                </span>
                <span
                  className={[
                    "inline-flex shrink-0 items-center gap-0.5 rounded-none border px-1 py-0.5 font-mono text-[10px]",
                    acModified
                      ? "border-dice/40 bg-dice/10 font-semibold text-dice"
                      : "border-border bg-background text-muted-foreground",
                  ].join(" ")}
                  title={acTooltip}
                >
                  <Shield className="size-2.5" />
                  CA {effAc.effectiveAc}
                </span>
                {(c.attacksPerAction ?? 1) > 1 && (
                  <span
                    className={[
                      "inline-flex shrink-0 items-center rounded-none border px-1 py-0.5 font-mono text-[10px] tabular-nums",
                      isCurrentTurn &&
                      (c.attacksRemaining ?? c.attacksPerAction ?? 1) > 0
                        ? "border-primary/40 bg-primary/10 font-semibold text-primary"
                        : "border-border bg-background text-muted-foreground",
                    ].join(" ")}
                    title={`Ataques restantes de la Acción (Ataque adicional / Multiattack): ${c.attacksRemaining ?? c.attacksPerAction}/${c.attacksPerAction}`}
                  >
                    Atq {c.attacksRemaining ?? c.attacksPerAction}/{c.attacksPerAction}
                  </span>
                )}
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
                        className="rounded-none border border-dice/30 bg-dice/10 px-1 py-0.5 font-mono text-dice"
                        title={ef.concentrationSpell ? `Concentración: ${ef.concentrationSpell}` : ef.labelEs}
                      >
                        {ef.labelEs}
                        {ef.remainingRounds !== null ? ` · ${ef.remainingRounds}r` : ""}
                      </span>
                    ))}
                  {c.vulnerabilities.length > 0 && (
                    <span className="rounded-none border border-primary/30 bg-primary/10 px-1 py-0.5 text-primary">
                      Vuln: {c.vulnerabilities.join(", ")}
                    </span>
                  )}
                  {c.resistances && c.resistances.length > 0 && (
                    <span className="rounded-none border border-dice/30 bg-dice/10 px-1 py-0.5 text-dice">
                      Res: {c.resistances.join(", ")}
                    </span>
                  )}
                  {c.immunities.length > 0 && (
                    <span className="rounded-none border border-border bg-muted px-1 py-0.5">
                      Inmune: {c.immunities.join(", ")}
                    </span>
                  )}
                  {c.conditions && c.conditions.length > 0 && (
                    <span className="rounded-none border border-destructive/30 bg-destructive/10 px-1 py-0.5 text-destructive">
                      Cond: {c.conditions.join(", ")}
                    </span>
                  )}
                </div>
              )}
            </>
          );

          return (
            <li
              key={c.id}
              data-combatant-id={c.id}
              data-targeted={isTargeted ? "true" : undefined}
              className={[
                "rounded-none border transition-colors",
                isTargeted
                  ? "border-destructive/60 border-l-2 border-l-destructive bg-destructive/[0.06] dark:bg-destructive/[0.14]"
                  : isCurrentTurn
                    ? "border-primary/40 border-l-2 border-l-primary bg-primary/[0.06] dark:bg-primary/[0.14]"
                    : "border-border bg-muted/20",
                canTarget && !isTargeted
                  ? "hover:border-destructive/40 hover:bg-destructive/[0.04]"
                  : "",
                c.defeated ? "opacity-60" : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {canTarget ? (
                <button
                  type="button"
                  aria-pressed={isTargeted}
                  onClick={() => onSelectTarget?.(c)}
                  title={
                    isTargeted
                      ? `Quitar objetivo (${c.name})`
                      : `Targetear a ${c.name} en el chat`
                  }
                  className="flex w-full cursor-pointer flex-col gap-1.5 px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {rowContent}
                </button>
              ) : (
                <div className="flex flex-col gap-1.5 px-2.5 py-2">
                  {rowContent}
                </div>
              )}
            </li>
          );
        })}
      </ul>
        </>
      )}
    </section>
  );
}

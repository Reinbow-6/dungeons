"use client";

import type { Combatant, CombatState, GameEvent } from "@dungeons/rules";
import { Grid3x3Icon, SkullIcon, SwordsIcon } from "lucide-react";

import type { CombatStartToolOutput } from "@/agent/types";
import { Avatar } from "@/components/game/avatar";
import { cn } from "@/lib/utils";

/**
 * Finds the next non-defeated combatant index after `combat.turnIndex` without
 * mutating or rotating the fixed initiative order.
 */
export function findNextCombatantIndex(combat: CombatState): number | null {
  const count = combat.combatants.length;
  if (count <= 1) return null;
  for (let offset = 1; offset < count; offset += 1) {
    const idx = (combat.turnIndex + offset) % count;
    const candidate = combat.combatants[idx];
    if (candidate && !candidate.defeated) {
      return idx;
    }
  }
  return null;
}

function getCombatantHpBarClass(c: Combatant): string {
  if (c.kind === "enemy") return "bg-destructive";
  if (c.hp.current <= 0) return "bg-destructive";
  const ratio = c.hp.max > 0 ? c.hp.current / c.hp.max : 0;
  if (ratio > 0.5) return "bg-success";
  if (ratio > 0.25) return "bg-primary";
  return "bg-destructive";
}

export interface CombatRibbonProps {
  combat: CombatState | null | undefined;
  onNextTurn?: () => void;
  advancingTurn?: boolean;
  onSelectActor?: (actorId: string) => void;
  typingActorIds?: ReadonlySet<string>;
  onOpenBoard?: () => void;
  boardOpen?: boolean;
}

/**
 * Persistent top initiative ribbon shown during active combat.
 * Keeps combatants in fixed initiative order, highlights the active turn and
 * marks "Siguiente", and styles enemies in red only on name/dot/HP bar.
 */
export function CombatRibbon({
  combat,
  onNextTurn,
  advancingTurn = false,
  onSelectActor,
  typingActorIds,
  onOpenBoard,
  boardOpen = false,
}: CombatRibbonProps) {
  if (!combat || !combat.active) {
    return null;
  }

  const nextIdx = findNextCombatantIndex(combat);

  return (
    <section
      aria-label="Orden de iniciativa del combate"
      className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-2 py-1.5 sm:px-3.5"
    >
      <div className="flex shrink-0 items-center gap-1.5 border-r border-border pr-2">
        <SwordsIcon
          className="size-3.5 shrink-0 text-destructive"
          aria-hidden="true"
        />
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] tabular-nums text-foreground">
          R{combat.round}
        </span>
      </div>

      <ol
        aria-label="Combatientes en orden fijo de iniciativa"
        className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {combat.combatants.map((c, idx) => {
          const isActive = idx === combat.turnIndex && !c.defeated;
          const isNext = idx === nextIdx && !c.defeated;
          const isEnemy = c.kind === "enemy";
          const actorKey = c.actorId ?? c.id;
          const isTyping = Boolean(
            c.kind === "pc" && typingActorIds?.has(actorKey),
          );
          const hpPct =
            c.hp.max > 0
              ? Math.max(
                  0,
                  Math.min(100, Math.round((c.hp.current / c.hp.max) * 100)),
                )
              : 0;
          const clickablePc = c.kind === "pc" && Boolean(onSelectActor);

          const body = (
            <>
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={cn(
                      "shrink-0 font-mono text-[10px] font-semibold tabular-nums",
                      isActive ? "text-primary" : "text-muted-foreground",
                    )}
                    title={`Iniciativa ${c.initiative}`}
                  >
                    {c.initiative}
                  </span>
                  {isEnemy ? (
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full bg-destructive"
                    />
                  ) : (
                    <Avatar
                      id={actorKey}
                      name={c.name}
                      size="xs"
                      active={isActive}
                    />
                  )}
                  <span
                    className={cn(
                      "truncate text-xs font-medium",
                      c.defeated
                        ? "text-muted-foreground line-through"
                        : isEnemy
                          ? "text-destructive"
                          : "text-foreground",
                    )}
                  >
                    {c.name}
                  </span>
                </div>

                {isActive ? (
                  <span className="shrink-0 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-primary">
                    Turno
                  </span>
                ) : isNext ? (
                  <span className="shrink-0 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Siguiente
                  </span>
                ) : c.defeated ? (
                  <SkullIcon
                    className="size-3 shrink-0 text-muted-foreground"
                    aria-label="Derrotado"
                  />
                ) : null}
              </div>

              <div className="mt-1 flex items-center gap-1.5">
                <div className="h-1 flex-1 overflow-hidden bg-muted">
                  <div
                    className={cn("h-full transition-[width]", getCombatantHpBarClass(c))}
                    style={{ width: `${hpPct}%` }}
                  />
                </div>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                  {c.hp.current}/{c.hp.max}
                </span>
              </div>

              {isTyping && (
                <div className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                  <span className="size-1.5 animate-pulse rounded-full bg-primary" />
                  <span>escribiendo…</span>
                </div>
              )}
            </>
          );

          const itemClass = cn(
            "flex min-w-[136px] max-w-[190px] shrink-0 flex-col rounded-none border px-2 py-1 text-left transition-colors",
            isActive
              ? "border-primary/40 border-l-2 border-l-primary bg-primary/[0.06] dark:bg-primary/[0.14]"
              : "border-border bg-background/80",
            c.defeated && "opacity-55",
            clickablePc &&
              "cursor-pointer hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          );

          return (
            <li
              key={c.id}
              aria-current={isActive ? "step" : undefined}
              data-combatant-id={c.id}
              data-combatant-state={
                isActive
                  ? "active"
                  : isNext
                    ? "next"
                    : c.defeated
                      ? "defeated"
                      : "waiting"
              }
              className="shrink-0"
            >
              {clickablePc ? (
                <button
                  type="button"
                  onClick={() => onSelectActor?.(actorKey)}
                  className={itemClass}
                >
                  {body}
                </button>
              ) : (
                <div className={itemClass}>{body}</div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="flex shrink-0 items-center gap-1.5">
        {onOpenBoard && !boardOpen && (
          <button
            type="button"
            onClick={onOpenBoard}
            title="Abrir tablero táctico (Alt+B / Alt+3)"
            aria-label="Abrir tablero táctico"
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-none border border-border bg-background px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Grid3x3Icon className="size-3.5 text-primary" />
            <span className="hidden sm:inline">Tablero</span>
          </button>
        )}

        {onNextTurn && (
          <button
            type="button"
            disabled={advancingTurn}
            onClick={onNextTurn}
            title="Avanzar al siguiente turno sin llamar al narrador"
            className="h-7 shrink-0 rounded-none border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {advancingTurn ? "Pasando…" : "Pasar turno"}
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * Reconciles `combat_start` initiative order with any subsequent manual
 * initiative rolls (`CHECK_RESOLVED` with `skill === "initiative"`) recorded
 * during that combat encounter (BUG-04).
 */
export function resolveCombatStartInitiativeOrder(
  output: CombatStartToolOutput,
  events?: readonly GameEvent[],
): {
  order: NonNullable<CombatStartToolOutput["initiativeOrder"]>;
  activeCombatant: CombatStartToolOutput["activeCombatant"];
} {
  const baseOrder = (output.initiativeOrder ?? []).map((entry) => ({
    ...entry,
  }));
  if (!events || events.length === 0 || typeof output.seq !== "number") {
    return {
      order: baseOrder,
      activeCombatant: output.activeCombatant ?? baseOrder[0],
    };
  }

  let updatedAny = false;
  const overrides = new Map<string, number>();
  const sortedEvents = events
    .filter((ev) => ev.revertedByEventId === null && ev.seq > output.seq!)
    .sort((a, b) => a.seq - b.seq);

  for (const ev of sortedEvents) {
    if (ev.type === "COMBAT_STARTED" || ev.type === "COMBAT_ENDED") {
      break;
    }
    if (
      ev.type === "CHECK_RESOLVED" &&
      ev.payload?.skill === "initiative" &&
      typeof ev.payload?.actorId === "string" &&
      typeof ev.payload?.total === "number"
    ) {
      overrides.set(ev.payload.actorId, ev.payload.total);
    }
  }

  if (overrides.size > 0) {
    for (const entry of baseOrder) {
      const nextInit = overrides.get(entry.id);
      if (nextInit !== undefined && nextInit !== entry.initiative) {
        entry.initiative = nextInit;
        updatedAny = true;
      }
    }
  }

  if (!updatedAny) {
    return {
      order: baseOrder,
      activeCombatant: output.activeCombatant ?? baseOrder[0],
    };
  }

  baseOrder.sort((a, b) => b.initiative - a.initiative);
  const top = baseOrder[0];
  return {
    order: baseOrder,
    activeCombatant: top
      ? { id: top.id, name: top.name, kind: top.kind, initiative: top.initiative }
      : output.activeCombatant,
  };
}

/**
 * Editorial banner displayed inline in the message thread when combat begins.
 */
export function CombatStartBanner({
  output,
  events,
}: {
  output: CombatStartToolOutput;
  events?: readonly GameEvent[];
}) {
  if (!output.ok) return null;
  const { order, activeCombatant } = resolveCombatStartInitiativeOrder(
    output,
    events,
  );

  return (
    <div
      role="status"
      aria-label="Comenzó el combate"
      className="my-1.5 rounded-none border border-border border-l-2 border-l-destructive bg-card px-3.5 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SwordsIcon
            className="size-4 shrink-0 text-destructive"
            aria-hidden="true"
          />
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-destructive">
              Combate · Ronda {output.round ?? 1}
            </p>
            <h3 className="font-serif text-base font-semibold tracking-tight text-foreground">
              Comenzó el combate
            </h3>
          </div>
        </div>
        {activeCombatant && (
          <span className="rounded-none border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
            Abre: {activeCombatant.name} ({activeCombatant.initiative})
          </span>
        )}
      </div>

      {order.length > 0 && (
        <ol className="mt-2 flex flex-wrap gap-1.5 border-t border-border/70 pt-2">
          {order.map((entry) => {
            const isEnemy = entry.kind === "enemy";
            return (
              <li
                key={entry.id}
                className="inline-flex items-center gap-1.5 rounded-none border border-border/70 bg-background/70 px-2 py-0.5 text-[11px]"
              >
                <span className="font-mono text-[10px] font-semibold tabular-nums text-muted-foreground">
                  {entry.initiative}
                </span>
                {isEnemy && (
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-destructive"
                  />
                )}
                <span
                  className={cn(
                    "font-medium",
                    isEnemy ? "text-destructive" : "text-foreground",
                  )}
                >
                  {entry.name}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

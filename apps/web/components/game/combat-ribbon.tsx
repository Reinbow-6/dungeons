"use client";

import type {
  Character,
  CombatState,
  GameEvent,
  RulesetProfile,
} from "@dungeons/rules";
import { Grid3x3Icon, SwordsIcon } from "lucide-react";

import type { CombatStartToolOutput } from "@/agent/types";
import { Avatar } from "@/components/game/avatar";
import { cn } from "@/lib/utils";

/**
 * Finds the next eligible combatant index after `combat.turnIndex` without
 * mutating or rotating the fixed initiative order (skips defeated, neutral,
 * and stable 0-HP PCs in `5e-full`, matching `isEligibleTurnCombatant`).
 */
export function findNextCombatantIndex(
  combat: CombatState,
  options?: {
    characters?: Record<string, Character>;
    ruleset?: RulesetProfile;
  },
): number | null {
  const count = combat.combatants.length;
  if (count <= 1) return null;
  const ruleset = options?.ruleset ?? "5e-full";
  for (let offset = 1; offset < count; offset += 1) {
    const idx = (combat.turnIndex + offset) % count;
    const candidate = combat.combatants[idx];
    if (!candidate || candidate.defeated || candidate.kind === "neutral") {
      continue;
    }
    if (
      ruleset === "5e-full" &&
      candidate.kind === "pc" &&
      options?.characters
    ) {
      const pc = options.characters[candidate.actorId ?? candidate.id];
      if (
        pc &&
        pc.hp.current <= 0 &&
        Boolean(pc.deathSaves?.stable) &&
        (pc.deathSaves?.failures ?? 0) < 3
      ) {
        continue;
      }
    }
    return idx;
  }
  return null;
}

export interface CombatRibbonProps {
  combat: CombatState | null | undefined;
  characters?: Record<string, Character>;
  ruleset?: RulesetProfile;
  onNextTurn?: () => void;
  advancingTurn?: boolean;
  onSelectActor?: (actorId: string) => void;
  typingActorIds?: ReadonlySet<string>;
  onOpenBoard?: () => void;
  boardOpen?: boolean;
}

/**
 * Minimal one-line combat status bar pinned between the header and the thread
 * while combat is active: round, whose turn it is and who comes next. The
 * full initiative rail with HP already lives in the panel's CombatTracker and
 * in the tactical board, so this strip never duplicates it. Clicking the
 * active PC selects them as the active character (same behavior as before).
 */
export function CombatRibbon({
  combat,
  characters,
  ruleset,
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

  const nextIdx = findNextCombatantIndex(combat, { characters, ruleset });
  const active = combat.combatants[combat.turnIndex];
  const next = nextIdx === null ? null : (combat.combatants[nextIdx] ?? null);
  const activeKey = active?.actorId ?? active?.id ?? "";
  const nextKey = next?.actorId ?? next?.id ?? "";
  const activeClickable =
    active?.kind === "pc" && !active.defeated && Boolean(onSelectActor);
  const activeTyping =
    active?.kind === "pc" && typingActorIds?.has(activeKey) === true;
  const nextTyping =
    next?.kind === "pc" && typingActorIds?.has(nextKey) === true;

  const typingSignal = (
    <span className="flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground">
      <span
        aria-hidden="true"
        className="size-1.5 animate-pulse rounded-full bg-primary"
      />
      <span className="hidden sm:inline">escribiendo…</span>
    </span>
  );

  const activeChipClass = cn(
    "flex h-7 min-w-0 items-center gap-1.5 rounded-none border px-1.5",
    activeClickable
      ? "cursor-pointer border-border bg-background transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      : "border-transparent",
  );

  const activeBody = active ? (
    <>
      <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        Turno de
      </span>
      {active.kind === "pc" ? (
        <Avatar
          id={activeKey}
          name={active.name}
          size="xs"
          active={!active.defeated}
        />
      ) : (
        <span
          aria-hidden="true"
          className="size-1.5 shrink-0 rounded-full bg-destructive"
        />
      )}
      <span
        title={`Iniciativa ${active.initiative}`}
        className={cn(
          "min-w-0 max-w-[16ch] truncate text-xs font-medium",
          active.defeated
            ? "text-muted-foreground line-through"
            : active.kind === "enemy"
              ? "text-destructive"
              : "text-foreground",
        )}
      >
        {active.name}
      </span>
      {activeTyping && typingSignal}
    </>
  ) : null;

  return (
    <section
      aria-label="Estado del combate"
      className="flex h-9 shrink-0 items-center gap-2 border-b border-border bg-card px-2 sm:px-3"
    >
      <div className="flex shrink-0 items-center gap-1.5 border-r border-border/70 pr-2 sm:pr-3">
        <SwordsIcon
          className="size-3.5 shrink-0 text-destructive"
          aria-hidden="true"
        />
        <span className="hidden font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-foreground sm:inline">
          Combate
        </span>
        <span className="font-mono text-[11px] font-semibold tabular-nums text-foreground">
          Ronda {combat.round}
        </span>
      </div>

      {active &&
        (activeClickable ? (
          <button
            type="button"
            data-combatant-id={active.id}
            data-combatant-state={active.defeated ? "defeated" : "active"}
            aria-current="step"
            title={`Elegir a ${active.name} como personaje activo`}
            onClick={() => onSelectActor?.(activeKey)}
            className={activeChipClass}
          >
            {activeBody}
          </button>
        ) : (
          <div
            data-combatant-id={active.id}
            data-combatant-state={active.defeated ? "defeated" : "active"}
            aria-current="step"
            className={activeChipClass}
          >
            {activeBody}
          </div>
        ))}

      {next && (
        <div
          data-combatant-id={next.id}
          data-combatant-state="next"
          title={`Siguiente: ${next.name} · iniciativa ${next.initiative}`}
          className="hidden h-7 min-w-0 items-center gap-1.5 rounded-none border border-transparent px-1.5 sm:flex"
        >
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Siguiente
          </span>
          {next.kind === "pc" ? (
            <Avatar id={nextKey} name={next.name} size="xs" />
          ) : (
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full bg-destructive"
            />
          )}
          <span
            className={cn(
              "min-w-0 max-w-[14ch] truncate text-xs font-medium",
              next.kind === "enemy" ? "text-destructive" : "text-foreground/90",
            )}
          >
            {next.name}
          </span>
          {nextTyping && typingSignal}
        </div>
      )}

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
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

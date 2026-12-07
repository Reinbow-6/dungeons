"use client";

import type { Character, GameEvent } from "@dungeons/rules";
import * as React from "react";

import { DieIcon } from "@/components/game/die-icon";
import {
  resolveSpellIconMeta,
  SpellSchoolIcon,
} from "@/components/game/spell-icons";
import {
  groupPublicEventsByRound,
  type EventTone,
} from "@/lib/game/event-description";
import { cn } from "@/lib/utils";

const TONE_ROW_STYLE: Record<EventTone, string> = {
  success: "border-l-success bg-success/10",
  damage: "border-l-destructive bg-destructive/10",
  condition: "border-l-primary bg-primary/[0.06] dark:bg-primary/[0.14]",
  roll: "border-l-dice bg-dice/10",
  info: "border-l-border bg-background/60",
};

const TONE_ROLL_STYLE: Record<EventTone, string> = {
  success: "border-success/40 text-success",
  damage: "border-destructive/40 text-destructive",
  condition: "border-primary/40 text-primary",
  roll: "border-dice/40 text-dice",
  info: "border-border text-muted-foreground",
};

export interface EventLogProps {
  events: readonly GameEvent[];
  characters?: Readonly<Record<string, Character>>;
  className?: string;
}

/**
 * Natural-language, deterministic public event log grouped by combat round.
 * Filters out private/dm_only and reverted events. Never displays LLM text.
 */
export function EventLog({ events, characters, className }: EventLogProps) {
  const actorNames = React.useMemo(() => {
    if (!characters) return undefined;
    const map: Record<string, string> = {};
    for (const ch of Object.values(characters)) {
      map[ch.id] = ch.name;
    }
    return map;
  }, [characters]);

  const groups = React.useMemo(
    () => groupPublicEventsByRound(events, actorNames),
    [actorNames, events],
  );

  if (groups.length === 0) {
    return (
      <section
        aria-label="Registro de eventos"
        className={cn(
          "rounded-none border border-border bg-card p-3 text-xs text-muted-foreground",
          className,
        )}
      >
        Todavía no hay eventos públicos registrados en esta partida.
      </section>
    );
  }

  return (
    <section
      aria-label="Registro de eventos"
      className={cn("flex flex-col gap-3", className)}
    >
      {groups.map((group) => (
        <div
          key={group.key}
          className="flex flex-col rounded-none border border-border bg-card"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-2.5 py-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {group.label}
            </span>
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {group.events.length}
            </span>
          </div>

          <ul className="flex flex-col divide-y divide-border/70">
            {group.events.map(({ event, described }) => {
              const spellMeta = described.spellId
                ? resolveSpellIconMeta(described.spellId)
                : null;
              return (
                <li
                  key={event.id}
                  data-event-tone={described.tone}
                  className={cn(
                    "flex items-center justify-between gap-2 border-l-2 px-2.5 py-1.5",
                    TONE_ROW_STYLE[described.tone],
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    {spellMeta ? (
                      <SpellSchoolIcon
                        school={spellMeta.school}
                        className="size-3.5 shrink-0 text-dice"
                      />
                    ) : described.hasDieRoll ? (
                      <DieIcon
                        die="d20"
                        className="size-3.5 shrink-0 text-dice"
                      />
                    ) : null}
                    <span className="min-w-0 flex-1 text-xs leading-snug text-foreground">
                      {described.text}
                    </span>
                  </div>

                  {described.rollText && (
                    <span
                      className={cn(
                        "shrink-0 rounded-none border bg-background/80 px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums",
                        TONE_ROLL_STYLE[described.tone],
                      )}
                    >
                      {described.rollText}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

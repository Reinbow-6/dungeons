"use client";

import type { Character, GameState } from "@dungeons/rules";
import { HeartPulseIcon, ShieldIcon, SkullIcon, SwordsIcon } from "lucide-react";

import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import { getActorOwnerMember, type RoomState } from "@/lib/game/permissions";
import { cn } from "@/lib/utils";

interface PartyHudProps {
  partyChars: readonly Character[];
  activeCharId: string;
  combatActivePcId: string | null;
  gameState: GameState;
  isRemote: boolean;
  roomState: RoomState | null;
  onlineMemberIds: ReadonlySet<string>;
  onSelectActor: (actorId: string) => void;
  onOpenSidebar: () => void;
}

export function PartyHud({
  partyChars,
  activeCharId,
  combatActivePcId,
  gameState,
  isRemote,
  roomState,
  onlineMemberIds,
  onSelectActor,
  onOpenSidebar,
}: PartyHudProps) {
  const { playSound } = useSensoryUI();

  return (
    <aside
      aria-label="Estado del grupo"
      className="pointer-events-auto absolute right-3 top-3 z-20 hidden w-48 flex-col gap-1 sm:flex"
    >
      {partyChars.map((ch, idx) => {
        const isSelected = ch.id === activeCharId;
        const isCombatTurn = combatActivePcId === ch.id;
        const first = ch.name.trim().split(/\s+/)[0] ?? ch.name;
        const hpPct = Math.max(
          0,
          Math.min(100, (ch.hp.current / Math.max(1, ch.hp.max)) * 100),
        );
        return (
          <button
            key={ch.id}
            type="button"
            aria-pressed={isSelected}
            title={
              partyChars.length > 1
                ? `${ch.name}${ch.playerName ? ` (${ch.playerName})` : ""} · Clic para activar (Alt+${idx + 1}), o abrir ficha si ya está activo`
                : `${ch.name} · Abrir ficha completa (Alt+H)`
            }
            onClick={() => {
              if (partyChars.length > 1 && !isSelected) {
                playSound("interaction.subtle");
                onSelectActor(ch.id);
              } else {
                playSound("overlay.open");
                onOpenSidebar();
              }
            }}
            className={cn(
              "group relative flex w-full flex-col overflow-hidden rounded-none border bg-card/90 px-2.5 py-1.5 text-left text-[11px] backdrop-blur-sm transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isCombatTurn
                ? "border-rose-500/70 border-l-2 border-l-rose-500 bg-rose-500/10"
                : isSelected
                  ? "border-primary/55 border-l-2 border-l-primary bg-card"
                  : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1">
                {isRemote &&
                  (() => {
                    const owner = getActorOwnerMember(roomState, ch.id);
                    if (!owner) return null;
                    const isOnline =
                      owner.isSelf || onlineMemberIds.has(owner.memberId);
                    return (
                      <span
                        title={
                          owner.displayName ||
                          (owner.role === "owner" ? "Anfitrión" : "Jugador")
                        }
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          isOnline ? "bg-emerald-500" : "bg-muted-foreground/45",
                        )}
                      />
                    );
                  })()}
                {isCombatTurn && (
                  <SwordsIcon className="size-3 shrink-0 text-rose-500" />
                )}
                <span
                  className={cn(
                    "truncate font-medium",
                    isSelected ? "text-primary" : "text-foreground/85",
                  )}
                >
                  {first}
                </span>
              </span>
              <div className="flex shrink-0 items-center gap-2 font-mono text-[10.5px] tabular-nums">
                <span className="inline-flex items-center gap-1 text-foreground">
                  {ch.hp.current === 0 ? (
                    <SkullIcon className="size-3 text-rose-500" />
                  ) : (
                    <HeartPulseIcon className="size-3 text-emerald-500" />
                  )}
                  {ch.hp.current}/{ch.hp.max}
                </span>
                <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                  <ShieldIcon className="size-3" />
                  {ch.ac}
                </span>
              </div>
            </div>
            <span
              aria-hidden="true"
              className="mt-1.5 block h-0.5 w-full bg-muted"
            >
              <span
                className={cn(
                  "block h-full transition-[width]",
                  ch.hp.current === 0
                    ? "bg-rose-500"
                    : hpPct <= 25
                      ? "bg-amber-500"
                      : "bg-emerald-500",
                )}
                style={{ width: `${hpPct}%` }}
              />
            </span>
          </button>
        );
      })}
      {gameState.combat?.active && (
        <div className="flex items-center justify-between rounded-none border border-rose-500/50 bg-rose-500/15 px-2.5 py-1 font-mono text-[10px] font-semibold text-rose-800 dark:text-rose-200">
          <span className="inline-flex items-center gap-1">
            <SwordsIcon className="size-3" />
            Combate activo
          </span>
          <span>Ronda {gameState.combat.round}</span>
        </div>
      )}
    </aside>
  );
}

"use client";

import type { Character } from "@dungeons/rules";
import { MenuIcon, PanelRightIcon, Share2Icon } from "lucide-react";

import { Avatar } from "@/components/game/avatar";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { WorkspaceSurface } from "@/lib/game/chat-helpers";
import type { RoomState } from "@/lib/game/permissions";
import { cn } from "@/lib/utils";

const SURFACE_LABELS: Record<WorkspaceSurface, string> = {
  ficha: "Ficha",
  diario: "Diario",
  registro: "Registro",
  tablero: "Tablero",
};

export interface ChatHeaderProps {
  onOpenMobileNav?: () => void;
  hasActiveConversation: boolean;
  sceneOrAdventureTitle: string;
  questStageProgress: { current: number; total: number } | null;
  campaignId: string | null;
  roomState: RoomState | null;
  onlineCount: number;
  realtimeConnected: boolean;
  onOpenRoomDialog: () => void;
  hasGameAndActiveChar: boolean;
  partyChars: readonly Character[];
  activeCharId: string | null;
  typingActorIds?: ReadonlySet<string>;
  onSelectActor?: (actorId: string) => void;
  sidebarOpen: boolean;
  activeSurface?: WorkspaceSurface;
  onToggleSidebar: () => void;
  tensionSlot?: React.ReactNode;
}

export function ChatHeader({
  onOpenMobileNav,
  hasActiveConversation,
  sceneOrAdventureTitle,
  questStageProgress,
  campaignId,
  roomState,
  onlineCount,
  realtimeConnected,
  onOpenRoomDialog,
  hasGameAndActiveChar,
  partyChars,
  activeCharId,
  typingActorIds,
  onSelectActor,
  sidebarOpen,
  activeSurface = "ficha",
  onToggleSidebar,
  tensionSlot,
}: ChatHeaderProps) {
  const { playSound } = useSensoryUI();

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-2.5 sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        {onOpenMobileNav && (
          <button
            type="button"
            onClick={() => {
              playSound("overlay.open");
              onOpenMobileNav();
            }}
            aria-label="Abrir navegación de campañas"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-none border border-border bg-card text-foreground transition-colors hover:bg-muted lg:hidden"
          >
            <MenuIcon className="size-4" />
          </button>
        )}

        <h1 className="truncate font-serif text-sm font-semibold tracking-tight text-foreground sm:text-base">
          {hasActiveConversation ? sceneOrAdventureTitle : "Nueva campaña"}
        </h1>

        {hasActiveConversation && questStageProgress && (
          <span className="hidden shrink-0 rounded-none border border-border/70 bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground sm:inline-flex">
            {questStageProgress.current}/{questStageProgress.total}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {hasActiveConversation && tensionSlot}
        {hasActiveConversation && campaignId && (
          <button
            type="button"
            onClick={() => {
              playSound("overlay.open");
              onOpenRoomDialog();
            }}
            aria-label={
              roomState?.roomCode
                ? `Sala remota ${roomState.roomCode} (${onlineCount} conectados)`
                : "Invitar o abrir sala remota"
            }
            title={
              roomState?.roomCode
                ? `Sala abierta: ${roomState.roomCode} · ${onlineCount} en línea`
                : "Abrir sala remota con código"
            }
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-none border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-7",
              roomState?.roomCode
                ? "border-success/40 bg-success/10 text-success"
                : "border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground",
            )}
          >
            {roomState?.roomCode ? (
              <>
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    realtimeConnected ? "bg-success" : "bg-primary",
                  )}
                />
                <span className="hidden font-mono text-[11px] sm:inline">
                  {roomState.roomCode.slice(0, 4)}
                </span>
                <span className="font-mono text-[11px] tabular-nums">
                  {onlineCount}
                </span>
              </>
            ) : (
              <>
                <Share2Icon className="size-3.5 shrink-0" />
                <span className="hidden md:inline">Sala</span>
              </>
            )}
            {roomState?.myRole === "owner" &&
              (roomState.joinRequests?.filter((r) => r.status === "pending")
                .length ?? 0) > 0 && (
                <span
                  title="Solicitudes de ingreso pendientes"
                  className="inline-flex h-4 min-w-4 items-center justify-center rounded-none bg-primary px-1 font-mono text-[10px] font-semibold tabular-nums text-primary-foreground"
                >
                  {
                    roomState.joinRequests!.filter(
                      (r) => r.status === "pending",
                    ).length
                  }
                </span>
              )}
          </button>
        )}

        {hasActiveConversation &&
          hasGameAndActiveChar &&
          partyChars.length > 0 && (
            <div
              role="group"
              aria-label="Integrantes del grupo"
              className="hidden items-center gap-1 sm:flex"
            >
              {partyChars.slice(0, 5).map((ch) => {
                const isActive = ch.id === activeCharId;
                const isTyping = typingActorIds?.has(ch.id) ?? false;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    aria-pressed={isActive}
                    aria-label={
                      isTyping
                        ? `${ch.name} está escribiendo`
                        : `Seleccionar a ${ch.name}`
                    }
                    title={
                      isTyping
                        ? `${ch.name} está escribiendo…`
                        : isActive
                          ? `${ch.name} · Abrir o cerrar panel (Alt+H)`
                          : `Cambiar a ${ch.name}`
                    }
                    onClick={() => {
                      if (!isActive && onSelectActor) {
                        playSound("interaction.subtle");
                        onSelectActor(ch.id);
                      } else {
                        onToggleSidebar();
                      }
                    }}
                    className="relative inline-flex rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Avatar
                      id={ch.id}
                      name={ch.name}
                      size="xs"
                      active={isActive}
                    />
                    {isTyping && (
                      <span
                        aria-hidden="true"
                        className="absolute -right-0.5 -bottom-0.5 size-1.5 animate-pulse rounded-full bg-primary ring-1 ring-background"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}

        {hasActiveConversation && (
          <button
            type="button"
            onClick={onToggleSidebar}
            title="Abrir o cerrar panel lateral (Alt+H)"
            aria-label="Abrir panel de mesa (Alt+H)"
            aria-controls="campaign-hud-panel"
            aria-expanded={sidebarOpen}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-none border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-7",
              sidebarOpen
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground",
            )}
          >
            <PanelRightIcon className="size-3.5 shrink-0" />
            <span className="hidden sm:inline">
              {sidebarOpen ? SURFACE_LABELS[activeSurface] : "Panel"}
            </span>
          </button>
        )}
      </div>
    </header>
  );
}

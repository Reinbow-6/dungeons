"use client";

import type { Character } from "@dungeons/rules";
import {
  FlameIcon,
  MenuIcon,
  PanelRightIcon,
  Share2Icon,
  SlidersHorizontalIcon,
  UsersIcon,
} from "lucide-react";
import Link from "next/link";

import { AuthButton } from "@/components/auth-dialog";
import { SoundToggle } from "@/components/sound-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { RoomState } from "@/lib/game/permissions";
import { cn } from "@/lib/utils";

interface ChatHeaderProps {
  campaignSidebarOpen: boolean;
  onToggleCampaignSidebar: () => void;
  campaignsCount?: number;
  onGoHome?: () => void;
  hasActiveConversation: boolean;
  sceneOrAdventureTitle: string;
  questStageProgress: { current: number; total: number } | null;
  campaignId: string | null;
  roomState: RoomState | null;
  onlineCount: number;
  realtimeConnected: boolean;
  onOpenRoomDialog: () => void;
  hasGameAndActiveChar: boolean;
  partyHudOpen: boolean;
  onTogglePartyHud: () => void;
  partyChars: readonly Character[];
  activeCharId: string | null;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}

export function ChatHeader({
  campaignSidebarOpen,
  onToggleCampaignSidebar,
  campaignsCount = 0,
  onGoHome,
  hasActiveConversation,
  sceneOrAdventureTitle,
  questStageProgress,
  campaignId,
  roomState,
  onlineCount,
  realtimeConnected,
  onOpenRoomDialog,
  hasGameAndActiveChar,
  partyHudOpen,
  onTogglePartyHud,
  partyChars,
  activeCharId,
  sidebarOpen,
  onToggleSidebar,
}: ChatHeaderProps) {
  const { playSound } = useSensoryUI();

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-1.5 border-b border-border bg-background px-2 sm:gap-2 sm:px-3.5">
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onToggleCampaignSidebar}
          title="Menú de campañas (Alt+C)"
          aria-label="Abrir menú de campañas (Alt+C)"
          aria-controls="campaign-list-sidebar"
          aria-expanded={campaignSidebarOpen}
          className={cn(
            "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !hasActiveConversation && campaignsCount > 0 ? "px-2" : "w-7",
            campaignSidebarOpen
              ? "border-primary bg-primary/10 text-primary"
              : "border-border bg-card/60 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
          )}
        >
          <MenuIcon className="size-4 shrink-0" />
          {!hasActiveConversation && campaignsCount > 0 && (
            <span className="hidden font-mono text-[10.5px] font-medium sm:inline">
              Partidas ({campaignsCount})
            </span>
          )}
        </button>

        <Link
          href="/"
          onClick={(e) => {
            if (hasActiveConversation && onGoHome) {
              e.preventDefault();
              playSound("navigation.backward");
              onGoHome();
            }
          }}
          className="flex shrink-0 items-center gap-1.5 transition-opacity hover:opacity-85"
        >
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-none border border-primary/40 bg-primary/10 text-primary">
            <FlameIcon className="size-3.5" />
          </span>
          <span className="hidden font-serif text-sm font-semibold tracking-tight text-foreground min-[360px]:inline sm:text-base">
            Dungeons
          </span>
        </Link>

        <AuthButton className="h-7 rounded-none px-2 text-xs" />

        {hasActiveConversation && (
          <>
            <span
              aria-hidden="true"
              className="hidden h-4 w-px shrink-0 bg-border md:inline-block"
            />

            <div className="hidden min-w-0 items-center gap-2 md:flex">
              <span className="truncate font-serif text-sm font-medium text-foreground">
                {sceneOrAdventureTitle}
              </span>
              {questStageProgress && (
                <span className="hidden shrink-0 rounded-none border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground lg:inline-flex">
                  Etapa {questStageProgress.current}/{questStageProgress.total}
                </span>
              )}
            </div>
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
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
              "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-none border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              roomState?.roomCode
                ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-border bg-card/60 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
            )}
          >
            {roomState?.roomCode ? (
              <>
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    realtimeConnected ? "bg-emerald-500" : "bg-amber-500",
                  )}
                />
                <span className="hidden font-mono text-[10.5px] sm:inline">
                  {roomState.roomCode.slice(0, 4)}
                </span>
                <span className="font-mono text-[10.5px] tabular-nums">
                  {onlineCount}
                </span>
              </>
            ) : (
              <>
                <Share2Icon className="size-3.5 shrink-0" />
                <span className="hidden md:inline">Sala</span>
              </>
            )}
          </button>
        )}
        {hasActiveConversation && hasGameAndActiveChar && (
          <button
            type="button"
            onClick={() => {
              playSound("interaction.subtle");
              onTogglePartyHud();
            }}
            aria-pressed={partyHudOpen}
            aria-label={
              partyHudOpen
                ? "Ocultar party estilo RPG"
                : "Mostrar party estilo RPG"
            }
            title={
              partyHudOpen
                ? `Ocultar grupo (${partyChars.length} PJ)`
                : `Mostrar grupo (${partyChars.length} PJ)`
            }
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-full border px-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              partyHudOpen
                ? "border-primary/60 bg-primary/15 text-primary"
                : "border-border bg-card/60 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
            )}
          >
            <span className="flex items-center -space-x-1.5">
              {partyChars.slice(0, 3).map((ch) => {
                const initial = ch.name.trim().slice(0, 1).toUpperCase() || "J";
                const isActive = ch.id === activeCharId;
                return (
                  <span
                    key={ch.id}
                    className={cn(
                      "inline-flex size-5 items-center justify-center rounded-full border text-[10px] font-semibold",
                      isActive
                        ? "z-10 border-primary bg-primary text-primary-foreground"
                        : "border-background bg-muted text-foreground",
                    )}
                  >
                    {initial}
                  </span>
                );
              })}
            </span>
            {partyChars.length > 3 && (
              <span className="pr-0.5 font-mono text-[10px] font-semibold tabular-nums">
                +{partyChars.length - 3}
              </span>
            )}
            {partyChars.length === 1 && (
              <UsersIcon className="hidden size-3 opacity-70 sm:inline-block" />
            )}
          </button>
        )}

        <div
          role="group"
          aria-label="Preferencias de la mesa"
          className="inline-flex items-center rounded-none border border-border bg-card/60"
        >
          <SoundToggle />
          <ThemeToggle />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Ajustes de la Mesa (P)"
            title="Ajustes de la Mesa (P)"
            onClick={() => {
              playSound("overlay.open");
              window.dispatchEvent(new CustomEvent("dungeons:open-settings"));
            }}
            className="rounded-none"
          >
            <SlidersHorizontalIcon className="size-4" />
          </Button>
        </div>

        {hasActiveConversation && (
          <button
            type="button"
            onClick={onToggleSidebar}
            title="Ver ficha y diario de campaña (Alt+H)"
            aria-label="Abrir panel de ficha (Alt+H)"
            aria-controls="campaign-hud-panel"
            aria-expanded={sidebarOpen}
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-none border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              sidebarOpen
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card/60 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
            )}
          >
            <PanelRightIcon className="size-3.5 shrink-0" />
            <span className="hidden lg:inline">Ficha</span>
          </button>
        )}
      </div>
    </header>
  );
}

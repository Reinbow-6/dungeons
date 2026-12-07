"use client";

import type { Character } from "@dungeons/rules";
import {
  PanelRightIcon,
  Share2Icon,
  SlidersHorizontalIcon,
} from "lucide-react";
import Link from "next/link";

import { AuthButton } from "@/components/auth-dialog";
import { Avatar } from "@/components/game/avatar";
import { CampaignSelector } from "@/components/game/campaign-selector";
import { DieIcon } from "@/components/game/die-icon";
import { SoundToggle } from "@/components/sound-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { AdventurePackSummary } from "@/lib/game/adventure-packs";
import type { RoomState } from "@/lib/game/permissions";
import type { CampaignSummary } from "@/lib/game/store";
import { cn } from "@/lib/utils";

export interface ChatHeaderProps {
  campaignMenuOpen: boolean;
  onCampaignMenuOpenChange: (open: boolean) => void;
  campaigns?: readonly CampaignSummary[];
  campaignsCount?: number;
  loadingCampaigns?: boolean;
  adventurePacks?: readonly AdventurePackSummary[];
  selectedAdventureId?: string;
  showDevMeta?: boolean;
  onSelectAdventure?: (adventureId: string) => void;
  onImportPack?: (
    rawPack: unknown,
  ) => Promise<{ ok: boolean; errorEs?: string }>;
  onDeletePack?: (slug: string) => Promise<boolean>;
  onSelectCampaign?: (campaignId: string) => Promise<void>;
  onDeleteCampaign?: (campaignId: string) => Promise<void>;
  onDeleteAllCampaigns?: () => Promise<void>;
  onOpenJoinRoom?: () => void;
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
  partyChars: readonly Character[];
  activeCharId: string | null;
  typingActorIds?: ReadonlySet<string>;
  onSelectActor?: (actorId: string) => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}

export function ChatHeader({
  campaignMenuOpen,
  onCampaignMenuOpenChange,
  campaigns = [],
  campaignsCount,
  loadingCampaigns = false,
  adventurePacks = [],
  selectedAdventureId,
  showDevMeta = false,
  onSelectAdventure,
  onImportPack,
  onDeletePack,
  onSelectCampaign,
  onDeleteCampaign,
  onDeleteAllCampaigns,
  onOpenJoinRoom,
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
  partyChars,
  activeCharId,
  typingActorIds,
  onSelectActor,
  sidebarOpen,
  onToggleSidebar,
}: ChatHeaderProps) {
  const { playSound } = useSensoryUI();

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-1.5 border-b border-border bg-background px-2 sm:gap-2 sm:px-3.5">
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <Link
          href="/"
          onClick={(e) => {
            if (hasActiveConversation && onGoHome) {
              e.preventDefault();
              playSound("navigation.backward");
              onGoHome();
            }
          }}
          className="flex shrink-0 items-center gap-1.5 border-r border-border pr-2 transition-opacity hover:opacity-85"
        >
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-none border border-primary/40 bg-primary/10 text-primary">
            <DieIcon die="d20" className="size-3.5" />
          </span>
          <span className="hidden font-serif text-sm font-semibold tracking-tight text-foreground min-[380px]:inline sm:text-base">
            Dungeons
          </span>
        </Link>

        <CampaignSelector
          open={campaignMenuOpen}
          onOpenChange={onCampaignMenuOpenChange}
          hasActiveConversation={hasActiveConversation}
          activeLabel={sceneOrAdventureTitle}
          questStageProgress={questStageProgress}
          activeCampaignId={campaignId}
          campaigns={campaigns}
          campaignsCount={campaignsCount}
          loadingCampaigns={loadingCampaigns}
          adventurePacks={adventurePacks}
          selectedAdventureId={selectedAdventureId}
          showDevMeta={showDevMeta}
          onSelectAdventure={onSelectAdventure}
          onImportPack={onImportPack}
          onDeletePack={onDeletePack}
          onSelectCampaign={onSelectCampaign}
          onGoToWelcome={onGoHome}
          onDeleteCampaign={onDeleteCampaign}
          onDeleteAllCampaigns={onDeleteAllCampaigns}
          onOpenJoinRoom={onOpenJoinRoom}
        />

        <AuthButton className="h-7 rounded-none px-2 text-xs" />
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
          </button>
        )}

        {hasActiveConversation && hasGameAndActiveChar && partyChars.length > 0 && (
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
                        ? `${ch.name} · Abrir o cerrar ficha (Alt+H)`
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

        <div
          role="group"
          aria-label="Preferencias de la mesa"
          className="inline-flex items-center rounded-none border border-border bg-card"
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
            title="Ver ficha, diario y registro (Alt+H)"
            aria-label="Abrir panel de ficha (Alt+H)"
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
            <span className="hidden lg:inline">Ficha</span>
          </button>
        )}
      </div>
    </header>
  );
}

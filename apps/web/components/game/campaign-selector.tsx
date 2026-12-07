"use client";

import { Popover } from "@base-ui/react/popover";
import {
  ChevronDownIcon,
  PlusCircleIcon,
  ScrollTextIcon,
  Trash2Icon,
  UploadIcon,
  UsersIcon,
} from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { AdventurePackSummary } from "@/lib/game/adventure-packs";
import type { CampaignSummary } from "@/lib/game/store";
import { cn } from "@/lib/utils";

function formatFallbackSceneId(sceneId: string): string {
  const cleaned = sceneId
    .replace(/^escena_\d+[a-z]?_?/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!cleaned) return "Escena inicial";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function formatRelativeDate(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 60_000) return "Ahora";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `Hace ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Hace ${hrs} h`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Ayer";
  return `Hace ${days} d`;
}

export interface CampaignSelectorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hasActiveConversation: boolean;
  activeLabel: string;
  questStageProgress?: { current: number; total: number } | null;
  activeCampaignId: string | null;
  campaigns: readonly CampaignSummary[];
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
  onGoToWelcome?: () => void;
  onDeleteCampaign?: (campaignId: string) => Promise<void>;
  onDeleteAllCampaigns?: () => Promise<void>;
  onOpenJoinRoom?: () => void;
}

/**
 * Header campaign selector popover (UI-03 Option A), replacing the left drawer.
 */
export function CampaignSelector({
  open,
  onOpenChange,
  hasActiveConversation,
  activeLabel,
  questStageProgress = null,
  activeCampaignId,
  campaigns,
  campaignsCount,
  loadingCampaigns = false,
  adventurePacks = [],
  selectedAdventureId,
  showDevMeta = false,
  onSelectAdventure,
  onImportPack,
  onDeletePack,
  onSelectCampaign,
  onGoToWelcome,
  onDeleteCampaign,
  onDeleteAllCampaigns,
  onOpenJoinRoom,
}: CampaignSelectorProps) {
  const { playSound } = useSensoryUI();
  const [loadingId, setLoadingId] = React.useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(
    null,
  );
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = React.useState(false);
  const [deletingAll, setDeletingAll] = React.useState(false);
  const [importingPack, setImportingPack] = React.useState(false);
  const [importFeedback, setImportFeedback] = React.useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [confirmDeletePackSlug, setConfirmDeletePackSlug] = React.useState<
    string | null
  >(null);
  const [deletingPackSlug, setDeletingPackSlug] = React.useState<string | null>(
    null,
  );
  const packFileInputRef = React.useRef<HTMLInputElement | null>(null);

  const count = campaignsCount ?? campaigns.length;

  async function handleSelect(id: string) {
    if (
      !onSelectCampaign ||
      id === activeCampaignId ||
      loadingId ||
      deletingId ||
      deletingAll
    ) {
      onOpenChange(false);
      return;
    }
    playSound("interaction.tap");
    setConfirmDeleteId(null);
    setConfirmDeleteAll(false);
    setLoadingId(id);
    try {
      await onSelectCampaign(id);
      onOpenChange(false);
    } finally {
      setLoadingId(null);
    }
  }

  async function handleConfirmDelete(id: string) {
    if (!onDeleteCampaign || deletingId || deletingAll) return;
    setDeletingId(id);
    try {
      await onDeleteCampaign(id);
      playSound("interaction.tap");
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }

  async function handleConfirmDeleteAll() {
    if (!onDeleteAllCampaigns || deletingAll || deletingId) return;
    setDeletingAll(true);
    try {
      await onDeleteAllCampaigns();
      playSound("interaction.tap");
      setConfirmDeleteAll(false);
      setConfirmDeleteId(null);
    } finally {
      setDeletingAll(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !onImportPack || importingPack) return;

    setImportingPack(true);
    setImportFeedback(null);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        playSound("notification.warning");
        setImportFeedback({
          ok: false,
          text: "El archivo no es un JSON válido.",
        });
        return;
      }

      const result = await onImportPack(parsed);
      if (result.ok) {
        playSound("notification.success");
        setImportFeedback({
          ok: true,
          text: `Módulo "${file.name}" importado.`,
        });
      } else {
        playSound("notification.warning");
        setImportFeedback({
          ok: false,
          text: result.errorEs ?? "El pack no pasó la validación.",
        });
      }
    } finally {
      setImportingPack(false);
    }
  }

  async function handleConfirmDeletePack(slug: string) {
    if (!onDeletePack || deletingPackSlug) return;
    setDeletingPackSlug(slug);
    try {
      const ok = await onDeletePack(slug);
      if (ok) {
        playSound("interaction.tap");
        setConfirmDeletePackSlug(null);
      }
    } finally {
      setDeletingPackSlug(null);
    }
  }

  const customPacks = adventurePacks.filter((p) => !p.builtin);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setConfirmDeleteId(null);
          setConfirmDeleteAll(false);
          setConfirmDeletePackSlug(null);
        }
        onOpenChange(nextOpen);
      }}
    >
      <Popover.Trigger
        type="button"
        title="Menú de campañas (Alt+C)"
        aria-label="Abrir menú de campañas (Alt+C)"
        aria-expanded={open}
        className={cn(
          "inline-flex h-8 min-w-0 max-w-[14rem] shrink items-center gap-1.5 rounded-none border px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-7 sm:max-w-[20rem]",
          open
            ? "border-primary/40 bg-primary/10 text-foreground"
            : "border-border bg-card text-foreground hover:border-foreground/30",
        )}
      >
        <span className="truncate font-medium">
          {hasActiveConversation
            ? activeLabel
            : count > 0
              ? `Partidas (${count})`
              : "Campañas"}
        </span>
        {hasActiveConversation && questStageProgress && (
          <span className="hidden shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground lg:inline">
            {questStageProgress.current}/{questStageProgress.total}
          </span>
        )}
        <ChevronDownIcon
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
            open && "rotate-180 text-primary",
          )}
          aria-hidden="true"
        />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 outline-none"
        >
          <Popover.Popup
            id="campaign-selector-menu"
            aria-label="Menú de campañas"
            className="flex max-h-[min(76svh,540px)] w-[min(21rem,calc(100vw-1rem))] origin-(--transform-origin) flex-col rounded-none border border-border bg-popover text-xs text-popover-foreground shadow-lg outline-none overscroll-contain transition-[opacity,transform] duration-150 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0"
          >
            {/* Acciones rápidas */}
            <div className="flex flex-col gap-1.5 border-b border-border p-2.5">
              {onGoToWelcome && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8 w-full justify-start gap-2 rounded-none bg-primary text-primary-foreground hover:bg-primary/90"
                  onClick={() => {
                    playSound("interaction.subtle");
                    onOpenChange(false);
                    onGoToWelcome();
                  }}
                >
                  <PlusCircleIcon className="size-3.5" />
                  <span>Partida nueva</span>
                </Button>
              )}
              {onOpenJoinRoom && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 w-full justify-start gap-2 rounded-none"
                  onClick={() => {
                    playSound("overlay.open");
                    onOpenChange(false);
                    onOpenJoinRoom();
                  }}
                >
                  <UsersIcon className="size-3.5" />
                  <span>Unirse con código de sala</span>
                </Button>
              )}
            </div>

            {/* Lista de campañas recientes */}
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Campañas recientes
                </span>
                {campaigns.length > 0 &&
                  onDeleteAllCampaigns &&
                  !confirmDeleteAll && (
                    <button
                      type="button"
                      disabled={deletingAll || Boolean(deletingId)}
                      onClick={() => {
                        playSound("interaction.subtle");
                        setConfirmDeleteId(null);
                        setConfirmDeleteAll(true);
                      }}
                      className="rounded-none text-[10px] font-medium text-muted-foreground transition-colors hover:text-destructive disabled:opacity-50"
                    >
                      Limpiar todo
                    </button>
                  )}
              </div>

              {confirmDeleteAll && campaigns.length > 0 && (
                <div className="flex items-center justify-between gap-2 border-b border-destructive/40 bg-destructive/10 px-3 py-1.5 text-[11px]">
                  <span className="font-medium text-destructive">
                    ¿Borrar {campaigns.length}?
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={deletingAll}
                      onClick={() => void handleConfirmDeleteAll()}
                      className="rounded-none border border-destructive/40 bg-destructive/15 px-2 py-0.5 text-[10px] font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-50"
                    >
                      {deletingAll ? "…" : "Sí"}
                    </button>
                    <button
                      type="button"
                      disabled={deletingAll}
                      onClick={() => {
                        playSound("interaction.subtle");
                        setConfirmDeleteAll(false);
                      }}
                      className="rounded-none border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted disabled:opacity-50"
                    >
                      No
                    </button>
                  </div>
                </div>
              )}

              <div className="flex-1 divide-y divide-border/70 overflow-y-auto">
                {loadingCampaigns && campaigns.length === 0 ? (
                  <p className="px-3 py-3 text-[11px] text-muted-foreground">
                    Cargando partidas…
                  </p>
                ) : campaigns.length === 0 ? (
                  <p className="px-3 py-3 text-[11px] text-muted-foreground">
                    Todavía no hay campañas guardadas.
                  </p>
                ) : (
                  campaigns.map((camp) => {
                    const isActive = camp.campaignId === activeCampaignId;
                    const sceneShort =
                      camp.sceneTitleEs ?? formatFallbackSceneId(camp.sceneId);
                    const isConfirming = confirmDeleteId === camp.campaignId;
                    const isDeleting = deletingId === camp.campaignId;
                    const isOwner = camp.role === "owner";

                    if (isConfirming) {
                      return (
                        <div
                          key={camp.campaignId}
                          className="flex w-full items-center justify-between gap-2 border-l-2 border-l-destructive bg-destructive/10 px-2.5 py-2 text-[11px]"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-foreground">
                              {camp.title}
                            </span>
                            <span className="text-[10px] font-medium text-destructive">
                              ¿Borrar partida?
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={isDeleting || deletingAll}
                              onClick={() =>
                                void handleConfirmDelete(camp.campaignId)
                              }
                              className="rounded-none border border-destructive/40 bg-destructive/15 px-2 py-0.5 text-[10px] font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-50"
                            >
                              {isDeleting ? "…" : "Sí"}
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => {
                                playSound("interaction.subtle");
                                setConfirmDeleteId(null);
                              }}
                              className="rounded-none border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted disabled:opacity-50"
                            >
                              No
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={camp.campaignId}
                        className={cn(
                          "group flex w-full items-stretch border-l-2 transition-colors",
                          isActive
                            ? "border-l-primary bg-primary/[0.06] text-foreground dark:bg-primary/[0.14]"
                            : "border-l-transparent text-popover-foreground hover:bg-accent/60",
                        )}
                      >
                        <button
                          type="button"
                          disabled={loadingId === camp.campaignId || deletingAll}
                          onClick={() => void handleSelect(camp.campaignId)}
                          className="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-none px-2.5 py-2 text-left"
                        >
                          <div className="flex w-full items-center gap-1.5">
                            <ScrollTextIcon
                              className={cn(
                                "size-3.5 shrink-0",
                                isActive
                                  ? "text-primary"
                                  : "text-muted-foreground",
                              )}
                            />
                            <span className="min-w-0 flex-1 truncate font-medium">
                              {camp.title}
                            </span>
                            {(camp.roomCode || (camp.memberCount ?? 1) > 1) && (
                              <span className="shrink-0 rounded-none border border-primary/40 bg-primary/10 px-1 py-0.5 font-mono text-[10px] uppercase text-primary">
                                {isOwner ? "Sala" : "Invitado"}
                              </span>
                            )}
                            {showDevMeta && (
                              <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                                #{camp.lastSeq}
                              </span>
                            )}
                          </div>
                          <div className="flex w-full items-center justify-between gap-2 pl-5 text-[11px] text-muted-foreground">
                            <span className="truncate">{sceneShort}</span>
                            <span className="shrink-0 font-mono text-[10px] tabular-nums">
                              {formatRelativeDate(camp.updatedAt)}
                            </span>
                          </div>
                        </button>

                        {isOwner && onDeleteCampaign && (
                          <button
                            type="button"
                            disabled={deletingAll || Boolean(deletingId)}
                            aria-label={`Borrar ${camp.title}`}
                            title="Borrar campaña"
                            onClick={() => {
                              playSound("interaction.subtle");
                              setConfirmDeleteAll(false);
                              setConfirmDeleteId(camp.campaignId);
                            }}
                            className="flex shrink-0 items-center justify-center rounded-none border-l border-border/40 px-2 text-muted-foreground opacity-70 transition-colors hover:bg-destructive/10 hover:text-destructive hover:opacity-100 disabled:opacity-30"
                          >
                            <Trash2Icon className="size-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Módulos personalizados (.json) colapsables */}
            {onImportPack && (
              <details className="hud-accordion border-t border-border bg-muted/30">
                <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground select-none hover:text-foreground">
                  <span>
                    Módulos (.json)
                    {customPacks.length > 0 ? ` · ${customPacks.length}` : ""}
                  </span>
                  <span className="font-mono text-[10px] font-normal normal-case">
                    Importar / gestionar
                  </span>
                </summary>

                <div className="flex flex-col gap-2 border-t border-border/70 px-3 py-2">
                  <input
                    ref={packFileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => void handleFileChange(e)}
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={importingPack}
                    onClick={() => {
                      playSound("interaction.subtle");
                      packFileInputRef.current?.click();
                    }}
                    className="h-7 w-full justify-center gap-1.5 rounded-none text-[11px]"
                  >
                    <UploadIcon className="size-3" />
                    <span>
                      {importingPack ? "Importando…" : "Importar módulo JSON"}
                    </span>
                  </Button>

                  {importFeedback && (
                    <p
                      className={cn(
                        "rounded-none border px-2 py-1 text-[11px]",
                        importFeedback.ok
                          ? "border-success/40 bg-success/10 text-success"
                          : "border-destructive/40 bg-destructive/10 text-destructive",
                      )}
                    >
                      {importFeedback.text}
                    </p>
                  )}

                  {customPacks.length > 0 && (
                    <ul className="flex flex-col divide-y divide-border/70 border border-border">
                      {customPacks.map((pack) => {
                        const isConfirmingPack =
                          confirmDeletePackSlug === pack.id;
                        const isDeletingPack = deletingPackSlug === pack.id;
                        const isSelected = selectedAdventureId === pack.id;

                        if (isConfirmingPack) {
                          return (
                            <li
                              key={pack.id}
                              className="flex items-center justify-between gap-1.5 bg-destructive/10 px-2 py-1.5 text-[11px]"
                            >
                              <span className="truncate font-medium text-destructive">
                                ¿Borrar {pack.titleEs}?
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isDeletingPack}
                                  onClick={() =>
                                    void handleConfirmDeletePack(pack.id)
                                  }
                                  className="rounded-none border border-destructive/40 bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-50"
                                >
                                  {isDeletingPack ? "…" : "Sí"}
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeletingPack}
                                  onClick={() => setConfirmDeletePackSlug(null)}
                                  className="rounded-none border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted"
                                >
                                  No
                                </button>
                              </div>
                            </li>
                          );
                        }

                        return (
                          <li
                            key={pack.id}
                            className={cn(
                              "flex items-center justify-between gap-1 px-2 py-1 text-[11px]",
                              isSelected ? "bg-primary/10" : "bg-background/60",
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                playSound("interaction.tap");
                                onSelectAdventure?.(pack.id);
                                onOpenChange(false);
                                onGoToWelcome?.();
                              }}
                              className="min-w-0 flex-1 text-left"
                              title={`${pack.titleEs} · ${pack.sceneCount} escenas · ${pack.creatureCount} criaturas`}
                            >
                              <span className="block truncate font-medium text-foreground">
                                {pack.titleEs}
                              </span>
                              <span className="block font-mono text-[10px] tabular-nums text-muted-foreground">
                                {pack.sceneCount} esc. · {pack.creatureCount}{" "}
                                criat.
                              </span>
                            </button>
                            {onDeletePack && (
                              <button
                                type="button"
                                aria-label={`Borrar módulo ${pack.titleEs}`}
                                title="Borrar módulo"
                                onClick={() => {
                                  playSound("interaction.subtle");
                                  setConfirmDeletePackSlug(pack.id);
                                }}
                                className="rounded-none p-1 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2Icon className="size-3" />
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </details>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

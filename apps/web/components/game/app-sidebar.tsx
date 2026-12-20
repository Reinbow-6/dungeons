"use client";

import {
  BookOpenIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderOpenIcon,
  Grid3x3Icon,
  LibraryIcon,
  ListOrderedIcon,
  PanelLeftIcon,
  PlusIcon,
  SettingsIcon,
  ShieldIcon,
  Trash2Icon,
  UploadIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import * as React from "react";

import { useAuthAccess } from "@/components/auth-dialog";
import { Avatar } from "@/components/game/avatar";
import { DieIcon } from "@/components/game/die-icon";
import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { AdventurePackSummary } from "@/lib/game/adventure-packs";
import type { WorkspaceSurface } from "@/lib/game/chat-helpers";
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

export interface AppSidebarProps {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  hasActiveConversation: boolean;
  activeCampaignId: string | null;
  campaigns: readonly CampaignSummary[];
  loadingCampaigns?: boolean;
  adventurePacks?: readonly AdventurePackSummary[];
  selectedAdventureId?: string;
  onSelectAdventure?: (adventureId: string) => void;
  onImportPack?: (
    rawPack: unknown,
  ) => Promise<{ ok: boolean; errorEs?: string }>;
  onDeletePack?: (slug: string) => Promise<boolean>;
  onNewCampaign: () => void;
  onSelectCampaign?: (campaignId: string) => Promise<void>;
  onDeleteCampaign?: (campaignId: string) => Promise<void>;
  onDeleteAllCampaigns?: () => Promise<void>;
  onOpenJoinRoom?: () => void;
  savedCharacterCount?: number;
  onOpenLibrary?: () => void;
  panelOpen: boolean;
  activeSurface: WorkspaceSurface;
  onSelectSurface: (surface: WorkspaceSurface) => void;
  combatActive?: boolean;
  showDevEventLog?: boolean;
}

export function AppSidebar({
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onMobileOpenChange,
  hasActiveConversation,
  activeCampaignId,
  campaigns,
  loadingCampaigns = false,
  adventurePacks = [],
  selectedAdventureId,
  onSelectAdventure,
  onImportPack,
  onDeletePack,
  onNewCampaign,
  onSelectCampaign,
  onDeleteCampaign,
  onDeleteAllCampaigns,
  onOpenJoinRoom,
  savedCharacterCount = 0,
  onOpenLibrary,
  panelOpen,
  activeSurface,
  onSelectSurface,
  combatActive = false,
  showDevEventLog = false,
}: AppSidebarProps) {
  const { playSound } = useSensoryUI();
  const { tier, authenticated, email } = useAuthAccess();

  const [loadSectionOpen, setLoadSectionOpen] = React.useState(true);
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

  const isGuest = tier === "guest";
  const customPacks = adventurePacks.filter((p) => !p.builtin);

  async function handleSelectCampaign(id: string) {
    if (!onSelectCampaign || loadingId || deletingId || deletingAll) {
      return;
    }
    playSound("interaction.tap");
    setConfirmDeleteId(null);
    setConfirmDeleteAll(false);
    setLoadingId(id);
    try {
      await onSelectCampaign(id);
      onMobileOpenChange(false);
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

  function openSettingsCategory(category: "cuenta" | "motor") {
    playSound("overlay.open");
    onMobileOpenChange(false);
    window.dispatchEvent(
      new CustomEvent("dungeons:open-settings", { detail: { category } }),
    );
  }

  const desktopCollapsed = collapsed && !mobileOpen;

  return (
    <>
      {mobileOpen && (
        <div
          aria-hidden="true"
          onClick={() => onMobileOpenChange(false)}
          className="fixed inset-0 z-30 bg-black/55 lg:hidden"
        />
      )}

      <aside
        aria-label="Navegación principal"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border bg-sidebar text-xs text-sidebar-foreground transition-[transform,width] duration-200 ease-out lg:static lg:z-auto lg:h-full lg:shrink-0 lg:translate-x-0",
          mobileOpen ? "w-[268px] translate-x-0 shadow-2xl" : "-translate-x-full",
          desktopCollapsed ? "lg:w-[52px]" : "lg:w-[248px]",
        )}
      >
        {/* Cabecera 44px */}
        <div
          className={cn(
            "flex h-11 shrink-0 items-center border-b border-border/70 px-2.5",
            desktopCollapsed ? "justify-center px-1.5" : "justify-between",
          )}
        >
          {!desktopCollapsed && (
            <button
              type="button"
              onClick={() => {
                playSound("navigation.backward");
                onNewCampaign();
                onMobileOpenChange(false);
              }}
              className="flex min-w-0 items-center gap-2 rounded-none text-left transition-opacity hover:opacity-85"
            >
              <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-none border border-primary/40 bg-primary/10 text-primary">
                <DieIcon die="d20" className="size-3.5" />
              </span>
              <span className="truncate font-serif text-base font-semibold tracking-tight text-foreground">
                Dungeons
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              playSound("interaction.subtle");
              onToggleCollapsed();
            }}
            title={
              desktopCollapsed
                ? "Expandir barra lateral (Ctrl+B)"
                : "Colapsar barra lateral (Ctrl+B)"
            }
            aria-label={
              desktopCollapsed
                ? "Expandir barra lateral"
                : "Colapsar barra lateral"
            }
            className="hidden size-7 shrink-0 items-center justify-center rounded-none text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:inline-flex"
          >
            <PanelLeftIcon className="size-4" />
          </button>

          <button
            type="button"
            onClick={() => onMobileOpenChange(false)}
            aria-label="Cerrar menú"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-none text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
          >
            <XIcon className="size-4" />
          </button>
        </div>

        {/* Cuerpo scrollable */}
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto py-2.5",
            desktopCollapsed ? "items-center px-1.5" : "px-2",
          )}
        >
          {/* Acción primaria: Nueva campaña */}
          <button
            type="button"
            onClick={() => {
              playSound("interaction.tap");
              onNewCampaign();
              onMobileOpenChange(false);
            }}
            title="Nueva campaña"
            aria-label="Nueva campaña"
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-none border border-primary/40 bg-primary/[0.06] font-medium text-foreground transition-colors hover:bg-primary/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-primary/[0.14]",
              desktopCollapsed
                ? "size-9 justify-center p-0"
                : "h-9 w-full px-2.5 text-xs",
            )}
          >
            <PlusIcon className="size-4 shrink-0 text-primary" />
            {!desktopCollapsed && (
              <span className="truncate font-semibold">Nueva campaña</span>
            )}
          </button>

          {onOpenLibrary && (
            <button
              type="button"
              onClick={() => {
                playSound("overlay.open");
                onOpenLibrary();
                onMobileOpenChange(false);
              }}
              title="Biblioteca de personajes y módulos"
              aria-label="Abrir biblioteca personal"
              className={cn(
                "flex shrink-0 items-center justify-between gap-2 rounded-none border border-border bg-background/60 font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                desktopCollapsed
                  ? "size-9 justify-center p-0"
                  : "h-8 w-full px-2.5 text-xs",
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <LibraryIcon className="size-4 shrink-0 text-primary" />
                {!desktopCollapsed && (
                  <span className="truncate">Biblioteca</span>
                )}
              </span>
              {!desktopCollapsed &&
                savedCharacterCount + customPacks.length > 0 && (
                  <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    {savedCharacterCount + customPacks.length}
                  </span>
                )}
            </button>
          )}

          {/* Cargar partida + lista de campañas */}
          <div className="flex w-full flex-col gap-1">
            <button
              type="button"
              onClick={() => {
                playSound("interaction.subtle");
                if (desktopCollapsed) {
                  onToggleCollapsed();
                  setLoadSectionOpen(true);
                } else {
                  setLoadSectionOpen((prev) => !prev);
                }
              }}
              aria-expanded={!desktopCollapsed && loadSectionOpen}
              title="Cargar partida"
              className={cn(
                "flex items-center gap-2 rounded-none text-left font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                desktopCollapsed
                  ? "mx-auto size-9 justify-center p-0"
                  : "h-8 w-full justify-between px-2 text-xs",
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <FolderOpenIcon className="size-4 shrink-0" />
                {!desktopCollapsed && (
                  <span className="truncate">Cargar partida</span>
                )}
              </span>
              {!desktopCollapsed && (
                <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-muted-foreground">
                  {campaigns.length > 0 && <span>{campaigns.length}</span>}
                  {loadSectionOpen ? (
                    <ChevronDownIcon className="size-3.5" />
                  ) : (
                    <ChevronRightIcon className="size-3.5" />
                  )}
                </span>
              )}
            </button>

            {!desktopCollapsed && loadSectionOpen && (
              <div className="ml-3 flex flex-col gap-1 border-l border-border/70 pl-2">
                {loadingCampaigns && campaigns.length === 0 ? (
                  <p className="px-2 py-1.5 text-[11px] text-muted-foreground">
                    Cargando partidas…
                  </p>
                ) : campaigns.length === 0 ? (
                  <p className="px-2 py-1.5 text-[11px] text-muted-foreground">
                    Sin partidas guardadas todavía.
                  </p>
                ) : (
                  <div className="flex max-h-56 flex-col gap-1 overflow-y-auto pr-0.5">
                    {campaigns.map((camp) => {
                      const isCurrent =
                        hasActiveConversation &&
                        camp.campaignId === activeCampaignId;
                      const isConfirming = confirmDeleteId === camp.campaignId;
                      const isDeleting = deletingId === camp.campaignId;
                      const isOwner = camp.role !== "player";
                      const sceneDisplay =
                        camp.sceneTitleEs || formatFallbackSceneId(camp.sceneId);

                      if (isConfirming) {
                        return (
                          <div
                            key={camp.campaignId}
                            className="flex items-center justify-between gap-1 rounded-none border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px]"
                          >
                            <span className="truncate font-medium text-destructive">
                              ¿Borrar?
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() =>
                                  void handleConfirmDelete(camp.campaignId)
                                }
                                className="rounded-none border border-destructive/40 bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-50"
                              >
                                {isDeleting ? "…" : "Sí"}
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-none border border-border bg-card px-1.5 py-0.5 text-[10px] text-foreground hover:bg-muted"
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
                            "group flex items-stretch rounded-none border transition-colors",
                            isCurrent
                              ? "border-primary/40 border-l-2 border-l-primary bg-card"
                              : "border-transparent hover:border-border hover:bg-card/70",
                          )}
                        >
                          <button
                            type="button"
                            disabled={Boolean(loadingId) || Boolean(deletingId)}
                            onClick={() =>
                              void handleSelectCampaign(camp.campaignId)
                            }
                            className="flex min-w-0 flex-1 flex-col gap-0.5 px-2 py-1.5 text-left"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-xs font-medium text-foreground">
                                {camp.title}
                              </span>
                              {loadingId === camp.campaignId && (
                                <span className="font-mono text-[10px] text-primary">
                                  …
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
                              <span className="truncate">{sceneDisplay}</span>
                              <span className="shrink-0 font-mono">
                                {camp.roomCode
                                  ? `Sala ${camp.roomCode.slice(0, 4)}`
                                  : formatRelativeDate(camp.updatedAt)}
                              </span>
                            </div>
                          </button>
                          {isOwner && onDeleteCampaign && (
                            <button
                              type="button"
                              aria-label={`Borrar ${camp.title}`}
                              title="Borrar campaña"
                              onClick={() => {
                                playSound("interaction.subtle");
                                setConfirmDeleteAll(false);
                                setConfirmDeleteId(camp.campaignId);
                              }}
                              className="flex shrink-0 items-center px-1.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
                            >
                              <Trash2Icon className="size-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Acciones secundarias de partidas: Unirse a sala + Vaciar */}
                <div className="flex items-center justify-between gap-1 pt-1">
                  {onOpenJoinRoom && (
                    <button
                      type="button"
                      onClick={() => {
                        playSound("overlay.open");
                        onOpenJoinRoom();
                        onMobileOpenChange(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-none px-1.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/10"
                    >
                      <UsersIcon className="size-3" />
                      <span>Unirse a sala</span>
                    </button>
                  )}
                  {campaigns.length > 1 && onDeleteAllCampaigns && (
                    <div className="ml-auto">
                      {confirmDeleteAll ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingAll}
                            onClick={() => void handleConfirmDeleteAll()}
                            className="rounded-none border border-destructive/40 bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive"
                          >
                            {deletingAll ? "…" : "Vaciar"}
                          </button>
                          <button
                            type="button"
                            disabled={deletingAll}
                            onClick={() => setConfirmDeleteAll(false)}
                            className="rounded-none border border-border bg-card px-1.5 py-0.5 text-[10px]"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            playSound("interaction.subtle");
                            setConfirmDeleteId(null);
                            setConfirmDeleteAll(true);
                          }}
                          className="rounded-none px-1.5 py-1 text-[10px] text-muted-foreground hover:text-destructive"
                        >
                          Limpiar
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Módulos (.json) colapsables */}
                {onImportPack && (
                  <details className="hud-accordion mt-0.5 border-t border-border/60 pt-1">
                    <summary className="flex cursor-pointer items-center justify-between gap-1 px-1.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground select-none hover:text-foreground">
                      <span>
                        Módulos{customPacks.length > 0 ? ` (${customPacks.length})` : ""}
                      </span>
                      <span className="font-mono font-normal normal-case">
                        JSON
                      </span>
                    </summary>

                    <div className="flex flex-col gap-1.5 pt-1.5">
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
                        className="h-7 w-full justify-center gap-1 rounded-none text-[11px]"
                      >
                        <UploadIcon className="size-3" />
                        <span>
                          {importingPack ? "Importando…" : "Importar JSON"}
                        </span>
                      </Button>

                      {importFeedback && (
                        <p
                          className={cn(
                            "rounded-none border px-2 py-1 text-[10px]",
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
                                  className="flex items-center justify-between gap-1 bg-destructive/10 px-1.5 py-1 text-[10px]"
                                >
                                  <span className="truncate font-medium text-destructive">
                                    ¿Borrar?
                                  </span>
                                  <div className="flex shrink-0 gap-1">
                                    <button
                                      type="button"
                                      disabled={isDeletingPack}
                                      onClick={() =>
                                        void handleConfirmDeletePack(pack.id)
                                      }
                                      className="border border-destructive/40 bg-destructive/15 px-1 text-[10px] font-semibold text-destructive"
                                    >
                                      Sí
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isDeletingPack}
                                      onClick={() =>
                                        setConfirmDeletePackSlug(null)
                                      }
                                      className="border border-border bg-card px-1 text-[10px]"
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
                                  "flex items-center justify-between gap-1 px-1.5 py-1 text-[11px]",
                                  isSelected ? "bg-primary/10" : "bg-card/50",
                                )}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    playSound("interaction.tap");
                                    onSelectAdventure?.(pack.id);
                                    onNewCampaign();
                                    onMobileOpenChange(false);
                                  }}
                                  className="min-w-0 flex-1 truncate text-left font-medium text-foreground"
                                  title={pack.titleEs}
                                >
                                  {pack.titleEs}
                                </button>
                                {onDeletePack && (
                                  <button
                                    type="button"
                                    aria-label={`Borrar módulo ${pack.titleEs}`}
                                    onClick={() => {
                                      playSound("interaction.subtle");
                                      setConfirmDeletePackSlug(pack.id);
                                    }}
                                    className="p-0.5 text-muted-foreground hover:text-destructive"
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
              </div>
            )}
          </div>

          {/* Sección Panel de mesa: Ficha, Diario, Tablero y Registro */}
          <div className="flex w-full flex-col gap-1 border-t border-border/60 pt-2.5">
            {!desktopCollapsed && (
              <span className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Panel de mesa
              </span>
            )}

            {(
              [
                {
                  id: "ficha" as const,
                  label: "Ficha",
                  shortcut: "Alt+1",
                  icon: ShieldIcon,
                  dot: false,
                },
                {
                  id: "diario" as const,
                  label: "Diario",
                  shortcut: "Alt+2",
                  icon: BookOpenIcon,
                  dot: false,
                },
                {
                  id: "tablero" as const,
                  label: "Tablero",
                  shortcut: "Alt+3",
                  icon: Grid3x3Icon,
                  dot: combatActive,
                },
                ...(showDevEventLog
                  ? [
                      {
                        id: "registro" as const,
                        label: "Registro",
                        shortcut: "Alt+4",
                        icon: ListOrderedIcon,
                        dot: false,
                      },
                    ]
                  : []),
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const isSelected =
                hasActiveConversation && panelOpen && activeSurface === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!hasActiveConversation}
                  aria-pressed={isSelected}
                  title={
                    hasActiveConversation
                      ? `${item.label} (${item.shortcut})`
                      : `${item.label} (iniciá o cargá una campaña primero)`
                  }
                  onClick={() => {
                    playSound("navigation.tab");
                    onSelectSurface(item.id);
                    onMobileOpenChange(false);
                  }}
                  className={cn(
                    "relative flex items-center gap-2 rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
                    desktopCollapsed
                      ? "mx-auto size-9 justify-center p-0"
                      : "h-9 w-full justify-between px-2 text-xs font-medium",
                    isSelected
                      ? "border-primary/40 border-l-2 border-l-primary bg-primary/[0.06] text-foreground dark:bg-primary/[0.14]"
                      : "border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon className="size-4 shrink-0" />
                    {!desktopCollapsed && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </span>

                  {item.dot && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-1.5 shrink-0 rounded-full bg-primary",
                        desktopCollapsed && "absolute top-1.5 right-1.5",
                      )}
                    />
                  )}

                  {!desktopCollapsed && !item.dot && (
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {item.shortcut}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer fijo inferior: Usuario + Ajustes */}
        <div
          className={cn(
            "flex shrink-0 items-center gap-1.5 border-t border-border p-2",
            desktopCollapsed && "flex-col px-1.5",
          )}
        >
          <button
            type="button"
            onClick={() => openSettingsCategory("cuenta")}
            title={
              email
                ? `${email} · Ver cuenta y acceso`
                : "Cuenta y acceso (Invitado)"
            }
            aria-label="Abrir perfil y acceso de usuario"
            className={cn(
              "flex min-w-0 items-center gap-2 rounded-none border border-transparent text-left transition-colors hover:border-border hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              desktopCollapsed
                ? "size-9 justify-center p-0"
                : "h-9 flex-1 px-1.5",
            )}
          >
            <Avatar
              id={email ?? "guest"}
              name={email ?? "Invitado"}
              size="xs"
              active={!isGuest}
            />
            {!desktopCollapsed && (
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-xs font-medium text-foreground">
                  {email ?? (authenticated ? "Cuenta" : "Invitado")}
                </span>
                <span
                  className={cn(
                    "truncate font-mono text-[10px]",
                    isGuest ? "text-muted-foreground" : "text-success",
                  )}
                >
                  {isGuest ? "Modo invitado" : "Autorizado"}
                </span>
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => openSettingsCategory("motor")}
            title="Ajustes de la mesa (P)"
            aria-label="Abrir ajustes (P)"
            className={cn(
              "inline-flex shrink-0 items-center justify-center rounded-none border border-border bg-card text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              desktopCollapsed ? "size-9" : "size-9",
            )}
          >
            <SettingsIcon className="size-4" />
          </button>
        </div>
      </aside>
    </>
  );
}

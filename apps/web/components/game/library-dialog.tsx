"use client";

import { Dialog } from "@base-ui/react/dialog";
import type { AdventurePack } from "@dungeons/rules";
import {
  BookmarkPlusIcon,
  CompassIcon,
  DownloadIcon,
  LibraryIcon,
  Trash2Icon,
  UploadIcon,
  UserIcon,
  XIcon,
} from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { AdventurePackSummary } from "@/lib/game/adventure-packs";
import {
  downloadJsonFile,
  readJsonFile,
  slugifyFilename,
} from "@/lib/game/browser-files";
import { serializeCharacterExport } from "@/lib/game/character-exchange";
import type { SavedCharacterItem } from "@/lib/game/store/types";
import { cn } from "@/lib/utils";

export type LibraryTab = "characters" | "packs";

export function LibraryDialog({
  open,
  onOpenChange,
  initialTab = "characters",
  savedCharacters,
  adventurePacks,
  activeAdventurePack,
  onImportCharacter,
  onDeleteCharacter,
  onImportPack,
  onSaveActivePackToLibrary,
  onDeletePack,
  onSelectPackForNewCampaign,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: LibraryTab;
  savedCharacters: readonly SavedCharacterItem[];
  adventurePacks: readonly AdventurePackSummary[];
  activeAdventurePack?: AdventurePack | null;
  onImportCharacter: (
    raw: unknown,
  ) => Promise<{ ok: boolean; errorEs?: string }>;
  onDeleteCharacter: (id: string) => Promise<boolean>;
  onImportPack: (raw: unknown) => Promise<{ ok: boolean; errorEs?: string }>;
  onSaveActivePackToLibrary?: () => Promise<{ ok: boolean; errorEs?: string }>;
  onDeletePack: (slug: string) => Promise<boolean>;
  onSelectPackForNewCampaign?: (slug: string) => void;
}) {
  const { playSound } = useSensoryUI();
  const [tab, setTab] = React.useState<LibraryTab>(initialTab);
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(
    null,
  );
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const charFileRef = React.useRef<HTMLInputElement | null>(null);
  const packFileRef = React.useRef<HTMLInputElement | null>(null);

  const customPacks = adventurePacks.filter((p) => !p.builtin);
  const canSaveActivePack = Boolean(
    activeAdventurePack &&
      onSaveActivePackToLibrary &&
      activeAdventurePack.id !== "aguas-quietas" &&
      !customPacks.some((p) => p.id === activeAdventurePack.id),
  );

  async function handleImportCharacterFile(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || busyKey) return;
    setBusyKey("import-char");
    setFeedback(null);
    try {
      const parsed = await readJsonFile(file);
      if (!parsed.ok) {
        playSound("notification.warning");
        setFeedback({ ok: false, text: parsed.errorEs });
        return;
      }
      const res = await onImportCharacter(parsed.data);
      if (res.ok) {
        playSound("notification.success");
        setFeedback({
          ok: true,
          text: "Personaje importado en tu biblioteca.",
        });
      } else {
        playSound("notification.warning");
        setFeedback({
          ok: false,
          text: res.errorEs ?? "No se pudo importar el personaje.",
        });
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleImportPackFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || busyKey) return;
    setBusyKey("import-pack");
    setFeedback(null);
    try {
      const parsed = await readJsonFile(file);
      if (!parsed.ok) {
        playSound("notification.warning");
        setFeedback({ ok: false, text: parsed.errorEs });
        return;
      }
      const res = await onImportPack(parsed.data);
      if (res.ok) {
        playSound("notification.success");
        setFeedback({
          ok: true,
          text: "Módulo importado en tu biblioteca.",
        });
      } else {
        playSound("notification.warning");
        setFeedback({
          ok: false,
          text: res.errorEs ?? "No se pudo importar el módulo.",
        });
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleExportPack(slug: string, titleEs: string) {
    if (busyKey) return;
    setBusyKey(`export-pack:${slug}`);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/game/packs?slug=${encodeURIComponent(slug)}`,
      );
      const data = (await res.json()) as {
        ok?: boolean;
        pack?: AdventurePack;
        messageEs?: string;
      };
      if (!res.ok || !data.ok || !data.pack) {
        playSound("notification.warning");
        setFeedback({
          ok: false,
          text: data.messageEs ?? "No se pudo exportar el módulo.",
        });
        return;
      }
      downloadJsonFile(`${slugifyFilename(titleEs)}.pack.json`, data.pack);
      playSound("notification.success");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmDeleteChar(id: string) {
    if (busyKey) return;
    setBusyKey(`del-char:${id}`);
    try {
      const ok = await onDeleteCharacter(id);
      setConfirmDeleteId(null);
      if (ok) {
        playSound("interaction.tap");
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmDeletePack(slug: string) {
    if (busyKey) return;
    setBusyKey(`del-pack:${slug}`);
    try {
      const ok = await onDeletePack(slug);
      setConfirmDeleteId(null);
      if (ok) {
        playSound("interaction.tap");
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveActivePack() {
    if (!onSaveActivePackToLibrary || busyKey) return;
    setBusyKey("save-active-pack");
    setFeedback(null);
    try {
      const res = await onSaveActivePackToLibrary();
      if (res.ok) {
        playSound("notification.success");
        setFeedback({
          ok: true,
          text: "Módulo de la campaña guardado en tu biblioteca.",
        });
      } else {
        playSound("notification.warning");
        setFeedback({
          ok: false,
          text: res.errorEs ?? "No se pudo guardar el módulo.",
        });
      }
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          playSound("overlay.close");
          setConfirmDeleteId(null);
          setFeedback(null);
        } else {
          setTab(initialTab);
        }
        onOpenChange(nextOpen);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <Dialog.Popup
          role="dialog"
          aria-modal="true"
          aria-labelledby="library-dialog-title"
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[88svh] w-[calc(100vw-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-card text-xs text-foreground shadow-2xl outline-none"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <LibraryIcon className="size-4 text-primary" />
              <div>
                <Dialog.Title
                  id="library-dialog-title"
                  className="font-serif text-base font-semibold tracking-tight"
                >
                  Biblioteca personal
                </Dialog.Title>
                <Dialog.Description className="text-[11px] text-muted-foreground">
                  Guardá, importá y exportá tus personajes y módulos entre campañas.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Cerrar biblioteca"
                  className="size-7 rounded-none"
                >
                  <XIcon className="size-4" />
                </Button>
              }
            />
          </div>

          <div
            role="tablist"
            aria-label="Secciones de la biblioteca"
            className="flex items-center border-b border-border bg-background/70 px-4"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "characters"}
              onClick={() => {
                playSound("navigation.tab");
                setTab("characters");
                setConfirmDeleteId(null);
                setFeedback(null);
              }}
              className={cn(
                "relative inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors",
                tab === "characters"
                  ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary after:content-['']"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <UserIcon className="size-3.5" />
              <span>Personajes</span>
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                ({savedCharacters.length})
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "packs"}
              onClick={() => {
                playSound("navigation.tab");
                setTab("packs");
                setConfirmDeleteId(null);
                setFeedback(null);
              }}
              className={cn(
                "relative inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors",
                tab === "packs"
                  ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary after:content-['']"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <CompassIcon className="size-3.5" />
              <span>Módulos</span>
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                ({customPacks.length})
              </span>
            </button>
          </div>

          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
            {feedback && (
              <p
                className={cn(
                  "rounded-none border px-2.5 py-1.5 text-[11px]",
                  feedback.ok
                    ? "border-success/40 bg-success/10 text-success"
                    : "border-destructive/40 bg-destructive/10 text-destructive",
                )}
              >
                {feedback.text}
              </p>
            )}

            {tab === "characters" ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    Podés usarlos al iniciar campañas o solicitar entrar a una sala online.
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={charFileRef}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => void handleImportCharacterFile(e)}
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={Boolean(busyKey)}
                      className="rounded-none"
                      onClick={() => {
                        playSound("interaction.subtle");
                        charFileRef.current?.click();
                      }}
                    >
                      <UploadIcon className="size-3" />
                      <span>
                        {busyKey === "import-char"
                          ? "Importando…"
                          : "Importar personaje JSON"}
                      </span>
                    </Button>
                  </div>
                </div>

                {savedCharacters.length === 0 ? (
                  <div className="rounded-none border border-dashed border-border bg-background/40 p-6 text-center text-[11.5px] text-muted-foreground">
                    Todavía no tenés personajes guardados. Guardá uno desde la
                    ficha de cualquier campaña o importá un archivo `.json`.
                  </div>
                ) : (
                  <ul className="flex flex-col divide-y divide-border border border-border bg-background/50">
                    {savedCharacters.map((ch) => {
                      const confirming = confirmDeleteId === `char:${ch.id}`;
                      return (
                        <li
                          key={ch.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-serif text-sm font-semibold text-foreground">
                                {ch.name}
                              </span>
                              <span className="rounded-none border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                                Nv. {ch.level}
                              </span>
                            </div>
                            <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted-foreground">
                              {ch.species} · {ch.className} · PG {ch.hpMax} · CA{" "}
                              {ch.ac}
                            </p>
                          </div>

                          {confirming ? (
                            <div className="flex items-center gap-1">
                              <span className="text-[10.5px] font-medium text-destructive">
                                ¿Borrar?
                              </span>
                              <Button
                                type="button"
                                size="xs"
                                variant="destructive"
                                disabled={Boolean(busyKey)}
                                className="h-6 rounded-none px-2 text-[10.5px]"
                                onClick={() =>
                                  void handleConfirmDeleteChar(ch.id)
                                }
                              >
                                Sí
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={Boolean(busyKey)}
                                className="h-6 rounded-none px-2 text-[10.5px]"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                No
                              </Button>
                            </div>
                          ) : (
                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                className="rounded-none"
                                onClick={() => {
                                  playSound("interaction.tap");
                                  downloadJsonFile(
                                    `${slugifyFilename(ch.name)}.character.json`,
                                    serializeCharacterExport(ch.sheet),
                                  );
                                }}
                              >
                                <DownloadIcon className="size-3" />
                                <span>Exportar</span>
                              </Button>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                aria-label={`Eliminar a ${ch.name}`}
                                title="Eliminar de la biblioteca"
                                className="rounded-none text-muted-foreground hover:text-destructive"
                                onClick={() => {
                                  playSound("interaction.subtle");
                                  setConfirmDeleteId(`char:${ch.id}`);
                                }}
                              >
                                <Trash2Icon className="size-3" />
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    Módulos de campaña importados disponibles para nuevas partidas.
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canSaveActivePack && activeAdventurePack && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={Boolean(busyKey)}
                        className="rounded-none border-primary/40 text-primary hover:bg-primary/10"
                        onClick={() => void handleSaveActivePack()}
                      >
                        <BookmarkPlusIcon className="size-3" />
                        <span>
                          {busyKey === "save-active-pack"
                            ? "Guardando…"
                            : `Guardar «${activeAdventurePack.titleEs}»`}
                        </span>
                      </Button>
                    )}
                    <input
                      ref={packFileRef}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => void handleImportPackFile(e)}
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={Boolean(busyKey)}
                      className="rounded-none"
                      onClick={() => {
                        playSound("interaction.subtle");
                        packFileRef.current?.click();
                      }}
                    >
                      <UploadIcon className="size-3" />
                      <span>
                        {busyKey === "import-pack"
                          ? "Importando…"
                          : "Importar módulo JSON"}
                      </span>
                    </Button>
                  </div>
                </div>

                {customPacks.length === 0 ? (
                  <div className="rounded-none border border-dashed border-border bg-background/40 p-6 text-center text-[11.5px] text-muted-foreground">
                    No tenés módulos importados todavía. Subí un archivo JSON
                    `AdventurePack` o guardá el módulo de una campaña abierta.
                  </div>
                ) : (
                  <ul className="flex flex-col divide-y divide-border border border-border bg-background/50">
                    {customPacks.map((pack) => {
                      const confirming = confirmDeleteId === `pack:${pack.id}`;
                      return (
                        <li
                          key={pack.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-serif text-sm font-semibold text-foreground">
                                {pack.titleEs}
                              </span>
                              <span className="rounded-none border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                                {pack.sceneCount} escenas
                              </span>
                              {pack.recommendedLevels && (
                                <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                                  Nv. {pack.recommendedLevels.min}–
                                  {pack.recommendedLevels.max}
                                </span>
                              )}
                            </div>
                            {pack.subtitleEs && (
                              <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                                {pack.subtitleEs}
                              </p>
                            )}
                          </div>

                          {confirming ? (
                            <div className="flex items-center gap-1">
                              <span className="text-[10.5px] font-medium text-destructive">
                                ¿Borrar?
                              </span>
                              <Button
                                type="button"
                                size="xs"
                                variant="destructive"
                                disabled={Boolean(busyKey)}
                                className="h-6 rounded-none px-2 text-[10.5px]"
                                onClick={() =>
                                  void handleConfirmDeletePack(pack.id)
                                }
                              >
                                Sí
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={Boolean(busyKey)}
                                className="h-6 rounded-none px-2 text-[10.5px]"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                No
                              </Button>
                            </div>
                          ) : (
                            <div className="flex shrink-0 items-center gap-1">
                              {onSelectPackForNewCampaign && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  className="rounded-none text-primary hover:bg-primary/10"
                                  onClick={() => {
                                    playSound("interaction.tap");
                                    onSelectPackForNewCampaign(pack.id);
                                    onOpenChange(false);
                                  }}
                                >
                                  Usar
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={Boolean(busyKey)}
                                className="rounded-none"
                                onClick={() =>
                                  void handleExportPack(pack.id, pack.titleEs)
                                }
                              >
                                <DownloadIcon className="size-3" />
                                <span>
                                  {busyKey === `export-pack:${pack.id}`
                                    ? "…"
                                    : "Exportar"}
                                </span>
                              </Button>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                aria-label={`Eliminar módulo ${pack.titleEs}`}
                                title="Eliminar módulo"
                                className="rounded-none text-muted-foreground hover:text-destructive"
                                onClick={() => {
                                  playSound("interaction.subtle");
                                  setConfirmDeleteId(`pack:${pack.id}`);
                                }}
                              >
                                <Trash2Icon className="size-3" />
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

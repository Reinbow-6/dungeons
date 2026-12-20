"use client";

import {
  AGUAS_QUIETAS_PACK,
  getAdventureProgress,
  getNpcAffinityLabelEs,
  isNpcPresentInCurrentScene,
  type AdventurePack,
  type GameEvent,
  type GameState,
  type NpcVoiceArchetype,
} from "@dungeons/rules";
import {
  BookOpenIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronRightIcon,
  CompassIcon,
  CopyIcon,
  DownloadIcon,
  HistoryIcon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  UsersIcon,
  Volume2Icon,
} from "lucide-react";
import * as React from "react";

import { Avatar } from "@/components/game/avatar";
import type { DiarioSubTab } from "@/components/game/game-sidebar-spell-tile";
import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { SessionSummaryItem, StoredMemoryFact } from "@/lib/game/store";
import { VOICE_ARCHETYPES } from "@/lib/tts-models";
import { cn } from "@/lib/utils";

export function GameSidebarDiario({
  campaignId,
  sessionNumber,
  state,
  adventurePack,
  activeEvents,
  sessionSummaries,
  memoryFacts,
  showDevEventLog,
  isHost,
  expanded,
  onStartNewSession,
  onRollback,
  onExportChronicle,
  onCopyChronicle,
  onAddMemoryFact,
  onUpdateMemoryFact,
  onDeleteMemoryFact,
  onUpdateNpc,
}: {
  campaignId: string | null;
  sessionNumber: number;
  state: GameState;
  adventurePack?: AdventurePack | null;
  activeEvents: GameEvent[];
  sessionSummaries: SessionSummaryItem[];
  memoryFacts: StoredMemoryFact[];
  showDevEventLog: boolean;
  isHost: boolean;
  expanded: boolean;
  onStartNewSession: () => Promise<void>;
  onRollback: (targetSeq: number) => Promise<void>;
  onExportChronicle?: () => void;
  onCopyChronicle?: () => Promise<boolean> | void;
  onAddMemoryFact?: (input: {
    category: "npc" | "promise" | "milestone" | "scene" | "item";
    content: string;
  }) => Promise<void>;
  onUpdateMemoryFact?: (
    factId: string,
    updates: {
      category?: "npc" | "promise" | "milestone" | "scene" | "item";
      content?: string;
    },
  ) => Promise<void>;
  onDeleteMemoryFact?: (factId: string) => Promise<void>;
  onUpdateNpc?: (input: {
    npcId?: string;
    name?: string;
    roleEs?: string;
    affinity?: number;
    affinityDelta?: number;
    voiceArchetype?: NpcVoiceArchetype;
    voiceId?: string;
    addSceneId?: string;
    addMemory?: string;
    removeMemory?: string;
  }) => Promise<void>;
}) {
  const { playSound } = useSensoryUI();
  const [diarioSubTab, setDiarioSubTab] =
    React.useState<DiarioSubTab>("diario");
  const [sessionBusy, setSessionBusy] = React.useState(false);
  const [showNewMemoryForm, setShowNewMemoryForm] = React.useState(false);
  const [newMemoryCategory, setNewMemoryCategory] = React.useState<
    "npc" | "promise" | "milestone" | "scene" | "item"
  >("milestone");
  const [newMemoryContent, setNewMemoryContent] = React.useState("");
  const [editingFactId, setEditingFactId] = React.useState<string | null>(null);
  const [editingFactCategory, setEditingFactCategory] = React.useState<
    "npc" | "promise" | "milestone" | "scene" | "item"
  >("milestone");
  const [editingFactContent, setEditingFactContent] = React.useState("");
  const [memoryBusy, setMemoryBusy] = React.useState(false);
  const [showNewNpcForm, setShowNewNpcForm] = React.useState(false);
  const [newNpcName, setNewNpcName] = React.useState("");
  const [newNpcRole, setNewNpcRole] = React.useState("");
  const [newNpcAffinity, setNewNpcAffinity] = React.useState(0);
  const [newNpcArchetype, setNewNpcArchetype] =
    React.useState<NpcVoiceArchetype>("merchant");
  const [newNpcMemory, setNewNpcMemory] = React.useState("");
  const [npcBusy, setNpcBusy] = React.useState(false);
  const [npcVoiceDrafts, setNpcVoiceDrafts] = React.useState<
    Record<string, string>
  >({});
  const [npcMemoryDrafts, setNpcMemoryDrafts] = React.useState<
    Record<string, string>
  >({});
  const tabButtonRefs = React.useRef<
    Partial<Record<DiarioSubTab, HTMLButtonElement | null>>
  >({});

  const effectiveDiarioSubTab: DiarioSubTab =
    diarioSubTab === "log" && !showDevEventLog ? "diario" : diarioSubTab;
  const currentScene = state.scenes[state.sceneId];
  const unlockedIds = state.unlockedClues[state.sceneId] ?? [];
  const closedRecaps = sessionSummaries.filter(
    (s) => s.summary.trim().length > 0,
  );

  async function handleRotateSession() {
    setSessionBusy(true);
    try {
      await onStartNewSession();
      playSound("notification.success");
    } finally {
      setSessionBusy(false);
    }
  }

  const diarioTabs: Array<{
    id: DiarioSubTab;
    label: string;
    count?: number;
    icon: typeof BookOpenIcon;
  }> = [
    {
      id: "diario",
      label: "Crónica y PNJs",
      count: unlockedIds.length + memoryFacts.length,
      icon: BookOpenIcon,
    },
    ...(showDevEventLog
      ? [
          {
            id: "log" as const,
            label: "Log",
            count: activeEvents.length,
            icon: HistoryIcon,
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col">
      <div
        role="tablist"
        aria-label="Subsecciones de Diario"
        onKeyDown={(e) => {
          const idx = diarioTabs.findIndex(
            (t) => t.id === effectiveDiarioSubTab,
          );
          if (idx < 0) return;
          let nextIdx = -1;
          if (e.key === "ArrowRight") {
            nextIdx = (idx + 1) % diarioTabs.length;
          } else if (e.key === "ArrowLeft") {
            nextIdx = (idx - 1 + diarioTabs.length) % diarioTabs.length;
          } else if (e.key === "Home") {
            nextIdx = 0;
          } else if (e.key === "End") {
            nextIdx = diarioTabs.length - 1;
          }
          if (nextIdx >= 0) {
            e.preventDefault();
            const nextTab = diarioTabs[nextIdx]!;
            playSound("navigation.tab");
            setDiarioSubTab(nextTab.id);
            tabButtonRefs.current[nextTab.id]?.focus();
          }
        }}
        className="flex flex-nowrap overflow-x-auto border-b border-border bg-muted/35"
      >
        {diarioTabs.map((tab) => {
          const Icon = tab.icon;
          const selected = effectiveDiarioSubTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`hud-tab-${tab.id}`}
              ref={(el) => {
                tabButtonRefs.current[tab.id] = el;
              }}
              role="tab"
              type="button"
              tabIndex={selected ? 0 : -1}
              aria-selected={selected}
              onClick={() => {
                if (effectiveDiarioSubTab !== tab.id) {
                  playSound("navigation.tab");
                  setDiarioSubTab(tab.id);
                }
              }}
              className={cn(
                "relative flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-none px-3 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                selected
                  ? "bg-card text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary after:content-['']"
                  : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0" />
              <span>{tab.label}</span>
              {typeof tab.count === "number" && tab.count > 0 && (
                <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`hud-tab-${effectiveDiarioSubTab}`}
        className="p-3"
      >
        {effectiveDiarioSubTab === "diario" &&
          (() => {
            const progress = currentScene
              ? getAdventureProgress(state, adventurePack ?? AGUAS_QUIETAS_PACK)
              : null;
            const altEndings =
              progress?.endings.filter((e) => !e.isStandard) ?? [];
            const unlockedAltEndings = altEndings.filter((e) => e.unlocked);
            const lockedAltEndingsCount =
              altEndings.length - unlockedAltEndings.length;

            const misionAccordion = progress && (
              <details
                open
                className="hud-accordion group rounded-none border border-l-2 border-border border-l-primary bg-card/85"
              >
                <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground select-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <ChevronRightIcon
                      className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                      aria-hidden="true"
                    />
                    <CompassIcon
                      className="size-3.5 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <span className="truncate font-serif text-sm font-semibold">
                      Misión principal
                    </span>
                  </span>
                  <span className="shrink-0 rounded-none border border-primary/35 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary tabular-nums">
                    Etapa {progress.currentStage.order}/
                    {progress.quest.stages.length}
                  </span>
                </summary>
                <div className="flex flex-col gap-2 border-t border-border p-3">
                  <div className="font-serif text-sm font-semibold text-foreground">
                    {progress.quest.titleEs}
                  </div>
                  <div className="flex flex-col gap-1 border-t border-border pt-2">
                    {progress.quest.stages
                      .filter(
                        (_st, idx) =>
                          idx <= progress.currentStageIndex ||
                          progress.completed,
                      )
                      .map((st, idx) => {
                        const isDone =
                          idx < progress.currentStageIndex ||
                          progress.completed;
                        const isCurrent =
                          idx === progress.currentStageIndex &&
                          !progress.completed;
                        return (
                          <div
                            key={st.id}
                            className={cn(
                              "flex items-start gap-1.5 text-[11px]",
                              isCurrent
                                ? "font-medium text-foreground"
                                : "text-success line-through opacity-80 dark:text-success",
                            )}
                          >
                            <span className="mt-0.5 font-mono text-[10px]">
                              {isDone ? "✓" : "▸"}
                            </span>
                            <span>{st.titleEs}</span>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </details>
            );

            const escenaAccordion = currentScene && progress && (
              <details
                open
                className="hud-accordion group rounded-none border border-border bg-card/85"
              >
                <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground select-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <ChevronRightIcon
                      className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                      aria-hidden="true"
                    />
                    <span className="truncate font-serif text-sm font-semibold">
                      Escena actual
                    </span>
                  </span>
                  <span className="shrink-0 rounded-none border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                    {showDevEventLog
                      ? `${progress.sceneDiscoveredCount}/${progress.sceneTotalClues}`
                      : progress.sceneDiscoveredCount}{" "}
                    pistas
                  </span>
                </summary>
                <div className="flex flex-col gap-2 border-t border-border p-3">
                  <div className="font-serif text-sm font-semibold text-foreground">
                    {currentScene.titleEs}
                  </div>
                  <p className="leading-relaxed text-muted-foreground">
                    {currentScene.summaryEs}
                  </p>

                  {unlockedIds.length > 0 ? (
                    <div className="mt-1 flex flex-col gap-1.5 border-t border-border pt-2">
                      <span className="text-[11px] font-medium text-foreground">
                        Pistas descubiertas (
                        {showDevEventLog
                          ? `${unlockedIds.length}/${progress.sceneTotalClues}`
                          : unlockedIds.length}
                        )
                      </span>
                      {currentScene.clues
                        .filter((c) => unlockedIds.includes(c.id))
                        .map((clue) => (
                          <div
                            key={clue.id}
                            className="rounded-none border border-l-2 border-success/30 border-l-success bg-success/10 px-2.5 py-1.5"
                          >
                            <div className="font-mono text-[10px] font-semibold text-success">
                              [CD {clue.dc}] {clue.titleEs}
                            </div>
                            <p className="mt-0.5 text-[11px] text-foreground/90">
                              {clue.descriptionEs}
                            </p>
                            {showDevEventLog && clue.tacticalEffectEs && (
                              <p className="mt-0.5 text-[10px] text-success/85 italic dark:text-success/80">
                                {clue.tacticalEffectEs}
                              </p>
                            )}
                          </div>
                        ))}
                    </div>
                  ) : (
                    <p className="border-t border-border pt-2 text-[11px] text-muted-foreground">
                      {progress.sceneTotalClues > 0
                        ? showDevEventLog
                          ? `Hay ${progress.sceneTotalClues} pista(s) oculta(s) en esta escena.`
                          : "Quedan pistas por descubrir: investigá la escena o indagá entre los presentes."
                        : "No hay pistas ocultas en esta escena."}
                    </p>
                  )}
                </div>
              </details>
            );

            const cronicaAccordion = (
              <details
                open
                className="hud-accordion group rounded-none border border-border bg-card/85"
              >
                <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground select-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <ChevronRightIcon
                      className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                      aria-hidden="true"
                    />
                    <span className="truncate font-serif text-sm font-semibold">
                      Crónica y memoria
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                    {memoryFacts.length} hecho(s)
                  </span>
                </summary>
                <div className="flex flex-col gap-2.5 border-t border-border p-3">
                  {onAddMemoryFact && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          Hechos clave
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 rounded-none px-2 text-[10px]"
                          onClick={() => setShowNewMemoryForm((prev) => !prev)}
                        >
                          <PlusIcon className="size-3" />
                          {showNewMemoryForm ? "Cancelar" : "Agregar recuerdo"}
                        </Button>
                      </div>
                      {showNewMemoryForm && (
                        <form
                          className="flex flex-col gap-1.5 rounded-none border border-border bg-muted/25 p-2"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const trimmed = newMemoryContent.trim();
                            if (!trimmed || memoryBusy) return;
                            setMemoryBusy(true);
                            try {
                              await onAddMemoryFact({
                                category: newMemoryCategory,
                                content: trimmed,
                              });
                              setNewMemoryContent("");
                              setShowNewMemoryForm(false);
                            } finally {
                              setMemoryBusy(false);
                            }
                          }}
                        >
                          <select
                            value={newMemoryCategory}
                            onChange={(e) =>
                              setNewMemoryCategory(
                                e.target.value as typeof newMemoryCategory,
                              )
                            }
                            className="h-7 rounded-none border border-border bg-background px-2 text-[11px] text-foreground outline-none"
                          >
                            <option value="milestone">Hito</option>
                            <option value="npc">NPC</option>
                            <option value="promise">Promesa / Pacto</option>
                            <option value="scene">Lugar / Escena</option>
                            <option value="item">Objeto / Pista</option>
                          </select>
                          <input
                            type="text"
                            value={newMemoryContent}
                            onChange={(e) =>
                              setNewMemoryContent(e.target.value)
                            }
                            placeholder="Ej. Pactamos tregua con la guardabosques..."
                            maxLength={280}
                            className="h-7 rounded-none border border-border bg-background px-2 text-[11px] text-foreground outline-none focus-visible:border-ring"
                          />
                          <Button
                            type="submit"
                            size="sm"
                            disabled={
                              memoryBusy || newMemoryContent.trim().length === 0
                            }
                            className="h-7 rounded-none text-[11px]"
                          >
                            Guardar recuerdo
                          </Button>
                        </form>
                      )}
                    </div>
                  )}

                  {memoryFacts.length === 0 ? (
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      Los hitos, pistas y promesas clave se guardarán aquí
                      automáticamente a medida que avance la partida.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {memoryFacts.slice(0, 16).map((fact) => {
                        const isEditing = editingFactId === fact.id;
                        return (
                          <li
                            key={fact.id}
                            className="rounded-none border border-border bg-background/60 px-2.5 py-1.5 text-[11px] leading-relaxed text-foreground/90"
                          >
                            {isEditing && onUpdateMemoryFact ? (
                              <form
                                className="flex flex-col gap-1.5"
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  const trimmed = editingFactContent.trim();
                                  if (!trimmed || memoryBusy) return;
                                  setMemoryBusy(true);
                                  try {
                                    await onUpdateMemoryFact(fact.id, {
                                      category: editingFactCategory,
                                      content: trimmed,
                                    });
                                    setEditingFactId(null);
                                  } finally {
                                    setMemoryBusy(false);
                                  }
                                }}
                              >
                                <select
                                  value={editingFactCategory}
                                  onChange={(e) =>
                                    setEditingFactCategory(
                                      e.target
                                        .value as typeof editingFactCategory,
                                    )
                                  }
                                  className="h-6 rounded-none border border-border bg-background px-1.5 text-[10px] text-foreground outline-none"
                                >
                                  <option value="milestone">Hito</option>
                                  <option value="npc">NPC</option>
                                  <option value="promise">Promesa</option>
                                  <option value="scene">Lugar</option>
                                  <option value="item">Objeto</option>
                                </select>
                                <input
                                  type="text"
                                  value={editingFactContent}
                                  onChange={(e) =>
                                    setEditingFactContent(e.target.value)
                                  }
                                  maxLength={280}
                                  className="h-7 rounded-none border border-border bg-background px-2 text-[11px] text-foreground outline-none"
                                />
                                <div className="flex items-center justify-end gap-1">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 rounded-none px-2 text-[10px]"
                                    onClick={() => setEditingFactId(null)}
                                  >
                                    Cancelar
                                  </Button>
                                  <Button
                                    type="submit"
                                    size="sm"
                                    disabled={
                                      memoryBusy || !editingFactContent.trim()
                                    }
                                    className="h-6 rounded-none px-2 text-[10px]"
                                  >
                                    <CheckIcon className="size-3" />
                                    Guardar
                                  </Button>
                                </div>
                              </form>
                            ) : (
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  {showDevEventLog && (
                                    <span className="mr-1.5 font-mono text-[10px] text-primary tabular-nums">
                                      [seq {fact.eventSeq}]
                                    </span>
                                  )}
                                  <span className="mr-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                                    [{fact.category}]
                                  </span>
                                  <span>{fact.content}</span>
                                </div>
                                {(onUpdateMemoryFact || onDeleteMemoryFact) && (
                                  <div className="flex shrink-0 items-center gap-0.5">
                                    {onUpdateMemoryFact && (
                                      <button
                                        type="button"
                                        title="Editar recuerdo"
                                        disabled={memoryBusy}
                                        onClick={() => {
                                          setEditingFactId(fact.id);
                                          setEditingFactCategory(
                                            (fact.category as typeof editingFactCategory) ||
                                              "milestone",
                                          );
                                          setEditingFactContent(fact.content);
                                        }}
                                        className="inline-flex size-5 items-center justify-center rounded-none text-muted-foreground hover:bg-muted hover:text-foreground"
                                      >
                                        <PencilIcon className="size-2.5" />
                                      </button>
                                    )}
                                    {onDeleteMemoryFact && (
                                      <button
                                        type="button"
                                        title="Eliminar recuerdo"
                                        disabled={memoryBusy}
                                        onClick={async () => {
                                          setMemoryBusy(true);
                                          try {
                                            await onDeleteMemoryFact(fact.id);
                                          } finally {
                                            setMemoryBusy(false);
                                          }
                                        }}
                                        className="inline-flex size-5 items-center justify-center rounded-none text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                                      >
                                        <Trash2Icon className="size-2.5" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {closedRecaps.length > 0 && (
                    <div className="flex flex-col gap-1.5 border-t border-border pt-2">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Sesiones cerradas
                      </span>
                      {closedRecaps.slice(-4).map((recap) => (
                        <p
                          key={recap.id}
                          className="rounded-none border border-border bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground"
                        >
                          <strong className="font-mono text-foreground">
                            Sesión #{recap.sessionNumber}:
                          </strong>{" "}
                          {recap.summary}
                        </p>
                      ))}
                    </div>
                  )}

                  {campaignId && (
                    <div className="flex flex-col gap-1.5">
                      {isHost && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 w-full rounded-none text-[11px]"
                          onClick={handleRotateSession}
                          disabled={sessionBusy}
                          title="Cierra la sesión actual guardando un resumen y abre la siguiente"
                        >
                          {sessionBusy
                            ? "Cerrando…"
                            : `Cerrar sesión → #${sessionNumber + 1}`}
                        </Button>
                      )}
                      {onExportChronicle && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 w-full rounded-none text-[11px]"
                          onClick={onExportChronicle}
                          title="Descargar la crónica de la campaña en formato Markdown (.md)"
                        >
                          <DownloadIcon className="size-3" />
                          Exportar crónica (.md)
                        </Button>
                      )}
                      {onCopyChronicle && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 w-full rounded-none text-[11px]"
                          onClick={() => void onCopyChronicle()}
                          title="Copiar la crónica de la campaña en Markdown al portapapeles"
                        >
                          <CopyIcon className="size-3" />
                          Copiar crónica (Markdown)
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </details>
            );

            const npcsAccordion = (() => {
              const npcsList = Object.values(state.npcs ?? {})
                .filter(
                  (npc) =>
                    npc.encountered &&
                    isNpcPresentInCurrentScene(npc, state, adventurePack),
                )
                .sort((a, b) => a.name.localeCompare(b.name, "es"));

              return (
                <details
                  open
                  className="hud-accordion group rounded-none border border-border bg-card/85"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground select-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                      <UsersIcon className="size-3.5 shrink-0 text-dice" />
                      <span className="truncate font-serif text-sm font-semibold">
                        NPCs y afinidad
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                      {npcsList.length} NPC(s)
                    </span>
                  </summary>

                  <div className="flex flex-col gap-2.5 border-t border-border p-3">
                    {onUpdateNpc && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-muted-foreground">
                          Vínculos (-5 a +5) y voces
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 rounded-none px-2 text-[10px]"
                          onClick={() => setShowNewNpcForm((prev) => !prev)}
                        >
                          <PlusIcon className="size-3" />
                          {showNewNpcForm ? "Cancelar" : "Registrar NPC"}
                        </Button>
                      </div>
                    )}

                    {showNewNpcForm && onUpdateNpc && (
                      <form
                        className="flex flex-col gap-1.5 rounded-none border border-border bg-muted/25 p-2"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const cleanName = newNpcName.trim();
                          if (!cleanName || npcBusy) return;
                          setNpcBusy(true);
                          try {
                            await onUpdateNpc({
                              name: cleanName,
                              roleEs: newNpcRole.trim() || undefined,
                              affinity: newNpcAffinity,
                              voiceArchetype: newNpcArchetype,
                              addSceneId: state.sceneId,
                              addMemory: newNpcMemory.trim() || undefined,
                            });
                            setNewNpcName("");
                            setNewNpcRole("");
                            setNewNpcAffinity(0);
                            setNewNpcMemory("");
                            setShowNewNpcForm(false);
                          } finally {
                            setNpcBusy(false);
                          }
                        }}
                      >
                        <input
                          type="text"
                          value={newNpcName}
                          onChange={(e) => setNewNpcName(e.target.value)}
                          placeholder="Nombre del NPC"
                          className="h-7 rounded-none border border-border bg-background px-2 text-[11px] outline-none"
                        />
                        <input
                          type="text"
                          value={newNpcRole}
                          onChange={(e) => setNewNpcRole(e.target.value)}
                          placeholder="Rol (ej. Posadero, Capitana)"
                          className="h-7 rounded-none border border-border bg-background px-2 text-[11px] outline-none"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <select
                            value={newNpcAffinity}
                            onChange={(e) =>
                              setNewNpcAffinity(Number(e.target.value))
                            }
                            className="h-7 rounded-none border border-border bg-background px-2 text-[11px] outline-none"
                          >
                            {[-3, -2, -1, 0, 1, 2, 3].map((val) => (
                              <option key={val} value={val}>
                                Afinidad {val > 0 ? `+${val}` : val} (
                                {getNpcAffinityLabelEs(val)})
                              </option>
                            ))}
                          </select>
                          <select
                            value={newNpcArchetype}
                            onChange={(e) =>
                              setNewNpcArchetype(
                                e.target.value as NpcVoiceArchetype,
                              )
                            }
                            className="h-7 rounded-none border border-border bg-background px-2 text-[11px] outline-none"
                          >
                            {VOICE_ARCHETYPES.map((arch) => (
                              <option key={arch.id} value={arch.id}>
                                Voz: {arch.labelEs}
                              </option>
                            ))}
                          </select>
                        </div>
                        <input
                          type="text"
                          value={newNpcMemory}
                          onChange={(e) => setNewNpcMemory(e.target.value)}
                          placeholder="Recuerdo inicial breve (opcional)"
                          className="h-7 rounded-none border border-border bg-background px-2 text-[11px] outline-none"
                        />
                        <Button
                          type="submit"
                          size="sm"
                          disabled={npcBusy || !newNpcName.trim()}
                          className="h-7 rounded-none text-[11px]"
                        >
                          Guardar NPC en escena actual
                        </Button>
                      </form>
                    )}

                    {npcsList.length === 0 ? (
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        No hay personajes conocidos presentes en esta escena.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {npcsList.map((npc) => {
                          const inScene = isNpcPresentInCurrentScene(
                            npc,
                            state,
                            adventurePack,
                          );
                          const affinitySign =
                            npc.affinity > 0
                              ? `+${npc.affinity}`
                              : `${npc.affinity}`;
                          const voiceDraft =
                            npcVoiceDrafts[npc.id] ?? npc.voiceId ?? "";
                          const voiceChanged =
                            voiceDraft.trim() !== (npc.voiceId ?? "").trim();
                          const memoryDraft = npcMemoryDrafts[npc.id] ?? "";

                          return (
                            <div
                              key={npc.id}
                              className="flex flex-col gap-1.5 rounded-none border border-border bg-background/60 p-2.5 text-[11px]"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-start gap-2">
                                  <Avatar
                                    id={npc.id}
                                    name={npc.name}
                                    size="xs"
                                    className="mt-0.5"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-serif text-xs font-semibold text-foreground">
                                        {npc.name}
                                      </span>
                                      {inScene && (
                                        <span className="rounded-none border border-success/40 bg-success/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-success">
                                          En escena
                                        </span>
                                      )}
                                    </div>
                                    {npc.roleEs && (
                                      <p className="text-[10px] text-muted-foreground">
                                        {npc.roleEs}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1">
                                  {onUpdateNpc && (
                                    <button
                                      type="button"
                                      disabled={npcBusy || npc.affinity <= -5}
                                      onClick={async () => {
                                        setNpcBusy(true);
                                        try {
                                          await onUpdateNpc({
                                            npcId: npc.id,
                                            affinityDelta: -1,
                                          });
                                        } finally {
                                          setNpcBusy(false);
                                        }
                                      }}
                                      title="Reducir afinidad"
                                      className="inline-flex h-5 w-5 items-center justify-center rounded-none border border-border bg-background font-mono text-[11px] hover:bg-muted disabled:opacity-40"
                                    >
                                      -
                                    </button>
                                  )}
                                  <span
                                    className={cn(
                                      "rounded-none border px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
                                      npc.affinity >= 2
                                        ? "border-success/40 bg-success/15 text-success"
                                        : npc.affinity <= -2
                                          ? "border-destructive/40 bg-destructive/15 text-destructive"
                                          : "border-border bg-muted/50 text-foreground",
                                    )}
                                    title={`Afinidad ${affinitySign} (${getNpcAffinityLabelEs(npc.affinity)})`}
                                  >
                                    {affinitySign} ·{" "}
                                    {getNpcAffinityLabelEs(npc.affinity)}
                                  </span>
                                  {onUpdateNpc && (
                                    <button
                                      type="button"
                                      disabled={npcBusy || npc.affinity >= 5}
                                      onClick={async () => {
                                        setNpcBusy(true);
                                        try {
                                          await onUpdateNpc({
                                            npcId: npc.id,
                                            affinityDelta: 1,
                                          });
                                        } finally {
                                          setNpcBusy(false);
                                        }
                                      }}
                                      title="Aumentar afinidad"
                                      className="inline-flex h-5 w-5 items-center justify-center rounded-none border border-border bg-background font-mono text-[11px] hover:bg-muted disabled:opacity-40"
                                    >
                                      +
                                    </button>
                                  )}
                                </div>
                              </div>

                              {onUpdateNpc && (
                                <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-1.5">
                                  <Volume2Icon className="size-3 shrink-0 text-muted-foreground" />
                                  <select
                                    value={npc.voiceArchetype ?? "merchant"}
                                    disabled={npcBusy}
                                    onChange={async (e) => {
                                      setNpcBusy(true);
                                      try {
                                        await onUpdateNpc({
                                          npcId: npc.id,
                                          voiceArchetype: e.target
                                            .value as NpcVoiceArchetype,
                                        });
                                      } finally {
                                        setNpcBusy(false);
                                      }
                                    }}
                                    className="h-6 rounded-none border border-border bg-background px-1.5 text-[10px] outline-none"
                                  >
                                    {VOICE_ARCHETYPES.map((arch) => (
                                      <option key={arch.id} value={arch.id}>
                                        {arch.labelEs}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="text"
                                    value={voiceDraft}
                                    onChange={(e) =>
                                      setNpcVoiceDrafts((prev) => ({
                                        ...prev,
                                        [npc.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="ID Fish 32 hex (opcional)"
                                    className="h-6 min-w-[7rem] flex-1 rounded-none border border-border bg-background px-1.5 font-mono text-[10px] outline-none"
                                  />
                                  {voiceChanged && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={npcBusy}
                                      onClick={async () => {
                                        setNpcBusy(true);
                                        try {
                                          await onUpdateNpc({
                                            npcId: npc.id,
                                            voiceId: voiceDraft.trim(),
                                          });
                                        } finally {
                                          setNpcBusy(false);
                                        }
                                      }}
                                      className="h-6 rounded-none px-2 text-[10px]"
                                    >
                                      Guardar voz
                                    </Button>
                                  )}
                                </div>
                              )}

                              {npc.memories.length > 0 && (
                                <ul className="flex flex-col gap-1 border-t border-border/50 pt-1.5">
                                  {npc.memories.map((mem) => (
                                    <li
                                      key={mem}
                                      className="flex items-start justify-between gap-1.5 text-[10px] text-muted-foreground"
                                    >
                                      <span>• {mem}</span>
                                      {onUpdateNpc && (
                                        <button
                                          type="button"
                                          disabled={npcBusy}
                                          title="Quitar recuerdo"
                                          onClick={async () => {
                                            setNpcBusy(true);
                                            try {
                                              await onUpdateNpc({
                                                npcId: npc.id,
                                                removeMemory: mem,
                                              });
                                            } finally {
                                              setNpcBusy(false);
                                            }
                                          }}
                                          className="shrink-0 text-muted-foreground hover:text-destructive"
                                        >
                                          <Trash2Icon className="size-2.5" />
                                        </button>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}

                              {onUpdateNpc && (
                                <form
                                  className="flex items-center gap-1 pt-0.5"
                                  onSubmit={async (e) => {
                                    e.preventDefault();
                                    const cleanMem = memoryDraft.trim();
                                    if (!cleanMem || npcBusy) return;
                                    setNpcBusy(true);
                                    try {
                                      await onUpdateNpc({
                                        npcId: npc.id,
                                        addMemory: cleanMem,
                                      });
                                      setNpcMemoryDrafts((prev) => ({
                                        ...prev,
                                        [npc.id]: "",
                                      }));
                                    } finally {
                                      setNpcBusy(false);
                                    }
                                  }}
                                >
                                  <input
                                    type="text"
                                    value={memoryDraft}
                                    onChange={(e) =>
                                      setNpcMemoryDrafts((prev) => ({
                                        ...prev,
                                        [npc.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Añadir recuerdo corto..."
                                    maxLength={180}
                                    className="h-6 flex-1 rounded-none border border-border bg-background px-1.5 text-[10px] outline-none"
                                  />
                                  <Button
                                    type="submit"
                                    size="sm"
                                    variant="outline"
                                    disabled={npcBusy || !memoryDraft.trim()}
                                    className="h-6 rounded-none px-1.5 text-[10px]"
                                  >
                                    <PlusIcon className="size-2.5" />
                                  </Button>
                                </form>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </details>
              );
            })();

            const finalesAccordion = progress &&
              unlockedAltEndings.length > 0 && (
                <details className="hud-accordion group rounded-none border border-border bg-card/85">
                  <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground select-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <ChevronRightIcon
                        className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                        aria-hidden="true"
                      />
                      <span className="truncate font-serif text-sm font-semibold">
                        Finales alternativos
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                      {progress.discoveredCount}/{progress.totalClues} pistas
                    </span>
                  </summary>
                  <div className="flex flex-col gap-1.5 border-t border-border p-3">
                    {unlockedAltEndings.map((ending) => (
                      <div
                        key={ending.id}
                        className="rounded-none border border-l-2 border-success/35 border-l-success bg-success/10 px-2.5 py-1.5 text-[11px] text-foreground"
                      >
                        <div className="flex items-center justify-between gap-2 font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            <CheckCircle2Icon className="size-3 text-success" />
                            {ending.titleEs}
                          </span>
                          <span className="font-mono text-[10px] text-success">
                            DESBLOQUEADO
                          </span>
                        </div>
                      </div>
                    ))}
                    {lockedAltEndingsCount > 0 && (
                      <p className="inline-flex items-center gap-1.5 border border-border bg-background/50 px-2.5 py-1.5 text-[10px] text-muted-foreground">
                        <LockIcon className="size-3 opacity-70" />
                        {lockedAltEndingsCount === 1
                          ? "Queda 1 desenlace alternativo sin descubrir."
                          : `Quedan ${lockedAltEndingsCount} desenlaces alternativos sin descubrir.`}
                      </p>
                    )}
                  </div>
                </details>
              );

            return expanded ? (
              <div
                aria-label="Diario de campaña"
                className="grid grid-cols-2 items-start divide-x divide-border"
              >
                <div className="flex flex-col gap-2 py-0.5 pr-3">
                  {misionAccordion}
                  {escenaAccordion}
                  {finalesAccordion}
                </div>
                <div className="flex flex-col gap-2 py-0.5 pl-3">
                  {cronicaAccordion}
                  {npcsAccordion}
                </div>
              </div>
            ) : (
              <div
                aria-label="Diario de campaña"
                className="flex flex-col gap-2"
              >
                {misionAccordion}
                {escenaAccordion}
                {cronicaAccordion}
                {npcsAccordion}
                {finalesAccordion}
              </div>
            );
          })()}

        {effectiveDiarioSubTab === "log" && showDevEventLog && (
          <section className="flex flex-col gap-2 rounded-none border border-border bg-card/85 p-3">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
              <h3 className="text-sm font-semibold">Historial (event_log)</h3>
              {isHost && activeEvents.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 rounded-none text-[11px]"
                  onClick={() => {
                    playSound("navigation.backward");
                    void onRollback(0);
                  }}
                >
                  Reiniciar a seq 0
                </Button>
              )}
            </div>

            {activeEvents.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                Sin eventos registrados.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-border border border-border">
                {activeEvents
                  .slice()
                  .reverse()
                  .slice(0, 14)
                  .map((ev) => (
                    <li
                      key={ev.id}
                      className="flex items-center justify-between gap-2 rounded-none bg-background/60 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-[11px] font-medium tabular-nums">
                          #{ev.seq} {ev.type}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {ev.source === "player-declared" ? "papel" : "motor"}{" "}
                          · {ev.actor}
                        </div>
                      </div>
                      {isHost && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 rounded-none px-2 text-[11px]"
                          onClick={() => {
                            playSound("navigation.backward");
                            void onRollback(ev.seq);
                          }}
                          title={`Volver al estado en secuencia ${ev.seq}`}
                        >
                          Volver
                        </Button>
                      )}
                    </li>
                  ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

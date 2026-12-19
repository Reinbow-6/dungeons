"use client";

import {
  ensureCombatBoard,
  formatGridCoord,
  formatMetersLabelEs,
  getEffectiveAc,
  getEffectiveSpeed,
  measureGridDistance,
  type BoardTileKind,
  type Character,
  type Combatant,
  type CombatState,
  type GridPosition,
} from "@dungeons/rules";
import {
  Maximize2Icon,
  MoreHorizontalIcon,
  MoveIcon,
  PencilIcon,
  RulerIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import * as React from "react";

import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import { canControlActor, type RoomState } from "@/lib/game/permissions";
import { cn } from "@/lib/utils";

const CELL_PX = 52;
const TOKEN_PX = 40;
const TOKEN_OFFSET = (CELL_PX - TOKEN_PX) / 2;
const GRID_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export type BoardClientAction =
  | { action: "move_token"; combatantId: string; to: GridPosition }
  | {
      action: "set_tile";
      x: number;
      y: number;
      kind: BoardTileKind | null;
    }
  | { action: "resize"; cols: number; rows: number }
  | { action: "reset_layout" }
  | { action: "clear_tiles" };

export interface TacticalBoardProps {
  combat: CombatState | null | undefined;
  characters?: Record<string, Character>;
  initialSelectedId?: string | null;
  isHost?: boolean;
  isRemoteRoom?: boolean;
  roomState?: RoomState | null;
  busy?: boolean;
  onBoardAction?: (action: BoardClientAction) => Promise<boolean> | boolean;
  onNextTurn?: () => void;
  advancingTurn?: boolean;
}

type BoardTool = "move" | "measure" | "chalk";
type ChalkSelection = BoardTileKind | "erase";

function computeTokenCodes(
  combatants: readonly Combatant[],
): Map<string, string> {
  const groups = new Map<string, Combatant[]>();
  const rawBase = new Map<string, string>();

  for (const c of combatants) {
    const words = c.name.trim().split(/\s+/).filter(Boolean);
    const first = (words[0]?.[0] ?? "?").toLocaleUpperCase("es");
    const second =
      words.length > 1 ? (words[1]?.[0] ?? "").toLocaleUpperCase("es") : "";
    const base = c.kind === "enemy" && second ? `${first}${second}` : first;
    rawBase.set(c.id, base);
    const list = groups.get(base) ?? [];
    list.push(c);
    groups.set(base, list);
  }

  const codes = new Map<string, string>();
  for (const [base, list] of groups.entries()) {
    if (list.length === 1) {
      codes.set(list[0]!.id, base);
    } else {
      const prefix = base[0] ?? "?";
      list.forEach((c, idx) => {
        codes.set(c.id, `${prefix}${idx + 1}`);
      });
    }
  }
  return codes;
}

function getHpTierClass(c: Combatant): string {
  if (c.kind === "enemy" || c.hp.current <= 0) return "bg-destructive";
  const ratio = c.hp.max > 0 ? c.hp.current / c.hp.max : 0;
  if (ratio > 0.5) return "bg-success";
  if (ratio > 0.25) return "bg-primary";
  return "bg-destructive";
}

function bandLabelEs(band: "same" | "melee" | "near" | "far"): string {
  switch (band) {
    case "same":
      return "misma casilla";
    case "melee":
      return "cuerpo a cuerpo";
    case "near":
      return "corto";
    case "far":
      return "largo";
  }
}

export function TacticalBoard({
  combat,
  characters,
  initialSelectedId = null,
  isHost = true,
  isRemoteRoom = false,
  roomState = null,
  busy = false,
  onBoardAction,
  onNextTurn,
  advancingTurn = false,
}: TacticalBoardProps) {
  const { playSound } = useSensoryUI();

  const normalizedCombat = React.useMemo(
    () => (combat && combat.active ? ensureCombatBoard(combat) : null),
    [combat],
  );

  const [tool, setTool] = React.useState<BoardTool>("move");
  const [chalkKind, setChalkKind] = React.useState<ChalkSelection>("obstacle");
  const [zoom, setZoom] = React.useState(0.95);
  const [pan, setPan] = React.useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [selectedId, setSelectedId] = React.useState<string | null>(
    initialSelectedId,
  );
  const [showFallen, setShowFallen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [notice, setNotice] = React.useState<{
    text: string;
    tone: "warn" | "err";
  } | null>(null);
  const [measureState, setMeasureState] = React.useState<{
    from: GridPosition;
    to: GridPosition;
    active: boolean;
  } | null>(null);
  const [dragState, setDragState] = React.useState<{
    id: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    moved: boolean;
    origin: GridPosition;
    hover: GridPosition | null;
    px: number;
    py: number;
  } | null>(null);
  const [panDragState, setPanDragState] = React.useState<{
    mode: "pan" | "chalk";
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
    clickedCell: GridPosition | null;
  } | null>(null);

  const canvasRef = React.useRef<HTMLDivElement | null>(null);
  const gridBoxRef = React.useRef<HTMLDivElement | null>(null);
  const noticeTimerRef = React.useRef<number | null>(null);

  const showNotice = React.useCallback(
    (text: string, tone: "warn" | "err" = "warn") => {
      setNotice({ text, tone });
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }
      noticeTimerRef.current = window.setTimeout(() => {
        setNotice(null);
      }, 2600);
    },
    [],
  );

  React.useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const canControlCombatant = React.useCallback(
    (c: Combatant | undefined): boolean => {
      if (!c || c.defeated) return false;
      if (!isRemoteRoom) return true;
      if (isHost) return true;
      if (c.kind !== "pc") return false;
      return canControlActor(roomState, c.actorId ?? c.id);
    },
    [isHost, isRemoteRoom, roomState],
  );

  const boardCols = normalizedCombat?.board?.cols ?? 0;
  const boardRows = normalizedCombat?.board?.rows ?? 0;

  const fitToCanvas = React.useCallback(() => {
    if (boardCols <= 0 || boardRows <= 0 || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const availW = Math.max(200, rect.width - 40);
    const availH = Math.max(200, rect.height - 96);
    const boardW = boardCols * CELL_PX + 24;
    const boardH = boardRows * CELL_PX + 24;
    const raw = Math.min(availW / boardW, availH / boardH, 1.15);
    const clamped = Math.max(0.55, Math.min(1.4, Math.round(raw * 20) / 20));
    setZoom(clamped);
    setPan({ x: 0, y: 0 });
  }, [boardCols, boardRows]);

  React.useEffect(() => {
    fitToCanvas();
  }, [fitToCanvas]);

  const clientToCell = React.useCallback(
    (clientX: number, clientY: number): GridPosition | null => {
      if (!gridBoxRef.current || !normalizedCombat?.board) return null;
      const rect = gridBoxRef.current.getBoundingClientRect();
      const relX = (clientX - rect.left) / zoom;
      const relY = (clientY - rect.top) / zoom;
      const x = Math.floor(relX / CELL_PX);
      const y = Math.floor(relY / CELL_PX);
      if (
        x < 0 ||
        y < 0 ||
        x >= normalizedCombat.board.cols ||
        y >= normalizedCombat.board.rows
      ) {
        return null;
      }
      return { x, y };
    },
    [normalizedCombat, zoom],
  );

  const getLiveAt = React.useCallback(
    (x: number, y: number, excludeId?: string): Combatant | undefined => {
      return normalizedCombat?.combatants.find(
        (c) =>
          !c.defeated &&
          c.id !== excludeId &&
          c.position?.x === x &&
          c.position?.y === y,
      );
    },
    [normalizedCombat],
  );

  const attemptMove = React.useCallback(
    async (combatantId: string, to: GridPosition) => {
      if (!normalizedCombat?.board || !onBoardAction) return;
      const c = normalizedCombat.combatants.find((item) => item.id === combatantId);
      if (!c) return;
      if (!canControlCombatant(c)) {
        showNotice("En sala remota solo podés mover tu propio personaje.", "err");
        return;
      }
      if (
        to.x < 0 ||
        to.y < 0 ||
        to.x >= normalizedCombat.board.cols ||
        to.y >= normalizedCombat.board.rows
      ) {
        return;
      }
      if (c.position?.x === to.x && c.position?.y === to.y) return;

      const blocker = getLiveAt(to.x, to.y, c.id);
      if (blocker) {
        playSound("notification.warning");
        showNotice(
          `Casilla ${formatGridCoord(to)} ocupada por ${blocker.name}.`,
          "err",
        );
        return;
      }

      const destTile = normalizedCombat.board.tiles?.[`${to.x},${to.y}`];
      if (destTile === "obstacle") {
        playSound("notification.warning");
        showNotice(
          `Casilla ${formatGridCoord(to)} bloqueada por un obstáculo.`,
          "err",
        );
        return;
      }

      const from = c.position ?? { x: 0, y: 0 };
      const dist = measureGridDistance(from, to);
      const maxFeet = c.movementRemaining ?? c.speed ?? 30;
      if (dist.feet > maxFeet) {
        showNotice(
          `${c.name} → ${formatGridCoord(to)} (${dist.metersLabelEs}) supera ${formatMetersLabelEs(Math.round(maxFeet / 5))} disponibles.`,
          "warn",
        );
      }
      playSound("interaction.tap");
      await onBoardAction({ action: "move_token", combatantId: c.id, to });
    },
    [
      canControlCombatant,
      getLiveAt,
      normalizedCombat,
      onBoardAction,
      playSound,
      showNotice,
    ],
  );

  // Keyboard navigation when board has active focus / selection
  React.useEffect(() => {
    if (!normalizedCombat) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "escape") {
        if (dragState) {
          e.preventDefault();
          e.stopPropagation();
          setDragState(null);
          return;
        }
        if (menuOpen) {
          e.preventDefault();
          e.stopPropagation();
          setMenuOpen(false);
          return;
        }
        if (measureState) {
          e.preventDefault();
          e.stopPropagation();
          setMeasureState(null);
          return;
        }
        if (selectedId) {
          e.preventDefault();
          e.stopPropagation();
          setSelectedId(null);
        }
        return;
      }

      if (
        selectedId &&
        ["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)
      ) {
        const c = normalizedCombat?.combatants.find(
          (item) => item.id === selectedId,
        );
        if (!c?.position) return;
        e.preventDefault();
        const dx = key === "arrowright" ? 1 : key === "arrowleft" ? -1 : 0;
        const dy = key === "arrowdown" ? 1 : key === "arrowup" ? -1 : 0;
        void attemptMove(c.id, {
          x: c.position.x + dx,
          y: c.position.y + dy,
        });
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    attemptMove,
    dragState,
    measureState,
    menuOpen,
    normalizedCombat,
    selectedId,
  ]);

  if (!normalizedCombat || !normalizedCombat.board) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="font-serif text-base font-semibold text-foreground">
          Tablero en espera
        </p>
        <p className="max-w-xs text-xs text-muted-foreground">
          El tablero por coordenadas se activa automáticamente cuando comienza un
          combate.
        </p>
      </div>
    );
  }

  const board = normalizedCombat.board;
  const cols = board.cols;
  const rows = board.rows;
  const tokensCodes = computeTokenCodes(normalizedCombat.combatants);
  const activeCombatant =
    normalizedCombat.combatants[normalizedCombat.turnIndex] ??
    normalizedCombat.combatants[0];
  const fallenCount = normalizedCombat.combatants.filter(
    (c) => c.defeated,
  ).length;
  const selectedCombatant = selectedId
    ? normalizedCombat.combatants.find((c) => c.id === selectedId)
    : undefined;
  const maxMoveSquares =
    selectedCombatant && canControlCombatant(selectedCombatant)
      ? Math.floor(
          (selectedCombatant.movementRemaining ??
            selectedCombatant.speed ??
            30) / 5,
        )
      : 0;
  const effectiveCanEditBoard = !isRemoteRoom || isHost;

  function applyChalkAt(cell: GridPosition) {
    if (!effectiveCanEditBoard || !onBoardAction) return;
    const key = `${cell.x},${cell.y}`;
    const existing = board.tiles?.[key];
    const nextKind: BoardTileKind | null =
      chalkKind === "erase" ? null : chalkKind;
    if ((existing ?? null) === nextKind) return;
    void onBoardAction({
      action: "set_tile",
      x: cell.x,
      y: cell.y,
      kind: nextKind,
    });
  }

  function handleCanvasPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        "[data-board-ui='true']",
      )
    ) {
      return;
    }
    setMenuOpen(false);

    const effectiveTool: BoardTool = e.shiftKey ? "measure" : tool;

    if (effectiveTool === "chalk") {
      if (!effectiveCanEditBoard) {
        showNotice("Solo el anfitrión puede pintar tiza visual.", "err");
        return;
      }
      const cell = clientToCell(e.clientX, e.clientY);
      if (cell) {
        applyChalkAt(cell);
        e.currentTarget.setPointerCapture(e.pointerId);
        setPanDragState({
          mode: "chalk",
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: pan.x,
          startPanY: pan.y,
          moved: false,
          clickedCell: cell,
        });
      }
      return;
    }

    if (effectiveTool === "measure") {
      const cell = clientToCell(e.clientX, e.clientY);
      if (!cell) return;
      if (
        measureState &&
        !measureState.active &&
        measureState.from.x === measureState.to.x &&
        measureState.from.y === measureState.to.y
      ) {
        setMeasureState({
          from: measureState.from,
          to: cell,
          active: false,
        });
        return;
      }
      setMeasureState({ from: cell, to: cell, active: true });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Move mode: token or cell/pan
    const tokBtn = target?.closest<HTMLElement>("[data-token-id]");
    if (tokBtn) {
      if (dragState) return;
      const id = tokBtn.dataset.tokenId;
      const c = normalizedCombat?.combatants.find((item) => item.id === id);
      if (!c || !c.position) return;
      if (!canControlCombatant(c)) {
        setSelectedId(c.id);
        showNotice("Solo lectura: en sala remota movés tu propio PJ.", "warn");
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragState({
        id: c.id,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        moved: false,
        origin: { ...c.position },
        hover: { ...c.position },
        px: c.position.x * CELL_PX + TOKEN_OFFSET,
        py: c.position.y * CELL_PX + TOKEN_OFFSET,
      });
      return;
    }

    const cell = clientToCell(e.clientX, e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
    setPanDragState({
      mode: "pan",
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
      clickedCell: cell,
    });
  }

  function handleCanvasPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (dragState && dragState.pointerId === e.pointerId) {
      const dx = e.clientX - dragState.startClientX;
      const dy = e.clientY - dragState.startClientY;
      if (!dragState.moved && Math.hypot(dx, dy) < 6) return;
      const rect = gridBoxRef.current?.getBoundingClientRect();
      const px = rect
        ? (e.clientX - rect.left) / zoom - TOKEN_PX / 2
        : dragState.px;
      const py = rect
        ? (e.clientY - rect.top) / zoom - TOKEN_PX / 2
        : dragState.py;
      setSelectedId(dragState.id);
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              moved: true,
              px,
              py,
              hover: clientToCell(e.clientX, e.clientY),
            }
          : null,
      );
      return;
    }

    if (measureState && measureState.active) {
      const cell = clientToCell(e.clientX, e.clientY);
      if (
        cell &&
        (cell.x !== measureState.to.x || cell.y !== measureState.to.y)
      ) {
        setMeasureState((prev) => (prev ? { ...prev, to: cell } : null));
      }
      return;
    }

    if (
      panDragState &&
      panDragState.mode === "chalk" &&
      panDragState.pointerId === e.pointerId
    ) {
      const cell = clientToCell(e.clientX, e.clientY);
      if (cell) applyChalkAt(cell);
      return;
    }

    if (
      panDragState &&
      panDragState.mode === "pan" &&
      panDragState.pointerId === e.pointerId
    ) {
      const dx = e.clientX - panDragState.startClientX;
      const dy = e.clientY - panDragState.startClientY;
      if (!panDragState.moved && Math.hypot(dx, dy) < 6) return;
      setPanDragState((prev) => (prev ? { ...prev, moved: true } : null));
      setPan({
        x: panDragState.startPanX + dx,
        y: panDragState.startPanY + dy,
      });
    }
  }

  function handleCanvasPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (dragState && dragState.pointerId === e.pointerId) {
      const finished = dragState;
      setDragState(null);
      if (!finished.moved) {
        setSelectedId((prev) => (prev === finished.id ? null : finished.id));
      } else if (finished.hover) {
        void attemptMove(finished.id, finished.hover);
      }
      return;
    }

    if (measureState && measureState.active) {
      setMeasureState((prev) => (prev ? { ...prev, active: false } : null));
      return;
    }

    if (panDragState && panDragState.pointerId === e.pointerId) {
      const finished = panDragState;
      setPanDragState(null);
      if (finished.mode === "pan" && !finished.moved) {
        if (finished.clickedCell && selectedId) {
          void attemptMove(selectedId, finished.clickedCell);
        } else {
          setSelectedId(null);
        }
      }
    }
  }

  const visibleCombatants = normalizedCombat.combatants.filter(
    (c) => !c.defeated || showFallen,
  );

  // SVG path coords
  let svgFrom: GridPosition | null = null;
  let svgTo: GridPosition | null = null;
  let svgTone: "primary" | "destructive" | "dice" = "primary";
  if (dragState?.moved && dragState.hover) {
    svgFrom = dragState.origin;
    svgTo = dragState.hover;
    svgTone = getLiveAt(dragState.hover.x, dragState.hover.y, dragState.id)
      ? "destructive"
      : "primary";
  } else if (measureState) {
    svgFrom = measureState.from;
    svgTo = measureState.to;
    svgTone = "dice";
  }

  return (
    <div
      data-board-tool={tool}
      className="flex min-h-0 flex-1 flex-col bg-background text-xs"
    >
      {/* Toolbar superior */}
      <div
        data-board-ui="true"
        className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-border bg-card px-2.5 py-2"
      >
        <div
          role="toolbar"
          aria-label="Herramientas del tablero"
          className="inline-flex rounded-none border border-border bg-background"
        >
          <button
            type="button"
            aria-pressed={tool === "move"}
            onClick={() => {
              playSound("interaction.tap");
              setTool("move");
              setMeasureState(null);
            }}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors",
              tool === "move"
                ? "border-b-2 border-primary bg-primary/[0.06] text-foreground dark:bg-primary/[0.14]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <MoveIcon className="size-3.5" />
            <span>Mover</span>
          </button>
          <button
            type="button"
            aria-pressed={tool === "measure"}
            onClick={() => {
              playSound("interaction.tap");
              setTool("measure");
              setSelectedId(null);
            }}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 border-l border-border/70 px-2.5 text-xs font-medium transition-colors",
              tool === "measure"
                ? "border-b-2 border-primary bg-primary/[0.06] text-foreground dark:bg-primary/[0.14]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <RulerIcon className="size-3.5" />
            <span>Medir</span>
          </button>
          <button
            type="button"
            disabled={!effectiveCanEditBoard}
            aria-pressed={tool === "chalk"}
            onClick={() => {
              if (!effectiveCanEditBoard) return;
              playSound("interaction.tap");
              setTool("chalk");
              setSelectedId(null);
              setMeasureState(null);
            }}
            title={
              effectiveCanEditBoard
                ? "Tiza visual de escena (sin reglas)"
                : "Solo anfitrión"
            }
            className={cn(
              "inline-flex h-8 items-center gap-1.5 border-l border-border/70 px-2.5 text-xs font-medium transition-colors disabled:opacity-40",
              tool === "chalk"
                ? "border-b-2 border-primary bg-primary/[0.06] text-foreground dark:bg-primary/[0.14]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <PencilIcon className="size-3.5" />
            <span>Tiza</span>
          </button>
        </div>

        <div className="relative flex items-center gap-1">
          <div className="inline-flex rounded-none border border-border bg-background">
            <button
              type="button"
              aria-label="Alejar"
              onClick={() =>
                setZoom((z) => Math.max(0.55, Math.round((z - 0.15) * 20) / 20))
              }
              className="inline-flex size-8 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ZoomOutIcon className="size-3.5" />
            </button>
            <span className="inline-flex h-8 min-w-11 items-center justify-center border-x border-border/70 px-1.5 font-mono text-[11px] text-muted-foreground tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Acercar"
              onClick={() =>
                setZoom((z) => Math.min(1.6, Math.round((z + 0.15) * 20) / 20))
              }
              className="inline-flex size-8 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ZoomInIcon className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={fitToCanvas}
              title="Ajustar al lienzo"
              className="inline-flex h-8 items-center gap-1 border-l border-border/70 px-2 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Maximize2Icon className="size-3" />
              <span className="hidden sm:inline">Ajustar</span>
            </button>
          </div>

          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Opciones de grilla"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex size-8 items-center justify-center rounded-none border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <MoreHorizontalIcon className="size-4" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute top-full right-0 z-30 mt-1 flex w-52 flex-col gap-2 rounded-none border border-border bg-popover p-2 shadow-lg"
            >
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Tamaño de grilla
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { cols: 8, rows: 6 },
                      { cols: 10, rows: 8 },
                      { cols: 12, rows: 8 },
                    ] as const
                  ).map((sz) => {
                    const active = cols === sz.cols && rows === sz.rows;
                    return (
                      <button
                        key={`${sz.cols}x${sz.rows}`}
                        type="button"
                        disabled={!effectiveCanEditBoard || busy}
                        onClick={() => {
                          setMenuOpen(false);
                          void onBoardAction?.({
                            action: "resize",
                            cols: sz.cols,
                            rows: sz.rows,
                          });
                        }}
                        className={cn(
                          "h-7 rounded-none border font-mono text-[11px] disabled:opacity-40",
                          active
                            ? "border-primary/50 bg-primary/10 text-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {sz.cols}×{sz.rows}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowFallen((prev) => !prev);
                  setMenuOpen(false);
                }}
                className="flex h-7 items-center justify-between rounded-none px-2 text-left text-xs hover:bg-muted"
              >
                <span>Mostrar caídos</span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {showFallen ? "SÍ" : "NO"}
                </span>
              </button>

              {effectiveCanEditBoard && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setMenuOpen(false);
                      void onBoardAction?.({ action: "reset_layout" });
                    }}
                    className="flex h-7 items-center justify-between rounded-none px-2 text-left text-xs hover:bg-muted disabled:opacity-40"
                  >
                    <span>Reordenar fichas</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      ↺
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setMenuOpen(false);
                      void onBoardAction?.({ action: "clear_tiles" });
                    }}
                    className="flex h-7 items-center justify-between rounded-none px-2 text-left text-xs hover:bg-muted disabled:opacity-40"
                  >
                    <span>Limpiar tiza visual</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      ✕
                    </span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Sub-barra de Tiza cuando está activa */}
      {tool === "chalk" && effectiveCanEditBoard && (
        <div
          data-board-ui="true"
          className="flex shrink-0 items-center gap-1 border-b border-border bg-muted/40 px-2.5 py-1.5"
        >
          {(
            [
              { id: "obstacle" as const, label: "Obstáculo" },
              { id: "water" as const, label: "Agua" },
              { id: "difficult" as const, label: "Terreno" },
              { id: "erase" as const, label: "Borrar" },
            ] as const
          ).map((ch) => (
            <button
              key={ch.id}
              type="button"
              aria-pressed={chalkKind === ch.id}
              onClick={() => setChalkKind(ch.id)}
              className={cn(
                "h-7 rounded-none border px-2 text-[11px] font-medium transition-colors",
                chalkKind === ch.id
                  ? "border-primary/50 bg-primary/10 text-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {ch.label}
            </button>
          ))}
        </div>
      )}

      {/* Lienzo táctico */}
      <div
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        className="relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden bg-muted/40 overscroll-contain select-none"
      >
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "pointer-events-none absolute top-3 left-1/2 z-20 max-w-[90%] -translate-x-1/2 truncate rounded-none border border-l-2 bg-popover px-3 py-1.5 text-xs shadow-md",
              notice.tone === "err"
                ? "border-destructive/40 border-l-destructive text-destructive"
                : "border-primary/40 border-l-primary text-foreground",
            )}
          >
            {notice.text}
          </div>
        )}

        {/* Escenario con zoom & pan */}
        <div
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: "center center",
          }}
          className="p-3 will-change-transform"
        >
          <div
            className="grid items-center"
            style={{
              gridTemplateColumns: "18px auto",
              gridTemplateRows: "16px auto",
            }}
          >
            {/* Eje columnas */}
            <div
              aria-hidden="true"
              className="col-start-2 row-start-1 grid text-center font-mono text-[10px] text-muted-foreground"
              style={{
                gridTemplateColumns: `repeat(${cols}, ${CELL_PX}px)`,
              }}
            >
              {Array.from({ length: cols }, (_, x) => (
                <span key={x}>{GRID_LETTERS[x]}</span>
              ))}
            </div>

            {/* Eje filas */}
            <div
              aria-hidden="true"
              className="col-start-1 row-start-2 grid items-center justify-items-center font-mono text-[10px] text-muted-foreground"
              style={{
                gridTemplateRows: `repeat(${rows}, ${CELL_PX}px)`,
              }}
            >
              {Array.from({ length: rows }, (_, y) => (
                <span key={y}>{y + 1}</span>
              ))}
            </div>

            {/* Grilla + SVG + Fichas */}
            <div
              ref={gridBoxRef}
              className="relative col-start-2 row-start-2 border border-border bg-card"
            >
              <div
                role="grid"
                aria-label="Grilla táctica por coordenadas"
                className="grid"
                style={{
                  gridTemplateColumns: `repeat(${cols}, ${CELL_PX}px)`,
                  gridTemplateRows: `repeat(${rows}, ${CELL_PX}px)`,
                }}
              >
                {(() => {
                  const aoeCellSet = new Set(
                    (board.lastAoeOverlay?.cells ?? []).map(
                      (c) => `${c.x},${c.y}`,
                    ),
                  );
                  return Array.from({ length: cols * rows }, (_, idx) => {
                  const x = idx % cols;
                  const y = Math.floor(idx / cols);
                  const tile = board.tiles?.[`${x},${y}`];
                  const isAoeCell = aoeCellSet.has(`${x},${y}`);
                  const isInRange = Boolean(
                    selectedCombatant?.position &&
                      !dragState &&
                      tool === "move" &&
                      canControlCombatant(selectedCombatant) &&
                      !getLiveAt(x, y, selectedCombatant.id) &&
                      (() => {
                        const d = measureGridDistance(
                          selectedCombatant.position!,
                          { x, y },
                        );
                        return d.squares > 0 && d.squares <= maxMoveSquares;
                      })(),
                  );
                  const isOrigin =
                    dragState?.moved &&
                    dragState.origin.x === x &&
                    dragState.origin.y === y;
                  const isHover =
                    dragState?.moved &&
                    dragState.hover?.x === x &&
                    dragState.hover?.y === y;
                  const hoverBlocked =
                    isHover && Boolean(getLiveAt(x, y, dragState!.id));

                  const tileStyle: React.CSSProperties | undefined =
                    tile === "obstacle"
                      ? {
                          backgroundImage:
                            "repeating-linear-gradient(-45deg, color-mix(in oklab, var(--foreground) 12%, var(--muted)), color-mix(in oklab, var(--foreground) 12%, var(--muted)) 3px, var(--muted) 3px, var(--muted) 7px)",
                        }
                      : tile === "water"
                        ? {
                            backgroundColor:
                              "color-mix(in oklab, var(--avatar-3) 14%, var(--card))",
                          }
                        : tile === "difficult"
                          ? {
                              backgroundColor:
                                "color-mix(in oklab, var(--primary) 8%, var(--card))",
                            }
                          : undefined;

                  return (
                    <div
                      key={`${x}-${y}`}
                      role="gridcell"
                      data-cell-x={x}
                      data-cell-y={y}
                      data-aoe={isAoeCell ? "true" : undefined}
                      aria-label={`Casilla ${GRID_LETTERS[x]}${y + 1}`}
                      style={tileStyle}
                      className={cn(
                        "relative flex items-center justify-center border-r border-b border-border/50",
                        x === cols - 1 && "border-r-0",
                        y === rows - 1 && "border-b-0",
                        isInRange && "bg-primary/[0.06] dark:bg-primary/[0.14]",
                        isAoeCell &&
                          "bg-amber-500/20 ring-1 ring-inset ring-amber-500/50",
                        isHover &&
                          (hoverBlocked
                            ? "bg-destructive/15 outline-1 outline-destructive -outline-offset-1"
                            : "bg-primary/15 outline-1 outline-primary -outline-offset-1"),
                      )}
                    >
                      {zoom >= 0.8 && (
                        <span className="pointer-events-none absolute top-0.5 left-1 font-mono text-[10px] leading-none text-muted-foreground/30">
                          {GRID_LETTERS[x]}
                          {y + 1}
                        </span>
                      )}
                      {isOrigin && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-1 border border-dashed border-primary/60"
                        />
                      )}
                    </div>
                  );
                });
                })()}
              </div>

              {/* SVG de medición / arrastre */}
              <svg
                aria-hidden="true"
                viewBox={`0 0 ${cols * CELL_PX} ${rows * CELL_PX}`}
                className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible"
              >
                {svgFrom && svgTo && (
                  <>
                    <line
                      x1={svgFrom.x * CELL_PX + CELL_PX / 2}
                      y1={svgFrom.y * CELL_PX + CELL_PX / 2}
                      x2={svgTo.x * CELL_PX + CELL_PX / 2}
                      y2={svgTo.y * CELL_PX + CELL_PX / 2}
                      stroke={`var(--${svgTone})`}
                      strokeWidth={2}
                      strokeDasharray="5 4"
                    />
                    <rect
                      x={svgFrom.x * CELL_PX + CELL_PX / 2 - 4}
                      y={svgFrom.y * CELL_PX + CELL_PX / 2 - 4}
                      width={8}
                      height={8}
                      fill="var(--card)"
                      stroke={`var(--${svgTone})`}
                      strokeWidth={2}
                    />
                    <rect
                      x={svgTo.x * CELL_PX + CELL_PX / 2 - 4}
                      y={svgTo.y * CELL_PX + CELL_PX / 2 - 4}
                      width={8}
                      height={8}
                      fill={`var(--${svgTone})`}
                    />
                  </>
                )}
              </svg>

              {/* Capa de fichas */}
              <div className="pointer-events-none absolute inset-0 z-20">
                {visibleCombatants.map((c) => {
                  const pos = c.position ?? { x: 0, y: 0 };
                  const isActive =
                    activeCombatant?.id === c.id && !c.defeated;
                  const isSelected = selectedId === c.id;
                  const isDragging =
                    dragState?.id === c.id && dragState.moved;
                  const isEnemy = c.kind === "enemy";
                  const hpPct =
                    c.hp.max > 0
                      ? Math.max(
                          0,
                          Math.min(
                            100,
                            Math.round((c.hp.current / c.hp.max) * 100),
                          ),
                        )
                      : 0;
                  const tx = isDragging
                    ? dragState!.px
                    : pos.x * CELL_PX + TOKEN_OFFSET;
                  const ty = isDragging
                    ? dragState!.py
                    : pos.y * CELL_PX + TOKEN_OFFSET;

                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-token-id={c.id}
                      aria-label={`${c.name}, ${isEnemy ? "enemigo" : "aliado"}, casilla ${formatGridCoord(pos)}, ${c.hp.current} de ${c.hp.max} PG`}
                      aria-pressed={isSelected}
                      aria-current={isActive ? "step" : undefined}
                      title={`${c.name} (${formatGridCoord(pos)}) · ${c.hp.current}/${c.hp.max} PG`}
                      style={{
                        width: TOKEN_PX,
                        height: TOKEN_PX,
                        transform: `translate3d(${tx}px, ${ty}px, 0)`,
                      }}
                      className={cn(
                        "absolute top-0 left-0 flex flex-col items-center justify-center rounded-none border bg-card font-mono text-xs font-semibold transition-transform duration-150 ease-out will-change-transform",
                        tool === "move" && !c.defeated
                          ? "pointer-events-auto cursor-grab"
                          : "pointer-events-none",
                        isDragging && "z-30 cursor-grabbing transition-none shadow-lg",
                        isEnemy
                          ? "border-destructive/60 text-destructive"
                          : "border-border text-foreground",
                        isActive &&
                          "bg-primary/[0.08] outline-2 outline-offset-2 outline-primary",
                        isSelected && "border-primary ring-1 ring-primary",
                        c.defeated && "opacity-45",
                      )}
                    >
                      {/* Marcador geométrico de esquina para enemigos (no solo color) */}
                      {isEnemy && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute top-0 right-0 size-0 border-t-[7px] border-l-[7px] border-t-destructive border-l-transparent"
                        />
                      )}
                      {c.conditions && c.conditions.length > 0 && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1 left-1 size-1.5 rounded-full bg-dice"
                        />
                      )}
                      <span>{tokensCodes.get(c.id) ?? "?"}</span>
                      <span
                        aria-hidden="true"
                        className="absolute right-0.5 bottom-0.5 left-0.5 h-1 bg-muted"
                      >
                        <span
                          className={cn("block h-full", getHpTierClass(c))}
                          style={{ width: `${hpPct}%` }}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Barra contextual de estado / medición / inspector + Pasar turno */}
      <div
        data-board-ui="true"
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-3 py-2"
      >
        <div className="min-w-0 flex-1">
          {dragState?.moved && dragState.hover ? (
            (() => {
              const d = measureGridDistance(dragState.origin, dragState.hover);
              const moving = normalizedCombat.combatants.find(
                (c) => c.id === dragState.id,
              );
              const blocker = getLiveAt(
                dragState.hover.x,
                dragState.hover.y,
                dragState.id,
              );
              return (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-foreground">
                    {moving?.name}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {formatGridCoord(dragState.origin)} →{" "}
                    {formatGridCoord(dragState.hover)}
                  </span>
                  <span className="font-mono font-semibold text-primary tabular-nums">
                    {d.squares} cas. ({d.metersLabelEs})
                  </span>
                  {blocker && (
                    <span className="text-destructive">
                      Ocupada por {blocker.name}
                    </span>
                  )}
                </div>
              );
            })()
          ) : measureState ? (
            (() => {
              const d = measureGridDistance(measureState.from, measureState.to);
              return (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-dice">
                    Regla 5e
                  </span>
                  <span className="font-mono font-semibold text-foreground tabular-nums">
                    {formatGridCoord(measureState.from)} →{" "}
                    {formatGridCoord(measureState.to)} · {d.squares} cas. (
                    {d.metersLabelEs} · {bandLabelEs(d.band)})
                  </span>
                  <button
                    type="button"
                    onClick={() => setMeasureState(null)}
                    className="rounded-none border border-border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    Limpiar
                  </button>
                </div>
              );
            })()
          ) : selectedCombatant ? (
            (() => {
              const selectedChar =
                selectedCombatant.kind === "pc"
                  ? characters?.[selectedCombatant.actorId ?? selectedCombatant.id]
                  : undefined;
              const effectiveAc = getEffectiveAc({
                ac: selectedChar?.ac ?? selectedCombatant.ac,
                activeEffects:
                  selectedChar?.activeEffects ?? selectedCombatant.activeEffects,
              }).effectiveAc;
              const effectiveSpeed = getEffectiveSpeed({
                speed: selectedChar?.speed ?? selectedCombatant.speed ?? 30,
                conditions:
                  selectedChar?.conditions ?? selectedCombatant.conditions ?? [],
                exhaustionLevel: selectedChar?.exhaustionLevel,
                activeEffects:
                  selectedChar?.activeEffects ?? selectedCombatant.activeEffects,
                ...(selectedChar
                  ? {
                      equippedArmorId: selectedChar.equippedArmorId,
                      abilities: selectedChar.abilities,
                    }
                  : {}),
              }).effectiveSpeed;

              return (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="truncate font-serif font-semibold text-foreground">
                    {selectedCombatant.name}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {selectedCombatant.position
                      ? formatGridCoord(selectedCombatant.position)
                      : "—"}{" "}
                    · PG {selectedCombatant.hp.current}/{selectedCombatant.hp.max}{" "}
                    · CA {effectiveAc} · Vel{" "}
                    {formatMetersLabelEs(Math.round(effectiveSpeed / 5))}
                  </span>
                  {selectedCombatant.position && (
                    <button
                      type="button"
                      onClick={() => {
                        setTool("measure");
                        setMeasureState({
                          from: { ...selectedCombatant.position! },
                          to: { ...selectedCombatant.position! },
                          active: false,
                        });
                        setSelectedId(null);
                      }}
                      className="rounded-none border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground hover:bg-muted"
                    >
                      Medir desde acá
                    </button>
                  )}
                </div>
              );
            })()
          ) : (
            <span className="text-[11px] text-muted-foreground">
              {activeCombatant
                ? `Turno de ${activeCombatant.name} · Arrastrá o tocá ficha y casilla destino`
                : "Tablero táctico"}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {fallenCount > 0 && (
            <button
              type="button"
              onClick={() => setShowFallen((prev) => !prev)}
              className={cn(
                "h-7 rounded-none border px-2 font-mono text-[11px] transition-colors",
                showFallen
                  ? "border-primary/50 bg-primary/10 text-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              Caídos ({fallenCount})
            </button>
          )}
          {onNextTurn && (
            <button
              type="button"
              disabled={advancingTurn}
              onClick={onNextTurn}
              className="h-7 rounded-none border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50"
            >
              {advancingTurn ? "Pasando…" : "Pasar turno"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

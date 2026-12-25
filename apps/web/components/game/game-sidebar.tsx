"use client"

import {
  buildCustomCharacter,
  getMerchantContext,
  type AdventurePack,
  type Character,
  type Combatant,
  type CustomCharacterInput,
  type GameEvent,
  type GameState,
  type NpcVoiceArchetype,
} from "@dungeons/rules"
import {
  BookOpenIcon,
  Grid3x3Icon,
  ListOrderedIcon,
  Maximize2Icon,
  Minimize2Icon,
  UserIcon,
  XIcon,
} from "lucide-react"
import * as React from "react"

import { CharacterCreatorDialog } from "@/components/game/character-creator-dialog"
import { CharacterSheetDialog } from "@/components/game/character-sheet-dialog"
import { CombatTracker } from "@/components/game/combat-tracker"
import { EventLog } from "@/components/game/event-log"
import { GameSidebarDiario } from "@/components/game/game-sidebar-diario"
import { GameSidebarFicha } from "@/components/game/game-sidebar-ficha"
import { type EconomyActionPayload } from "@/components/game/game-sidebar-spell-tile"
import {
  LevelUpDialog,
  type LevelUpConfirmPayload,
} from "@/components/game/level-up-dialog"
import {
  ShopDialog,
  type ShopTradePayload,
} from "@/components/game/shop-dialog"
import {
  TacticalBoard,
  type BoardClientAction,
} from "@/components/game/tactical-board"
import { Button } from "@/components/ui/button"
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider"
import { readJsonFile } from "@/lib/game/browser-files"
import { parseImportedCharacter } from "@/lib/game/character-exchange"
import {
  clampRightSidebarWidth,
  RIGHT_SIDEBAR_MAX_WIDTH,
  RIGHT_SIDEBAR_MIN_WIDTH,
  type WorkspaceSurface,
} from "@/lib/game/chat-helpers"
import { type RoomState } from "@/lib/game/permissions"
import type { CharacterPresetId, CharacterPresetInfo } from "@/lib/game/presets"
import type {
  SavedCharacterItem,
  SessionSummaryItem,
  StoredMemoryFact,
} from "@/lib/game/store"
import { cn } from "@/lib/utils"

export type { EconomyActionPayload }

export function GameSidebar({
  open,
  onClose,
  campaignId,
  sessionNumber = 1,
  state,
  adventurePack,
  events,
  sessionSummaries = [],
  memoryFacts = [],
  presets,
  activeActorId,
  showDevEventLog = false,
  isHost = true,
  isRemoteRoom = false,
  roomState = null,
  onlineMemberIds,
  typingActorIds,
  onSelectActor,
  onAddPartyMember,
  onAddCustomPartyMember,
  onAddSavedPartyMember,
  onSaveCharacterToLibrary,
  savedCharacters = [],
  onRemovePartyMember,
  onLevelUp,
  onEconomyAction,
  onStartNewSession,
  onToggleMode,
  onRollback,
  onAdvanceCombatTurn,
  advancingCombatTurn = false,
  selectedTargetId = null,
  onSelectCombatTarget,
  onAppendDraft,
  onQuickAction,
  onExportChronicle,
  onCopyChronicle,
  onAddMemoryFact,
  onUpdateMemoryFact,
  onDeleteMemoryFact,
  onUpdateNpc,
  activeSurface = "ficha",
  onSurfaceChange,
  expanded = false,
  onToggleExpanded,
  width = null,
  onWidthChange,
  onBoardAction,
  boardBusy = false,
}: {
  open: boolean
  onClose: () => void
  activeSurface?: WorkspaceSurface
  onSurfaceChange?: (surface: WorkspaceSurface) => void
  expanded?: boolean
  onToggleExpanded?: () => void
  width?: number | null
  onWidthChange?: (nextWidth: number | null) => void
  onBoardAction?: (action: BoardClientAction) => Promise<boolean> | boolean
  boardBusy?: boolean
  campaignId: string | null
  sessionNumber?: number
  state: GameState | null
  adventurePack?: AdventurePack | null
  events: GameEvent[]
  sessionSummaries?: SessionSummaryItem[]
  memoryFacts?: StoredMemoryFact[]
  presets: CharacterPresetInfo[]
  activeActorId?: string | null
  showDevEventLog?: boolean
  isHost?: boolean
  isRemoteRoom?: boolean
  roomState?: RoomState | null
  onlineMemberIds?: ReadonlySet<string>
  typingActorIds?: ReadonlySet<string>
  onSelectActor?: (actorId: string) => void
  onAddPartyMember?: (
    presetId: CharacterPresetId,
    playerName?: string
  ) => Promise<void>
  onAddCustomPartyMember?: (
    custom: CustomCharacterInput,
    playerName?: string
  ) => Promise<void>
  onAddSavedPartyMember?: (
    payload: { savedCharacterId?: string; character?: Character },
    playerName?: string
  ) => Promise<void>
  onSaveCharacterToLibrary?: (character: Character) => Promise<void>
  savedCharacters?: readonly SavedCharacterItem[]
  onRemovePartyMember?: (actorId: string) => Promise<void>
  onLevelUp?: (payload: LevelUpConfirmPayload) => Promise<void>
  onEconomyAction?: (payload: EconomyActionPayload) => Promise<void>
  onStartNewSession: () => Promise<void>
  onToggleMode: (mode: "digital" | "hybrid") => Promise<void>
  onRollback: (targetSeq: number) => Promise<void>
  onAdvanceCombatTurn?: () => Promise<void> | void
  advancingCombatTurn?: boolean
  selectedTargetId?: string | null
  onSelectCombatTarget?: (combatant: Combatant) => void
  onAppendDraft?: (snippet: string) => void
  onQuickAction?: (prompt: string) => void
  onExportChronicle?: () => void
  onCopyChronicle?: () => Promise<boolean> | void
  onAddMemoryFact?: (input: {
    category: "npc" | "promise" | "milestone" | "scene" | "item"
    content: string
  }) => Promise<void>
  onUpdateMemoryFact?: (
    factId: string,
    updates: {
      category?: "npc" | "promise" | "milestone" | "scene" | "item"
      content?: string
    }
  ) => Promise<void>
  onDeleteMemoryFact?: (factId: string) => Promise<void>
  onUpdateNpc?: (input: {
    npcId?: string
    name?: string
    roleEs?: string
    affinity?: number
    affinityDelta?: number
    voiceArchetype?: NpcVoiceArchetype
    voiceId?: string
    addSceneId?: string
    addMemory?: string
    removeMemory?: string
  }) => Promise<void>
  onManualRollResolved?: (nextState: GameState, event: GameEvent) => void
}) {
  const { playSound } = useSensoryUI()
  const [showAddMember, setShowAddMember] = React.useState(false)
  const [addMode, setAddMode] = React.useState<"preset" | "custom" | "library">(
    "preset"
  )
  const [addPresetId, setAddPresetId] =
    React.useState<CharacterPresetId>("pc_brenna")
  const [addSavedId, setAddSavedId] = React.useState("")
  const [addImportedChar, setAddImportedChar] =
    React.useState<Character | null>(null)
  const [addLibError, setAddLibError] = React.useState<string | null>(null)
  const addCharFileRef = React.useRef<HTMLInputElement | null>(null)
  const [addPlayerName, setAddPlayerName] = React.useState("")
  const [partyBusy, setPartyBusy] = React.useState(false)
  const [creatorOpen, setCreatorOpen] = React.useState(false)
  const [sheetModalOpen, setSheetModalOpen] = React.useState(false)
  const [levelUpOpen, setLevelUpOpen] = React.useState(false)
  const [levelUpBusy, setLevelUpBusy] = React.useState(false)
  const [shopOpen, setShopOpen] = React.useState(false)
  const [economyBusy, setEconomyBusy] = React.useState(false)
  const [fichaTab, setFichaTab] = React.useState<
    "combate" | "habilidades" | "magia" | "equipo" | "todo"
  >("combate")

  const merchantContext = React.useMemo(
    () =>
      state
        ? getMerchantContext(state)
        : {
            available: false,
            reasonEs: "No hay ningún mercader presente en esta escena.",
          },
    [state]
  )
  const effectiveSurface: WorkspaceSurface =
    activeSurface === "registro" && !showDevEventLog ? "ficha" : activeSurface

  const partyChars = React.useMemo(
    () => (state ? Object.values(state.characters) : []),
    [state]
  )
  const activeChar =
    (activeActorId && state ? state.characters[activeActorId] : undefined) ??
    partyChars[0]
  const unusedPresets = React.useMemo(() => {
    const taken = new Set(partyChars.map((c) => c.id))
    return presets.filter((p) => !taken.has(p.id))
  }, [partyChars, presets])
  const isGroup = partyChars.length > 1
  const combatActive = Boolean(state?.combat?.active)
  const activeEvents = events.filter(
    (e) => e.revertedByEventId === null && e.type !== "ROLLBACK"
  )

  function handleClose() {
    playSound("overlay.close")
    onClose()
  }

  async function handleAddMember() {
    if (!onAddPartyMember || partyBusy) return
    const targetPreset =
      unusedPresets.find((p) => p.id === addPresetId)?.id ??
      unusedPresets[0]?.id
    if (!targetPreset) return
    setPartyBusy(true)
    try {
      await onAddPartyMember(targetPreset, addPlayerName.trim() || undefined)
      setAddPlayerName("")
      setShowAddMember(false)
    } finally {
      setPartyBusy(false)
    }
  }

  async function handleAddCustomMember(
    customInput: CustomCharacterInput,
    playerName?: string
  ) {
    if (!onAddCustomPartyMember) return
    const takenIds = new Set(partyChars.map((c) => c.id))
    const tableMode =
      activeChar?.rollAuthority === "player-declared" ? "hybrid" : "digital"
    const built = buildCustomCharacter(customInput, tableMode)
    const baseId =
      customInput.id ?? (built.ok ? built.character.id : "pc_custom")
    let uniqueId = baseId
    let suffix = 2
    while (takenIds.has(uniqueId)) {
      uniqueId = `${baseId}_${suffix}`
      suffix += 1
    }
    const cleanPlayer = playerName?.trim().slice(0, 40) || undefined
    const finalCustom: CustomCharacterInput = {
      ...customInput,
      id: uniqueId,
      ...(cleanPlayer ? { playerName: cleanPlayer } : {}),
    }
    if (!cleanPlayer) {
      delete finalCustom.playerName
    }
    await onAddCustomPartyMember(finalCustom, cleanPlayer)
    setShowAddMember(false)
  }

  async function handleImportMemberFile(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    setAddLibError(null)
    const parsedFile = await readJsonFile(file)
    if (!parsedFile.ok) {
      playSound("notification.warning")
      setAddLibError(parsedFile.errorEs)
      return
    }
    const parsedChar = parseImportedCharacter(parsedFile.data)
    if (!parsedChar.ok) {
      playSound("notification.warning")
      setAddLibError(parsedChar.messageEs)
      return
    }
    playSound("notification.success")
    setAddImportedChar(parsedChar.character)
    setAddSavedId("")
  }

  async function handleAddLibraryMember() {
    if (!onAddSavedPartyMember || partyBusy) return
    const payload = addSavedId
      ? { savedCharacterId: addSavedId }
      : addImportedChar
        ? { character: addImportedChar }
        : null
    if (!payload) return
    setPartyBusy(true)
    try {
      await onAddSavedPartyMember(payload, addPlayerName.trim() || undefined)
      setAddPlayerName("")
      setAddSavedId("")
      setAddImportedChar(null)
      setAddLibError(null)
      setShowAddMember(false)
    } finally {
      setPartyBusy(false)
    }
  }

  async function handleQuickEquipToggle(itemId: string, equipped: boolean) {
    if (!onEconomyAction || !activeChar || economyBusy) return
    setEconomyBusy(true)
    try {
      await onEconomyAction({
        action: equipped ? "unequip" : "equip",
        actorId: activeChar.id,
        itemId,
      })
      playSound("interaction.toggle")
    } catch {
      // Error toast already shown by caller
    } finally {
      setEconomyBusy(false)
    }
  }

  async function handleRemoveMember(actorId: string) {
    if (!onRemovePartyMember || partyBusy) return
    setPartyBusy(true)
    try {
      await onRemovePartyMember(actorId)
    } finally {
      setPartyBusy(false)
    }
  }

  const asideRef = React.useRef<HTMLElement | null>(null)
  const [dragWidth, setDragWidth] = React.useState<number | null>(null)
  const dragCleanupRef = React.useRef<(() => void) | null>(null)
  const isDragging = dragWidth !== null
  const activeWidth = dragWidth ?? width ?? null

  React.useEffect(() => {
    return () => {
      dragCleanupRef.current?.()
    }
  }, [])

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !onWidthChange || expanded || !open) return
    e.preventDefault()
    dragCleanupRef.current?.()

    const viewportWidth =
      typeof window !== "undefined" ? window.innerWidth : undefined
    const initialMeasured = Math.round(
      asideRef.current?.getBoundingClientRect().width ?? activeWidth ?? 460
    )
    let latestWidth = clampRightSidebarWidth(initialMeasured, viewportWidth)
    setDragWidth(latestWidth)

    const prevCursor = document.body.style.cursor
    const prevUserSelect = document.body.style.userSelect
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"

    const cleanup = () => {
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerFinish)
      window.removeEventListener("pointercancel", onPointerFinish)
      document.body.style.cursor = prevCursor
      document.body.style.userSelect = prevUserSelect
      dragCleanupRef.current = null
    }

    const onPointerMove = (moveEvent: PointerEvent) => {
      const vw = window.innerWidth
      latestWidth = clampRightSidebarWidth(vw - moveEvent.clientX, vw)
      setDragWidth(latestWidth)
    }

    const onPointerFinish = () => {
      cleanup()
      setDragWidth(null)
      onWidthChange(latestWidth)
    }

    dragCleanupRef.current = cleanup
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerFinish)
    window.addEventListener("pointercancel", onPointerFinish)
  }

  const handleResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!onWidthChange || expanded || !open) return
    const viewportWidth =
      typeof window !== "undefined" ? window.innerWidth : undefined
    const currentWidth = Math.round(
      asideRef.current?.getBoundingClientRect().width ?? activeWidth ?? 460
    )
    const step = e.shiftKey ? 64 : 24
    if (e.key === "ArrowLeft") {
      e.preventDefault()
      onWidthChange(clampRightSidebarWidth(currentWidth + step, viewportWidth))
    } else if (e.key === "ArrowRight") {
      e.preventDefault()
      onWidthChange(clampRightSidebarWidth(currentWidth - step, viewportWidth))
    } else if (e.key === "Home") {
      e.preventDefault()
      onWidthChange(null)
    }
  }

  const asideStyle =
    open && !expanded && activeWidth !== null
      ? ({ "--right-sidebar-w": `${activeWidth}px` } as React.CSSProperties)
      : undefined

  return (
    <>
      {open && (
        <div
          aria-hidden
          onClick={handleClose}
          className="fixed inset-x-0 top-0 bottom-[calc(2.75rem+1px+env(safe-area-inset-bottom))] z-30 bg-black/45 backdrop-blur-[2px] transition-opacity lg:hidden"
        />
      )}

      <aside
        ref={asideRef}
        id="campaign-hud-panel"
        aria-label="Panel lateral de mesa"
        aria-hidden={!open}
        inert={!open || undefined}
        style={asideStyle}
        className={cn(
          "fixed top-0 right-0 z-40 flex flex-col rounded-none bg-card text-xs text-card-foreground shadow-2xl",
          isDragging
            ? "transition-none"
            : "transition-[transform,width] duration-200 ease-out",
          expanded && open
            ? "inset-0 w-full max-w-none border-l-0"
            : "bottom-[calc(2.75rem+1px+env(safe-area-inset-bottom))] w-full max-w-full lg:relative lg:inset-auto lg:bottom-0 lg:z-auto lg:h-full lg:max-w-none lg:shrink-0 lg:translate-x-0 lg:shadow-none",
          open
            ? expanded
              ? "translate-x-0"
              : activeWidth !== null
                ? "translate-x-0 border-l border-border lg:w-[var(--right-sidebar-w)]"
                : "translate-x-0 border-l border-border lg:w-[clamp(420px,44vw,600px)]"
            : "pointer-events-none translate-x-full border-l-0 lg:w-0 lg:overflow-hidden lg:border-l-0"
        )}
      >
        {open && !expanded && onWidthChange && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Redimensionar panel lateral"
            aria-valuemin={RIGHT_SIDEBAR_MIN_WIDTH}
            aria-valuemax={RIGHT_SIDEBAR_MAX_WIDTH}
            aria-valuenow={activeWidth ?? undefined}
            tabIndex={0}
            title="Arrastrá para redimensionar · Doble clic para restablecer"
            onPointerDown={handleResizePointerDown}
            onDoubleClick={() => onWidthChange(null)}
            onKeyDown={handleResizeKeyDown}
            className="group absolute inset-y-0 -left-1 z-20 hidden w-2 cursor-col-resize select-none items-center justify-center rounded-none focus-visible:outline-none lg:flex"
          >
            <span
              aria-hidden="true"
              className={cn(
                "h-full w-px transition-colors",
                isDragging
                  ? "bg-primary"
                  : "bg-transparent group-hover:bg-primary/60 group-focus-visible:bg-primary"
              )}
            />
          </div>
        )}
        <div
          className={cn(
            "flex h-full min-h-0 w-full flex-col",
            !expanded && "lg:w-full lg:shrink-0"
          )}
        >
          {/* Cabecera única 44px: Ficha | Diario | Tablero + Expandir + Cerrar */}
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-2.5">
            <div
              role="tablist"
              aria-label="Superficies del panel derecho"
              className="flex h-full items-center gap-0.5"
            >
              {(
                [
                  { id: "ficha" as const, label: "Ficha", icon: UserIcon },
                  { id: "diario" as const, label: "Diario", icon: BookOpenIcon },
                  { id: "tablero" as const, label: "Tablero", icon: Grid3x3Icon },
                  ...(showDevEventLog
                    ? [
                        {
                          id: "registro" as const,
                          label: "Registro",
                          icon: ListOrderedIcon,
                        },
                      ]
                    : []),
                ] as const
              ).map((surf) => {
                const Icon = surf.icon
                const selected = effectiveSurface === surf.id
                return (
                  <button
                    key={surf.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      playSound("navigation.tab")
                      onSurfaceChange?.(surf.id)
                    }}
                    className={cn(
                      "relative inline-flex h-full items-center gap-1.5 rounded-none px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      selected
                        ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary after:content-['']"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" />
                    <span>{surf.label}</span>
                  </button>
                )
              })}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {state && showDevEventLog && (
                <span className="hidden rounded-none border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums sm:inline-block">
                  #{sessionNumber} · seq {state.lastSeq}
                </span>
              )}
              {onToggleExpanded && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="hidden size-7 rounded-none text-muted-foreground hover:text-foreground lg:inline-flex"
                  onClick={() => {
                    playSound("interaction.tap")
                    onToggleExpanded()
                  }}
                  title={
                    expanded
                      ? "Restaurar ancho del panel"
                      : "Expandir a pantalla completa"
                  }
                  aria-label={
                    expanded ? "Restaurar ancho del panel" : "Expandir panel"
                  }
                >
                  {expanded ? (
                    <Minimize2Icon className="size-3.5" />
                  ) : (
                    <Maximize2Icon className="size-3.5" />
                  )}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-7 rounded-none text-muted-foreground hover:text-foreground"
                onClick={handleClose}
                title="Cerrar panel (Esc / Alt+H)"
                aria-label="Cerrar panel lateral"
              >
                <XIcon className="size-4" />
              </Button>
            </div>
          </div>

          {effectiveSurface === "tablero" ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <TacticalBoard
                combat={state?.combat}
                characters={state?.characters}
                isHost={isHost}
                isRemoteRoom={isRemoteRoom}
                roomState={roomState}
                busy={boardBusy}
                onBoardAction={onBoardAction}
                onNextTurn={
                  onAdvanceCombatTurn
                    ? () => {
                        void onAdvanceCombatTurn()
                      }
                    : undefined
                }
                advancingTurn={advancingCombatTurn}
              />
            </div>
          ) : effectiveSurface === "registro" ? (
            state ? (
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <EventLog events={events} characters={state.characters} />
              </div>
            ) : null
          ) : (
            <div className="@container flex min-h-0 flex-1 flex-col divide-y divide-border overflow-y-auto">
              {effectiveSurface === "ficha" && state?.combat?.active && (
                <div className="p-3">
                  <CombatTracker
                    combat={state.combat}
                    characters={state.characters}
                    ruleset={state.ruleset}
                    advancingTurn={advancingCombatTurn}
                    selectedTargetId={selectedTargetId}
                    onSelectTarget={onSelectCombatTarget}
                    onNextTurn={
                      onAdvanceCombatTurn
                        ? () => {
                            void onAdvanceCombatTurn()
                          }
                        : undefined
                    }
                  />
                </div>
              )}

              {effectiveSurface === "ficha" &&
                state &&
                activeChar &&
                campaignId && (
                  <GameSidebarFicha
                    state={state}
                    activeChar={activeChar}
                    partyChars={partyChars}
                    unusedPresets={unusedPresets}
                    savedCharacters={savedCharacters}
                    isGroup={isGroup}
                    isHost={isHost}
                    isRemoteRoom={isRemoteRoom}
                    roomState={roomState}
                    onlineMemberIds={onlineMemberIds}
                    typingActorIds={typingActorIds}
                    combatActive={combatActive}
                    showDevEventLog={showDevEventLog}
                    fichaTab={fichaTab}
                    onFichaTabChange={setFichaTab}
                    merchantContext={merchantContext}
                    showAddMember={showAddMember}
                    onSetShowAddMember={setShowAddMember}
                    addMode={addMode}
                    onSetAddMode={setAddMode}
                    addPresetId={addPresetId}
                    onSetAddPresetId={setAddPresetId}
                    addSavedId={addSavedId}
                    onSetAddSavedId={setAddSavedId}
                    addImportedChar={addImportedChar}
                    onClearAddImportedChar={() => setAddImportedChar(null)}
                    addLibError={addLibError}
                    onClearAddLibError={() => setAddLibError(null)}
                    addCharFileRef={addCharFileRef}
                    addPlayerName={addPlayerName}
                    onSetAddPlayerName={setAddPlayerName}
                    partyBusy={partyBusy}
                    economyBusy={economyBusy}
                    onSelectActor={onSelectActor}
                    onAddPartyMember={onAddPartyMember}
                    onAddCustomPartyMember={onAddCustomPartyMember}
                    onAddSavedPartyMember={onAddSavedPartyMember}
                    onSaveCharacterToLibrary={onSaveCharacterToLibrary}
                    onRemovePartyMember={onRemovePartyMember}
                    onLevelUp={Boolean(onLevelUp)}
                    onEconomyAction={onEconomyAction}
                    onToggleMode={onToggleMode}
                    onAppendDraft={onAppendDraft}
                    onQuickAction={onQuickAction}
                    onOpenSheetModal={() => setSheetModalOpen(true)}
                    onOpenLevelUp={() => setLevelUpOpen(true)}
                    onOpenShop={() => setShopOpen(true)}
                    onOpenCreator={() => setCreatorOpen(true)}
                    onHandleAddMember={handleAddMember}
                    onHandleImportMemberFile={handleImportMemberFile}
                    onHandleAddLibraryMember={handleAddLibraryMember}
                    onHandleQuickEquipToggle={handleQuickEquipToggle}
                    onHandleRemoveMember={handleRemoveMember}
                  />
                )}

              {effectiveSurface === "diario" && state && (
                <GameSidebarDiario
                  campaignId={campaignId}
                  sessionNumber={sessionNumber}
                  state={state}
                  adventurePack={adventurePack}
                  activeEvents={activeEvents}
                  sessionSummaries={sessionSummaries}
                  memoryFacts={memoryFacts}
                  showDevEventLog={showDevEventLog}
                  isHost={isHost}
                  expanded={expanded}
                  onStartNewSession={onStartNewSession}
                  onRollback={onRollback}
                  onExportChronicle={onExportChronicle}
                  onCopyChronicle={onCopyChronicle}
                  onAddMemoryFact={onAddMemoryFact}
                  onUpdateMemoryFact={onUpdateMemoryFact}
                  onDeleteMemoryFact={onDeleteMemoryFact}
                  onUpdateNpc={onUpdateNpc}
                />
              )}
            </div>
          )}
        </div>
      </aside>
      <CharacterSheetDialog
        open={sheetModalOpen}
        onOpenChange={setSheetModalOpen}
        character={activeChar ?? null}
        characters={partyChars}
        onSelectCharacter={onSelectActor}
        ruleset={state?.ruleset ?? "5e-full"}
        campaignId={campaignId}
        events={activeEvents}
        memoryFacts={memoryFacts}
        combatActive={combatActive}
        showDevEventLog={showDevEventLog}
        canUseMilestone={isHost || !isRemoteRoom}
        economyBusy={economyBusy}
        onSaveToLibrary={onSaveCharacterToLibrary}
        onQuickAction={onQuickAction}
        onQuickEquipToggle={
          onEconomyAction ? handleQuickEquipToggle : undefined
        }
        onOpenLevelUp={
          onLevelUp
            ? () => {
                setSheetModalOpen(false)
                setLevelUpOpen(true)
              }
            : undefined
        }
      />
      <LevelUpDialog
        open={levelUpOpen}
        onOpenChange={setLevelUpOpen}
        character={activeChar ?? null}
        busy={levelUpBusy}
        canUseMilestone={isHost || !isRemoteRoom}
        onConfirm={async (payload) => {
          if (!onLevelUp) return
          setLevelUpBusy(true)
          try {
            await onLevelUp(payload)
            playSound("hero.milestone")
          } finally {
            setLevelUpBusy(false)
          }
        }}
      />
      <ShopDialog
        open={shopOpen && merchantContext.available}
        onOpenChange={setShopOpen}
        character={activeChar ?? null}
        inCombat={combatActive}
        busy={economyBusy}
        onBuy={async (item: ShopTradePayload) => {
          if (!onEconomyAction || !activeChar) return
          setEconomyBusy(true)
          try {
            await onEconomyAction({
              action: "buy",
              actorId: activeChar.id,
              itemId: item.itemId,
              itemName: item.itemName,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
            })
            playSound("notification.success")
          } finally {
            setEconomyBusy(false)
          }
        }}
        onSell={async (item: ShopTradePayload) => {
          if (!onEconomyAction || !activeChar) return
          setEconomyBusy(true)
          try {
            await onEconomyAction({
              action: "sell",
              actorId: activeChar.id,
              itemId: item.itemId,
              itemName: item.itemName,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
            })
            playSound("notification.success")
          } finally {
            setEconomyBusy(false)
          }
        }}
      />
      <CharacterCreatorDialog
        open={creatorOpen}
        onOpenChange={setCreatorOpen}
        mode={
          activeChar?.rollAuthority === "player-declared" ? "hybrid" : "digital"
        }
        busy={partyBusy}
        onConfirm={async (customInput, playerName) => {
          setPartyBusy(true)
          try {
            await handleAddCustomMember(customInput, playerName)
          } finally {
            setPartyBusy(false)
          }
        }}
      />
    </>
  )
}

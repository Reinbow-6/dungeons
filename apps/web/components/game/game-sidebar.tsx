"use client"

import {
  AGUAS_QUIETAS_PACK,
  CORE_SPELLS_521,
  STANDARD_ARMORS,
  XP_THRESHOLDS_BY_LEVEL,
  buildCustomCharacter,
  canCharacterLevelUp,
  getAbilityModifier,
  getAdventureProgress,
  getCheckModifier,
  getEffectiveAc,
  getEffectiveSpeed,
  getMerchantContext,
  getNpcAffinityLabelEs,
  getSpellcastingStats,
  getXpForNextLevel,
  isNpcPresentInCurrentScene,
  isStandardArmorId,
  resolveEquippedArmorId,
  resolveShieldEquipped,
  type AdventurePack,
  type CustomCharacterInput,
  type GameEvent,
  type GameState,
  type NpcVoiceArchetype,
  type Skill,
} from "@dungeons/rules"
import { getSpell, spellDisplayName } from "@dungeons/srd"
import {
  ArrowUpCircleIcon,
  BookOpenIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronRightIcon,
  CoinsIcon,
  CompassIcon,
  CopyIcon,
  DownloadIcon,
  Grid3x3Icon,
  HistoryIcon,
  ListOrderedIcon,
  LockIcon,
  Maximize2Icon,
  Minimize2Icon,
  MoonIcon,
  PencilIcon,
  PlusIcon,
  ShieldIcon,
  SkullIcon,
  SparklesIcon,
  StoreIcon,
  Trash2Icon,
  UserIcon,
  UserPlusIcon,
  UsersIcon,
  Volume2Icon,
  XIcon,
} from "lucide-react"
import * as React from "react"

import { Avatar } from "@/components/game/avatar"
import { CharacterCreatorDialog } from "@/components/game/character-creator-dialog"
import { CharacterSheetDialog } from "@/components/game/character-sheet-dialog"
import { CombatTracker } from "@/components/game/combat-tracker"
import { DieIcon, parseDieType } from "@/components/game/die-icon"
import { EventLog } from "@/components/game/event-log"
import {
  LevelUpDialog,
  type LevelUpConfirmPayload,
} from "@/components/game/level-up-dialog"
import {
  ShopDialog,
  type ShopTradePayload,
} from "@/components/game/shop-dialog"
import {
  resolveSpellIconMeta,
  SpellEffectIcon,
  SpellSchoolIcon,
} from "@/components/game/spell-icons"
import {
  TacticalBoard,
  type BoardClientAction,
} from "@/components/game/tactical-board"
import {
  clampRightSidebarWidth,
  RIGHT_SIDEBAR_MAX_WIDTH,
  RIGHT_SIDEBAR_MIN_WIDTH,
  type WorkspaceSurface,
} from "@/lib/game/chat-helpers"
import { VOICE_ARCHETYPES } from "@/lib/tts-models"
import { Button } from "@/components/ui/button"
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider"
import { getActorOwnerMember, type RoomState } from "@/lib/game/permissions"
import type { CharacterPresetId, CharacterPresetInfo } from "@/lib/game/presets"
import type { SessionSummaryItem, StoredMemoryFact } from "@/lib/game/store"
import { cn } from "@/lib/utils"

type DiarioSubTab = "diario" | "registro" | "log"

export interface EconomyActionPayload {
  action: "buy" | "sell" | "equip" | "unequip" | "transfer"
  actorId: string
  itemId?: string
  itemName?: string
  quantity?: number
  unitPriceGold?: number
  unitPrice?: number
  merchantName?: string
  targetActorId?: string
  amount?: number
  goldDelta?: number
  reason?: string
}

const DISPLAY_SKILLS: Array<{ key: Skill; label: string }> = [
  { key: "perception", label: "Percepción" },
  { key: "investigation", label: "Investigación" },
  { key: "stealth", label: "Sigilo" },
  { key: "persuasion", label: "Persuasión" },
  { key: "deception", label: "Engaño" },
  { key: "intimidation", label: "Intimidación" },
  { key: "insight", label: "Perspicacia" },
  { key: "athletics", label: "Atletismo" },
  { key: "survival", label: "Supervivencia" },
  { key: "arcana", label: "Arcano" },
  { key: "medicine", label: "Medicina" },
]

function getHpBarColor(current: number, max: number): string {
  if (current <= 0) return "bg-destructive"
  const ratio = max > 0 ? current / max : 0
  if (ratio > 0.5) return "bg-emerald-500"
  if (ratio > 0.25) return "bg-amber-500"
  return "bg-rose-500"
}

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
  onRemovePartyMember,
  onLevelUp,
  onEconomyAction,
  onStartNewSession,
  onToggleMode,
  onRollback,
  onAdvanceCombatTurn,
  advancingCombatTurn = false,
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
  onRemovePartyMember?: (actorId: string) => Promise<void>
  onLevelUp?: (payload: LevelUpConfirmPayload) => Promise<void>
  onEconomyAction?: (payload: EconomyActionPayload) => Promise<void>
  onStartNewSession: () => Promise<void>
  onToggleMode: (mode: "digital" | "hybrid") => Promise<void>
  onRollback: (targetSeq: number) => Promise<void>
  onAdvanceCombatTurn?: () => Promise<void> | void
  advancingCombatTurn?: boolean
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
  const [addMode, setAddMode] = React.useState<"preset" | "custom">("preset")
  const [addPresetId, setAddPresetId] =
    React.useState<CharacterPresetId>("pc_brenna")
  const [addPlayerName, setAddPlayerName] = React.useState("")
  const [partyBusy, setPartyBusy] = React.useState(false)
  const [creatorOpen, setCreatorOpen] = React.useState(false)
  const [diarioSubTab, setDiarioSubTab] =
    React.useState<DiarioSubTab>("diario")
  const [sessionBusy, setSessionBusy] = React.useState(false)
  const [sheetModalOpen, setSheetModalOpen] = React.useState(false)
  const [levelUpOpen, setLevelUpOpen] = React.useState(false)
  const [levelUpBusy, setLevelUpBusy] = React.useState(false)
  const [shopOpen, setShopOpen] = React.useState(false)
  const merchantContext = React.useMemo(
    () =>
      state
        ? getMerchantContext(state)
        : {
            available: false,
            reasonEs: "No hay ningún mercader presente en esta escena.",
          },
    [state],
  )
  const [economyBusy, setEconomyBusy] = React.useState(false)
  const [showNewMemoryForm, setShowNewMemoryForm] = React.useState(false)
  const [newMemoryCategory, setNewMemoryCategory] = React.useState<
    "npc" | "promise" | "milestone" | "scene" | "item"
  >("milestone")
  const [newMemoryContent, setNewMemoryContent] = React.useState("")
  const [editingFactId, setEditingFactId] = React.useState<string | null>(null)
  const [editingFactCategory, setEditingFactCategory] = React.useState<
    "npc" | "promise" | "milestone" | "scene" | "item"
  >("milestone")
  const [editingFactContent, setEditingFactContent] = React.useState("")
  const [memoryBusy, setMemoryBusy] = React.useState(false)
  const [showNewNpcForm, setShowNewNpcForm] = React.useState(false)
  const [newNpcName, setNewNpcName] = React.useState("")
  const [newNpcRole, setNewNpcRole] = React.useState("")
  const [newNpcAffinity, setNewNpcAffinity] = React.useState(0)
  const [newNpcArchetype, setNewNpcArchetype] =
    React.useState<NpcVoiceArchetype>("merchant")
  const [newNpcMemory, setNewNpcMemory] = React.useState("")
  const [npcBusy, setNpcBusy] = React.useState(false)
  const [npcVoiceDrafts, setNpcVoiceDrafts] = React.useState<
    Record<string, string>
  >({})
  const [npcMemoryDrafts, setNpcMemoryDrafts] = React.useState<
    Record<string, string>
  >({})
  const effectiveSurface: WorkspaceSurface = activeSurface
  const effectiveDiarioSubTab: DiarioSubTab =
    diarioSubTab === "log" && !showDevEventLog ? "diario" : diarioSubTab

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
  const currentScene = state ? state.scenes[state.sceneId] : undefined
  const unlockedIds = state ? (state.unlockedClues[state.sceneId] ?? []) : []
  const activeEvents = events.filter(
    (e) => e.revertedByEventId === null && e.type !== "ROLLBACK"
  )
  const publicEventsCount = activeEvents.filter(
    (e) => e.visibility === "public"
  ).length
  const tabButtonRefs = React.useRef<
    Partial<Record<DiarioSubTab, HTMLButtonElement | null>>
  >({})
  const closedRecaps = sessionSummaries.filter(
    (s) => s.summary.trim().length > 0
  )
  const spellStats = activeChar ? getSpellcastingStats(activeChar) : null
  const slotLevels = activeChar
    ? Object.entries(activeChar.spellSlots).sort(
        ([a], [b]) => Number(a) - Number(b)
      )
    : []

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

  async function handleRotateSession() {
    setSessionBusy(true)
    try {
      await onStartNewSession()
      playSound("notification.success")
    } finally {
      setSessionBusy(false)
    }
  }

  const hpPct = activeChar
    ? activeChar.hp.max > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round((activeChar.hp.current / activeChar.hp.max) * 100)
          )
        )
      : 0
    : 0
  const activeEffAc = activeChar ? getEffectiveAc(activeChar) : null
  const activeEffSpeed = activeChar ? getEffectiveSpeed(activeChar) : null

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
          className="fixed inset-0 z-30 bg-black/45 backdrop-blur-[2px] transition-opacity lg:hidden"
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
          "fixed inset-y-0 right-0 z-40 flex flex-col rounded-none bg-card text-xs text-card-foreground shadow-2xl",
          isDragging
            ? "transition-none"
            : "transition-[transform,width] duration-200 ease-out",
          expanded && open
            ? "inset-0 w-full max-w-none border-l-0"
            : "w-full max-w-full lg:relative lg:inset-auto lg:z-auto lg:h-full lg:max-w-none lg:shrink-0 lg:translate-x-0 lg:shadow-none",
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
                    expanded ? "Restaurar ancho del panel" : "Expandir a pantalla completa"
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
          ) : (
            <div className="flex min-h-0 flex-1 flex-col divide-y divide-border overflow-y-auto">
              {/* Combate activo compacto dentro de Ficha */}
              {effectiveSurface === "ficha" && state?.combat?.active && (
                <div className="p-3">
                  <CombatTracker
                    combat={state.combat}
                    advancingTurn={advancingCombatTurn}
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

              {/* Tarjeta HUD del Personaje Activo + Selector de Grupo Local (solo en Ficha) */}
              {effectiveSurface === "ficha" &&
                state &&
                activeChar &&
                campaignId && (
                  <section className="flex flex-col gap-2.5 rounded-none bg-card/50 p-3">
              {/* Barra de integrantes de la mesa local + botón + Sumar PJ */}
              <div className="flex flex-col gap-1.5 border-b border-border pb-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                    <UsersIcon className="size-3 text-primary" />
                    {isRemoteRoom ? "Mesa remota" : "Mesa local"} (
                    {partyChars.length}/5)
                  </span>
                  {(onAddPartyMember || onAddCustomPartyMember) &&
                    partyChars.length < 5 &&
                    !combatActive && (
                      <button
                        type="button"
                        onClick={() => {
                          playSound("interaction.subtle")
                          if (unusedPresets.length > 0) {
                            setAddPresetId(unusedPresets[0]!.id)
                          } else {
                            setAddMode("custom")
                          }
                          setShowAddMember((prev) => !prev)
                        }}
                        className="inline-flex items-center gap-1 rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20"
                      >
                        <UserPlusIcon className="size-2.5" />
                        Sumar PJ
                      </button>
                    )}
                </div>

                {partyChars.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    {partyChars.map((ch) => {
                      const selected = ch.id === activeChar.id
                      const first = ch.name.trim().split(/\s+/)[0] ?? ch.name
                      const isTyping = typingActorIds?.has(ch.id) ?? false
                      const owner = isRemoteRoom
                        ? getActorOwnerMember(roomState, ch.id)
                        : undefined
                      const isOnline = owner
                        ? Boolean(owner.isSelf || onlineMemberIds?.has(owner.memberId))
                        : false
                      return (
                        <div
                          key={ch.id}
                          className={cn(
                            "inline-flex items-center rounded-none border text-[11px] transition-colors",
                            selected
                              ? "border-l-2 border-primary/40 border-l-primary bg-primary/[0.06] font-semibold text-foreground dark:bg-primary/[0.14]"
                              : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              playSound("interaction.subtle")
                              onSelectActor?.(ch.id)
                            }}
                            className="inline-flex items-center gap-1.5 rounded-none px-2 py-1 text-left"
                          >
                            <Avatar
                              id={ch.id}
                              name={ch.name}
                              size="xs"
                              active={selected}
                            />
                            {owner && (
                              <span
                                title={
                                  owner.displayName ||
                                  (owner.role === "owner" ? "Anfitrión" : "Jugador")
                                }
                                className={cn(
                                  "size-1.5 shrink-0 rounded-full",
                                  isOnline ? "bg-success" : "bg-muted-foreground/45"
                                )}
                              />
                            )}
                            <span>{first}</span>
                            {ch.playerName ? (
                              <span className="font-normal opacity-75">
                                ({ch.playerName})
                              </span>
                            ) : null}
                            <span className="font-mono text-[10px] tabular-nums opacity-80">
                              {ch.hp.current}/{ch.hp.max}
                            </span>
                            {isTyping && (
                              <span
                                title={`${first} está escribiendo…`}
                                className="inline-flex items-center gap-1 font-normal text-primary"
                              >
                                <span className="size-1.5 animate-pulse rounded-full bg-primary" />
                                <span className="text-[10px]">escribiendo…</span>
                              </span>
                            )}
                          </button>
                          {onRemovePartyMember && !combatActive && (
                            <button
                              type="button"
                              disabled={partyBusy}
                              aria-label={`Retirar a ${ch.name}`}
                              title={`Retirar a ${ch.name} de la mesa`}
                              onClick={() => void handleRemoveMember(ch.id)}
                              className="rounded-none border-l border-border/60 px-1.5 py-1 text-muted-foreground hover:text-destructive disabled:opacity-40"
                            >
                              <XIcon className="size-2.5" />
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {showAddMember && (
                  <div className="flex flex-col gap-1.5 rounded-none border border-border bg-background/80 p-2">
                    <div
                      role="group"
                      aria-label="Tipo de personaje a sumar"
                      className="grid grid-cols-2 rounded-none border border-border bg-muted/60 p-0.5 text-[10.5px]"
                    >
                      <button
                        type="button"
                        disabled={
                          !onAddPartyMember || unusedPresets.length === 0
                        }
                        onClick={() => {
                          playSound("interaction.toggle")
                          setAddMode("preset")
                        }}
                        className={cn(
                          "rounded-none px-2 py-1 font-medium transition-colors disabled:opacity-45",
                          addMode === "preset" && unusedPresets.length > 0
                            ? "bg-background text-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        Elegir preset
                      </button>
                      <button
                        type="button"
                        disabled={!onAddCustomPartyMember}
                        onClick={() => {
                          playSound("interaction.toggle")
                          setAddMode("custom")
                        }}
                        className={cn(
                          "rounded-none px-2 py-1 font-medium transition-colors disabled:opacity-45",
                          addMode === "custom" || unusedPresets.length === 0
                            ? "bg-primary/15 text-primary"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        Crear propio
                      </button>
                    </div>

                    {addMode === "preset" && unusedPresets.length > 0 ? (
                      <>
                        <select
                          className="h-7 rounded-none border border-border bg-background px-2 text-[11px]"
                          value={addPresetId}
                          onChange={(e) =>
                            setAddPresetId(e.target.value as CharacterPresetId)
                          }
                        >
                          {unusedPresets.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} — {p.className}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          maxLength={40}
                          value={addPlayerName}
                          onChange={(e) => setAddPlayerName(e.target.value)}
                          placeholder="Nombre del jugador (opcional)"
                          className="h-7 rounded-none border border-border bg-background px-2 text-[11px]"
                        />
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 rounded-none px-2 text-[10.5px]"
                            onClick={() => setShowAddMember(false)}
                          >
                            Cancelar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={partyBusy}
                            className="h-6 rounded-none px-2.5 text-[10.5px]"
                            onClick={() => void handleAddMember()}
                          >
                            {partyBusy ? "Sumando…" : "Agregar a la mesa"}
                          </Button>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        <p className="text-[10.5px] leading-snug text-muted-foreground">
                          Creá un aventurero SRD 5.2.1 de nivel 1 con especie,
                          clase, trasfondo y equipo propio.
                        </p>
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 rounded-none px-2 text-[10.5px]"
                            onClick={() => setShowAddMember(false)}
                          >
                            Cancelar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={partyBusy || !onAddCustomPartyMember}
                            className="h-6 gap-1 rounded-none px-2.5 text-[10.5px]"
                            onClick={() => {
                              playSound("overlay.open")
                              setCreatorOpen(true)
                            }}
                          >
                            <SparklesIcon className="size-3" />
                            <span>Crear personaje propio</span>
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="mb-0.5 text-[10px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
                      Ficha del personaje
                      {activeChar.playerName
                        ? ` · ${activeChar.playerName}`
                        : ""}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        playSound("interaction.tap")
                        setSheetModalOpen(true)
                      }}
                      className="h-6 rounded-none px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                      title="Abrir hoja completa de personaje (habilidades, salvaciones y grimorio)"
                    >
                      <Maximize2Icon className="size-3" />
                      Expandir
                    </Button>
                  </div>
                  <div className="flex items-center gap-2">
                    <Avatar
                      id={activeChar.id}
                      name={activeChar.name}
                      size="md"
                      active
                    />
                    <div className="min-w-0">
                      <h3 className="truncate font-serif text-base font-semibold tracking-tight text-primary">
                        {activeChar.name}
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        {activeChar.species} · {activeChar.className} Nv.{" "}
                        {activeChar.level}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Segmented Mode Control (Digital | Híbrido) — Modo global de mesa */}
                <div
                  role="group"
                  aria-label={
                    isGroup
                      ? "Modo de tiradas de la mesa"
                      : "Modo de tiradas del personaje"
                  }
                  title={
                    isGroup
                      ? "Aplica a todos los personajes de la mesa"
                      : "Modo de tiradas"
                  }
                  className="inline-flex shrink-0 rounded-none border border-border bg-muted/60 p-0.5 text-[11px]"
                >
                  <button
                    type="button"
                    disabled={!isHost}
                    aria-pressed={
                      activeChar.rollAuthority !== "player-declared"
                    }
                    title={
                      !isHost
                        ? "Solo el anfitrión puede cambiar el modo de la mesa"
                        : undefined
                    }
                    onClick={() => {
                      if (
                        isHost &&
                        activeChar.rollAuthority === "player-declared"
                      ) {
                        playSound("interaction.toggle")
                        void onToggleMode("digital")
                      }
                    }}
                    className={cn(
                      "min-h-7 rounded-none px-2 py-0.5 font-medium transition-colors disabled:opacity-60",
                      activeChar.rollAuthority !== "player-declared"
                        ? "bg-background text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Auto
                  </button>
                  <button
                    type="button"
                    disabled={!isHost}
                    aria-pressed={
                      activeChar.rollAuthority === "player-declared"
                    }
                    title={
                      !isHost
                        ? "Solo el anfitrión puede cambiar el modo de la mesa"
                        : undefined
                    }
                    onClick={() => {
                      if (
                        isHost &&
                        activeChar.rollAuthority !== "player-declared"
                      ) {
                        playSound("interaction.toggle")
                        void onToggleMode("hybrid")
                      }
                    }}
                    className={cn(
                      "min-h-7 rounded-none px-2 py-0.5 font-medium transition-colors disabled:opacity-60",
                      activeChar.rollAuthority === "player-declared"
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Manual
                  </button>
                </div>
              </div>

              {/* Barra visual de PG + CA / VEL / Hit Dice */}
              <div className="grid grid-cols-5 gap-px rounded-none border border-border bg-border">
                <div className="col-span-2 flex flex-col justify-between gap-1.5 rounded-none bg-background/85 p-2">
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                      PG
                    </span>
                    <div className="flex items-baseline gap-1 font-mono text-xs font-semibold tabular-nums">
                      <span>
                        {activeChar.hp.current}/{activeChar.hp.max}
                      </span>
                      {activeChar.hp.temp > 0 && (
                        <span className="text-[10px] text-cyan-600 dark:text-cyan-400">
                          +{activeChar.hp.temp}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-none bg-muted">
                    <div
                      className={cn(
                        "h-full rounded-none transition-all",
                        getHpBarColor(activeChar.hp.current, activeChar.hp.max)
                      )}
                      style={{ width: `${hpPct}%` }}
                    />
                  </div>
                </div>

                <div
                  className="flex flex-col items-center justify-center rounded-none bg-background/85 p-1.5"
                  title={
                    activeEffAc && activeEffAc.effectiveAc !== activeChar.ac
                      ? activeEffAc.breakdown
                          .filter((b) => !b.ignored)
                          .map(
                            (b) =>
                              `${b.labelEs} ${b.value >= 0 ? `+${b.value}` : b.value}`
                          )
                          .join(" · ")
                      : `Clase de Armadura ${activeChar.ac}`
                  }
                >
                  <span className="flex items-center gap-0.5 text-[9px] tracking-wider text-muted-foreground uppercase">
                    <ShieldIcon className="size-2.5" />
                    CA
                  </span>
                  <span
                    className={cn(
                      "font-mono text-sm font-semibold tabular-nums",
                      activeEffAc &&
                        activeEffAc.effectiveAc !== activeChar.ac &&
                        "text-sky-600 dark:text-sky-400"
                    )}
                  >
                    {activeEffAc ? activeEffAc.effectiveAc : activeChar.ac}
                  </span>
                </div>

                <div
                  className="flex flex-col items-center justify-center rounded-none bg-background/85 p-1.5"
                  title={
                    activeEffSpeed &&
                    activeEffSpeed.effectiveSpeed !== activeChar.speed
                      ? `Base ${activeChar.speed} · ${activeEffSpeed.breakdown
                          .filter((b) => !b.ignored && b.slug !== "speed:base")
                          .map(
                            (b) =>
                              `${b.labelEs} ${b.value >= 0 ? `+${b.value}` : b.value}`
                          )
                          .join(" · ")}`
                      : `Velocidad ${activeChar.speed} pies`
                  }
                >
                  <span className="text-[9px] tracking-wider text-muted-foreground uppercase">
                    VEL
                  </span>
                  <span
                    className={cn(
                      "font-mono text-sm font-semibold tabular-nums",
                      activeEffSpeed &&
                        activeEffSpeed.effectiveSpeed !== activeChar.speed &&
                        (activeEffSpeed.effectiveSpeed < activeChar.speed
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-sky-600 dark:text-sky-400")
                    )}
                  >
                    {activeEffSpeed
                      ? activeEffSpeed.effectiveSpeed
                      : activeChar.speed}
                  </span>
                </div>

                <div className="flex flex-col items-center justify-center rounded-none bg-background/85 p-1.5">
                  <span className="text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                    DG
                  </span>
                  <span className="font-mono text-xs font-semibold tabular-nums">
                    {activeChar.hitDice
                      ? `${activeChar.hitDice.current}/${activeChar.hitDice.max}`
                      : "1/1"}
                  </span>
                  <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-muted-foreground">
                    <DieIcon
                      die={parseDieType(activeChar.hitDice?.die ?? "d8")}
                      className="size-2.5 text-dice"
                    />
                    {activeChar.hitDice?.die ?? "d8"}
                  </span>
                </div>
              </div>

              {/* Salvaciones de muerte cuando el PJ está en 0 PG */}
              {activeChar.hp.current === 0 &&
                (() => {
                  const isDead = (activeChar.deathSaves?.failures ?? 0) >= 3
                  const isStable =
                    Boolean(activeChar.deathSaves?.stable) && !isDead
                  return (
                    <div
                      className={cn(
                        "flex flex-col gap-1.5 rounded-none border border-l-2 p-2.5",
                        isStable
                          ? "border-amber-500/40 border-l-amber-500 bg-amber-500/10"
                          : "border-rose-500/45 border-l-rose-500 bg-rose-500/10"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "flex items-center gap-1.5 font-semibold",
                            isStable
                              ? "text-amber-700 dark:text-amber-300"
                              : "text-rose-700 dark:text-rose-300"
                          )}
                        >
                          <SkullIcon className="size-3.5" />
                          {isDead
                            ? "Estado vital"
                            : isStable
                              ? "Estable (0 PG)"
                              : "Salvaciones de muerte"}
                        </span>
                        <span
                          className={cn(
                            "rounded-none border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                            isStable
                              ? "border-amber-500/35 bg-amber-500/15 text-amber-800 dark:text-amber-200"
                              : "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-200"
                          )}
                        >
                          {isDead
                            ? "MUERTO"
                            : isStable
                              ? "ESTABLE · INCONSCIENTE"
                              : "MORIBUNDO"}
                        </span>
                      </div>
                      {isStable ? (
                        <p className="text-[10.5px] leading-snug text-muted-foreground">
                          Ya no tira salvaciones contra la muerte; sigue
                          inconsciente hasta recuperar 1+ PG.
                        </p>
                      ) : (
                        <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                          <span
                            className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"
                            aria-label={`Éxitos: ${activeChar.deathSaves?.successes ?? 0} de 3`}
                          >
                            <span>Éxitos</span>
                            <span className="inline-flex items-center gap-1">
                              {[0, 1, 2].map((idx) => {
                                const filled =
                                  idx < (activeChar.deathSaves?.successes ?? 0)
                                return (
                                  <span
                                    key={idx}
                                    aria-hidden
                                    className={cn(
                                      "inline-block size-2 rounded-none border",
                                      filled
                                        ? "border-emerald-500 bg-emerald-500"
                                        : "border-emerald-500/40 bg-transparent"
                                    )}
                                  />
                                )
                              })}
                            </span>
                          </span>
                          <span
                            className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400"
                            aria-label={`Fallos: ${activeChar.deathSaves?.failures ?? 0} de 3`}
                          >
                            <span>Fallos</span>
                            <span className="inline-flex items-center gap-1">
                              {[0, 1, 2].map((idx) => {
                                const filled =
                                  idx < (activeChar.deathSaves?.failures ?? 0)
                                return (
                                  <span
                                    key={idx}
                                    aria-hidden
                                    className={cn(
                                      "inline-block size-2 rounded-none border",
                                      filled
                                        ? "border-rose-500 bg-rose-500"
                                        : "border-rose-500/40 bg-transparent"
                                    )}
                                  />
                                )
                              })}
                            </span>
                          </span>
                        </div>
                      )}
                      {onQuickAction && !isStable && !isDead && (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          className="mt-0.5 h-7 w-full rounded-none text-[11px]"
                          onClick={() =>
                            onQuickAction(
                              `Tiro mi salvación contra la muerte para ${activeChar.name}.`
                            )
                          }
                        >
                          Tirar salvación contra la muerte
                        </Button>
                      )}
                    </div>
                  )
                })()}

              {/* Condiciones, agotamiento, concentración o efectos activos */}
              {(activeChar.conditions.length > 0 ||
                activeChar.exhaustionLevel > 0 ||
                activeChar.concentratingOn ||
                (activeChar.activeEffects &&
                  activeChar.activeEffects.length > 0)) && (
                <div className="flex flex-wrap gap-1">
                  {activeChar.activeEffects?.map((ef) => (
                    <span
                      key={ef.id}
                      className="rounded-none border border-sky-500/35 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] text-sky-700 dark:text-sky-300"
                      title={
                        ef.concentrationSpell
                          ? `Concentración: ${ef.concentrationSpell}`
                          : ef.labelEs
                      }
                    >
                      {ef.labelEs}
                      {ef.remainingRounds !== null
                        ? ` (${ef.remainingRounds}r)`
                        : ""}
                    </span>
                  ))}
                  {activeChar.conditions.map((cond) => (
                    <span
                      key={cond}
                      className="rounded-none border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] text-rose-700 dark:text-rose-300"
                    >
                      {cond}
                    </span>
                  ))}
                  {activeChar.exhaustionLevel > 0 && (
                    <span className="rounded-none border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-700 tabular-nums dark:text-amber-300">
                      Agotamiento {activeChar.exhaustionLevel}
                    </span>
                  )}
                  {activeChar.concentratingOn && (
                    <span className="rounded-none border border-violet-500/35 bg-violet-500/10 px-1.5 py-0.5 text-[10px] text-violet-700 dark:text-violet-300">
                      Conc: {activeChar.concentratingOn}
                    </span>
                  )}
                </div>
              )}

              {/* Grilla de características 6x1 */}
              <div className="grid grid-cols-6 gap-px rounded-none border border-border bg-border text-center font-mono tabular-nums">
                {(
                  [
                    ["FUE", activeChar.abilities.str],
                    ["DES", activeChar.abilities.dex],
                    ["CON", activeChar.abilities.con],
                    ["INT", activeChar.abilities.int],
                    ["SAB", activeChar.abilities.wis],
                    ["CAR", activeChar.abilities.cha],
                  ] as const
                ).map(([label, score]) => {
                  const mod = getAbilityModifier(score)
                  return (
                    <div
                      key={label}
                      className="rounded-none bg-background/85 py-1"
                    >
                      <div className="font-sans text-[9px] font-medium text-muted-foreground">
                        {label}
                      </div>
                      <div className="text-xs font-semibold">
                        {mod >= 0 ? `+${mod}` : mod}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {score}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {/* Contenido de Ficha completa */}
          {effectiveSurface === "ficha" && state && activeChar && campaignId && (
            <div className="p-3">
              <section className="flex flex-col gap-3 rounded-none border border-border bg-card/85 p-3">
                    {/* Progresión (XP / Nivel) + Oro / Mercado */}
                    {(() => {
                      const xp = activeChar.xp ?? 0
                      const nextXp = getXpForNextLevel(activeChar.level)
                      const baseXp =
                        XP_THRESHOLDS_BY_LEVEL[activeChar.level] ?? 0
                      const xpSpan =
                        nextXp !== null ? Math.max(1, nextXp - baseXp) : 1
                      const xpPct =
                        nextXp === null
                          ? 100
                          : Math.max(
                              0,
                              Math.min(
                                100,
                                Math.round(((xp - baseXp) / xpSpan) * 100)
                              )
                            )
                      const canLevel = canCharacterLevelUp(activeChar)
                      const goldPo = activeChar.gold ?? 0

                      return (
                        <div className="flex flex-col gap-2 border-b border-border pb-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-mono text-[10.5px] font-semibold text-foreground">
                                Nv. {activeChar.level}
                              </span>
                              <span className="ml-1.5 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                {nextXp !== null
                                  ? `${xp.toLocaleString("es-AR")} / ${nextXp.toLocaleString("es-AR")} PX`
                                  : `${xp.toLocaleString("es-AR")} PX (Máx.)`}
                              </span>
                            </div>
                            {canLevel && onLevelUp ? (
                              <Button
                                type="button"
                                size="xs"
                                onClick={() => {
                                  playSound("interaction.tap")
                                  setLevelUpOpen(true)
                                }}
                                className="h-6 gap-1 rounded-none px-2 text-[10.5px]"
                              >
                                <ArrowUpCircleIcon className="size-3" />
                                <span>Subir a Nv. {activeChar.level + 1}</span>
                              </Button>
                            ) : (
                              showDevEventLog &&
                              onLevelUp &&
                              activeChar.level < 20 && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  title="Subir de nivel por hito narrativo (modo desarrollador)"
                                  onClick={() => {
                                    playSound("interaction.tap")
                                    setLevelUpOpen(true)
                                  }}
                                  className="h-6 gap-1 rounded-none px-1.5 font-mono text-[10px] text-muted-foreground hover:text-foreground"
                                >
                                  <ArrowUpCircleIcon className="size-3" />
                                  <span>Hito</span>
                                </Button>
                              )
                            )}
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-none bg-muted">
                            <div
                              className={cn(
                                "h-full rounded-none transition-all",
                                canLevel ? "bg-emerald-500" : "bg-amber-500"
                              )}
                              style={{ width: `${xpPct}%` }}
                            />
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                              <CoinsIcon className="size-3.5 text-amber-500" />
                              <span className="text-muted-foreground">
                                Oro:
                              </span>
                              <span className="font-mono font-semibold text-amber-700 tabular-nums dark:text-amber-300">
                                {goldPo.toLocaleString("es-AR")} po
                              </span>
                            </span>
                            {onEconomyAction && (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={!merchantContext.available}
                                aria-disabled={!merchantContext.available}
                                title={merchantContext.reasonEs}
                                onClick={() => {
                                  if (!merchantContext.available) return
                                  playSound("overlay.open")
                                  setShopOpen(true)
                                }}
                                className="h-6 gap-1 rounded-none px-2 text-[10.5px]"
                              >
                                <StoreIcon className="size-3" />
                                <span>Mercado</span>
                              </Button>
                            )}
                          </div>
                        </div>
                      )
                    })()}

                    {/* Grimorio y Espacios de Conjuro (si es lanzador) */}
                    {spellStats && (
                      <div className="flex flex-col gap-2 border-b border-border pb-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1 text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                            <SparklesIcon className="size-3" />
                            Magia ({spellStats.ability.toUpperCase()})
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                            CD {spellStats.spellSaveDc} · Atq +
                            {spellStats.spellAttackBonus}
                          </span>
                        </div>

                        {slotLevels.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {slotLevels.map(([lvl, pool]) => (
                              <div
                                key={lvl}
                                className="flex items-center gap-1.5 rounded-none border border-violet-500/30 bg-violet-500/10 px-2 py-1 font-mono text-[10px] tabular-nums"
                              >
                                <span className="text-muted-foreground">
                                  Nv.{lvl}
                                </span>
                                <span className="inline-flex items-center gap-0.5">
                                  {Array.from(
                                    { length: pool.max },
                                    (_, idx) => {
                                      const filled = idx < pool.current
                                      return (
                                        <span
                                          key={idx}
                                          aria-hidden
                                          className={cn(
                                            "inline-block size-2 rounded-none border",
                                            filled
                                              ? "border-violet-500 bg-violet-500"
                                              : "border-violet-500/40 bg-transparent"
                                          )}
                                        />
                                      )
                                    }
                                  )}
                                </span>
                                <span className="text-foreground/80">
                                  {pool.current}/{pool.max}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {activeChar.knownSpells &&
                          activeChar.knownSpells.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {activeChar.knownSpells.map((slug) => {
                                const spec = CORE_SPELLS_521[slug]
                                const srdSpell = getSpell(slug)
                                const label = spellDisplayName(slug)
                                const spellLvl = spec?.level ?? srdSpell?.level ?? 0
                                const isCantrip = spellLvl === 0
                                const iconMeta = resolveSpellIconMeta(slug)
                                const firstPcHandle =
                                  activeChar.name.trim().split(/\s+/)[0] ??
                                  activeChar.id
                                const firstEnemy = state.combat?.active
                                  ? state.combat.combatants.find(
                                      (c) => c.kind === "enemy" && !c.defeated
                                    )
                                  : undefined
                                const enemyHandle = firstEnemy
                                  ? firstEnemy.name.replace(/\s+/g, "_")
                                  : undefined
                                const targetSuffix =
                                  spec?.kind === "heal"
                                    ? ` @${firstPcHandle}`
                                    : enemyHandle
                                      ? ` @${enemyHandle}`
                                      : ""
                                return (
                                  <button
                                    key={slug}
                                    type="button"
                                    onClick={() =>
                                      onQuickAction?.(
                                        `/hechizo ${slug}${targetSuffix}`
                                      )
                                    }
                                    title={`${label} (${iconMeta.schoolLabelEs}) · ${spec?.summaryEs ?? `Lanzar ${label}`} · /hechizo ${slug}`}
                                    className="inline-flex items-center gap-1 rounded-none border border-dice/40 bg-background/80 px-1.5 py-0.5 text-[11px] text-foreground transition-colors hover:border-dice hover:bg-dice/10"
                                  >
                                    <SpellSchoolIcon
                                      school={iconMeta.school}
                                      className="size-3 shrink-0 text-dice"
                                    />
                                    <span>{label}</span>
                                    <SpellEffectIcon
                                      effect={iconMeta.effect}
                                      className="size-2.5 shrink-0 text-muted-foreground"
                                    />
                                    <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                                      {isCantrip ? "T" : `N${spellLvl}`}
                                    </span>
                                  </button>
                                )
                              })}
                            </div>
                          )}
                      </div>
                    )}

                    {/* Descansos rápidos fuera de combate (escriben comando directo en el chat) */}
                    {!state.combat?.active && onQuickAction && (
                      <div className="grid grid-cols-2 gap-1.5 border-b border-border pb-3">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-8 rounded-none text-[11px]"
                          onClick={() => onQuickAction("/descanso corto")}
                          title="Escribe /descanso corto en el chat"
                        >
                          <MoonIcon className="size-3 text-emerald-600 dark:text-emerald-400" />
                          {isGroup
                            ? "Descanso corto (grupo)"
                            : "Descanso corto"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-8 rounded-none text-[11px]"
                          onClick={() => onQuickAction("/descanso largo")}
                          title="Escribe /descanso largo en el chat"
                        >
                          <MoonIcon className="size-3 text-violet-600 dark:text-violet-400" />
                          {isGroup
                            ? "Descanso largo (grupo)"
                            : "Descanso largo"}
                        </Button>
                      </div>
                    )}

                    <div>
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Modificadores de habilidad
                      </span>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {DISPLAY_SKILLS.map((sk) => {
                          const m = getCheckModifier(
                            activeChar,
                            sk.key,
                            state.ruleset
                          ).totalMod
                          return (
                            <span
                              key={sk.key}
                              className="rounded-none border border-border bg-background/70 px-1.5 py-0.5 font-mono text-[11px] tabular-nums"
                            >
                              <span className="font-sans text-muted-foreground">
                                {sk.label}
                              </span>{" "}
                              {m >= 0 ? `+${m}` : m}
                            </span>
                          )
                        })}
                      </div>
                    </div>

                    <div className="border-t border-border pt-2.5">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Inventario
                      </span>
                      {(() => {
                        const equippedArmorId =
                          resolveEquippedArmorId(activeChar)
                        const shieldEquipped = resolveShieldEquipped(activeChar)
                        return (
                          <ul className="mt-1.5 flex flex-col divide-y divide-border/70 border border-border text-foreground/90">
                            {activeChar.inventory.map((item) => {
                              const normalizedId = item.itemId
                                .trim()
                                .toLowerCase()
                              const isEquippableArmor =
                                isStandardArmorId(normalizedId)
                              const armorSpec = isEquippableArmor
                                ? STANDARD_ARMORS[normalizedId]
                                : null
                              const equipped =
                                item.quantity > 0 &&
                                (normalizedId === "shield"
                                  ? shieldEquipped
                                  : isEquippableArmor
                                    ? equippedArmorId === normalizedId
                                    : Boolean(item.equipped))

                              return (
                                <li
                                  key={item.itemId}
                                  className="flex items-center justify-between gap-2 rounded-none bg-background/60 px-2 py-1"
                                >
                                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                    <span className="truncate">
                                      {item.name}
                                    </span>
                                    {equipped && (
                                      <span className="shrink-0 rounded-none border border-emerald-500/40 bg-emerald-500/15 px-1 py-0.5 font-mono text-[9px] font-medium text-emerald-700 dark:text-emerald-300">
                                        [Equipado]
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                      ×{item.quantity}
                                    </span>
                                    {isEquippableArmor &&
                                      item.quantity > 0 &&
                                      onEconomyAction && (
                                        <Button
                                          type="button"
                                          size="xs"
                                          variant={
                                            equipped ? "outline" : "secondary"
                                          }
                                          disabled={economyBusy}
                                          title={
                                            armorSpec
                                              ? `${armorSpec.nameEs} · CA ${armorSpec.category === "shield" ? "+2" : armorSpec.baseAc}`
                                              : undefined
                                          }
                                          onClick={() =>
                                            void handleQuickEquipToggle(
                                              item.itemId,
                                              equipped
                                            )
                                          }
                                          className="h-5 rounded-none px-1.5 text-[10px]"
                                        >
                                          {equipped ? "Quitar" : "Equipar"}
                                        </Button>
                                      )}
                                  </div>
                                </li>
                              )
                            })}
                          </ul>
                        )
                      })()}
                    </div>
                  </section>
                </div>
                )}

          {/* Superficie Diario: Crónica | Registro (+ Log solo Dev) */}
          {effectiveSurface === "diario" &&
            state &&
            (() => {
              const diarioTabs: Array<{
                id: DiarioSubTab
                label: string
                count?: number
                icon: typeof BookOpenIcon
              }> = [
                {
                  id: "diario",
                  label: "Crónica y PNJs",
                  count: unlockedIds.length + memoryFacts.length,
                  icon: BookOpenIcon,
                },
                {
                  id: "registro",
                  label: "Registro",
                  count: publicEventsCount,
                  icon: ListOrderedIcon,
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
              ]

              return (
                <div className="flex flex-col">
                  <div
                    role="tablist"
                    aria-label="Subsecciones de Diario"
                    onKeyDown={(e) => {
                      const idx = diarioTabs.findIndex(
                        (t) => t.id === effectiveDiarioSubTab
                      )
                      if (idx < 0) return
                      let nextIdx = -1
                      if (e.key === "ArrowRight") {
                        nextIdx = (idx + 1) % diarioTabs.length
                      } else if (e.key === "ArrowLeft") {
                        nextIdx =
                          (idx - 1 + diarioTabs.length) % diarioTabs.length
                      } else if (e.key === "Home") {
                        nextIdx = 0
                      } else if (e.key === "End") {
                        nextIdx = diarioTabs.length - 1
                      }
                      if (nextIdx >= 0) {
                        e.preventDefault()
                        const nextTab = diarioTabs[nextIdx]!
                        playSound("navigation.tab")
                        setDiarioSubTab(nextTab.id)
                        tabButtonRefs.current[nextTab.id]?.focus()
                      }
                    }}
                    className="flex flex-nowrap overflow-x-auto border-b border-border bg-muted/35"
                  >
                    {diarioTabs.map((tab) => {
                      const Icon = tab.icon
                      const selected = effectiveDiarioSubTab === tab.id
                      return (
                        <button
                          key={tab.id}
                          id={`hud-tab-${tab.id}`}
                          ref={(el) => {
                            tabButtonRefs.current[tab.id] = el
                          }}
                          role="tab"
                          type="button"
                          tabIndex={selected ? 0 : -1}
                          aria-selected={selected}
                          onClick={() => {
                            if (effectiveDiarioSubTab !== tab.id) {
                              playSound("navigation.tab")
                              setDiarioSubTab(tab.id)
                            }
                          }}
                          className={cn(
                            "relative flex min-h-9 flex-1 shrink-0 items-center justify-center gap-1 rounded-none px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            selected
                              ? "bg-card text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary after:content-['']"
                              : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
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
                      )
                    })}
                  </div>

                  <div
                    role="tabpanel"
                    aria-labelledby={`hud-tab-${effectiveDiarioSubTab}`}
                    className="p-3"
                  >
                {/* Contenido de Crónica, Pistas, Memoria y PNJs */}
                {effectiveDiarioSubTab === "diario" &&
                  (() => {
                    const progress = currentScene
                      ? getAdventureProgress(
                          state,
                          adventurePack ?? AGUAS_QUIETAS_PACK
                        )
                      : null
                    const altEndings =
                      progress?.endings.filter((e) => !e.isStandard) ?? []
                    // Un final alternativo no se revela hasta lograrlo: el propio
                    // título ya spoilea el desenlace. Solo se muestran los
                    // desbloqueados; el resto queda como un conteo sin nombres.
                    const unlockedAltEndings = altEndings.filter(
                      (e) => e.unlocked
                    )
                    const lockedAltEndingsCount =
                      altEndings.length - unlockedAltEndings.length

                    return (
                      <div
                        aria-label="Diario de campaña"
                        className="flex flex-col gap-2"
                      >
                        {/* 1. Escena actual y pistas */}
                        {currentScene && progress && (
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
                                <span className="truncate font-serif text-[13px] font-semibold">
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
                                    Pistas descubiertas ({unlockedIds.length}/
                                    {progress.sceneTotalClues})
                                  </span>
                                  {currentScene.clues
                                    .filter((c) => unlockedIds.includes(c.id))
                                    .map((clue) => (
                                      <div
                                        key={clue.id}
                                        className="rounded-none border border-l-2 border-emerald-500/30 border-l-emerald-500 bg-emerald-500/10 px-2.5 py-1.5"
                                      >
                                        <div className="font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                          [CD {clue.dc}] {clue.titleEs}
                                        </div>
                                        <p className="mt-0.5 text-[11px] text-foreground/90">
                                          {clue.descriptionEs}
                                        </p>
                                        <p className="mt-0.5 text-[10px] text-emerald-800/85 italic dark:text-emerald-200/80">
                                          {clue.tacticalEffectEs}
                                        </p>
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
                        )}

                        {/* 2. Misión principal */}
                        {progress && (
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
                                <span className="truncate font-serif text-[13px] font-semibold">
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
                              <p className="text-[11px] leading-relaxed text-muted-foreground">
                                {progress.quest.objectiveEs}
                              </p>
                              <div className="flex flex-col gap-1 border-t border-border pt-2">
                                {progress.quest.stages
                                  .filter(
                                    (_st, idx) =>
                                      idx <= progress.currentStageIndex ||
                                      progress.completed
                                  )
                                  .map((st, idx) => {
                                    const isDone =
                                      idx < progress.currentStageIndex ||
                                      progress.completed
                                    const isCurrent =
                                      idx === progress.currentStageIndex &&
                                      !progress.completed
                                    return (
                                      <div
                                        key={st.id}
                                        className={cn(
                                          "flex items-start gap-1.5 text-[10.5px]",
                                          isCurrent
                                            ? "font-medium text-foreground"
                                            : "text-emerald-700 line-through opacity-80 dark:text-emerald-400"
                                        )}
                                      >
                                        <span className="mt-0.5 font-mono text-[9.5px]">
                                          {isDone ? "✓" : "▸"}
                                        </span>
                                        <span>
                                          {st.titleEs}
                                          {isCurrent ? ` — ${st.goalEs}` : ""}
                                        </span>
                                      </div>
                                    )
                                  })}
                              </div>
                            </div>
                          </details>
                        )}

                        {/* 3. Crónica y memoria */}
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
                              <span className="truncate font-serif text-[13px] font-semibold">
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
                                    onClick={() =>
                                      setShowNewMemoryForm((prev) => !prev)
                                    }
                                  >
                                    <PlusIcon className="size-3" />
                                    {showNewMemoryForm
                                      ? "Cancelar"
                                      : "Agregar recuerdo"}
                                  </Button>
                                </div>
                                {showNewMemoryForm && (
                                  <form
                                    className="flex flex-col gap-1.5 rounded-none border border-border bg-muted/25 p-2"
                                    onSubmit={async (e) => {
                                      e.preventDefault()
                                      const trimmed = newMemoryContent.trim()
                                      if (!trimmed || memoryBusy) return
                                      setMemoryBusy(true)
                                      try {
                                        await onAddMemoryFact({
                                          category: newMemoryCategory,
                                          content: trimmed,
                                        })
                                        setNewMemoryContent("")
                                        setShowNewMemoryForm(false)
                                      } finally {
                                        setMemoryBusy(false)
                                      }
                                    }}
                                  >
                                    <select
                                      value={newMemoryCategory}
                                      onChange={(e) =>
                                        setNewMemoryCategory(
                                          e.target
                                            .value as typeof newMemoryCategory
                                        )
                                      }
                                      className="h-7 rounded-none border border-border bg-background px-2 text-[11px] text-foreground outline-none"
                                    >
                                      <option value="milestone">Hito</option>
                                      <option value="npc">NPC</option>
                                      <option value="promise">
                                        Promesa / Pacto
                                      </option>
                                      <option value="scene">
                                        Lugar / Escena
                                      </option>
                                      <option value="item">
                                        Objeto / Pista
                                      </option>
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
                                        memoryBusy ||
                                        newMemoryContent.trim().length === 0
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
                                Los hitos, pistas y promesas clave se guardarán
                                aquí automáticamente a medida que avance la
                                partida.
                              </p>
                            ) : (
                              <ul className="flex flex-col gap-1.5">
                                {memoryFacts.slice(0, 16).map((fact) => {
                                  const isEditing = editingFactId === fact.id
                                  return (
                                    <li
                                      key={fact.id}
                                      className="rounded-none border border-border bg-background/60 px-2.5 py-1.5 text-[11px] leading-relaxed text-foreground/90"
                                    >
                                      {isEditing && onUpdateMemoryFact ? (
                                        <form
                                          className="flex flex-col gap-1.5"
                                          onSubmit={async (e) => {
                                            e.preventDefault()
                                            const trimmed =
                                              editingFactContent.trim()
                                            if (!trimmed || memoryBusy) return
                                            setMemoryBusy(true)
                                            try {
                                              await onUpdateMemoryFact(
                                                fact.id,
                                                {
                                                  category: editingFactCategory,
                                                  content: trimmed,
                                                }
                                              )
                                              setEditingFactId(null)
                                            } finally {
                                              setMemoryBusy(false)
                                            }
                                          }}
                                        >
                                          <select
                                            value={editingFactCategory}
                                            onChange={(e) =>
                                              setEditingFactCategory(
                                                e.target
                                                  .value as typeof editingFactCategory
                                              )
                                            }
                                            className="h-6 rounded-none border border-border bg-background px-1.5 text-[10px] text-foreground outline-none"
                                          >
                                            <option value="milestone">
                                              Hito
                                            </option>
                                            <option value="npc">NPC</option>
                                            <option value="promise">
                                              Promesa
                                            </option>
                                            <option value="scene">Lugar</option>
                                            <option value="item">Objeto</option>
                                          </select>
                                          <input
                                            type="text"
                                            value={editingFactContent}
                                            onChange={(e) =>
                                              setEditingFactContent(
                                                e.target.value
                                              )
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
                                              onClick={() =>
                                                setEditingFactId(null)
                                              }
                                            >
                                              Cancelar
                                            </Button>
                                            <Button
                                              type="submit"
                                              size="sm"
                                              disabled={
                                                memoryBusy ||
                                                !editingFactContent.trim()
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
                                            <span className="mr-1.5 font-mono text-[9px] text-muted-foreground uppercase">
                                              [{fact.category}]
                                            </span>
                                            <span>{fact.content}</span>
                                          </div>
                                          {(onUpdateMemoryFact ||
                                            onDeleteMemoryFact) && (
                                            <div className="flex shrink-0 items-center gap-0.5">
                                              {onUpdateMemoryFact && (
                                                <button
                                                  type="button"
                                                  title="Editar recuerdo"
                                                  disabled={memoryBusy}
                                                  onClick={() => {
                                                    setEditingFactId(fact.id)
                                                    setEditingFactCategory(
                                                      (fact.category as typeof editingFactCategory) ||
                                                        "milestone"
                                                    )
                                                    setEditingFactContent(
                                                      fact.content
                                                    )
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
                                                    setMemoryBusy(true)
                                                    try {
                                                      await onDeleteMemoryFact(
                                                        fact.id
                                                      )
                                                    } finally {
                                                      setMemoryBusy(false)
                                                    }
                                                  }}
                                                  className="inline-flex size-5 items-center justify-center rounded-none text-muted-foreground hover:bg-rose-500/15 hover:text-rose-500"
                                                >
                                                  <Trash2Icon className="size-2.5" />
                                                </button>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </li>
                                  )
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

                        {/* 3b. NPCs y afinidad */}
                        {(() => {
                          const npcsList = Object.values(state.npcs ?? {}).sort(
                            (a, b) => {
                              const aInScene = isNpcPresentInCurrentScene(
                                a,
                                state,
                                adventurePack
                              )
                                ? 1
                                : 0
                              const bInScene = isNpcPresentInCurrentScene(
                                b,
                                state,
                                adventurePack
                              )
                                ? 1
                                : 0
                              if (aInScene !== bInScene) {
                                return bInScene - aInScene
                              }
                              if (a.encountered !== b.encountered) {
                                return (
                                  Number(b.encountered) - Number(a.encountered)
                                )
                              }
                              return a.name.localeCompare(b.name, "es")
                            }
                          )

                          return (
                            <details
                              open
                              className="hud-accordion group rounded-none border border-border bg-card/85"
                            >
                              <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground select-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                                  <UsersIcon className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                                  <span className="truncate font-serif text-[13px] font-semibold">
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
                                      onClick={() =>
                                        setShowNewNpcForm((prev) => !prev)
                                      }
                                    >
                                      <PlusIcon className="size-3" />
                                      {showNewNpcForm
                                        ? "Cancelar"
                                        : "Registrar NPC"}
                                    </Button>
                                  </div>
                                )}

                                {showNewNpcForm && onUpdateNpc && (
                                  <form
                                    className="flex flex-col gap-1.5 rounded-none border border-border bg-muted/25 p-2"
                                    onSubmit={async (e) => {
                                      e.preventDefault()
                                      const cleanName = newNpcName.trim()
                                      if (!cleanName || npcBusy) return
                                      setNpcBusy(true)
                                      try {
                                        await onUpdateNpc({
                                          name: cleanName,
                                          roleEs:
                                            newNpcRole.trim() || undefined,
                                          affinity: newNpcAffinity,
                                          voiceArchetype: newNpcArchetype,
                                          addSceneId: state.sceneId,
                                          addMemory:
                                            newNpcMemory.trim() || undefined,
                                        })
                                        setNewNpcName("")
                                        setNewNpcRole("")
                                        setNewNpcAffinity(0)
                                        setNewNpcMemory("")
                                        setShowNewNpcForm(false)
                                      } finally {
                                        setNpcBusy(false)
                                      }
                                    }}
                                  >
                                    <input
                                      type="text"
                                      value={newNpcName}
                                      onChange={(e) =>
                                        setNewNpcName(e.target.value)
                                      }
                                      placeholder="Nombre del NPC"
                                      className="h-7 rounded-none border border-border bg-background px-2 text-[11px] outline-none"
                                    />
                                    <input
                                      type="text"
                                      value={newNpcRole}
                                      onChange={(e) =>
                                        setNewNpcRole(e.target.value)
                                      }
                                      placeholder="Rol (ej. Posadero, Capitana)"
                                      className="h-7 rounded-none border border-border bg-background px-2 text-[11px] outline-none"
                                    />
                                    <div className="grid grid-cols-2 gap-1.5">
                                      <select
                                        value={newNpcAffinity}
                                        onChange={(e) =>
                                          setNewNpcAffinity(
                                            Number(e.target.value)
                                          )
                                        }
                                        className="h-7 rounded-none border border-border bg-background px-2 text-[11px] outline-none"
                                      >
                                        {[-3, -2, -1, 0, 1, 2, 3].map((val) => (
                                          <option key={val} value={val}>
                                            Afinidad {val > 0 ? `+${val}` : val}{" "}
                                            ({getNpcAffinityLabelEs(val)})
                                          </option>
                                        ))}
                                      </select>
                                      <select
                                        value={newNpcArchetype}
                                        onChange={(e) =>
                                          setNewNpcArchetype(
                                            e.target.value as NpcVoiceArchetype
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
                                      onChange={(e) =>
                                        setNewNpcMemory(e.target.value)
                                      }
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
                                    Aún no hay NPCs registrados en la memoria de
                                    esta campaña.
                                  </p>
                                ) : (
                                  <div className="flex flex-col gap-2">
                                    {npcsList.map((npc) => {
                                      const inScene =
                                        isNpcPresentInCurrentScene(
                                          npc,
                                          state,
                                          adventurePack
                                        )
                                      const affinitySign =
                                        npc.affinity > 0
                                          ? `+${npc.affinity}`
                                          : `${npc.affinity}`
                                      const voiceDraft =
                                        npcVoiceDrafts[npc.id] ??
                                        npc.voiceId ??
                                        ""
                                      const voiceChanged =
                                        voiceDraft.trim() !==
                                        (npc.voiceId ?? "").trim()
                                      const memoryDraft =
                                        npcMemoryDrafts[npc.id] ?? ""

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
                                                    <span className="rounded-none border border-success/40 bg-success/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-success uppercase">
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
                                                  disabled={
                                                    npcBusy ||
                                                    npc.affinity <= -5
                                                  }
                                                  onClick={async () => {
                                                    setNpcBusy(true)
                                                    try {
                                                      await onUpdateNpc({
                                                        npcId: npc.id,
                                                        affinityDelta: -1,
                                                      })
                                                    } finally {
                                                      setNpcBusy(false)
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
                                                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                                    : npc.affinity <= -2
                                                      ? "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                                      : "border-border bg-muted/50 text-foreground"
                                                )}
                                                title={`Afinidad ${affinitySign} (${getNpcAffinityLabelEs(npc.affinity)})`}
                                              >
                                                {affinitySign} ·{" "}
                                                {getNpcAffinityLabelEs(
                                                  npc.affinity
                                                )}
                                              </span>
                                              {onUpdateNpc && (
                                                <button
                                                  type="button"
                                                  disabled={
                                                    npcBusy || npc.affinity >= 5
                                                  }
                                                  onClick={async () => {
                                                    setNpcBusy(true)
                                                    try {
                                                      await onUpdateNpc({
                                                        npcId: npc.id,
                                                        affinityDelta: 1,
                                                      })
                                                    } finally {
                                                      setNpcBusy(false)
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

                                          {/* Casting de voz por NPC */}
                                          {onUpdateNpc && (
                                            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-1.5">
                                              <Volume2Icon className="size-3 shrink-0 text-muted-foreground" />
                                              <select
                                                value={
                                                  npc.voiceArchetype ??
                                                  "merchant"
                                                }
                                                disabled={npcBusy}
                                                onChange={async (e) => {
                                                  setNpcBusy(true)
                                                  try {
                                                    await onUpdateNpc({
                                                      npcId: npc.id,
                                                      voiceArchetype: e.target
                                                        .value as NpcVoiceArchetype,
                                                    })
                                                  } finally {
                                                    setNpcBusy(false)
                                                  }
                                                }}
                                                className="h-6 rounded-none border border-border bg-background px-1.5 text-[10px] outline-none"
                                              >
                                                {VOICE_ARCHETYPES.map(
                                                  (arch) => (
                                                    <option
                                                      key={arch.id}
                                                      value={arch.id}
                                                    >
                                                      {arch.labelEs}
                                                    </option>
                                                  )
                                                )}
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
                                                    setNpcBusy(true)
                                                    try {
                                                      await onUpdateNpc({
                                                        npcId: npc.id,
                                                        voiceId:
                                                          voiceDraft.trim(),
                                                      })
                                                    } finally {
                                                      setNpcBusy(false)
                                                    }
                                                  }}
                                                  className="h-6 rounded-none px-2 text-[10px]"
                                                >
                                                  Guardar voz
                                                </Button>
                                              )}
                                            </div>
                                          )}

                                          {/* Recuerdos cortos del NPC */}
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
                                                        setNpcBusy(true)
                                                        try {
                                                          await onUpdateNpc({
                                                            npcId: npc.id,
                                                            removeMemory: mem,
                                                          })
                                                        } finally {
                                                          setNpcBusy(false)
                                                        }
                                                      }}
                                                      className="shrink-0 text-muted-foreground hover:text-rose-500"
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
                                                e.preventDefault()
                                                const cleanMem =
                                                  memoryDraft.trim()
                                                if (!cleanMem || npcBusy) return
                                                setNpcBusy(true)
                                                try {
                                                  await onUpdateNpc({
                                                    npcId: npc.id,
                                                    addMemory: cleanMem,
                                                  })
                                                  setNpcMemoryDrafts(
                                                    (prev) => ({
                                                      ...prev,
                                                      [npc.id]: "",
                                                    })
                                                  )
                                                } finally {
                                                  setNpcBusy(false)
                                                }
                                              }}
                                            >
                                              <input
                                                type="text"
                                                value={memoryDraft}
                                                onChange={(e) =>
                                                  setNpcMemoryDrafts(
                                                    (prev) => ({
                                                      ...prev,
                                                      [npc.id]: e.target.value,
                                                    })
                                                  )
                                                }
                                                placeholder="Añadir recuerdo corto..."
                                                maxLength={180}
                                                className="h-6 flex-1 rounded-none border border-border bg-background px-1.5 text-[10px] outline-none"
                                              />
                                              <Button
                                                type="submit"
                                                size="sm"
                                                variant="outline"
                                                disabled={
                                                  npcBusy || !memoryDraft.trim()
                                                }
                                                className="h-6 rounded-none px-1.5 text-[10px]"
                                              >
                                                <PlusIcon className="size-2.5" />
                                              </Button>
                                            </form>
                                          )}
                                        </div>
                                      )
                                    })}
                                  </div>
                                )}
                              </div>
                            </details>
                          )
                        })()}

                        {/* 4. Finales alternativos (colapsado por defecto) */}
                        {progress && unlockedAltEndings.length > 0 && (
                          <details className="hud-accordion group rounded-none border border-border bg-card/85">
                            <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground select-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                              <span className="flex min-w-0 items-center gap-1.5">
                                <ChevronRightIcon
                                  className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                                  aria-hidden="true"
                                />
                                <span className="truncate font-serif text-[13px] font-semibold">
                                  Finales alternativos
                                </span>
                              </span>
                              <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                                {progress.discoveredCount}/{progress.totalClues}{" "}
                                pistas
                              </span>
                            </summary>
                            <div className="flex flex-col gap-1.5 border-t border-border p-3">
                              {unlockedAltEndings.map((ending) => (
                                <div
                                  key={ending.id}
                                  className="rounded-none border border-l-2 border-emerald-500/35 border-l-emerald-500 bg-emerald-500/10 px-2.5 py-1.5 text-[10.5px] text-foreground"
                                >
                                  <div className="flex items-center justify-between gap-2 font-medium">
                                    <span className="inline-flex items-center gap-1.5">
                                      <CheckCircle2Icon className="size-3 text-emerald-600 dark:text-emerald-400" />
                                      {ending.titleEs}
                                    </span>
                                    <span className="font-mono text-[9.5px] text-emerald-700 dark:text-emerald-300">
                                      DESBLOQUEADO
                                    </span>
                                  </div>
                                  <p className="mt-1 text-[10px] leading-snug opacity-90">
                                    {ending.summaryEs}
                                  </p>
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
                        )}
                      </div>
                    )
                  })()}

                {/* Contenido de la pestaña Registro (eventos públicos en lenguaje natural) */}
                {effectiveDiarioSubTab === "registro" && (
                  <EventLog events={events} characters={state.characters} />
                )}

                {/* Contenido de la pestaña Log & Rollback (solo modo Dev) */}
                {effectiveDiarioSubTab === "log" && showDevEventLog && (
                  <section className="flex flex-col gap-2 rounded-none border border-border bg-card/85 p-3">
                    <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                      <h3 className="text-sm font-semibold">
                        Historial (event_log)
                      </h3>
                      {isHost && activeEvents.length > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 rounded-none text-[11px]"
                          onClick={() => {
                            playSound("navigation.backward")
                            void onRollback(0)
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
                                  {ev.source === "player-declared"
                                    ? "papel"
                                    : "motor"}{" "}
                                  · {ev.actor}
                                </div>
                              </div>
                              {isHost && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 rounded-none px-2 text-[11px]"
                                  onClick={() => {
                                    playSound("navigation.backward")
                                    void onRollback(ev.seq)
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
              )
            })()}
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

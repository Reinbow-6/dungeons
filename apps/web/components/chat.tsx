"use client"

import { useChat } from "@ai-sdk/react"
import {
  AGUAS_QUIETAS_PACK,
  getAdventureProgress,
  type AdventurePack,
  type Character,
  type Combatant,
  type GameEvent,
  type GameState,
} from "@dungeons/rules"
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithToolCalls,
} from "ai"
import { PauseIcon, XIcon } from "lucide-react"
import * as React from "react"

import { useAuthAccess } from "@/components/auth-dialog"
import { ChatMessage } from "@/components/chat-message"
import { AppSidebar } from "@/components/game/app-sidebar"
import { ChatHeader } from "@/components/game/chat-header"
import { CombatActionBar } from "@/components/game/combat-action-bar"
import { CombatRibbon } from "@/components/game/combat-ribbon"
import { ContextMeter } from "@/components/game/context-meter"
import { EpilogueCard } from "@/components/game/epilogue-card"
import { GameSidebar } from "@/components/game/game-sidebar"
import { HybridCheckCard } from "@/components/game/hybrid-check-card"
import { LibraryDialog, type LibraryTab } from "@/components/game/library-dialog"
import { JoinRoomDialog, RoomManageDialog } from "@/components/game/room-dialog"
import { type BoardClientAction } from "@/components/game/tactical-board"
import { TensionMeter } from "@/components/game/tension-meter"
import { extractTurnOutcomeSummary } from "@/components/game/tool-parts"
import { WelcomeScreen } from "@/components/game/welcome-screen"
import { PromptForm, type PromptFormHandle } from "@/components/prompt-form"
import { QuestionCard } from "@/components/question-card"
import { StatusIcon } from "@/components/status-icon"
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider"
import { pushToast } from "@/components/ui/toaster"
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace"
import { useCampaignActions } from "@/hooks/use-campaign-actions"
import { useRoomActions } from "@/hooks/use-room-actions"
import { useRoomSync } from "@/hooks/use-room-sync"
import { useTtsPlayer } from "@/hooks/use-tts-player"
import type { AdventurePackSummary } from "@/lib/game/adventure-packs"
import {
  buildCancelledDeclareCheckOutput,
  buildSeqMapFromApiMessages,
  extractAssistantSpeechText,
  extractMaxSeqFromParts,
  getSidebarServerSnapshot,
  getSidebarSnapshot,
  hasFailedResolutionInParts,
  shouldAutoSendInteractiveTurn,
  subscribeSidebarPrefs,
  writeSidebarPrefs,
  type CampaignApiPayload,
  type PausedQueueDraft,
  type WorkspaceSurface,
} from "@/lib/game/chat-helpers"
import { formatGameEventToast } from "@/lib/game/event-toast"
import {
  buildCombatantHandle,
  getMentionCandidates,
} from "@/lib/game/direct-commands"
import {
  formatGroupRoundMessage,
  formatSingleActorMessage,
} from "@/lib/game/party-messages"
import {
  canActInCombat,
  canControlActor,
  getActorOwnerMember,
  isCampaignHost,
  isRemoteRoomActive,
  type RoomState,
} from "@/lib/game/permissions"
import { formatTypingLabel } from "@/lib/game/typing-presence"
import type { CharacterPresetInfo } from "@/lib/game/presets"
import type {
  CampaignSummary,
  SavedCharacterItem,
  SessionSummaryItem,
  StoredMemoryFact,
} from "@/lib/game/store"
import {
  DEFAULT_MODEL,
  GUEST_DEFAULT_MODEL,
  type GatewayModel,
  type ReasoningEffort,
} from "@/lib/models"
import type { NarrativeStyle } from "@/lib/ai/narrative-style"
import {
  buildSpeakerVoiceMap,
  useAppSettings,
} from "@/lib/settings/app-settings"
import { type ChatUIMessage } from "@/tools"

/**
 * El transport de `useChat` propaga el cuerpo crudo del error del servidor
 * (`{"error":"...","code":"..."}`). Mostramos solo el mensaje legible.
 */
function describeChatError(rawMessage: string): string {
  const match = rawMessage.match(/\{[\s\S]*\}/)
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as { error?: unknown; messageEs?: unknown }
      const message =
        typeof parsed.error === "string"
          ? parsed.error
          : typeof parsed.messageEs === "string"
            ? parsed.messageEs
            : null
      if (message) return message
    } catch {
      // Cuerpo no JSON: se muestra el mensaje original.
    }
  }
  return rawMessage
}

function LiveTurnStatus({ status }: { status: "submitted" | "streaming" }) {
  const [tenths, setTenths] = React.useState(0)

  React.useEffect(() => {
    const startedAt = Date.now()
    const id = setInterval(() => {
      setTenths(Math.floor((Date.now() - startedAt) / 100))
    }, 100)
    return () => {
      clearInterval(id)
    }
  }, [])

  return (
    <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
      <div className="flex items-center gap-2">
        <span className="size-1.5 animate-pulse rounded-full bg-primary" />
        <span>
          {status === "submitted"
            ? "El DM está resolviendo reglas y pensando…"
            : "Narrando escena…"}
        </span>
      </div>
      <span className="font-mono text-[11px] tabular-nums">
        {(tenths / 10).toFixed(1)}s
      </span>
    </div>
  )
}

export function Chat({ models }: { models: GatewayModel[] }) {
  const access = useAuthAccess()
  const { settings, updateSettings } = useAppSettings()

  const [campaignId, setCampaignId] = React.useState<string | null>(null)
  const campaignIdRef = React.useRef<string | null>(null)
  const ensuringCampaignRef = React.useRef<Promise<string | null> | null>(null)
  const [sessionNumber, setSessionNumber] = React.useState<number>(1)
  const [adventurePack, setAdventurePack] =
    React.useState<AdventurePack | null>(null)
  const [adventurePacks, setAdventurePacks] = React.useState<
    AdventurePackSummary[]
  >([])
  const [savedCharacters, setSavedCharacters] = React.useState<
    SavedCharacterItem[]
  >([])
  const [libraryOpen, setLibraryOpen] = React.useState(false)
  const [libraryTab, setLibraryTab] = React.useState<LibraryTab>("characters")
  const [selectedAdventureId, setSelectedAdventureId] =
    React.useState<string>("aguas-quietas")
  const [gameState, setGameState] = React.useState<GameState | null>(null)
  const [events, setEvents] = React.useState<GameEvent[]>([])
  const [sessionSummaries, setSessionSummaries] = React.useState<
    SessionSummaryItem[]
  >([])
  const [memoryFacts, setMemoryFacts] = React.useState<StoredMemoryFact[]>([])
  const { playSound } = useSensoryUI()
  const speakerVoices = React.useMemo(
    () => buildSpeakerVoiceMap(gameState?.npcs, settings.ttsVoiceCast),
    [gameState?.npcs, settings.ttsVoiceCast]
  )
  const effectiveTtsVoice =
    settings.ttsVoice === "default"
      ? settings.ttsVoiceCast.narrator
      : settings.ttsVoice
  const ttsPlayer = useTtsPlayer({
    model: settings.ttsModel,
    voice: effectiveTtsVoice,
    speed: settings.ttsSpeed,
    speakerVoices,
  })
  const [presets, setPresets] = React.useState<CharacterPresetInfo[]>([])
  const [messageSeqMap, setMessageSeqMap] = React.useState<
    Record<string, number>
  >({})
  const [rollingBackSeq, setRollingBackSeq] = React.useState<number | null>(
    null
  )
  const [seedingIntro, setSeedingIntro] = React.useState(false)
  const [streamingIntroId, setStreamingIntroId] = React.useState<string | null>(
    null
  )
  const promptFormRef = React.useRef<PromptFormHandle | null>(null)
  // Preferencias del workbench (rail izquierdo + superficie derecha)
  const sidebarPrefs = React.useSyncExternalStore(
    subscribeSidebarPrefs,
    getSidebarSnapshot,
    getSidebarServerSnapshot
  )
  const sidebarOpen = sidebarPrefs.hudOpen
  const leftNavCollapsed = sidebarPrefs.leftNavCollapsed
  const activeSurface: WorkspaceSurface = sidebarPrefs.rightSurface ?? "ficha"
  const rightWidth = sidebarPrefs.rightWidth
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false)
  const [rightExpanded, setRightExpanded] = React.useState(false)
  const [boardBusy, setBoardBusy] = React.useState(false)
  const [selectedTargetId, setSelectedTargetId] = React.useState<string | null>(
    null
  )
  const setSidebarOpen = React.useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      writeSidebarPrefs((prev) => ({
        ...prev,
        hudOpen: typeof value === "function" ? value(prev.hudOpen) : value,
      }))
    },
    []
  )
  const setLeftNavCollapsed = React.useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      writeSidebarPrefs((prev) => ({
        ...prev,
        leftNavCollapsed:
          typeof value === "function" ? value(prev.leftNavCollapsed) : value,
      }))
    },
    []
  )
  const selectRightSurface = React.useCallback((surface: WorkspaceSurface) => {
    writeSidebarPrefs((prev) => {
      const sameSurfaceOpen = prev.hudOpen && prev.rightSurface === surface
      if (sameSurfaceOpen) {
        return { ...prev, hudOpen: false }
      }
      return {
        ...prev,
        hudOpen: true,
        rightSurface: surface,
      }
    })
  }, [])
  const [campaignsList, setCampaignsList] = React.useState<CampaignSummary[]>(
    []
  )
  const [loadingCampaigns, setLoadingCampaigns] = React.useState(false)
  const [selectedActorId, setSelectedActorId] = React.useState<string | null>(
    null
  )
  const [pausedMode, setPausedMode] = React.useState(false)
  const [pausedQueue, setPausedQueue] = React.useState<PausedQueueDraft[]>([])
  const [roomState, setRoomState] = React.useState<RoomState | null>(null)
  const [roomDialogOpen, setRoomDialogOpen] = React.useState(false)
  const [joinDialogOpen, setJoinDialogOpen] = React.useState(false)
  const [joinInitialCode, setJoinInitialCode] = React.useState("")
  const [hostOverrideActive, setHostOverrideActive] = React.useState(false)
  const [advancingCombatTurn, setAdvancingCombatTurn] = React.useState(false)
  const [validatingDeclareCheck, setValidatingDeclareCheck] =
    React.useState(false)
  const [answeringQuestion, setAnsweringQuestion] = React.useState<{
    toolCallId: string
    part: Extract<
      ChatUIMessage["parts"][number],
      { type: "tool-ask_user"; state: "input-available" }
    >
    errorEs: string | null
  } | null>(null)
  const answeringQuestionRef = React.useRef(answeringQuestion)
  React.useEffect(() => {
    answeringQuestionRef.current = answeringQuestion
  }, [answeringQuestion])
  const [welcomeResetKey, setWelcomeResetKey] = React.useState(0)

  const isHost = isCampaignHost(roomState)
  const isRemote = isRemoteRoomActive(roomState)

  const playSoundRef = React.useRef(playSound)
  React.useEffect(() => {
    playSoundRef.current = playSound
  }, [playSound])

  const ttsAutoPlayRef = React.useRef({
    enabled:
      access.tier === "whitelisted" &&
      settings.ttsEnabled &&
      settings.ttsAutoPlay,
    model: settings.ttsModel,
    voice: effectiveTtsVoice,
    speed: settings.ttsSpeed,
    speak: ttsPlayer.speak,
  })
  React.useEffect(() => {
    ttsAutoPlayRef.current = {
      enabled:
        access.tier === "whitelisted" &&
        settings.ttsEnabled &&
        settings.ttsAutoPlay,
      model: settings.ttsModel,
      voice: effectiveTtsVoice,
      speed: settings.ttsSpeed,
      speak: ttsPlayer.speak,
    }
  }, [
    access.tier,
    settings.ttsEnabled,
    settings.ttsAutoPlay,
    settings.ttsModel,
    effectiveTtsVoice,
    settings.ttsSpeed,
    ttsPlayer.speak,
  ])

  const sharedHostModelId = React.useMemo(() => {
    if (!isRemote || roomState?.settings?.shareHostModel !== true) return null
    const configured = roomState.settings.modelId
    if (configured && models.some((item) => item.id === configured)) {
      return configured
    }
    return (
      models.find((item) => item.id === DEFAULT_MODEL)?.id ?? DEFAULT_MODEL
    )
  }, [isRemote, models, roomState?.settings?.modelId, roomState?.settings?.shareHostModel])

  const lockedModelIds = React.useMemo(() => {
    if (access.tier === "guest") {
      return new Set(
        models
          .filter(
            (item) =>
              item.accessTier === "whitelisted" &&
              item.id !== sharedHostModelId
          )
          .map((item) => item.id)
      )
    }
    return new Set<string>()
  }, [access.tier, models, sharedHostModelId])

  const effectiveModel = React.useMemo(() => {
    const selected = models.find((item) => item.id === settings.textModel)
    if (access.tier === "guest") {
      if (sharedHostModelId) {
        return sharedHostModelId
      }
      if (selected && selected.accessTier === "free") {
        return selected.id
      }
      return (
        models.find((item) => item.id === GUEST_DEFAULT_MODEL)?.id ??
        models.find((item) => item.accessTier === "free")?.id ??
        GUEST_DEFAULT_MODEL
      )
    }
    if (selected) {
      return selected.id
    }
    return (
      models.find((item) => item.id === DEFAULT_MODEL)?.id ??
      models[0]?.id ??
      DEFAULT_MODEL
    )
  }, [access.tier, models, settings.textModel, sharedHostModelId])

  const roomReasoningEffort = roomState?.settings?.reasoningEffort
  const effectiveReasoningEffort: ReasoningEffort =
    isRemote &&
    !isHost &&
    roomState?.settings?.shareHostModel === true &&
    (roomReasoningEffort === "none" ||
      roomReasoningEffort === "low" ||
      roomReasoningEffort === "medium" ||
      roomReasoningEffort === "high")
      ? roomReasoningEffort
      : settings.reasoningEffort

  const [transportBundle] = React.useState(() => {
    let currentBody: {
      model: string
      campaignId: string | null
      reasoningEffort: ReasoningEffort
      activeActorId?: string | null
      clientStateVersion?: number
      hostOverride?: boolean
      narrativeStyle?: NarrativeStyle
    } = {
      model: GUEST_DEFAULT_MODEL,
      campaignId: null,
      reasoningEffort: "none",
      activeActorId: null,
    }
    return {
      updateBody(next: {
        model: string
        campaignId: string | null
        reasoningEffort: ReasoningEffort
        activeActorId?: string | null
        clientStateVersion?: number
        hostOverride?: boolean
        narrativeStyle?: NarrativeStyle
      }) {
        currentBody = next
      },
      transport: new DefaultChatTransport({
        api: "/api/chat",
        body: () => currentBody,
      }),
    }
  })

  const partyChars = React.useMemo(
    () => (gameState ? Object.values(gameState.characters) : []),
    [gameState]
  )

  const combatActivePcId = React.useMemo(() => {
    if (!gameState?.combat?.active) return null
    const current = gameState.combat.combatants[gameState.combat.turnIndex]
    if (!current || current.kind !== "pc") return null
    const pcId = current.actorId ?? current.id
    return gameState.characters[pcId] ? pcId : null
  }, [gameState])

  const isPcDead = React.useCallback(
    (char: GameState["characters"][string]) =>
      char.hp.current <= 0 && (char.deathSaves?.failures ?? 0) >= 3,
    []
  )
  const isPcStableUnconscious = React.useCallback(
    (char: GameState["characters"][string]) =>
      char.hp.current <= 0 &&
      !isPcDead(char) &&
      Boolean(char.deathSaves?.stable),
    [isPcDead]
  )

  const activeChar = React.useMemo(() => {
    if (!gameState || partyChars.length === 0) return undefined
    if (selectedActorId && gameState.characters[selectedActorId]) {
      return gameState.characters[selectedActorId]
    }
    if (combatActivePcId && gameState.characters[combatActivePcId]) {
      return gameState.characters[combatActivePcId]
    }
    return (
      partyChars.find((c) => !isPcDead(c) && c.hp.current > 0) ??
      partyChars.find((c) => !isPcDead(c)) ??
      partyChars[0]
    )
  }, [combatActivePcId, gameState, isPcDead, partyChars, selectedActorId])

  const activeActorId = activeChar?.id ?? null
  const actionActorId =
    isRemote && !isHost
      ? roomState?.myActorId && gameState?.characters[roomState.myActorId]
        ? roomState.myActorId
        : null
      : activeActorId

  React.useEffect(() => {
    transportBundle.updateBody({
      model: effectiveModel,
      campaignId,
      reasoningEffort: effectiveReasoningEffort,
      narrativeStyle: settings.narrativeStyle,
      activeActorId: actionActorId,
      ...(roomState ? { clientStateVersion: roomState.stateVersion } : {}),
      ...(hostOverrideActive ? { hostOverride: true } : {}),
    })
  }, [
    transportBundle,
    effectiveModel,
    campaignId,
    effectiveReasoningEffort,
    settings.narrativeStyle,
    actionActorId,
    roomState,
    hostOverrideActive,
  ])

  const actionActorIdRef = React.useRef(actionActorId)
  React.useEffect(() => {
    actionActorIdRef.current = actionActorId
  }, [actionActorId])

  const fetchCampaignsList = React.useCallback(async () => {
    setLoadingCampaigns(true)
    try {
      const res = await fetch("/api/game/campaigns?list=1&limit=20")
      if (!res.ok) return
      const data = (await res.json()) as { items?: CampaignSummary[] }
      if (Array.isArray(data.items)) {
        setCampaignsList(data.items)
      }
    } finally {
      setLoadingCampaigns(false)
    }
  }, [])

  const fetchAdventurePacks = React.useCallback(async () => {
    try {
      const res = await fetch("/api/game/packs")
      if (!res.ok) return
      const data = (await res.json()) as { items?: AdventurePackSummary[] }
      if (Array.isArray(data.items)) {
        setAdventurePacks(data.items)
      }
    } catch {
      // Non-fatal pack list fetch
    }
  }, [])

  const fetchSavedCharacters = React.useCallback(async () => {
    try {
      const res = await fetch("/api/game/characters")
      if (!res.ok) return
      const data = (await res.json()) as { items?: SavedCharacterItem[] }
      if (Array.isArray(data.items)) {
        setSavedCharacters(data.items)
      }
    } catch {
      // Non-fatal saved character list fetch
    }
  }, [])

  const handleImportCharacter = React.useCallback(
    async (
      rawCharacter: unknown
    ): Promise<{ ok: boolean; errorEs?: string }> => {
      try {
        const res = await fetch("/api/game/characters", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(rawCharacter),
        })
        const data = (await res.json()) as {
          ok?: boolean
          item?: SavedCharacterItem
          messageEs?: string
          errors?: string[]
        }
        if (!res.ok || !data.ok) {
          const detail = data.errors?.[0]
          return {
            ok: false,
            errorEs: detail
              ? `${data.messageEs ?? "Personaje inválido"} (${detail})`
              : (data.messageEs ?? "No se pudo guardar el personaje."),
          }
        }
        await fetchSavedCharacters()
        return { ok: true }
      } catch {
        return { ok: false, errorEs: "Error de red al guardar el personaje." }
      }
    },
    [fetchSavedCharacters]
  )

  const handleSaveCharacterToLibrary = React.useCallback(
    async (character: Character) => {
      const res = await handleImportCharacter({ character })
      if (res.ok) {
        playSound("notification.success")
        pushToast({
          title: "Personaje guardado en biblioteca",
          description: `${character.name} (Nv. ${character.level}) listo para usar en otras mesas.`,
          tone: "emerald",
        })
      } else {
        playSound("notification.warning")
        pushToast({
          title: "No se pudo guardar en biblioteca",
          description: res.errorEs,
          tone: "rose",
        })
      }
    },
    [handleImportCharacter, playSound]
  )

  const handleDeleteSavedCharacter = React.useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const res = await fetch(
          `/api/game/characters?id=${encodeURIComponent(id)}`,
          { method: "DELETE" }
        )
        if (!res.ok) return false
        await fetchSavedCharacters()
        return true
      } catch {
        return false
      }
    },
    [fetchSavedCharacters]
  )

  const {
    messages,
    setMessages,
    sendMessage,
    regenerate,
    status,
    stop,
    error,
    clearError,
    addToolOutput,
  } = useChat<ChatUIMessage>({
    transport: transportBundle.transport,
    sendAutomaticallyWhen: ({ messages: currentMessages }) =>
      shouldAutoSendInteractiveTurn(currentMessages) &&
      lastAssistantMessageIsCompleteWithToolCalls({
        messages: currentMessages,
      }),
  })

  const lastToastedSeqRef = React.useRef<number | null>(null)
  const emptyTurnWarnedRef = React.useRef<string | null>(null)

  // Turno del DM que termina sin narración ni tools (modelos con reasoning que
  // agotan el presupuesto de tokens): avisamos en vez de dejar el hilo mudo.
  React.useEffect(() => {
    if (status === "streaming" || status === "submitted") return
    const last = messages.at(-1)
    if (!last || last.role !== "assistant") return
    if (emptyTurnWarnedRef.current === last.id) return
    const hasText = last.parts.some(
      (part) => part.type === "text" && part.text.trim().length > 0
    )
    const hasToolPart = last.parts.some((part) => part.type.startsWith("tool-"))
    if (hasText || hasToolPart) return
    emptyTurnWarnedRef.current = last.id
    pushToast({
      title: "El DM no completó el turno",
      description:
        "No llegó narración (el modelo gastó el presupuesto en razonamiento). Reintentá o cambiá de modelo.",
      tone: "amber",
    })
  }, [messages, status])

  const notifyNewEvents = React.useCallback(
    (
      nextEvents: readonly GameEvent[],
      silent = false,
      resetWatermark = false
    ) => {
      const maxSeq = nextEvents.reduce(
        (max, ev) => (ev.seq > max ? ev.seq : max),
        0
      )
      if (resetWatermark) {
        lastToastedSeqRef.current = maxSeq
        return
      }
      if (silent || lastToastedSeqRef.current === null) {
        lastToastedSeqRef.current =
          lastToastedSeqRef.current === null
            ? maxSeq
            : Math.max(lastToastedSeqRef.current, maxSeq)
        return
      }
      const prevSeq = lastToastedSeqRef.current
      const fresh = nextEvents.filter(
        (ev) =>
          ev.revertedByEventId === null &&
          ev.seq > prevSeq &&
          ev.type !== "BOARD_TOKEN_MOVED" &&
          ev.type !== "BOARD_UPDATED"
      )
      lastToastedSeqRef.current = Math.max(prevSeq, maxSeq)
      for (const ev of fresh.slice(-3)) {
        pushToast(formatGameEventToast(ev))
      }
    },
    []
  )

  const messagesRef = React.useRef(messages)
  React.useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  React.useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      const target = event.target
      const isTyping =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")

      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "b" &&
        !isTyping
      ) {
        event.preventDefault()
        setLeftNavCollapsed((prev) => !prev)
        playSoundRef.current("interaction.subtle")
        return
      }

      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        const key = event.key.toLowerCase()
        if (key === "h") {
          if (messagesRef.current.length === 0) return
          event.preventDefault()
          const next = !getSidebarSnapshot().hudOpen
          setSidebarOpen(next)
          if (!next) setRightExpanded(false)
          playSoundRef.current(next ? "overlay.open" : "overlay.close")
          return
        }
        if (key === "c") {
          event.preventDefault()
          setMobileNavOpen((prev) => !prev)
          setLeftNavCollapsed(false)
          void fetchCampaignsList()
          void fetchAdventurePacks()
          return
        }
        if (key === "1" || key === "2" || key === "3" || key === "4" || key === "b") {
          if (messagesRef.current.length === 0) return
          event.preventDefault()
          const targetSurface: WorkspaceSurface =
            key === "1"
              ? "ficha"
              : key === "2"
                ? "diario"
                : key === "4"
                  ? "registro"
                  : "tablero"
          selectRightSurface(targetSurface)
          playSoundRef.current("navigation.tab")
          return
        }
      }

      if (event.key === "Escape" && !event.defaultPrevented) {
        if (rightExpanded) {
          setRightExpanded(false)
          return
        }
        const current = getSidebarSnapshot()
        if (current.hudOpen) {
          playSoundRef.current("overlay.close")
          setSidebarOpen(false)
        }
        setMobileNavOpen(false)
      }
    }
    window.addEventListener("keydown", handleShortcut)
    return () => {
      window.removeEventListener("keydown", handleShortcut)
    }
  }, [
    fetchAdventurePacks,
    fetchCampaignsList,
    rightExpanded,
    selectRightSurface,
    setLeftNavCollapsed,
    setSidebarOpen,
  ])

  const lastCombatTurnKeyRef = React.useRef<string | null>(null)

  const applyCampaignPayload = React.useCallback(
    (
      data: CampaignApiPayload,
      restoreMessages = false,
      silentEvents = restoreMessages,
      options?: { incremental?: boolean }
    ) => {
      const campaignChanged = campaignIdRef.current !== data.campaignId
      campaignIdRef.current = data.campaignId
      setCampaignId(data.campaignId)
      setSessionNumber(data.sessionNumber ?? 1)
      if ("adventurePack" in data && data.adventurePack) {
        setAdventurePack(data.adventurePack)
      }
      if ("room" in data) {
        setRoomState(data.room ?? null)
      }
      setGameState(data.state)
      if (options?.incremental && !campaignChanged) {
        if (data.events.length > 0) {
          setEvents((prev) => {
            const bySeq = new Map(prev.map((e) => [e.seq, e]))
            for (const ev of data.events) {
              bySeq.set(ev.seq, ev)
            }
            return Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq)
          })
          notifyNewEvents(data.events, silentEvents, false)
        }
      } else {
        setEvents(data.events)
        notifyNewEvents(data.events, silentEvents, campaignChanged)
      }
      setSessionSummaries(data.sessionSummaries ?? [])
      setMemoryFacts(data.memoryFacts ?? [])
      if (Array.isArray(data.presets)) {
        setPresets(data.presets)
      }

      if (data.room && data.room.myRole !== "owner" && data.room.myActorId) {
        if (data.state?.characters[data.room.myActorId]) {
          setSelectedActorId(data.room.myActorId)
        }
      } else if (data.state?.combat?.active) {
        const turnKey = `${data.state.combat.round}:${data.state.combat.turnIndex}`
        const activeC =
          data.state.combat.combatants[data.state.combat.turnIndex]
        if (turnKey !== lastCombatTurnKeyRef.current) {
          lastCombatTurnKeyRef.current = turnKey
          if (activeC?.kind === "pc") {
            const pcId = activeC.actorId ?? activeC.id
            if (data.state.characters[pcId]) {
              setSelectedActorId(pcId)
            }
          }
        }
      } else {
        lastCombatTurnKeyRef.current = null
      }
      if (restoreMessages) {
        setMessages(
          data.messages.map((m) => ({
            id: m.id,
            role: m.role,
            parts: m.parts,
          }))
        )
        setMessageSeqMap(buildSeqMapFromApiMessages(data.messages))
      } else {
        const current = messagesRef.current
        if (current.length > 0 && current.length === data.messages.length) {
          const allRolesMatch = current.every(
            (clientMsg, i) => clientMsg.role === data.messages[i]?.role
          )
          const hasIdMismatch =
            allRolesMatch &&
            current.some(
              (clientMsg, i) => clientMsg.id !== data.messages[i]?.id
            )
          if (hasIdMismatch) {
            setMessages((prev) => {
              if (prev.length !== data.messages.length) return prev
              const rolesMatch = prev.every(
                (msg, i) => msg.role === data.messages[i]?.role
              )
              if (!rolesMatch) return prev
              return prev.map((msg, i) => {
                const serverId = data.messages[i]?.id
                return serverId && msg.id !== serverId
                  ? { ...msg, id: serverId }
                  : msg
              })
            })
          }
          setMessageSeqMap((prev) => {
            const next = { ...prev }
            for (let i = 0; i < current.length; i += 1) {
              const clientMsg = current[i]
              const serverMsg = data.messages[i]
              if (
                clientMsg &&
                serverMsg &&
                clientMsg.role === serverMsg.role &&
                typeof serverMsg.eventSeq === "number"
              ) {
                next[serverMsg.id] = serverMsg.eventSeq
                if (clientMsg.id !== serverMsg.id) {
                  next[clientMsg.id] = serverMsg.eventSeq
                }
              }
            }
            return next
          })
        }
      }
    },
    [notifyNewEvents, setMessages]
  )

  const lastSubmittedPromptRef = React.useRef<string | null>(null)
  const errorRef = React.useRef(error)
  React.useEffect(() => {
    errorRef.current = error
  }, [error])

  const resetToEmptyCampaign = React.useCallback(() => {
    campaignIdRef.current = null
    lastCombatTurnKeyRef.current = null
    lastToastedSeqRef.current = null
    lastSubmittedPromptRef.current = null
    clearError()
    setCampaignId(null)
    setSessionNumber(1)
    setAdventurePack(null)
    setRoomState(null)
    setHostOverrideActive(false)
    setGameState(null)
    setEvents([])
    setSessionSummaries([])
    setMemoryFacts([])
    setMessages([])
    setMessageSeqMap({})
    setSelectedActorId(null)
    setPausedMode(false)
    setPausedQueue([])
    setRollingBackSeq(null)
    setStreamingIntroId(null)
    setValidatingDeclareCheck(false)
    setAnsweringQuestion(null)
    transportBundle.updateBody({
      model: effectiveModel,
      campaignId: null,
      reasoningEffort: settings.reasoningEffort,
      activeActorId: null,
    })
  }, [clearError, effectiveModel, setMessages, settings.reasoningEffort, transportBundle])

  const handleGoToWelcome = React.useCallback(() => {
    resetToEmptyCampaign()
    setSidebarOpen(false)
    setRightExpanded(false)
    setMobileNavOpen(false)
    setWelcomeResetKey((prev) => prev + 1)
    void fetchCampaignsList()
    void fetchAdventurePacks()
    void fetchSavedCharacters()
  }, [
    fetchAdventurePacks,
    fetchCampaignsList,
    fetchSavedCharacters,
    resetToEmptyCampaign,
    setSidebarOpen,
  ])

  const handleRoomSyncedCampaign = React.useCallback(
    (data: CampaignApiPayload, meta?: { incremental: boolean }) => {
      applyCampaignPayload(data, true, false, meta)
    },
    [applyCampaignPayload]
  )

  const handleRoomRemoved = React.useCallback(() => {
    pushToast({
      title: "Fuiste desconectado de la sala",
      description: "La campaña fue cerrada, eliminada o dejaste la sala.",
      tone: "amber",
    })
    resetToEmptyCampaign()
    void fetchCampaignsList()
  }, [fetchCampaignsList, resetToEmptyCampaign])

  const {
    onlineMemberIds,
    realtimeConnected,
    remoteDmBusy,
    remoteDmBusyActorId,
    typingPeers,
    syncNow,
    notifyPeers,
    notifyTyping,
  } = useRoomSync<CampaignApiPayload>({
    campaignId,
    room: roomState,
    isLocalBusy:
      status === "submitted" ||
      status === "streaming" ||
      validatingDeclareCheck,
    logHeadSeq: events.at(-1)?.seq ?? gameState?.lastSeq ?? 0,
    hasAdventurePack: Boolean(adventurePack),
    onSyncedCampaign: handleRoomSyncedCampaign,
    onRoomRemoved: handleRoomRemoved,
  })

  const handleRemoveQueuedAction = React.useCallback(
    async (entryId: string) => {
      if (!campaignId) return
      try {
        const res = await fetch("/api/game/rooms/queue", {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ campaignId, entryId }),
        })
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean
          messageEs?: string
          stateVersion?: number
        } | null
        if (!res.ok) {
          pushToast({
            title: "No se pudo quitar la acción",
            description:
              data?.messageEs ??
              (res.status === 409
                ? "La acción ya fue enviada al DM."
                : "Intentá de nuevo en unos segundos."),
            tone: res.status === 409 ? "amber" : "rose",
          })
        } else {
          playSound("interaction.tap")
        }
        await syncNow(true)
        if (typeof data?.stateVersion === "number") {
          notifyPeers({ reason: "room_sync", version: data.stateVersion })
        }
      } catch {
        pushToast({
          title: "No se pudo quitar la acción",
          description: "Revisá la conexión e intentá de nuevo.",
          tone: "rose",
        })
      }
    },
    [campaignId, notifyPeers, playSound, syncNow]
  )

  React.useEffect(() => {
    let cancelled = false
    async function bootstrapCampaign() {
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search)
        const joinParam = params.get("join")?.trim()
        if (joinParam) {
          setJoinInitialCode(joinParam)
          setJoinDialogOpen(true)
          params.delete("join")
          const nextSearch = params.toString()
          const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`
          window.history.replaceState(null, "", nextUrl)
        }
      }

      const [listRes, packsRes, charsRes] = await Promise.all([
        fetch("/api/game/campaigns?list=1&limit=20"),
        fetch("/api/game/packs"),
        fetch("/api/game/characters"),
      ])
      if (listRes.ok && !cancelled) {
        const listData = (await listRes.json()) as {
          items?: CampaignSummary[]
          presets?: CharacterPresetInfo[]
        }
        if (Array.isArray(listData.items)) {
          setCampaignsList(listData.items)
        }
        if (Array.isArray(listData.presets)) {
          setPresets(listData.presets)
        }
      }
      if (packsRes.ok && !cancelled) {
        const packsData = (await packsRes.json()) as {
          items?: AdventurePackSummary[]
        }
        if (Array.isArray(packsData.items)) {
          setAdventurePacks(packsData.items)
        }
      }
      if (charsRes.ok && !cancelled) {
        const charsData = (await charsRes.json()) as {
          items?: SavedCharacterItem[]
        }
        if (Array.isArray(charsData.items)) {
          setSavedCharacters(charsData.items)
        }
      }
    }

    void bootstrapCampaign()
    return () => {
      cancelled = true
    }
  }, [])

  const prevStatusRef = React.useRef(status)
  React.useEffect(() => {
    let cancelled = false
    const prev = prevStatusRef.current
    prevStatusRef.current = status
    if (
      prev === "ready" &&
      (status === "submitted" || status === "streaming")
    ) {
      notifyPeers({
        reason: "dm_busy_only",
        dmBusy: true,
        actorId: actionActorIdRef.current,
      })
    } else if (
      (prev === "submitted" || prev === "streaming") &&
      status === "ready"
    ) {
      if (answeringQuestionRef.current) {
        queueMicrotask(() => {
          setAnsweringQuestion(null)
        })
      }
      if (campaignId) {
        const url = `/api/game/campaigns?campaignId=${encodeURIComponent(campaignId)}`
        void fetch(url)
          .then((res) =>
            res.ok ? (res.json() as Promise<CampaignApiPayload>) : null
          )
          .then((data) => {
            if (!cancelled && data) {
              applyCampaignPayload(data, false)
              notifyPeers({
                reason: "turn_finished",
                version: data.room?.stateVersion,
                dmBusy: false,
              })
            }
          })
          .catch(() => undefined)
      }
      const lastMsg = messagesRef.current.at(-1)
      if (lastMsg?.role === "assistant") {
        const outcome = extractTurnOutcomeSummary(lastMsg)
        if (
          outcome?.outcomeLabel.includes("CRÍTICO") ||
          outcome?.outcomeLabel.includes("NAT 20")
        ) {
          playSoundRef.current("hero.milestone")
        } else if (outcome?.tone === "rose") {
          playSoundRef.current("notification.warning")
        } else if (outcome?.tone === "emerald") {
          playSoundRef.current("notification.success")
        } else {
          playSoundRef.current("notification.info")
        }

        const autoPlay = ttsAutoPlayRef.current
        if (autoPlay.enabled) {
          const speechText = extractAssistantSpeechText(lastMsg)
          if (speechText) {
            void autoPlay.speak({
              id: lastMsg.id,
              text: speechText,
              model: autoPlay.model,
              voice: autoPlay.voice,
              speed: autoPlay.speed,
            })
          }
        }
      }
    } else if (
      (prev === "submitted" || prev === "streaming") &&
      status === "error"
    ) {
      playSoundRef.current("notification.error")
      notifyPeers({ reason: "turn_error", dmBusy: false })
      const errMsg = errorRef.current?.message ?? ""
      const pendingAnswering = answeringQuestionRef.current
      if (pendingAnswering) {
        const readableErr = describeChatError(errMsg)
        queueMicrotask(() => {
          setMessages((prev) =>
            prev.map((msg) => {
              if (msg.role !== "assistant") return msg
              let changed = false
              const nextParts = msg.parts.map((part) => {
                if (
                  part.type === "tool-ask_user" &&
                  part.toolCallId === pendingAnswering.toolCallId
                ) {
                  changed = true
                  return {
                    ...pendingAnswering.part,
                    state: "input-available" as const,
                  }
                }
                return part
              })
              return changed ? { ...msg, parts: nextParts } : msg
            })
          )
          setAnsweringQuestion({
            ...pendingAnswering,
            errorEs: readableErr,
          })
        })
      }
      if (
        lastSubmittedPromptRef.current &&
        (errMsg.includes("STALE_ROOM_STATE") ||
          errMsg.includes("Sincronizando"))
      ) {
        promptFormRef.current?.setDraft(lastSubmittedPromptRef.current)
      }
      if (isRemote) {
        void syncNow(true)
      }
    }
    return () => {
      cancelled = true
    }
  }, [
    status,
    campaignId,
    applyCampaignPayload,
    notifyPeers,
    isRemote,
    setMessages,
    syncNow,
  ])

  const isBusy = status === "submitted" || status === "streaming"
  const hasActiveConversation = messages.length > 0
  const lastMessage = messages.at(-1)
  const currentScene = gameState
    ? gameState.scenes[gameState.sceneId]
    : undefined
  const activePack = adventurePack ?? AGUAS_QUIETAS_PACK
  const selectedPackSummary = adventurePacks.find(
    (p) => p.id === selectedAdventureId
  )
  const activeAdventureTitle = gameState
    ? activePack.titleEs
    : (selectedPackSummary?.titleEs ?? activePack.titleEs)
  const activeCampaignTitle =
    campaignsList.find((c) => c.campaignId === campaignId)?.title ??
    activePack.titleEs

  const {
    handleImportPack,
    handleDeletePack,
    ensureCampaignId,
    handleNewCampaign,
    handleSelectCampaign,
    handleDeleteCampaign,
    handleDeleteAllCampaigns,
    handleStartCampaignIntro,
    handleStartNewSession,
    handleToggleMode,
    handleAddPartyMember,
    handleAddCustomPartyMember,
    handleAddSavedPartyMember,
    handleLevelUp,
    handleEconomyAction,
    handleRemovePartyMember,
    handleRollback,
    handleRetryAssistantMessage,
    handleEditAssistantMessage,
    handleAddMemoryFact,
    handleUpdateMemoryFact,
    handleDeleteMemoryFact,
    handleUpdateNpc,
    handleExportChronicle,
    handleCopyChronicle,
  } = useCampaignActions({
    campaignId,
    campaignIdRef,
    ensuringCampaignRef,
    selectedAdventureId,
    setSelectedAdventureId,
    setCampaignId,
    sessionNumber,
    setSessionNumber,
    adventurePack,
    setAdventurePack,
    activePack,
    activeCampaignTitle,
    setRoomState,
    setHostOverrideActive,
    gameState,
    setGameState,
    events,
    setEvents,
    sessionSummaries,
    setSessionSummaries,
    memoryFacts,
    setMemoryFacts,
    setPresets,
    campaignsList,
    setCampaignsList,
    selectedActorId,
    setSelectedActorId,
    setPausedMode,
    setPausedQueue,
    setSidebarOpen,
    setCampaignMenuOpen: setMobileNavOpen,
    seedingIntro,
    setSeedingIntro,
    setStreamingIntroId,
    rollingBackSeq,
    setRollingBackSeq,
    messages,
    setMessages,
    messageSeqMap,
    setMessageSeqMap,
    regenerate,
    isBusy,
    effectiveModel,
    reasoningEffort: settings.reasoningEffort,
    activeActorId,
    updateTransportBody: transportBundle.updateBody,
    fetchCampaignsList,
    fetchAdventurePacks,
    notifyNewEvents,
    applyCampaignPayload,
    resetToEmptyCampaign,
    notifyPeers,
    playSound,
  })

  const pcNames = React.useMemo(
    () => partyChars.map((c) => c.name),
    [partyChars]
  )
  const npcNames = React.useMemo(() => {
    const combatNpcs = gameState?.combat?.active
      ? gameState.combat.combatants
          .filter((c) => c.kind !== "pc")
          .map((c) => c.name)
      : []
    const packNpcs = activePack.npcMinds.map((n) => n.nameEs)
    return Array.from(new Set([...combatNpcs, ...packNpcs]))
  }, [activePack.npcMinds, gameState])

  const pendingQuestion =
    lastMessage?.role === "assistant"
      ? lastMessage.parts.find(
          (part): part is Extract<typeof part, { type: "tool-ask_user" }> =>
            part.type === "tool-ask_user" &&
            (part.state === "input-streaming" ||
              part.state === "input-available")
        )
      : undefined

  const allDeclareChecks =
    lastMessage?.role === "assistant"
      ? lastMessage.parts.filter(
          (
            part
          ): part is Extract<typeof part, { type: "tool-declare_check" }> =>
            part.type === "tool-declare_check"
        )
      : []
  const resolvedDeclareCount = allDeclareChecks.filter(
    (p) => p.state === "output-available"
  ).length
  const lastMessageHasFailedResolution =
    lastMessage?.role === "assistant" &&
    hasFailedResolutionInParts(lastMessage.parts)
  const pendingDeclareCheck = lastMessageHasFailedResolution
    ? undefined
    : allDeclareChecks.find(
        (p) => p.state === "input-streaming" || p.state === "input-available"
      )
  const pendingDeclareInput =
    pendingDeclareCheck && "input" in pendingDeclareCheck
      ? pendingDeclareCheck.input
      : undefined
  const pendingDeclareActor = pendingDeclareInput?.actorId
    ? gameState?.characters[pendingDeclareInput.actorId]
    : undefined
  const pendingDeclareTarget = pendingDeclareInput?.targetId
    ? gameState?.combat?.combatants.find(
        (c) =>
          c.id === pendingDeclareInput.targetId ||
          c.actorId === pendingDeclareInput.targetId
      )
    : undefined
  const pendingDeclareAttacker = pendingDeclareInput?.actorId
    ? gameState?.combat?.combatants.find(
        (c) =>
          c.id === pendingDeclareInput.actorId ||
          c.actorId === pendingDeclareInput.actorId
      )
    : undefined
  const pendingDeclareAttack =
    pendingDeclareInput?.purpose === "attack" && pendingDeclareAttacker
      ? pendingDeclareInput.attackId
        ? pendingDeclareAttacker.attacks.find(
            (a) => a.id === pendingDeclareInput.attackId
          )
        : pendingDeclareAttacker.attacks[0]
      : undefined

  const activeQuestionPart =
    pendingQuestion ??
    (answeringQuestion && (isBusy || Boolean(answeringQuestion.errorEs))
      ? answeringQuestion.part
      : undefined)

  const needsContinueNarration =
    !isBusy &&
    !remoteDmBusy &&
    !pendingDeclareCheck &&
    !activeQuestionPart &&
    lastMessage?.role === "assistant" &&
    !lastMessage.parts.some(
      (part) => part.type === "text" && part.text.trim().length > 0
    ) &&
    (lastMessage.parts.some(
      (part) =>
        part.type === "tool-declare_check" &&
        part.state === "output-available" &&
        !part.output?.cancelled
    ) ||
      (!hasFailedResolutionInParts(lastMessage.parts) &&
        lastMessage.parts.some(
          (part) =>
            part.type.startsWith("tool-") &&
            part.type !== "tool-declare_check" &&
            part.type !== "tool-ask_user" &&
            "state" in part &&
            part.state === "output-available"
        )))

  const firstAssistantIndex = messages.findIndex((m) => m.role === "assistant")
  const questProgress = React.useMemo(
    () => (gameState ? getAdventureProgress(gameState, activePack) : null),
    [activePack, gameState]
  )

  const ttsAvailable = access.tier === "whitelisted" && settings.ttsEnabled
  const showContextMeter = settings.showDevContextMeter
  const showTensionMeter = settings.showDevTensionMeter
  const activeTurnStatus =
    settings.showDevLatencyTimer &&
    (status === "submitted" || status === "streaming")
      ? status
      : null

  const visibleCheckpointByMessageId = React.useMemo(() => {
    const map = new Map<string, number>()
    const currentLastSeq = gameState?.lastSeq ?? 0
    if (currentLastSeq <= 0) {
      return map
    }

    const lastMessageIdForSeq = new Map<number, string>()
    for (const msg of messages) {
      if (msg.role !== "assistant") continue
      const mapped = messageSeqMap[msg.id]
      const seq =
        typeof mapped === "number" ? mapped : extractMaxSeqFromParts(msg.parts)
      if (seq !== null && seq < currentLastSeq) {
        lastMessageIdForSeq.set(seq, msg.id)
      }
    }

    for (const [seq, msgId] of lastMessageIdForSeq.entries()) {
      map.set(msgId, seq)
    }
    return map
  }, [gameState?.lastSeq, messageSeqMap, messages])

  const {
    handleOpenRoom,
    handleRegenerateRoomCode,
    handleCloseRoom,
    handleClaimActor,
    handleKickMember,
    handleLeaveRoom,
    handleJoinRoom,
    handleCreateJoinRequest,
    handleCancelJoinRequest,
    handleApproveJoinRequest,
    handleRejectJoinRequest,
    handleTogglePausedMode,
    handleRemovePausedEntry,
    handleClearPaused,
  } = useRoomActions({
    campaignId,
    gameState,
    roomState,
    setRoomState,
    setSelectedActorId,
    setRoomDialogOpen,
    setPausedMode,
    setPausedQueue,
    setHostOverrideActive,
    isHost,
    isRemote,
    fetchCampaignsList,
    applyCampaignPayload,
    resetToEmptyCampaign,
    notifyPeers,
    playSound,
  })

  const effectivePausedMode = isRemote ? Boolean(roomState?.paused) : pausedMode
  const effectivePausedQueue = React.useMemo(
    () =>
      isRemote
        ? (roomState?.queue ?? []).map((q) => ({
            id: q.id,
            actorId: q.actorId,
            text: q.text,
            displayName: q.displayName,
            isMine: q.isMine,
          }))
        : pausedQueue.map((q) => ({ ...q, isMine: true })),
    [isRemote, pausedQueue, roomState?.queue]
  )

  const submitPrompt = React.useCallback(
    async (prompt: string) => {
      if (isBusy || remoteDmBusy) return

      if (
        effectivePausedMode &&
        partyChars.length > 1 &&
        !gameState?.combat?.active &&
        actionActorId
      ) {
        if (isRemote && campaignId) {
          const res = await fetch("/api/game/rooms/queue", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              campaignId,
              actorId: actionActorId,
              text: prompt.trim(),
              ...(hostOverrideActive ? { hostOverride: true } : {}),
            }),
          })
          const data = (await res.json()) as {
            ok?: boolean
            queue?: RoomState["queue"]
            stateVersion?: number
            messageEs?: string
          }
          if (!res.ok || !data.ok) {
            pushToast({
              title: "No se pudo sumar tu acción a la ronda",
              description: data.messageEs,
              tone: "rose",
            })
            return
          }
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  queue: data.queue ?? prev.queue,
                  stateVersion: data.stateVersion ?? prev.stateVersion + 1,
                }
              : prev
          )
          notifyPeers({ reason: "queue_added", version: data.stateVersion })
          return
        }

        setPausedQueue((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            actorId: actionActorId,
            text: prompt.trim(),
          },
        ])
        const livingChars = partyChars.filter((c) => !isPcDead(c))
        if (livingChars.length > 0) {
          const currentIdx = livingChars.findIndex(
            (c) => c.id === actionActorId
          )
          const nextChar =
            currentIdx >= 0
              ? livingChars[(currentIdx + 1) % livingChars.length]
              : livingChars[0]
          if (nextChar) setSelectedActorId(nextChar.id)
        }
        return
      }

      const targetCampaignId = campaignId ?? (await ensureCampaignId())
      if (!targetCampaignId) {
        pushToast({
          title: "No se pudo crear la partida",
          description: "Intentá nuevamente en unos instantes.",
          tone: "rose",
        })
        return
      }

      const resolvedActorId = actionActorId ?? "pc_kael"
      lastSubmittedPromptRef.current = prompt
      const outgoing =
        partyChars.length > 1 && actionActorId
          ? formatSingleActorMessage(actionActorId, prompt)
          : prompt

      void sendMessage(
        { text: outgoing },
        {
          body: {
            model: effectiveModel,
            campaignId: targetCampaignId,
            reasoningEffort: effectiveReasoningEffort,
            narrativeStyle: settings.narrativeStyle,
            activeActorId: resolvedActorId,
            ...(roomState
              ? { clientStateVersion: roomState.stateVersion }
              : {}),
            ...(hostOverrideActive ? { hostOverride: true } : {}),
          },
        }
      )
    },
    [
      actionActorId,
      campaignId,
      effectiveModel,
      effectivePausedMode,
      effectiveReasoningEffort,
      settings.narrativeStyle,
      ensureCampaignId,
      gameState?.combat?.active,
      hostOverrideActive,
      isBusy,
      isPcDead,
      isRemote,
      notifyPeers,
      partyChars,
      remoteDmBusy,
      roomState,
      sendMessage,
    ]
  )

  const handleFlushPaused = React.useCallback(() => {
    if (isBusy || remoteDmBusy || effectivePausedQueue.length === 0) return
    if (isRemote && !isHost) return
    const consolidated = formatGroupRoundMessage(
      effectivePausedQueue.map((item) => ({
        actorId: item.actorId,
        text: item.text,
      }))
    )
    if (!consolidated) return
    if (!isRemote) {
      setPausedQueue([])
    } else {
      setRoomState((prev) =>
        prev ? { ...prev, queue: [] } : prev
      )
    }
    void sendMessage(
      { text: consolidated },
      {
        body: {
          model: effectiveModel,
          campaignId,
          reasoningEffort: settings.reasoningEffort,
          activeActorId: actionActorId,
          ...(isRemote ? { flushRoomQueue: true } : {}),
          ...(roomState ? { clientStateVersion: roomState.stateVersion } : {}),
        },
      }
    )
  }, [
    actionActorId,
    campaignId,
    effectiveModel,
    effectivePausedQueue,
    isBusy,
    isHost,
    isRemote,
    remoteDmBusy,
    roomState,
    sendMessage,
    settings.reasoningEffort,
  ])

  const canAdvanceCombatTurn = React.useMemo(() => {
    if (!campaignId || !gameState?.combat?.active || isBusy || remoteDmBusy) {
      return false
    }
    if (!isRemote || isHost) return true
    const activeCombatant =
      gameState.combat.combatants[gameState.combat.turnIndex]
    if (!activeCombatant || activeCombatant.kind !== "pc") return false
    return canControlActor(
      roomState,
      activeCombatant.actorId ?? activeCombatant.id
    )
  }, [campaignId, gameState, isBusy, isHost, isRemote, remoteDmBusy, roomState])

  const applyClosedDeclareCheckLocally = React.useCallback(
    (
      checkId: string,
      output: ReturnType<typeof buildCancelledDeclareCheckOutput>,
      fallbackText?: string
    ) => {
      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.role !== "assistant") return msg
          let matched = false
          const nextParts: ChatUIMessage["parts"] = msg.parts.map((part) => {
            if (
              part.type === "tool-declare_check" &&
              part.toolCallId === checkId
            ) {
              matched = true
              return {
                ...part,
                state: "output-available" as const,
                output,
              } as ChatUIMessage["parts"][number]
            }
            return part
          })
          if (!matched) return msg
          if (fallbackText?.trim()) {
            const hasText = nextParts.some(
              (p) => p.type === "text" && p.text.trim().length > 0
            )
            const hasRemainingPending = nextParts.some(
              (p) =>
                (p.type === "tool-declare_check" ||
                  p.type === "tool-ask_user") &&
                p.state !== "output-available"
            )
            if (!hasText && !hasRemainingPending) {
              nextParts.push({
                type: "text",
                text: fallbackText.trim(),
              })
            }
          }
          return { ...msg, parts: nextParts }
        })
      )
    },
    [setMessages]
  )

  const handleCancelPendingCheck = React.useCallback(
    async (
      checkId: string,
      input: {
        actorId?: string
        skill?: string
        dc?: number
        purpose?:
          | "check"
          | "investigate"
          | "save"
          | "attack"
          | "initiative"
          | "damage"
          | "death_save"
          | "spell"
          | "short_rest"
      },
      reason: "cancelled" | "timeout"
    ) => {
      let output = buildCancelledDeclareCheckOutput({
        checkId,
        skill: input.skill,
        dc: input.dc,
        purpose: input.purpose,
        reason,
      })

      if (campaignId) {
        try {
          const res = await fetch("/api/game/declare-check", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "cancel",
              campaignId,
              checkId,
              ...(input.actorId ? { actorId: input.actorId } : {}),
              reason,
            }),
          })
          const data = (await res.json()) as {
            ok?: boolean
            result?: typeof output
            stateVersion?: number
          }
          if (data.ok && data.result) {
            output = data.result
          }
          if (typeof data.stateVersion === "number") {
            const nextVer = data.stateVersion
            setRoomState((prev) =>
              prev
                ? {
                    ...prev,
                    stateVersion: Math.max(prev.stateVersion, nextVer),
                  }
                : prev
            )
          }
        } catch {
          // Close locally even if network fails so the player is never deadlocked
        }
      }

      const fallbackText =
        reason === "timeout"
          ? "La tirada física quedó sin resolver tras vencer el tiempo de espera. Podés volver a declarar tu acción cuando estés listo."
          : "La tirada física fue cancelada antes de resolverse. Indicá cómo querés continuar la escena."
      applyClosedDeclareCheckLocally(checkId, output, fallbackText)
      notifyPeers({ reason: "declare_check_cancelled" })
      pushToast({
        title: reason === "timeout" ? "Tirada vencida" : "Tirada cancelada",
        description:
          reason === "timeout"
            ? "Pasaron 2 minutos sin respuesta y la tirada pendiente se cerró."
            : "La tirada pendiente se cerró; podés continuar escribiendo.",
        tone: "amber",
      })
    },
    [applyClosedDeclareCheckLocally, campaignId, notifyPeers]
  )

  const handleAdvanceCombatTurn = React.useCallback(async () => {
    if (!campaignId || advancingCombatTurn || !canAdvanceCombatTurn) return
    setAdvancingCombatTurn(true)
    try {
      const res = await fetch("/api/game/combat/next-turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId }),
      })
      const data = (await res.json()) as {
        ok?: boolean
        messageEs?: string
        state?: GameState
        event?: GameEvent
        activeCombatant?: {
          id: string
          actorId?: string
          name: string
          kind: "pc" | "enemy" | "ally"
        }
        round?: number
        stateVersion?: number
      }
      if (!res.ok || !data.ok || !data.state || !data.event) {
        pushToast({
          title: "No se pudo avanzar el turno",
          description: data.messageEs,
          tone: "rose",
        })
        return
      }
      const nextRoomVersion =
        typeof data.stateVersion === "number"
          ? data.stateVersion
          : roomState
            ? roomState.stateVersion + 1
            : undefined
      if (roomState && typeof nextRoomVersion === "number") {
        setRoomState((prev) =>
          prev ? { ...prev, stateVersion: nextRoomVersion } : prev
        )
      }
      setGameState(data.state)
      setEvents((prev) => [...prev, data.event!])
      notifyNewEvents([data.event], false)
      notifyPeers({
        reason: "combat_turn_advanced",
        ...(typeof nextRoomVersion === "number"
          ? { version: nextRoomVersion }
          : {}),
      })
      playSound("interaction.tap")

      const nextCombatant = data.activeCombatant
      if (nextCombatant?.kind === "pc") {
        lastCombatTurnKeyRef.current = data.state.combat
          ? `${data.state.combat.round}:${data.state.combat.turnIndex}`
          : null
        if (!isRemote || isHost) {
          const pcId = nextCombatant.actorId ?? nextCombatant.id
          if (data.state.characters[pcId]) {
            setSelectedActorId(pcId)
          }
        }
      } else if (nextCombatant && !isBusy && !remoteDmBusy) {
        const nextPcFallback =
          Object.values(data.state.characters).find((c) => !isPcDead(c))?.id ??
          actionActorId
        void sendMessage(
          {
            text: `Es el turno de ${nextCombatant.name}. Resolvé los turnos de los enemigos/aliados activos hasta el próximo personaje jugador.`,
          },
          {
            body: {
              model: effectiveModel,
              campaignId,
              reasoningEffort: effectiveReasoningEffort,
              narrativeStyle: settings.narrativeStyle,
              activeActorId: actionActorId ?? nextPcFallback,
              ...(typeof nextRoomVersion === "number"
                ? { clientStateVersion: nextRoomVersion }
                : {}),
              ...(hostOverrideActive ? { hostOverride: true } : {}),
            },
          }
        )
      }
    } catch {
      pushToast({
        title: "Error de red",
        description: "No se pudo avanzar el turno de combate.",
        tone: "rose",
      })
    } finally {
      setAdvancingCombatTurn(false)
    }
  }, [
    actionActorId,
    advancingCombatTurn,
    campaignId,
    canAdvanceCombatTurn,
    effectiveModel,
    effectiveReasoningEffort,
    settings.narrativeStyle,
    hostOverrideActive,
    isBusy,
    isHost,
    isPcDead,
    isRemote,
    notifyNewEvents,
    notifyPeers,
    playSound,
    remoteDmBusy,
    roomState,
    sendMessage,
  ])

  const handleBoardAction = React.useCallback(
    async (action: BoardClientAction): Promise<boolean> => {
      if (!campaignId || boardBusy) return false
      setBoardBusy(true)
      try {
        const res = await fetch("/api/game/board", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ campaignId, ...action }),
        })
        const data = (await res.json()) as {
          ok?: boolean
          messageEs?: string
          state?: GameState
          event?: GameEvent
          opportunityAttackTriggers?: Array<{ attackerName: string }>
        }
        if (!res.ok || !data.ok || !data.state || !data.event) {
          pushToast({
            title: "No se pudo actualizar el tablero",
            description: data.messageEs,
            tone: "rose",
          })
          return false
        }
        setGameState(data.state)
        setEvents((prev) => [...prev, data.event!])
        notifyNewEvents([data.event], true)
        if (
          data.opportunityAttackTriggers &&
          data.opportunityAttackTriggers.length > 0
        ) {
          const names = data.opportunityAttackTriggers
            .map((t) => t.attackerName)
            .join(", ")
          pushToast({
            title: "Ataque de oportunidad disponible",
            description: `${names} puede reaccionar (actionCost: "reaction").`,
            tone: "amber",
          })
        }
        notifyPeers({ reason: "board_move" })
        return true
      } catch {
        pushToast({
          title: "Error de red",
          description: "No se pudo sincronizar el movimiento en el tablero.",
          tone: "rose",
        })
        return false
      } finally {
        setBoardBusy(false)
      }
    },
    [boardBusy, campaignId, notifyNewEvents, notifyPeers]
  )

  const pendingDeclareActorId = pendingDeclareInput?.actorId ?? null
  const pendingDeclareReadOnlyReason: string | null = (() => {
    if (!isRemote || !roomState || !pendingDeclareActorId) return null
    if (canControlActor(roomState, pendingDeclareActorId)) return null
    const owner = getActorOwnerMember(roomState, pendingDeclareActorId)
    const charName =
      gameState?.characters[pendingDeclareActorId]?.name ??
      pendingDeclareActorId
    const ownerLabel = owner?.displayName ? ` (${owner.displayName})` : ""
    return `Esperando tirada física de ${charName}${ownerLabel}…`
  })()

  const promptDisabledReason: string | null = (() => {
    if (isRemote && roomState) {
      if (remoteDmBusy) {
        const busyName = remoteDmBusyActorId
          ? gameState?.characters[remoteDmBusyActorId]?.name
          : undefined
        return busyName
          ? `El DM está respondiendo el turno de ${busyName}…`
          : "El DM está respondiendo otro turno en la sala…"
      }
      if (!isHost && !actionActorId) {
        return "Reclamá un personaje libre en el menú «Sala» para poder actuar."
      }
      if (effectivePausedMode && !gameState?.combat?.active) {
        return null
      }
      if (pendingDeclareReadOnlyReason) {
        return pendingDeclareReadOnlyReason
      }
      const perm = canActInCombat(gameState, roomState, actionActorId, {
        allowHostOverride: hostOverrideActive,
      })
      if (!perm.allowed) {
        return perm.messageEs ?? "Esperando tu turno en la sala."
      }
    }
    if (!effectivePausedMode || gameState?.combat?.active) {
      const targetChar = actionActorId
        ? gameState?.characters[actionActorId]
        : activeChar
      if (
        targetChar &&
        isPcDead(targetChar) &&
        partyChars.some((c) => !isPcDead(c))
      ) {
        return `${targetChar.name} está muerto y no puede actuar. Elegí otro personaje vivo para continuar.`
      }
      if (
        targetChar &&
        isPcStableUnconscious(targetChar) &&
        gameState?.combat?.active &&
        partyChars.some((c) => !isPcDead(c) && !isPcStableUnconscious(c))
      ) {
        return `${targetChar.name} está inconsciente (estable a 0 PG) y no puede actuar en combate.`
      }
    }
    return null
  })()

  const effectiveSelectedTargetId =
    selectedTargetId && gameState?.combat?.active
      ? (gameState.combat.combatants.find(
          (c) => c.id === selectedTargetId && c.kind === "enemy" && !c.defeated
        )?.id ?? null)
      : null

  const selectedTargetHandle = React.useMemo(() => {
    if (!effectiveSelectedTargetId || !gameState) return null
    return (
      getMentionCandidates(gameState).find(
        (m) => m.id === effectiveSelectedTargetId
      )?.handle ?? null
    )
  }, [effectiveSelectedTargetId, gameState])

  const combatActionChar =
    gameState?.combat?.active
      ? ((actionActorId ? gameState.characters[actionActorId] : null) ??
        activeChar ??
        null)
      : null
  const showCombatActionBar = Boolean(
    gameState?.combat?.active && combatActionChar
  )

  const revealComposerFromSidebar = React.useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setSidebarOpen(false)
    } else if (rightExpanded) {
      setRightExpanded(false)
    }
  }, [rightExpanded, setSidebarOpen])

  const handleAppendDraft = React.useCallback(
    (snippet: string) => {
      if (promptDisabledReason) return
      playSound("interaction.tap")
      revealComposerFromSidebar()
      promptFormRef.current?.appendDraft(snippet)
    },
    [playSound, promptDisabledReason, revealComposerFromSidebar]
  )

  const handleSelectCombatTarget = React.useCallback(
    (combatant: Combatant) => {
      if (promptDisabledReason || !gameState) return
      const mention =
        getMentionCandidates(gameState).find((m) => m.id === combatant.id)
          ?.handle ?? buildCombatantHandle(combatant.name, combatant.id)
      const token = `@${mention}`

      playSound("interaction.tap")
      revealComposerFromSidebar()

      if (effectiveSelectedTargetId === combatant.id) {
        setSelectedTargetId(null)
        promptFormRef.current?.removeTrailingToken(token)
        return
      }

      setSelectedTargetId(combatant.id)
      promptFormRef.current?.appendDraft(token)
    },
    [
      effectiveSelectedTargetId,
      gameState,
      playSound,
      promptDisabledReason,
      revealComposerFromSidebar,
    ]
  )

  const canContinueNarration =
    Boolean(campaignId) &&
    !isBusy &&
    !remoteDmBusy &&
    messages.length > 0 &&
    !pendingDeclareCheck &&
    !activeQuestionPart &&
    !(effectivePausedMode && !gameState?.combat?.active) &&
    !promptDisabledReason

  const handleContinueNarration = React.useCallback(() => {
    if (!canContinueNarration || !campaignId) return
    setStreamingIntroId(null)
    void sendMessage(undefined, {
      body: {
        model: effectiveModel,
        campaignId,
        reasoningEffort: effectiveReasoningEffort,
        narrativeStyle: settings.narrativeStyle,
        activeActorId: actionActorId,
        continueNarration: true,
        ...(roomState ? { clientStateVersion: roomState.stateVersion } : {}),
        ...(hostOverrideActive ? { hostOverride: true } : {}),
      },
    })
  }, [
    actionActorId,
    campaignId,
    canContinueNarration,
    effectiveModel,
    effectiveReasoningEffort,
    settings.narrativeStyle,
    hostOverrideActive,
    roomState,
    sendMessage,
  ])

  const onlineCount = React.useMemo(() => {
    if (!roomState) return 1
    let count = 0
    for (const m of roomState.members) {
      if (m.isSelf || onlineMemberIds.has(m.memberId)) {
        count += 1
      }
    }
    return Math.max(1, count)
  }, [onlineMemberIds, roomState])

  const canModifyActiveCharSheet = canControlActor(roomState, activeActorId, {
    allowHostOverride: true,
  })

  const typingActorIds = React.useMemo(() => {
    const ids = new Set<string>()
    for (const peer of typingPeers) {
      if (peer.actorId) ids.add(peer.actorId)
    }
    return ids
  }, [typingPeers])

  const typingStatusLabel = React.useMemo(() => {
    if (typingPeers.length === 0) return null
    return formatTypingLabel(
      typingPeers.map((peer) => {
        const char = peer.actorId
          ? gameState?.characters[peer.actorId]
          : undefined
        const shortName = char?.name.trim().split(/\s+/)[0] ?? char?.name
        return {
          actorName: shortName,
          displayName: peer.displayName,
        }
      })
    )
  }, [gameState?.characters, typingPeers])

  return (
    <div className="tavern-backdrop flex h-svh min-h-0 flex-1 overflow-hidden">
      <AppSidebar
        collapsed={leftNavCollapsed}
        onToggleCollapsed={() => setLeftNavCollapsed((prev) => !prev)}
        mobileOpen={mobileNavOpen}
        onMobileOpenChange={(next) => {
          setMobileNavOpen(next)
          if (next) {
            void fetchCampaignsList()
            void fetchAdventurePacks()
          }
        }}
        hasActiveConversation={hasActiveConversation}
        activeCampaignId={campaignId}
        campaigns={campaignsList}
        loadingCampaigns={loadingCampaigns}
        adventurePacks={adventurePacks}
        selectedAdventureId={selectedAdventureId}
        onSelectAdventure={(id) => {
          setSelectedAdventureId(id)
        }}
        onImportPack={handleImportPack}
        onDeletePack={handleDeletePack}
        onNewCampaign={handleGoToWelcome}
        onSelectCampaign={handleSelectCampaign}
        onDeleteCampaign={handleDeleteCampaign}
        onDeleteAllCampaigns={handleDeleteAllCampaigns}
        onOpenJoinRoom={() => setJoinDialogOpen(true)}
        savedCharacterCount={savedCharacters.length}
        onOpenLibrary={() => {
          setLibraryTab("characters")
          setLibraryOpen(true)
          void fetchSavedCharacters()
          void fetchAdventurePacks()
        }}
        panelOpen={sidebarOpen}
        activeSurface={activeSurface}
        onSelectSurface={selectRightSurface}
        combatActive={Boolean(gameState?.combat?.active)}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <ChatHeader
          onOpenMobileNav={() => {
            setMobileNavOpen(true)
            void fetchCampaignsList()
            void fetchAdventurePacks()
          }}
          hasActiveConversation={hasActiveConversation}
          sceneOrAdventureTitle={currentScene?.titleEs ?? activeAdventureTitle}
          questStageProgress={
            questProgress
              ? {
                  current: questProgress.currentStageIndex + 1,
                  total: questProgress.quest.stages.length,
                }
              : null
          }
          campaignId={campaignId}
          roomState={roomState}
          onlineCount={onlineCount}
          realtimeConnected={realtimeConnected}
          onOpenRoomDialog={() => {
            setRoomDialogOpen(true)
            if (isRemote) {
              void syncNow(false)
            }
          }}
          hasGameAndActiveChar={Boolean(activeChar && gameState)}
          partyChars={partyChars}
          activeCharId={activeChar?.id ?? null}
          typingActorIds={typingActorIds}
          onSelectActor={(actorId) => setSelectedActorId(actorId)}
          sidebarOpen={sidebarOpen}
          activeSurface={activeSurface}
          onToggleSidebar={() => {
            const next = !sidebarOpen
            setSidebarOpen(next)
            if (!next) setRightExpanded(false)
            playSound(next ? "overlay.open" : "overlay.close")
          }}
        />

        {hasActiveConversation && gameState?.combat?.active && (
          <CombatRibbon
            combat={gameState.combat}
            onNextTurn={canAdvanceCombatTurn ? handleAdvanceCombatTurn : undefined}
            advancingTurn={advancingCombatTurn}
            onSelectActor={(actorId) => setSelectedActorId(actorId)}
            typingActorIds={typingActorIds}
            boardOpen={sidebarOpen && activeSurface === "tablero"}
            onOpenBoard={() => {
              playSound("navigation.tab")
              writeSidebarPrefs((prev) => ({
                ...prev,
                hudOpen: true,
                rightSurface: "tablero",
              }))
            }}
          />
        )}

        {/* Escenario central + Panel lateral derecho */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Columna editorial principal */}
        <main
          id="main-content"
          className="relative mx-auto flex min-h-0 min-w-0 flex-1 flex-col"
        >
          {!hasActiveConversation ? (
            <WelcomeScreen
              key={welcomeResetKey}
              campaigns={campaignsList}
              presets={presets}
              adventurePacks={adventurePacks}
              savedCharacters={savedCharacters}
              selectedAdventureId={selectedAdventureId}
              onSelectAdventure={(id) => {
                setSelectedAdventureId(id)
              }}
              onImportPack={handleImportPack}
              onOpenLibrary={(tab) => {
                setLibraryTab(tab ?? "characters")
                setLibraryOpen(true)
                void fetchSavedCharacters()
                void fetchAdventurePacks()
              }}
              onResumeCampaign={handleSelectCampaign}
              onOpenCampaignsDrawer={() => {
                setLeftNavCollapsed(false)
                setMobileNavOpen(true)
                void fetchCampaignsList()
                void fetchAdventurePacks()
              }}
              onOpenJoinRoom={() => setJoinDialogOpen(true)}
              onLaunchCampaign={async (party, mode, ruleset, adventureId) => {
                const createdId = await handleNewCampaign(
                  party,
                  mode,
                  ruleset,
                  adventureId
                )
                if (createdId) {
                  await handleStartCampaignIntro(createdId)
                }
              }}
              disabled={isBusy || seedingIntro}
              errorMessage={error ? describeChatError(error.message) : null}
            />
          ) : (
            <MessageScrollerProvider autoScroll>
              <MessageScroller className="relative flex-1">
                {/* Degradado superior sutil estilo lectura nocturna */}
                <div
                  aria-hidden
                  className="pointer-events-none sticky top-0 z-10 h-6 w-full bg-gradient-to-b from-background/90 to-transparent"
                />
                <MessageScrollerViewport>
                  <MessageScrollerContent className="mx-auto flex w-full max-w-[700px] flex-col gap-7 px-5 pt-5 pb-8 sm:px-6">
                    {messages.map((message, idx) => {
                      const nextMessage = messages[idx + 1]
                      const turnOutcome =
                        message.role === "user"
                          ? extractTurnOutcomeSummary(nextMessage)
                          : null

                      let sceneHeader: {
                        microLabel: string
                        title: string
                      } | null = null
                      if (message.role === "assistant") {
                        const transitionPart = message.parts.find(
                          (
                            p
                          ): p is Extract<
                            typeof p,
                            {
                              type: "tool-transition_scene"
                              state: "output-available"
                            }
                          > =>
                            p.type === "tool-transition_scene" &&
                            p.state === "output-available" &&
                            p.output.ok
                        )
                        if (transitionPart?.output.titleEs) {
                          sceneHeader = {
                            microLabel: `${activePack.titleEs.toUpperCase()} · NUEVA ESCENA`,
                            title: transitionPart.output.titleEs,
                          }
                        } else if (
                          idx === firstAssistantIndex &&
                          currentScene
                        ) {
                          const startSceneTitle =
                            activePack.scenes[activePack.initialSceneId]
                              ?.titleEs ?? currentScene.titleEs
                          sceneHeader = {
                            microLabel: `${activePack.titleEs.toUpperCase()} · ${settings.showDevEventLog ? (gameState?.ruleset.toUpperCase() ?? "5E-FULL") : "INICIO"}`,
                            title: startSceneTitle,
                          }
                        }
                      }

                      const isLastAssistant =
                        message.role === "assistant" &&
                        idx === messages.length - 1

                      const speechText =
                        ttsAvailable && message.role === "assistant"
                          ? extractAssistantSpeechText(message)
                          : ""

                      const checkpointSeq =
                        visibleCheckpointByMessageId.get(message.id) ?? null

                      return (
                        <MessageScrollerItem
                          key={message.id}
                          messageId={message.id}
                        >
                          <ChatMessage
                            message={message}
                            isStreaming={
                              (isBusy && message.id === lastMessage?.id) ||
                              message.id === streamingIntroId
                            }
                            streamSpeed={settings.streamSpeed}
                            isLastAssistant={isLastAssistant}
                            hideSuggestions={Boolean(
                              pendingQuestion || pendingDeclareCheck
                            )}
                            showReasoning={settings.showDevReasoningView}
                            ttsAvailable={ttsAvailable}
                            isSpeaking={ttsPlayer.playingId === message.id}
                            isLoadingAudio={ttsPlayer.loadingId === message.id}
                            onSpeak={
                              ttsAvailable && speechText
                                ? () => {
                                    void ttsPlayer.speak({
                                      id: message.id,
                                      text: speechText,
                                      model: settings.ttsModel,
                                      voice: effectiveTtsVoice,
                                      speed: settings.ttsSpeed,
                                    })
                                  }
                                : undefined
                            }
                            onStopAudio={
                              ttsAvailable ? ttsPlayer.stop : undefined
                            }
                            checkpointSeq={checkpointSeq}
                            isRollingBack={
                              checkpointSeq !== null &&
                              rollingBackSeq === checkpointSeq
                            }
                            onRollback={
                              isHost && !isBusy
                                ? (seq) => {
                                    if (rollingBackSeq !== null) return
                                    void (async () => {
                                      playSound("navigation.backward")
                                      setRollingBackSeq(seq)
                                      try {
                                        await handleRollback(seq)
                                      } finally {
                                        setRollingBackSeq(null)
                                      }
                                    })()
                                  }
                                : undefined
                            }
                            characterName={activeChar?.name}
                            characterClassName={activeChar?.className}
                            charactersById={gameState?.characters}
                            events={events}
                            activeChar={activeChar}
                            ruleset={gameState?.ruleset}
                            turnOutcome={turnOutcome}
                            sceneHeader={sceneHeader}
                            pcNames={pcNames}
                            npcNames={npcNames}
                            onSelectSuggestion={
                              !promptDisabledReason
                                ? (prompt) => {
                                    void submitPrompt(prompt)
                                  }
                                : undefined
                            }
                            onRetry={
                              isHost &&
                              !isBusy &&
                              message.id === lastMessage?.id
                                ? () => {
                                    void handleRetryAssistantMessage(
                                      message,
                                      idx
                                    )
                                  }
                                : undefined
                            }
                            onEditText={
                              isHost &&
                              !isBusy &&
                              message.role === "assistant" &&
                              campaignId
                                ? (newText) =>
                                    handleEditAssistantMessage(message, newText)
                                : undefined
                            }
                          />
                        </MessageScrollerItem>
                      )
                    })}
                    {status === "submitted" && (
                      <MessageScrollerItem messageId="thinking">
                        <Message>
                          <MessageContent>
                            <Trace>
                              <TraceLine status="running">
                                <TraceIcon>
                                  <StatusIcon status="running" />
                                </TraceIcon>
                                <TraceTitle>El DM está deliberando…</TraceTitle>
                              </TraceLine>
                            </Trace>
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    )}
                    {activeQuestionPart && (
                      <MessageScrollerItem messageId="pending-question">
                        <QuestionCard
                          part={activeQuestionPart}
                          submitting={Boolean(answeringQuestion && isBusy)}
                          errorEs={answeringQuestion?.errorEs ?? null}
                          onAnswer={(toolCallId, answer) => {
                            if (activeQuestionPart.state === "input-available") {
                              setAnsweringQuestion({
                                toolCallId,
                                part: activeQuestionPart,
                                errorEs: null,
                              })
                            }
                            void addToolOutput({
                              tool: "ask_user",
                              toolCallId,
                              output: answer,
                            })
                          }}
                        />
                      </MessageScrollerItem>
                    )}
                    {effectivePausedQueue.map((entry) => {
                      const speakerChar = gameState?.characters[entry.actorId]
                      const playerLabel =
                        entry.displayName || speakerChar?.playerName
                      const canRemove = isHost || Boolean(entry.isMine)
                      return (
                        <MessageScrollerItem
                          key={entry.id}
                          messageId={`paused-${entry.id}`}
                        >
                          <div className="flex justify-end">
                            <div className="w-full max-w-[88%] rounded-none border border-dashed border-primary/45 bg-primary/[0.04] px-3.5 py-2.5 sm:max-w-[78%]">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span className="truncate text-xs font-semibold text-primary">
                                    {speakerChar?.name ?? entry.actorId}
                                  </span>
                                  {playerLabel && (
                                    <span className="rounded-none bg-background/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                      {playerLabel}
                                    </span>
                                  )}
                                  <span className="inline-flex items-center gap-1 rounded-none border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[9.5px] font-medium text-primary">
                                    <PauseIcon className="size-2.5" />
                                    En pausa
                                  </span>
                                </div>
                                {canRemove && (
                                  <button
                                    type="button"
                                    aria-label="Quitar mensaje en pausa"
                                    onClick={() => {
                                      playSound("interaction.tap")
                                      void handleRemovePausedEntry(entry.id)
                                    }}
                                    className="rounded-none p-0.5 text-muted-foreground hover:text-rose-500"
                                  >
                                    <XIcon className="size-3.5" />
                                  </button>
                                )}
                              </div>
                              <p className="mt-1 text-[13px] leading-relaxed whitespace-pre-wrap text-foreground/90">
                                {entry.text}
                              </p>
                            </div>
                          </div>
                        </MessageScrollerItem>
                      )
                    })}
                    {pendingDeclareCheck &&
                      pendingDeclareCheck.state === "input-available" &&
                      campaignId && (
                        <MessageScrollerItem messageId="pending-declare-check">
                          <HybridCheckCard
                            key={pendingDeclareCheck.toolCallId}
                            campaignId={campaignId}
                            sceneId={pendingDeclareCheck.input.sceneId}
                            actorId={pendingDeclareCheck.input.actorId}
                            actor={pendingDeclareActor}
                            actorName={pendingDeclareActor?.name}
                            ruleset={gameState?.ruleset}
                            inCombat={Boolean(gameState?.combat?.active)}
                            playerName={
                              getActorOwnerMember(
                                roomState,
                                pendingDeclareCheck.input.actorId
                              )?.displayName ?? pendingDeclareActor?.playerName
                            }
                            queuePosition={
                              allDeclareChecks.length > 1
                                ? {
                                    current: resolvedDeclareCount + 1,
                                    total: allDeclareChecks.length,
                                  }
                                : undefined
                            }
                            skill={pendingDeclareCheck.input.skill}
                            purpose={pendingDeclareCheck.input.purpose}
                            targetId={pendingDeclareCheck.input.targetId}
                            attackId={pendingDeclareCheck.input.attackId}
                            spellId={pendingDeclareCheck.input.spellId}
                            slotLevel={pendingDeclareCheck.input.slotLevel}
                            hitDiceToSpend={
                              pendingDeclareCheck.input.hitDiceToSpend
                            }
                            actionCost={pendingDeclareCheck.input.actionCost}
                            keepTurn={pendingDeclareCheck.input.keepTurn}
                            targetName={pendingDeclareTarget?.name}
                            targetAc={pendingDeclareTarget?.ac}
                            damageDice={pendingDeclareAttack?.damageDice}
                            dc={pendingDeclareCheck.input.dc}
                            dcRef={pendingDeclareCheck.input.dcRef}
                            mode={pendingDeclareCheck.input.mode ?? "normal"}
                            promptEs={pendingDeclareCheck.input.promptEs}
                            checkId={pendingDeclareCheck.toolCallId}
                            readOnlyReasonEs={pendingDeclareReadOnlyReason}
                            canHostOverride={isHost}
                            onSubmittingChange={setValidatingDeclareCheck}
                            onCancel={(reason) =>
                              handleCancelPendingCheck(
                                pendingDeclareCheck.toolCallId,
                                pendingDeclareCheck.input,
                                reason
                              )
                            }
                            onStaleResult={(messageEs) => {
                              const closedOutput = buildCancelledDeclareCheckOutput({
                                checkId: pendingDeclareCheck.toolCallId,
                                skill: pendingDeclareCheck.input.skill,
                                dc: pendingDeclareCheck.input.dc,
                                purpose: pendingDeclareCheck.input.purpose,
                                reason: "cancelled",
                                messageEs,
                              })
                              applyClosedDeclareCheckLocally(
                                pendingDeclareCheck.toolCallId,
                                closedOutput,
                                "La tirada física ya había vencido o sido cancelada."
                              )
                              pushToast({
                                title: "Tirada descartada",
                                description: messageEs,
                                tone: "amber",
                              })
                            }}
                            onVerified={(output, nextState, event, stateVersion) => {
                              // La validación de la tirada appendea eventos y sube el
                              // stateVersion de la sala: adoptamos el valor que devuelve
                              // declare-check para que la continuación no salga con una
                              // versión vieja (409 STALE_ROOM_STATE).
                              if (
                                typeof stateVersion === "number" &&
                                Number.isFinite(stateVersion)
                              ) {
                                setRoomState((prev) =>
                                  prev && stateVersion > prev.stateVersion
                                    ? { ...prev, stateVersion }
                                    : prev
                                )
                              }
                              const latestAssistant = messagesRef.current.at(-1)
                              const matchingPart = latestAssistant?.parts.find(
                                (
                                  p
                                ): p is Extract<
                                  ChatUIMessage["parts"][number],
                                  { type: "tool-declare_check" }
                                > =>
                                  p.type === "tool-declare_check" &&
                                  p.toolCallId ===
                                    pendingDeclareCheck.toolCallId
                              )
                              const stillPending = Boolean(
                                matchingPart &&
                                  matchingPart.state !== "output-available"
                              )
                              setGameState(nextState)
                              setEvents((prev) => [...prev, event])
                              notifyNewEvents([event], false)
                              notifyPeers({ reason: "declare_check_verified" })
                              if (stillPending) {
                                void addToolOutput({
                                  tool: "declare_check",
                                  toolCallId: pendingDeclareCheck.toolCallId,
                                  output,
                                })
                              } else if (
                                matchingPart &&
                                latestAssistant?.role === "assistant" &&
                                !latestAssistant.parts.some(
                                  (p) =>
                                    p.type === "text" &&
                                    p.text.trim().length > 0
                                )
                              ) {
                                void sendMessage()
                              }
                              window.setTimeout(() => {
                                setValidatingDeclareCheck(false)
                              }, 1200)
                            }}
                          />
                        </MessageScrollerItem>
                      )}
                    {gameState &&
                      !isBusy &&
                      activePack.epilogueSceneIds.includes(
                        gameState.sceneId
                      ) && (
                        <MessageScrollerItem messageId="epilogue-card">
                          <EpilogueCard
                            state={gameState}
                            adventurePack={adventurePack}
                            campaignTitle={activeCampaignTitle}
                            events={events}
                            memoryFacts={memoryFacts}
                            onExportMarkdown={handleExportChronicle}
                            onCopyMarkdown={handleCopyChronicle}
                            onStartNewCampaign={handleGoToWelcome}
                          />
                        </MessageScrollerItem>
                      )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          )}

          {/* Dock inferior recto (oculto en pantalla de bienvenida) */}
          {hasActiveConversation && (
            <div className="mx-auto w-full max-w-[700px] shrink-0 px-4 pt-2 pb-4 sm:px-6 sm:pb-5">
              {needsContinueNarration && (
                <div className="mb-2 flex items-center justify-between gap-2 rounded-none border border-primary/40 bg-primary/[0.06] px-3 py-2 text-xs">
                  <span className="text-foreground/90">
                    Resolución registrada sin narración del DM.
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    className="shrink-0 rounded-none"
                    onClick={() => {
                      playSound("interaction.confirm")
                      handleContinueNarration()
                    }}
                  >
                    Continuar narración
                  </Button>
                </div>
              )}
              {(error || ttsPlayer.error) && (
                <div className="mb-2 flex flex-col gap-2">
                  {error && (
                    <Alert variant="destructive" className="rounded-none">
                      <AlertTitle>Error en la solicitud</AlertTitle>
                      <AlertDescription>
                        {describeChatError(error.message)}
                      </AlertDescription>
                    </Alert>
                  )}
                  {ttsPlayer.error && (
                    <Alert variant="destructive" className="rounded-none">
                      <AlertTitle>Error de audio (TTS)</AlertTitle>
                      <AlertDescription>{ttsPlayer.error}</AlertDescription>
                      <AlertAction>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Cerrar alerta de audio"
                          onClick={ttsPlayer.clearError}
                          className="rounded-none"
                        >
                          <XIcon className="size-3.5" />
                        </Button>
                      </AlertAction>
                    </Alert>
                  )}
                </div>
              )}
              <div className="flex flex-col rounded-none">
                {(showContextMeter ||
                  (showTensionMeter && gameState) ||
                  showCombatActionBar ||
                  activeTurnStatus !== null ||
                  typingStatusLabel !== null) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-none border-x border-t border-border bg-card/70 px-2.5 py-1">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                      {showContextMeter && (
                        <ContextMeter messages={messages} isBusy={isBusy} />
                      )}
                      {showTensionMeter && gameState && (
                        <TensionMeter
                          state={gameState}
                          events={events}
                          adventurePack={adventurePack}
                          pendingPlayerRoll={Boolean(
                            pendingDeclareCheck || pendingQuestion
                          )}
                          isStreaming={isBusy}
                        />
                      )}
                      {showCombatActionBar &&
                        gameState?.combat &&
                        combatActionChar && (
                          <CombatActionBar
                            combat={gameState.combat}
                            character={combatActionChar}
                            selectedTargetHandle={selectedTargetHandle}
                            disabled={Boolean(promptDisabledReason)}
                            onSelectAction={(draftText) => {
                              promptFormRef.current?.setDraft(draftText)
                            }}
                          />
                        )}
                      {typingStatusLabel && (
                        <span
                          role="status"
                          aria-live="polite"
                          className="inline-flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground"
                        >
                          <span className="size-1.5 animate-pulse rounded-full bg-primary" />
                          <span>{typingStatusLabel}</span>
                        </span>
                      )}
                    </div>
                    {activeTurnStatus && (
                      <LiveTurnStatus status={activeTurnStatus} />
                    )}
                  </div>
                )}
                <PromptForm
                  formRef={promptFormRef}
                  models={models}
                  model={effectiveModel}
                  lockedModelIds={lockedModelIds}
                  onModelChange={(nextModel) => {
                    updateSettings({ textModel: nextModel })
                  }}
                  isBusy={isBusy}
                  gameState={gameState}
                  activeActorId={actionActorId}
                  pausedMode={effectivePausedMode}
                  onTogglePausedMode={() => {
                    void handleTogglePausedMode()
                  }}
                  pausedCount={effectivePausedQueue.length}
                  onFlushPaused={handleFlushPaused}
                  onClearPaused={() => {
                    void handleClearPaused()
                  }}
                  canTogglePause={isHost}
                  canFlushPaused={isHost}
                  canContinueNarration={canContinueNarration}
                  onContinueNarration={handleContinueNarration}
                  disabledReasonEs={promptDisabledReason}
                  hostOverrideActive={hostOverrideActive}
                  onToggleHostOverride={
                    isHost && isRemote && !remoteDmBusy
                      ? () => setHostOverrideActive((prev) => !prev)
                      : undefined
                  }
                  onTypingChange={notifyTyping}
                  onSubmit={(text) => {
                    setStreamingIntroId(null)
                    setSelectedTargetId(null)
                    void submitPrompt(text)
                  }}
                  onStop={() => {
                    playSound("interaction.tap")
                    stop()
                  }}
                />
              </div>
            </div>
          )}
        </main>

        {/* Panel lateral derecho (Ficha completa / Diario / Tablero) */}
        <GameSidebar
          open={hasActiveConversation && sidebarOpen}
          onClose={() => {
            setSidebarOpen(false)
            setRightExpanded(false)
          }}
          activeSurface={activeSurface}
          onSurfaceChange={(surface) => {
            writeSidebarPrefs((prev) => ({
              ...prev,
              hudOpen: true,
              rightSurface: surface,
            }))
          }}
          expanded={rightExpanded}
          onToggleExpanded={() => setRightExpanded((prev) => !prev)}
          width={rightWidth}
          onWidthChange={(nextWidth) => {
            writeSidebarPrefs((prev) => ({
              ...prev,
              rightWidth: nextWidth,
            }))
          }}
          onBoardAction={handleBoardAction}
          boardBusy={boardBusy}
          campaignId={campaignId}
          sessionNumber={sessionNumber}
          state={gameState}
          adventurePack={adventurePack}
          events={events}
          sessionSummaries={sessionSummaries}
          memoryFacts={memoryFacts}
          presets={presets}
          activeActorId={activeActorId}
          showDevEventLog={settings.showDevEventLog}
          isHost={isHost}
          onSelectActor={(actorId) => setSelectedActorId(actorId)}
          onAddPartyMember={isHost ? handleAddPartyMember : undefined}
          onAddCustomPartyMember={
            isHost ? handleAddCustomPartyMember : undefined
          }
          onAddSavedPartyMember={isHost ? handleAddSavedPartyMember : undefined}
          onSaveCharacterToLibrary={handleSaveCharacterToLibrary}
          savedCharacters={savedCharacters}
          onRemovePartyMember={isHost ? handleRemovePartyMember : undefined}
          onLevelUp={canModifyActiveCharSheet ? handleLevelUp : undefined}
          onEconomyAction={
            canModifyActiveCharSheet ? handleEconomyAction : undefined
          }
          onStartNewSession={handleStartNewSession}
          onToggleMode={handleToggleMode}
          onRollback={async (seq) => {
            await handleRollback(seq)
          }}
          onAdvanceCombatTurn={
            canAdvanceCombatTurn ? handleAdvanceCombatTurn : undefined
          }
          advancingCombatTurn={advancingCombatTurn}
          selectedTargetId={effectiveSelectedTargetId}
          onSelectCombatTarget={
            !promptDisabledReason ? handleSelectCombatTarget : undefined
          }
          onAppendDraft={!promptDisabledReason ? handleAppendDraft : undefined}
          onQuickAction={
            !promptDisabledReason
              ? (commandDraft) => {
                  playSound("interaction.tap")
                  revealComposerFromSidebar()
                  promptFormRef.current?.setDraft(commandDraft)
                }
              : undefined
          }
          onExportChronicle={
            gameState && messages.length > 0 ? handleExportChronicle : undefined
          }
          onCopyChronicle={
            gameState && messages.length > 0 ? handleCopyChronicle : undefined
          }
          isRemoteRoom={isRemote}
          roomState={roomState}
          onlineMemberIds={onlineMemberIds}
          typingActorIds={typingActorIds}
          onAddMemoryFact={handleAddMemoryFact}
          onUpdateMemoryFact={isHost ? handleUpdateMemoryFact : undefined}
          onDeleteMemoryFact={isHost ? handleDeleteMemoryFact : undefined}
          onUpdateNpc={isHost ? handleUpdateNpc : undefined}
        />
      </div>
      </div>

      <RoomManageDialog
        open={roomDialogOpen}
        onClose={() => setRoomDialogOpen(false)}
        campaignTitle={activeCampaignTitle}
        room={roomState}
        characters={gameState?.characters ?? {}}
        onlineMemberIds={onlineMemberIds}
        realtimeConnected={realtimeConnected}
        onOpenRoom={handleOpenRoom}
        onRegenerateCode={handleRegenerateRoomCode}
        onCloseRoom={handleCloseRoom}
        onClaimActor={handleClaimActor}
        onKickMember={handleKickMember}
        onLeaveRoom={handleLeaveRoom}
        onRemoveQueuedEntry={handleRemoveQueuedAction}
        savedCharacters={savedCharacters}
        onCreateJoinRequest={handleCreateJoinRequest}
        onCancelJoinRequest={handleCancelJoinRequest}
        onApproveJoinRequest={handleApproveJoinRequest}
        onRejectJoinRequest={handleRejectJoinRequest}
        availableModels={models.map((m) => ({ id: m.id, label: m.name }))}
        currentModelId={effectiveModel}
        currentReasoningEffort={effectiveReasoningEffort}
        canShareHostModel={isHost && access.tier === "whitelisted"}
        currentRollMode={
          Object.values(gameState?.characters ?? {}).some(
            (c) => c.rollAuthority === "player-declared"
          )
            ? "hybrid"
            : "digital"
        }
        onUpdateRoomSettings={async (patch) => {
          if (!campaignId) return
          const res = await fetch("/api/game/rooms", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "set_settings",
              campaignId,
              ...patch,
            }),
          })
          const data = (await res.json()) as {
            ok?: boolean
            room?: typeof roomState
            messageEs?: string
          }
          if (!res.ok || !data.ok) {
            pushToast({
              title: "No se pudo guardar la configuración",
              description: data.messageEs,
              tone: "rose",
            })
            return
          }
          if (data.room) {
            setRoomState(data.room)
            notifyPeers({
              reason: "settings_changed",
              version: data.room.stateVersion,
            })
          }
          if (patch.rollMode) {
            await handleToggleMode(patch.rollMode)
          }
        }}
      />

      <JoinRoomDialog
        open={joinDialogOpen}
        onClose={() => {
          setJoinDialogOpen(false)
          setJoinInitialCode("")
        }}
        initialCode={joinInitialCode}
        savedCharacters={savedCharacters}
        onJoin={handleJoinRoom}
      />

      <LibraryDialog
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        initialTab={libraryTab}
        savedCharacters={savedCharacters}
        adventurePacks={adventurePacks}
        activeAdventurePack={adventurePack}
        onImportCharacter={handleImportCharacter}
        onDeleteCharacter={handleDeleteSavedCharacter}
        onImportPack={handleImportPack}
        onSaveActivePackToLibrary={
          adventurePack && adventurePack.id !== "aguas-quietas"
            ? () => handleImportPack(adventurePack)
            : undefined
        }
        onDeletePack={handleDeletePack}
        onSelectPackForNewCampaign={(slug) => {
          setSelectedAdventureId(slug)
          handleGoToWelcome()
        }}
      />
    </div>
  )
}

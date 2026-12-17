"use client"

import { Dialog } from "@base-ui/react/dialog"
import type { Character } from "@dungeons/rules"
import {
  AlertTriangleIcon,
  CheckIcon,
  CopyIcon,
  CrownIcon,
  Link2Icon,
  LogOutIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  UploadIcon,
  UserCheckIcon,
  UserMinusIcon,
  UserPlusIcon,
  UsersIcon,
  WifiIcon,
  XIcon,
} from "lucide-react"
import * as React from "react"

import { Button } from "@/components/ui/button"
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider"
import { readJsonFile } from "@/lib/game/browser-files"
import { parseImportedCharacter } from "@/lib/game/character-exchange"
import {
  DEFAULT_ROOM_SETTINGS,
  formatRoomCodeInput,
  isCampaignHost,
  type RoomSettings,
  type RoomState,
} from "@/lib/game/permissions"
import type { SavedCharacterItem } from "@/lib/game/store/types"
import { cn } from "@/lib/utils"

export function RoomManageDialog({
  open,
  onClose,
  campaignTitle,
  room,
  characters,
  onlineMemberIds,
  realtimeConnected,
  onOpenRoom,
  onRegenerateCode,
  onCloseRoom,
  onClaimActor,
  onKickMember,
  onLeaveRoom,
  onRemoveQueuedEntry,
  savedCharacters = [],
  onCreateJoinRequest,
  onCancelJoinRequest,
  onApproveJoinRequest,
  onRejectJoinRequest,
  availableModels = [],
  currentModelId,
  currentReasoningEffort,
  currentRollMode,
  canShareHostModel = false,
  onUpdateRoomSettings,
}: {
  open: boolean
  onClose: () => void
  campaignTitle: string
  room: RoomState | null
  characters: Record<string, Character>
  onlineMemberIds: ReadonlySet<string>
  realtimeConnected: boolean
  onOpenRoom: () => Promise<void>
  onRegenerateCode: () => Promise<void>
  onCloseRoom: () => Promise<void>
  onClaimActor: (
    actorId: string | null,
    options?: { memberId?: string; displayName?: string; reclaim?: boolean }
  ) => Promise<void>
  onKickMember: (memberId: string) => Promise<void>
  onLeaveRoom: () => Promise<void>
  onRemoveQueuedEntry?: (entryId: string) => Promise<void>
  savedCharacters?: readonly SavedCharacterItem[]
  onCreateJoinRequest?: (payload: {
    savedCharacterId?: string
    character?: unknown
    displayName?: string
  }) => Promise<{ ok: boolean; errorEs?: string }>
  onCancelJoinRequest?: (requestId: string) => Promise<void>
  onApproveJoinRequest?: (requestId: string) => Promise<void>
  onRejectJoinRequest?: (requestId: string, note?: string) => Promise<void>
  availableModels?: Array<{ id: string; label: string }>
  currentModelId?: string
  currentReasoningEffort?: string
  currentRollMode?: "digital" | "hybrid"
  canShareHostModel?: boolean
  onUpdateRoomSettings?: (patch: Partial<RoomSettings>) => Promise<void>
}) {
  const { playSound } = useSensoryUI()
  const [busyAction, setBusyAction] = React.useState<string | null>(null)
  const [copiedKind, setCopiedKind] = React.useState<"code" | "link" | null>(
    null
  )
  const [rejectNotes, setRejectNotes] = React.useState<Record<string, string>>(
    {}
  )
  const [selectedRequestCharId, setSelectedRequestCharId] =
    React.useState<string>("")
  const [importedReqChar, setImportedReqChar] =
    React.useState<Character | null>(null)
  const [reqFeedback, setReqFeedback] = React.useState<string | null>(null)
  const reqFileRef = React.useRef<HTMLInputElement | null>(null)

  const isHost = isCampaignHost(room)
  const partyList = Object.values(characters)
  const members = room?.members ?? []
  const roomCode = room?.roomCode ?? null

  async function runBusy(key: string, fn: () => Promise<void>) {
    if (busyAction) return
    setBusyAction(key)
    try {
      await fn()
    } finally {
      setBusyAction(null)
    }
  }

  async function copyText(kind: "code" | "link") {
    if (!roomCode || typeof window === "undefined" || !navigator.clipboard) {
      return
    }
    const value =
      kind === "code"
        ? roomCode
        : `${window.location.origin}/?join=${encodeURIComponent(roomCode)}`
    try {
      await navigator.clipboard.writeText(value)
      playSound("notification.success")
      setCopiedKind(kind)
      window.setTimeout(() => {
        setCopiedKind((prev) => (prev === kind ? null : prev))
      }, 1800)
    } catch {
      playSound("notification.warning")
    }
  }

  const spectatorMembers = members.filter((m) => !m.actorId)

  const duplicateNameCounts = new Map<string, number>()
  for (const m of members) {
    const base = (
      m.displayName || (m.role === "owner" ? "Anfitrión" : "Invitado")
    )
      .trim()
      .toLowerCase()
    duplicateNameCounts.set(base, (duplicateNameCounts.get(base) ?? 0) + 1)
  }

  function formatMemberDisambiguator(
    member: RoomState["members"][number],
    isOnline: boolean
  ): string | null {
    const base = (
      member.displayName || (member.role === "owner" ? "Anfitrión" : "Invitado")
    )
      .trim()
      .toLowerCase()
    if ((duplicateNameCounts.get(base) ?? 0) <= 1) return null
    const shortId = member.memberId.replace(/^owner:/, "").slice(0, 4)
    const statusLabel = isOnline ? "en línea" : "desconectado"
    return `#${shortId} · ${statusLabel}`
  }

  const shareHostModelEnabled = Boolean(room?.settings?.shareHostModel)
  const joinRequests = room?.joinRequests ?? []
  const pendingHostRequests = isHost
    ? joinRequests.filter((r) => r.status === "pending")
    : []
  const myRequest = !isHost ? (joinRequests.find((r) => r.isMine) ?? null) : null
  const avgPartyLevel =
    partyList.length > 0
      ? Math.round(
          (partyList.reduce((acc, ch) => acc + ch.level, 0) /
            partyList.length) *
            10
        ) / 10
      : 1

  async function handleImportRequestFile(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    setReqFeedback(null)
    const parsedFile = await readJsonFile(file)
    if (!parsedFile.ok) {
      playSound("notification.warning")
      setReqFeedback(parsedFile.errorEs)
      return
    }
    const parsedChar = parseImportedCharacter(parsedFile.data)
    if (!parsedChar.ok) {
      playSound("notification.warning")
      setReqFeedback(parsedChar.messageEs)
      return
    }
    playSound("notification.success")
    setImportedReqChar(parsedChar.character)
    setSelectedRequestCharId("")
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          playSound("overlay.close")
          onClose()
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px]" />
        <Dialog.Popup
          role="dialog"
          aria-modal="true"
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[88svh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-card text-xs text-foreground shadow-2xl outline-none"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <UsersIcon className="size-4 shrink-0 text-primary" />
              <div className="min-w-0">
                <Dialog.Title className="truncate font-serif text-sm font-semibold">
                  Sala remota · {campaignTitle}
                </Dialog.Title>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      roomCode
                        ? realtimeConnected
                          ? "bg-emerald-500"
                          : "bg-amber-500"
                        : "bg-muted-foreground/40"
                    )}
                  />
                  <span>
                    {roomCode
                      ? realtimeConnected
                        ? "Realtime conectado"
                        : "Sincronización automática (polling)"
                      : "Sala cerrada (mesa privada)"}
                  </span>
                </div>
              </div>
            </div>
            <Dialog.Close
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Cerrar diálogo de sala"
                  className="size-7 rounded-none"
                >
                  <XIcon className="size-4" />
                </Button>
              }
            />
          </div>

          <div className="flex flex-col gap-4 overflow-y-auto p-4">
            {/* Reglas de sala: modelo, razonamiento y modo */}
            <section
              aria-label="Configuración de sala"
              className="flex flex-col gap-2.5 rounded-none border border-border bg-background/60 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Reglas de sala
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {isHost ? "Control de anfitrión" : "Fijado por el anfitrión"}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-muted-foreground">
                    Modelo
                  </span>
                  <select
                    aria-label="Modelo de la sala"
                    disabled={!isHost || !onUpdateRoomSettings || busyAction !== null}
                    value={
                      room?.settings?.modelId ??
                      currentModelId ??
                      availableModels[0]?.id ??
                      ""
                    }
                    onChange={(e) => {
                      const nextModel = e.target.value || null
                      if (onUpdateRoomSettings) {
                        void runBusy("settings-model", () =>
                          onUpdateRoomSettings({ modelId: nextModel })
                        )
                      }
                    }}
                    className="h-8 rounded-none border border-input bg-background px-2 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {availableModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                    {availableModels.length === 0 && (
                      <option value={room?.settings?.modelId ?? currentModelId ?? ""}>
                        {room?.settings?.modelId ?? currentModelId ?? "Predeterminado"}
                      </option>
                    )}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-muted-foreground">
                    Razonamiento
                  </span>
                  <select
                    aria-label="Razonamiento de la sala"
                    disabled={!isHost || !onUpdateRoomSettings || busyAction !== null}
                    value={
                      room?.settings?.reasoningEffort ??
                      currentReasoningEffort ??
                      "none"
                    }
                    onChange={(e) => {
                      const nextReasoning = e.target.value || "none"
                      if (onUpdateRoomSettings) {
                        void runBusy("settings-reasoning", () =>
                          onUpdateRoomSettings({ reasoningEffort: nextReasoning })
                        )
                      }
                    }}
                    className="h-8 rounded-none border border-input bg-background px-2 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="none">Desactivado</option>
                    <option value="low">Bajo</option>
                    <option value="medium">Medio</option>
                    <option value="high">Alto</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-muted-foreground">
                    Modo de tiradas
                  </span>
                  <select
                    aria-label="Modo de tiradas de la sala"
                    disabled={!isHost || !onUpdateRoomSettings || busyAction !== null}
                    value={
                      room?.settings?.rollMode ??
                      currentRollMode ??
                      DEFAULT_ROOM_SETTINGS.rollMode
                    }
                    onChange={(e) => {
                      const nextMode =
                        e.target.value === "hybrid" ? "hybrid" : "digital"
                      if (onUpdateRoomSettings) {
                        void runBusy("settings-mode", () =>
                          onUpdateRoomSettings({ rollMode: nextMode })
                        )
                      }
                    }}
                    className="h-8 rounded-none border border-input bg-background px-2 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="digital">Auto</option>
                    <option value="hybrid">Manual</option>
                  </select>
                </label>
              </div>

              {(isHost || shareHostModelEnabled) && (
                <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-2.5">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-foreground">
                      Compartir modelo del anfitrión con invitados
                    </p>
                    <p className="text-[10px] leading-snug text-muted-foreground">
                      {shareHostModelEnabled
                        ? "Los invitados usan el modelo de sala configurado por el anfitrión."
                        : canShareHostModel
                          ? "Permite que los invitados Free usen tu modelo pago en esta sala."
                          : "Requiere cuenta autorizada (whitelist) del anfitrión."}
                    </p>
                  </div>
                  {isHost && onUpdateRoomSettings ? (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={shareHostModelEnabled}
                      aria-label="Compartir modelo del anfitrión con invitados"
                      disabled={
                        busyAction !== null ||
                        (!canShareHostModel && !shareHostModelEnabled)
                      }
                      onClick={() => {
                        const nextEnabled = !shareHostModelEnabled
                        playSound("interaction.toggle")
                        void runBusy("settings-share-model", () =>
                          onUpdateRoomSettings({
                            shareHostModel: nextEnabled,
                            ...(nextEnabled && !room?.settings?.modelId && currentModelId
                              ? { modelId: currentModelId }
                              : {}),
                          })
                        )
                      }}
                      className={cn(
                        "inline-flex h-6 w-11 shrink-0 items-center rounded-none border px-0.5 transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                        shareHostModelEnabled
                          ? "justify-end border-primary bg-primary/20"
                          : "justify-start border-border bg-muted/40"
                      )}
                    >
                      <span
                        className={cn(
                          "block size-4 rounded-none transition-colors",
                          shareHostModelEnabled
                            ? "bg-primary"
                            : "bg-muted-foreground/60"
                        )}
                      />
                    </button>
                  ) : (
                    <span className="shrink-0 rounded-none border border-primary/35 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                      Activo
                    </span>
                  )}
                </div>
              )}
            </section>

            {/* Código de sala */}
            <section className="flex flex-col gap-2.5 rounded-none border border-border bg-background/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Código de invitación
                </span>
                <span className="inline-flex items-center gap-1 rounded-none border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  <WifiIcon className="size-2.5" />
                  {members.length} en mesa
                </span>
              </div>

              {roomCode ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-none border border-primary/40 bg-primary/[0.06] px-3 py-2">
                    <span className="font-mono text-lg font-bold tracking-[0.18em] text-foreground">
                      {roomCode}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="rounded-none"
                        onClick={() => void copyText("code")}
                      >
                        {copiedKind === "code" ? (
                          <CheckIcon className="size-3 text-emerald-500" />
                        ) : (
                          <CopyIcon className="size-3" />
                        )}
                        <span>
                          {copiedKind === "code" ? "Copiado" : "Código"}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="rounded-none"
                        onClick={() => void copyText("link")}
                      >
                        {copiedKind === "link" ? (
                          <CheckIcon className="size-3 text-emerald-500" />
                        ) : (
                          <Link2Icon className="size-3" />
                        )}
                        <span>
                          {copiedKind === "link" ? "Copiado" : "Enlace"}
                        </span>
                      </Button>
                    </div>
                  </div>
                  {isHost && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={Boolean(busyAction)}
                        className="rounded-none"
                        onClick={() => void runBusy("regen", onRegenerateCode)}
                      >
                        <RefreshCwIcon className="size-3" />
                        <span>
                          {busyAction === "regen"
                            ? "Regenerando…"
                            : "Nuevo código"}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={Boolean(busyAction)}
                        className="rounded-none text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => void runBusy("close", onCloseRoom)}
                      >
                        {busyAction === "close"
                          ? "Cerrando…"
                          : "Cerrar código de sala"}
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-col gap-2">
                  <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                    {isHost
                      ? "Abrí un código de sala para invitar jugadores remotos. Cada uno podrá reclamar un personaje del grupo y jugar sincronizado en tiempo real."
                      : "El anfitrión cerró temporalmente el código para nuevos ingresos."}
                  </p>
                  {isHost && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={Boolean(busyAction)}
                      className="w-fit rounded-none"
                      onClick={() => void runBusy("open", onOpenRoom)}
                    >
                      <UsersIcon className="size-3.5" />
                      <span>
                        {busyAction === "open"
                          ? "Abriendo sala…"
                          : "Abrir sala remota"}
                      </span>
                    </Button>
                  )}
                </div>
              )}
            </section>

            {/* Solicitudes de ingreso con personaje propio */}
            {isHost && pendingHostRequests.length > 0 && (
              <section className="flex flex-col gap-2 rounded-none border border-primary/40 bg-primary/[0.04] p-3">
                <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-primary uppercase">
                  Solicitudes de ingreso ({pendingHostRequests.length})
                </span>
                <div className="flex flex-col divide-y divide-border border border-border bg-card">
                  {pendingHostRequests.map((req) => {
                    const summary = req.characterSummary
                    const levelMismatch =
                      Math.abs(summary.level - avgPartyLevel) >= 1
                    return (
                      <div
                        key={req.id}
                        className="flex flex-col gap-2 px-3 py-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-serif text-sm font-semibold text-foreground">
                                {summary.name}
                              </span>
                              <span className="rounded-none border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                                Nv. {summary.level}
                              </span>
                              {levelMismatch && (
                                <span
                                  title={`El nivel promedio de la mesa es ${avgPartyLevel}`}
                                  className="inline-flex items-center gap-1 rounded-none border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300"
                                >
                                  <AlertTriangleIcon className="size-2.5" />
                                  Mesa Nv. {avgPartyLevel}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted-foreground">
                              {summary.className} · PG {summary.hpCurrent}/
                              {summary.hpMax} · CA {summary.ac} ·{" "}
                              {summary.knownSpellsCount} conj. ·{" "}
                              {summary.inventoryCount} ítems
                            </p>
                            <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                              Solicitante:{" "}
                              <span className="font-medium text-foreground">
                                {req.displayName || "Jugador invitado"}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            maxLength={160}
                            value={rejectNotes[req.id] ?? ""}
                            onChange={(e) =>
                              setRejectNotes((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                            placeholder="Motivo opcional si rechazás…"
                            className="h-7 min-w-[140px] flex-1 rounded-none border border-border bg-background px-2 text-[11px]"
                          />
                          {onRejectJoinRequest && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={Boolean(busyAction)}
                              className="rounded-none border-destructive/40 text-destructive hover:bg-destructive/10"
                              onClick={() =>
                                void runBusy(`reject:${req.id}`, () =>
                                  onRejectJoinRequest(
                                    req.id,
                                    rejectNotes[req.id]
                                  )
                                )
                              }
                            >
                              {busyAction === `reject:${req.id}`
                                ? "Rechazando…"
                                : "Rechazar"}
                            </Button>
                          )}
                          {onApproveJoinRequest && (
                            <Button
                              type="button"
                              size="xs"
                              disabled={Boolean(busyAction)}
                              className="rounded-none"
                              onClick={() =>
                                void runBusy(`approve:${req.id}`, () =>
                                  onApproveJoinRequest(req.id)
                                )
                              }
                            >
                              <UserPlusIcon className="size-3" />
                              <span>
                                {busyAction === `approve:${req.id}`
                                  ? "Incorporando…"
                                  : "Aprobar e incorporar"}
                              </span>
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            {/* Estado o envío de solicitud para invitado sin personaje */}
            {!isHost && !room?.myActorId && onCreateJoinRequest && (
              <section className="flex flex-col gap-2 rounded-none border border-border bg-background/60 p-3">
                <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Entrar con tu personaje propio
                </span>

                {myRequest?.status === "pending" ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-none border border-primary/40 bg-primary/[0.06] px-2.5 py-2">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">
                        Solicitud pendiente: {myRequest.characterSummary.name}{" "}
                        (Nv. {myRequest.characterSummary.level}{" "}
                        {myRequest.characterSummary.className})
                      </p>
                      <p className="text-[10.5px] text-muted-foreground">
                        Esperando aprobación del anfitrión.
                      </p>
                    </div>
                    {onCancelJoinRequest && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={Boolean(busyAction)}
                        className="rounded-none"
                        onClick={() =>
                          void runBusy(`cancel-req:${myRequest.id}`, () =>
                            onCancelJoinRequest(myRequest.id)
                          )
                        }
                      >
                        Cancelar solicitud
                      </Button>
                    )}
                  </div>
                ) : (
                  <>
                    {myRequest?.status === "rejected" && (
                      <p className="rounded-none border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
                        Tu solicitud con {myRequest.characterSummary.name} fue
                        rechazada
                        {myRequest.note ? `: ${myRequest.note}` : "."}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={selectedRequestCharId}
                        onChange={(e) => {
                          setSelectedRequestCharId(e.target.value)
                          if (e.target.value) setImportedReqChar(null)
                          setReqFeedback(null)
                        }}
                        className="h-8 min-w-[180px] flex-1 rounded-none border border-border bg-background px-2 text-[11px]"
                      >
                        <option value="">
                          {savedCharacters.length > 0
                            ? "Elegí un personaje de tu biblioteca…"
                            : "No hay personajes en tu biblioteca"}
                        </option>
                        {savedCharacters.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.name} — {ch.className} Nv. {ch.level}
                          </option>
                        ))}
                      </select>
                      <input
                        ref={reqFileRef}
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={(e) => void handleImportRequestFile(e)}
                      />
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="h-8 rounded-none"
                        onClick={() => reqFileRef.current?.click()}
                      >
                        <UploadIcon className="size-3" />
                        <span>Importar JSON</span>
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        disabled={
                          Boolean(busyAction) ||
                          (!selectedRequestCharId && !importedReqChar)
                        }
                        className="h-8 rounded-none"
                        onClick={() =>
                          void runBusy("send-join-req", async () => {
                            const res = await onCreateJoinRequest(
                              selectedRequestCharId
                                ? { savedCharacterId: selectedRequestCharId }
                                : { character: importedReqChar }
                            )
                            if (res.ok) {
                              setSelectedRequestCharId("")
                              setImportedReqChar(null)
                              setReqFeedback(null)
                            } else if (res.errorEs) {
                              setReqFeedback(res.errorEs)
                            }
                          })
                        }
                      >
                        Enviar solicitud
                      </Button>
                    </div>
                    {importedReqChar && (
                      <p className="text-[10.5px] text-primary">
                        Listo para enviar: {importedReqChar.name} (
                        {importedReqChar.className} Nv. {importedReqChar.level})
                      </p>
                    )}
                    {reqFeedback && (
                      <p className="text-[10.5px] text-destructive">
                        {reqFeedback}
                      </p>
                    )}
                  </>
                )}
              </section>
            )}

            {/* Asientos / Personajes */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Personajes en la mesa ({partyList.length})
                </span>
                {!room?.myActorId && !isHost && (
                  <span className="text-[10.5px] font-medium text-amber-600 dark:text-amber-400">
                    Reclamá un PJ libre para actuar
                  </span>
                )}
              </div>

              <div className="flex flex-col divide-y divide-border border border-border bg-background/50">
                {partyList.map((char) => {
                  const holder = members.find((m) => m.actorId === char.id)
                  const isMine = Boolean(holder?.isSelf)
                  const isOnline =
                    Boolean(holder?.isSelf) ||
                    Boolean(holder && onlineMemberIds.has(holder.memberId))
                  const holderLabel = holder
                    ? holder.displayName ||
                      (holder.role === "owner" ? "Anfitrión" : "Jugador")
                    : "Libre"
                  const holderDisambiguator = holder
                    ? formatMemberDisambiguator(holder, isOnline)
                    : null

                  return (
                    <div
                      key={char.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "size-1.5 shrink-0 rounded-full",
                              holder
                                ? isOnline
                                  ? "bg-emerald-500"
                                  : "bg-muted-foreground/45"
                                : "bg-border"
                            )}
                          />
                          <span className="truncate font-medium text-foreground">
                            {char.name}
                          </span>
                          <span className="shrink-0 text-[10.5px] text-muted-foreground">
                            · {char.className}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 pl-3 text-[10.5px] text-muted-foreground">
                          {holder?.role === "owner" && (
                            <CrownIcon className="size-2.5 text-amber-500" />
                          )}
                          <span>
                            {holderLabel}
                            {isMine ? " (vos)" : ""}
                          </span>
                          {holderDisambiguator && (
                            <span className="rounded-none border border-border bg-muted/40 px-1 py-0.5 font-mono text-[9.5px] tabular-nums">
                              {holderDisambiguator}
                            </span>
                          )}
                          {holder && !isMine && !isOnline && !holderDisambiguator && (
                            <span className="font-mono text-[9.5px] text-muted-foreground/80">
                              · desconectado
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {!holder && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={Boolean(busyAction)}
                            className="rounded-none"
                            onClick={() =>
                              void runBusy(`claim:${char.id}`, () =>
                                onClaimActor(char.id)
                              )
                            }
                          >
                            <UserCheckIcon className="size-3" />
                            <span>Reclamar</span>
                          </Button>
                        )}
                        {isMine && (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            disabled={Boolean(busyAction)}
                            className="rounded-none text-muted-foreground hover:text-foreground"
                            onClick={() =>
                              void runBusy(`release:${char.id}`, () =>
                                onClaimActor(null)
                              )
                            }
                          >
                            Liberar
                          </Button>
                        )}
                        {holder && !isMine && isHost && (
                          <>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={Boolean(busyAction)}
                              className="rounded-none text-muted-foreground hover:text-foreground"
                              onClick={() =>
                                void runBusy(`host-release:${char.id}`, () =>
                                  onClaimActor(null, {
                                    memberId: holder.memberId,
                                  })
                                )
                              }
                            >
                              Liberar
                            </Button>
                            {holder.role !== "owner" && (
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                title="Expulsar jugador de la sala"
                                aria-label={`Expulsar a ${holderLabel}`}
                                disabled={Boolean(busyAction)}
                                className="rounded-none text-muted-foreground hover:text-destructive"
                                onClick={() =>
                                  void runBusy(`kick:${holder.memberId}`, () =>
                                    onKickMember(holder.memberId)
                                  )
                                }
                              >
                                <UserMinusIcon className="size-3" />
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>

            {/* Cola grupal compartida */}
            {room && (room.queue.length > 0 || room.paused) && (
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                    Cola grupal ({room.queue.length})
                  </span>
                  <span
                    className={cn(
                      "text-[10.5px] font-medium",
                      room.paused
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-muted-foreground"
                    )}
                  >
                    {room.paused
                      ? "DM en pausa · se envía todo junto"
                      : "Se envía con el próximo turno"}
                  </span>
                </div>

                {room.queue.length === 0 ? (
                  <p className="border border-dashed border-border px-3 py-2 text-[11px] text-muted-foreground">
                    Todavía no hay acciones en la cola.
                  </p>
                ) : (
                  <ul className="flex flex-col divide-y divide-border border border-border bg-background/50">
                    {room.queue.map((entry) => {
                      const actor = characters[entry.actorId]
                      const who = entry.displayName ?? actor?.name ?? "Jugador"
                      return (
                        <li
                          key={entry.id}
                          className="flex items-start justify-between gap-2 px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                              <span className="truncate font-medium text-foreground">
                                {actor?.name ?? entry.actorId}
                              </span>
                              <span className="truncate">
                                · {who}
                                {entry.isMine ? " (vos)" : ""}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-foreground/90">
                              {entry.text}
                            </p>
                          </div>
                          {(entry.isMine || isHost) && onRemoveQueuedEntry && (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={Boolean(busyAction)}
                              className="shrink-0 rounded-none text-muted-foreground hover:text-destructive"
                              onClick={() =>
                                void runBusy(`queue:${entry.id}`, () =>
                                  onRemoveQueuedEntry(entry.id)
                                )
                              }
                            >
                              {busyAction === `queue:${entry.id}`
                                ? "Quitando…"
                                : "Quitar"}
                            </Button>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            )}

            {/* Integrantes sin PJ */}
            {spectatorMembers.length > 0 && (
              <section className="flex flex-col gap-1.5">
                <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Sin personaje asignado ({spectatorMembers.length})
                </span>
                <div className="flex flex-col divide-y divide-border border border-border bg-background/40">
                  {spectatorMembers.map((member) => {
                    const isOnline =
                      member.isSelf || onlineMemberIds.has(member.memberId)
                    const label =
                      member.displayName ||
                      (member.role === "owner" ? "Anfitrión" : "Invitado")
                    const disambiguator = formatMemberDisambiguator(
                      member,
                      isOnline
                    )
                    return (
                      <div
                        key={member.memberId}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]"
                      >
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "size-1.5 rounded-full",
                              isOnline
                                ? "bg-emerald-500"
                                : "bg-muted-foreground/40"
                            )}
                          />
                          <span>
                            {label}
                            {member.isSelf ? " (vos)" : ""}
                          </span>
                          {disambiguator && (
                            <span className="rounded-none border border-border bg-muted/40 px-1 py-0.5 font-mono text-[9.5px] text-muted-foreground tabular-nums">
                              {disambiguator}
                            </span>
                          )}
                        </span>
                        {isHost && member.role !== "owner" && (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            disabled={Boolean(busyAction)}
                            className="rounded-none text-muted-foreground hover:text-destructive"
                            onClick={() =>
                              void runBusy(`kick:${member.memberId}`, () =>
                                onKickMember(member.memberId)
                              )
                            }
                          >
                            Expulsar
                          </Button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            {/* Resumen de permisos + acción de salida */}
            <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheckIcon className="size-3.5 shrink-0 text-primary/80" />
                <span>
                  El anfitrión controla rollback, modo y sesión; cada jugador
                  actúa con su PJ.
                </span>
              </span>
              {!isHost && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  className="shrink-0 rounded-none border-destructive/40 text-destructive hover:bg-destructive/10"
                  onClick={() => void runBusy("leave", onLeaveRoom)}
                >
                  <LogOutIcon className="size-3" />
                  <span>{busyAction === "leave" ? "Saliendo…" : "Salir"}</span>
                </Button>
              )}
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function JoinRoomDialog({
  open,
  onClose,
  initialCode = "",
  savedCharacters = [],
  onJoin,
}: {
  open: boolean
  onClose: () => void
  initialCode?: string
  savedCharacters?: readonly SavedCharacterItem[]
  onJoin: (
    roomCode: string,
    displayName?: string,
    characterAttach?: { savedCharacterId?: string; character?: unknown }
  ) => Promise<{ ok: boolean; errorEs?: string }>
}) {
  const { playSound } = useSensoryUI()
  const [codeDraft, setCodeDraft] = React.useState<string | null>(null)
  const [displayName, setDisplayName] = React.useState("")
  const [selectedSavedId, setSelectedSavedId] = React.useState("")
  const [importedChar, setImportedChar] = React.useState<Character | null>(null)
  const [submitting, setSubmitting] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)

  const code = codeDraft ?? formatRoomCodeInput(initialCode)

  async function handleJoinCharacterFile(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    setErrorMsg(null)
    const parsedFile = await readJsonFile(file)
    if (!parsedFile.ok) {
      playSound("notification.warning")
      setErrorMsg(parsedFile.errorEs)
      return
    }
    const parsedChar = parseImportedCharacter(parsedFile.data)
    if (!parsedChar.ok) {
      playSound("notification.warning")
      setErrorMsg(parsedChar.messageEs)
      return
    }
    playSound("notification.success")
    setImportedChar(parsedChar.character)
    setSelectedSavedId("")
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting) return
    const formatted = formatRoomCodeInput(code)
    if (formatted.replace("-", "").length !== 8) {
      playSound("notification.warning")
      setErrorMsg("El código debe tener 8 caracteres (ej. K7M2-P9QX).")
      return
    }

    setSubmitting(true)
    setErrorMsg(null)
    try {
      const attach = selectedSavedId
        ? { savedCharacterId: selectedSavedId }
        : importedChar
          ? { character: importedChar }
          : undefined
      const res = await onJoin(
        formatted,
        displayName.trim() || undefined,
        attach
      )
      if (res.ok) {
        playSound("notification.success")
        setCodeDraft("")
        setDisplayName("")
        setSelectedSavedId("")
        setImportedChar(null)
        onClose()
      } else {
        playSound("notification.warning")
        setErrorMsg(res.errorEs ?? "No se pudo ingresar a la sala.")
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          playSound("overlay.close")
          setCodeDraft(null)
          setErrorMsg(null)
          onClose()
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px]" />
        <Dialog.Popup
          role="dialog"
          aria-modal="true"
          className="fixed top-1/2 left-1/2 z-50 flex w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-card text-xs text-foreground shadow-2xl outline-none"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <UsersIcon className="size-4 text-primary" />
              <Dialog.Title className="font-serif text-sm font-semibold">
                Unirse a una sala remota
              </Dialog.Title>
            </div>
            <Dialog.Close
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Cerrar diálogo de ingreso"
                  className="size-7 rounded-none"
                >
                  <XIcon className="size-4" />
                </Button>
              }
            />
          </div>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="flex flex-col gap-3 p-4"
          >
            <div className="flex flex-col gap-1">
              <label
                htmlFor="join-room-code-input"
                className="font-mono text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase"
              >
                Código de sala
              </label>
              <input
                id="join-room-code-input"
                type="text"
                autoFocus
                autoComplete="off"
                spellCheck={false}
                maxLength={9}
                value={code}
                onChange={(e) => {
                  setCodeDraft(formatRoomCodeInput(e.target.value))
                  setErrorMsg(null)
                }}
                placeholder="K7M2-P9QX"
                className="h-10 w-full rounded-none border border-border bg-background px-3 font-mono text-base font-semibold tracking-[0.18em] text-foreground placeholder:tracking-[0.14em] placeholder:text-muted-foreground/45 focus:border-primary focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="join-room-alias-input"
                className="font-mono text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase"
              >
                Tu nombre o alias (opcional)
              </label>
              <input
                id="join-room-alias-input"
                type="text"
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ej. Sofía"
                className="h-9 w-full rounded-none border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground/55 focus:border-primary focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5 border-t border-border/70 pt-2.5">
              <label
                htmlFor="join-room-character-select"
                className="font-mono text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase"
              >
                Solicitar entrar con tu personaje (opcional)
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  id="join-room-character-select"
                  value={selectedSavedId}
                  onChange={(e) => {
                    setSelectedSavedId(e.target.value)
                    if (e.target.value) setImportedChar(null)
                    setErrorMsg(null)
                  }}
                  className="h-8 min-w-0 flex-1 rounded-none border border-border bg-background px-2 text-[11px] text-foreground"
                >
                  <option value="">Elegir personaje libre de la mesa</option>
                  {savedCharacters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name} — {ch.className} Nv. {ch.level}
                    </option>
                  ))}
                </select>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => void handleJoinCharacterFile(e)}
                />
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-8 shrink-0 rounded-none"
                  onClick={() => fileInputRef.current?.click()}
                  title="Importar personaje desde JSON"
                >
                  <UploadIcon className="size-3" />
                  <span>JSON</span>
                </Button>
              </div>
              {importedChar && (
                <div className="flex items-center justify-between gap-2 rounded-none border border-primary/40 bg-primary/[0.06] px-2 py-1 text-[10.5px] text-primary">
                  <span className="truncate">
                    Adjunto: {importedChar.name} ({importedChar.className} Nv.{" "}
                    {importedChar.level})
                  </span>
                  <button
                    type="button"
                    onClick={() => setImportedChar(null)}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    Quitar
                  </button>
                </div>
              )}
            </div>

            {errorMsg && (
              <p className="rounded-none border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-none"
                onClick={onClose}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submitting}
                className="rounded-none"
              >
                {submitting ? "Ingresando…" : "Unirse a la sala"}
              </Button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

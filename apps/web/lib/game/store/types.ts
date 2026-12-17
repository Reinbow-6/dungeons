import type {
  AdventurePack,
  Character,
  CustomCharacterInput,
  GameEvent,
  GameState,
  RollbackResult,
  RulesetProfile,
} from "@dungeons/rules"

import type { AdventurePackSummary } from "@/lib/game/adventure-packs"
import type { CampaignEngine } from "@/lib/models"
import type {
  RoomJoinRequestSummary,
  RoomMemberRole,
  RoomMemberSummary,
  RoomQueueEntry,
  RoomSettings,
  RoomState,
} from "@/lib/game/permissions"

export type {
  RoomJoinRequestSummary,
  RoomMemberRole,
  RoomMemberSummary,
  RoomQueueEntry,
  RoomSettings,
  RoomState,
}

export interface LibraryOwnerRef {
  guestId: string
  userId?: string | null
}

export interface SavedCharacterItem {
  id: string
  name: string
  classId: string
  className: string
  speciesId?: string
  species: string
  level: number
  hpMax: number
  ac: number
  sheet: Character
  createdAt: string
  updatedAt: string
}

export interface RoomJoinRequestRecord {
  id: string
  campaignId: string
  guestId: string
  userId: string | null
  displayName: string | null
  savedCharacterId: string | null
  characterSnapshot: Character
  status: "pending" | "approved" | "rejected"
  note: string | null
  createdAt: string
  resolvedAt: string | null
}

export type RoomJoinRequestMutationResult =
  | { ok: true; request: RoomJoinRequestRecord; room: RoomState }
  | {
      ok: false
      code: "NOT_FOUND" | "FORBIDDEN" | "INVALID_ACTION"
      messageEs: string
    }

export interface StoredMessage {
  id: string
  role: "user" | "assistant" | "system"
  parts: unknown[]
  createdAt: string
  eventSeq?: number | null
  revertedBySeq?: number | null
}

/** Error estructurado para commits con seq de cliente desactualizado. */
export class StaleSeqError extends Error {
  readonly code = "STALE_SEQ"

  constructor(
    readonly expectedSeq: number,
    readonly actualSeq: number
  ) {
    super(
      `Secuencia obsoleta: el cliente esperaba ${expectedSeq} pero el servidor tiene ${actualSeq}. Recargá el estado y reintentá.`
    )
    this.name = "StaleSeqError"
  }
}

export function isStaleSeqError(err: unknown): err is StaleSeqError {
  return (
    err instanceof StaleSeqError ||
    (typeof err === "object" &&
      err !== null &&
      (err as { code?: unknown }).code === "STALE_SEQ")
  )
}

export type MemoryFactCategory =
  "npc" | "promise" | "milestone" | "scene" | "item"

export interface StoredMemoryFact {
  id: string
  campaignId: string
  sessionId: string | null
  category: string
  content: string
  importance: number
  eventSeq: number
  revertedBySeq: number | null
  source: string
  createdAt: string
}

export interface SaveMemoryFactInput {
  category: string
  content: string
  importance?: number
  eventSeq: number
  source?: string
}

export interface SessionSummaryItem {
  id: string
  sessionNumber: number
  summary: string
  startedAt: string
  endedAt: string | null
}

export interface CampaignSummary {
  campaignId: string
  title: string
  adventureId: string
  ruleset: RulesetProfile
  engine?: CampaignEngine
  sceneId: string
  sceneTitleEs?: string
  lastSeq: number
  role: string
  roomCode?: string | null
  memberCount?: number
  updatedAt: string
}

export interface PaginatedCampaignList {
  items: CampaignSummary[]
  total: number
  limit: number
  offset: number
}

export interface LoadedCampaign {
  campaignId: string
  sessionId: string
  sessionNumber: number
  title: string
  adventureId: string
  adventurePack?: AdventurePack
  ruleset: RulesetProfile
  engine: CampaignEngine
  worldSummary: string
  initialState: GameState
  state: GameState
  /**
   * Máximo `seq` existente en `event_log` (incluyendo eventos revertidos y filas ROLLBACK).
   * Usar como `expectedSeq` en `appendEvent` para concurrencia optimista sin falsos STALE_SEQ tras rollback.
   */
  logHeadSeq: number
  events: GameEvent[]
  messages: StoredMessage[]
  sessionSummaries: SessionSummaryItem[]
  memoryFacts: StoredMemoryFact[]
  room: RoomState
}

export type JoinRoomResult =
  | { ok: true; campaign: LoadedCampaign }
  | { ok: false; code: "ROOM_NOT_FOUND" | "ROOM_FULL"; messageEs: string }

export type ClaimActorResult =
  | { ok: true; room: RoomState }
  | {
      ok: false
      code:
        "NOT_FOUND" | "FORBIDDEN" | "ACTOR_NOT_FOUND" | "ACTOR_ALREADY_CLAIMED"
      messageEs: string
    }

export type RoomMutationResult =
  | { ok: true; room: RoomState }
  | {
      ok: false
      code: "NOT_FOUND" | "FORBIDDEN" | "INVALID_ACTION"
      messageEs: string
    }

export type RoomQueueMutationResult =
  | { ok: true; queue: RoomQueueEntry[]; stateVersion: number }
  | {
      ok: false
      code: "NOT_FOUND" | "FORBIDDEN" | "INVALID_INPUT" | "ALREADY_CONSUMED"
      messageEs: string
    }

export type AcquireTurnLockResult =
  | { acquired: true; stateVersion: number }
  | { acquired: false; busyActorId: string | null }

export interface RoomSyncSnapshot {
  stateVersion: number
  dmBusy: boolean
  dmBusyActorId: string | null
}

export interface CreateCampaignInput {
  guestId: string
  ownerUserId?: string | null
  adventureId?: string
  presetId?: string
  party?: Array<
    | { presetId: string; playerName?: string }
    | { custom: CustomCharacterInput; playerName?: string }
    | { character: Character; playerName?: string }
  >
  mode?: "digital" | "hybrid"
  ruleset?: RulesetProfile
  engine?: CampaignEngine
  title?: string
}

export interface CampaignAccessInfo {
  campaignId: string
  sessionId: string
  ownerGuestId: string
  isHost: boolean
  logHeadSeq: number
}

export type StoreRollbackResult =
  | RollbackResult
  | {
      ok: false;
      code: "FORBIDDEN";
      messageEs: string;
    };

export interface GameStore {
  createCampaign(input: CreateCampaignInput): Promise<LoadedCampaign>
  setCampaignEngine(
    campaignId: string,
    guestId: string,
    engine: CampaignEngine
  ): Promise<boolean>
  seedOpeningIntro(
    campaignId: string,
    guestId: string
  ): Promise<LoadedCampaign | null>
  getLatestCampaignForGuest(guestId: string): Promise<LoadedCampaign | null>
  loadCampaign(
    campaignId: string,
    guestId: string
  ): Promise<LoadedCampaign | null>
  getCampaignAccess(
    campaignId: string,
    guestId: string
  ): Promise<CampaignAccessInfo | null>
  listMemoryFacts(
    campaignId: string,
    guestId: string
  ): Promise<StoredMemoryFact[] | null>
  listCampaignsForGuest(
    guestId: string,
    options?: { limit?: number; offset?: number }
  ): Promise<PaginatedCampaignList>
  deleteCampaign(campaignId: string, guestId: string): Promise<boolean>
  deleteAllCampaignsForGuest(
    guestId: string,
    options?: { exceptCampaignId?: string }
  ): Promise<number>
  addCampaignMember(
    campaignId: string,
    ownerGuestId: string,
    memberGuestId: string,
    role?: string
  ): Promise<boolean>
  startNewSession(
    campaignId: string,
    guestId: string,
    options?: { closingSummary?: string; worldSummary?: string }
  ): Promise<LoadedCampaign | null>
  appendEvent(
    campaignId: string,
    sessionId: string,
    event: GameEvent,
    nextState: GameState,
    expectedSeq?: number
  ): Promise<void>
  rollbackCampaign(
    campaignId: string,
    guestId: string,
    targetSeq: number
  ): Promise<StoreRollbackResult>
  updateTableMode(
    campaignId: string,
    guestId: string,
    mode: "digital" | "hybrid"
  ): Promise<LoadedCampaign | null>
  saveMessages(
    campaignId: string,
    sessionId: string,
    entries: Array<{
      id?: string
      role: "user" | "assistant" | "system"
      parts: unknown[]
    }>,
    currentSeq?: number
  ): Promise<void>
  updateMessageText(
    campaignId: string,
    guestId: string,
    messageId: string,
    text: string,
    fallbackPreviousText?: string
  ): Promise<StoredMessage | null>
  saveMemoryFacts(
    campaignId: string,
    sessionId: string,
    facts: SaveMemoryFactInput[]
  ): Promise<StoredMemoryFact[]>
  updateMemoryFact(
    campaignId: string,
    guestId: string,
    factId: string,
    updates: {
      category?: MemoryFactCategory
      content?: string
      importance?: number
    }
  ): Promise<StoredMemoryFact | null>
  deleteMemoryFact(
    campaignId: string,
    guestId: string,
    factId: string
  ): Promise<boolean>
  upsertAdventurePack(
    guestId: string,
    pack: AdventurePack,
    ownerUserId?: string | null
  ): Promise<AdventurePackSummary>
  listAdventurePacks(
    guestId: string,
    ownerUserId?: string | null
  ): Promise<AdventurePackSummary[]>
  getAdventurePack(
    id: string,
    guestId: string,
    ownerUserId?: string | null
  ): Promise<AdventurePack | null>
  deleteAdventurePack(
    slug: string,
    guestId: string,
    ownerUserId?: string | null
  ): Promise<boolean>
  listSavedCharacters(owner: LibraryOwnerRef): Promise<SavedCharacterItem[]>
  getSavedCharacter(
    id: string,
    owner: LibraryOwnerRef
  ): Promise<SavedCharacterItem | null>
  upsertSavedCharacter(
    owner: LibraryOwnerRef,
    input: { id?: string; sheet: Character }
  ): Promise<SavedCharacterItem>
  deleteSavedCharacter(id: string, owner: LibraryOwnerRef): Promise<boolean>
  // Remote multiplayer room operations
  openRoom(campaignId: string, ownerGuestId: string): Promise<RoomState | null>
  regenerateRoomCode(
    campaignId: string,
    ownerGuestId: string
  ): Promise<RoomState | null>
  closeRoom(campaignId: string, ownerGuestId: string): Promise<RoomState | null>
  setRoomPaused(
    campaignId: string,
    ownerGuestId: string,
    paused: boolean
  ): Promise<RoomState | null>
  setRoomSettings(
    campaignId: string,
    ownerGuestId: string,
    settings: Partial<RoomSettings>
  ): Promise<RoomState | null>
  joinRoomByCode(
    roomCode: string,
    guestId: string,
    displayName?: string
  ): Promise<JoinRoomResult>
  claimActor(
    campaignId: string,
    guestId: string,
    actorId: string | null,
    options?: {
      targetMemberId?: string
      displayName?: string
      reclaim?: boolean
    }
  ): Promise<ClaimActorResult>
  removeRoomMember(
    campaignId: string,
    guestId: string,
    targetMemberId?: string
  ): Promise<RoomMutationResult>
  createRoomJoinRequest(
    campaignId: string,
    guestId: string,
    input: {
      userId?: string | null
      displayName?: string
      savedCharacterId?: string | null
      character: Character
    }
  ): Promise<RoomJoinRequestMutationResult>
  getRoomJoinRequest(
    campaignId: string,
    requestId: string
  ): Promise<RoomJoinRequestRecord | null>
  resolveRoomJoinRequest(
    campaignId: string,
    ownerGuestId: string,
    requestId: string,
    decision: { status: "approved" | "rejected"; note?: string }
  ): Promise<RoomMutationResult>
  cancelRoomJoinRequest(
    campaignId: string,
    guestId: string,
    requestId: string
  ): Promise<RoomMutationResult>
  clearActorFromRoom(campaignId: string, actorId: string): Promise<void>
  enqueueRoomAction(
    campaignId: string,
    guestId: string,
    actorId: string,
    text: string
  ): Promise<RoomQueueMutationResult>
  removeQueuedRoomAction(
    campaignId: string,
    guestId: string,
    entryId?: string
  ): Promise<RoomQueueMutationResult>
  consumeRoomQueue(
    campaignId: string,
    ownerGuestId: string
  ): Promise<{ entries: RoomQueueEntry[]; stateVersion: number } | null>
  acquireTurnLock(
    campaignId: string,
    guestId: string,
    actorId: string | null,
    ttlMs?: number
  ): Promise<AcquireTurnLockResult>
  releaseTurnLock(campaignId: string, guestId: string): Promise<number>
  getRoomSyncState(
    campaignId: string,
    guestId: string
  ): Promise<RoomSyncSnapshot | null>
  patchAssistantToolOutput(
    campaignId: string,
    toolCallId: string,
    output: unknown,
    options?: { fallbackTextIfEmpty?: string }
  ): Promise<boolean>
}

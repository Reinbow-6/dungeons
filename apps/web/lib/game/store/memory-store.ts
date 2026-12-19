import { randomUUID } from "node:crypto"
import {
  createDefaultAuthority,
  reduceEvents,
  rollbackToSeq,
  type AdventurePack,
  type Character,
  type GameEvent,
  type GameState,
  type RulesetProfile,
} from "@dungeons/rules"

import {
  type AdventurePackSummary,
  getBuiltinAdventurePack,
  getFallbackAdventurePack,
  listBuiltinAdventurePackSummaries,
  summarizeAdventurePack,
} from "@/lib/game/adventure-packs"
import { buildSeededIntroParts } from "@/lib/game/intro"
import { buildInitialPartyCampaignState } from "@/lib/game/presets"
import {
  DEFAULT_ROOM_SETTINGS,
  isCampaignHost,
} from "@/lib/game/permissions"
import {
  normalizeCampaignEngine,
  type CampaignEngine,
} from "@/lib/models"
import {
  generateRoomChannelSecret,
  generateRoomCode,
  normalizeRoomCode,
} from "@/lib/game/room-code"
import {
  buildRoomState,
  computeLogHeadSeq,
  DEFAULT_TURN_LOCK_TTL_MS,
  extractMessageConcatenatedText,
  MAX_ROOM_MEMBERS,
  normalizePartyInput,
  patchToolOutputInParts,
  type RawMemberRow,
  type RawQueueRow,
  replaceMessagePartsText,
  sortMemoryFacts,
  UUID_REGEX,
} from "./helpers"
import {
  StaleSeqError,
  type AcquireTurnLockResult,
  type CampaignAccessInfo,
  type ClaimActorResult,
  type CreateCampaignInput,
  type GameStore,
  type JoinRoomResult,
  type LibraryOwnerRef,
  type LoadedCampaign,
  type MemoryFactCategory,
  type PaginatedCampaignList,
  type RoomJoinRequestMutationResult,
  type RoomJoinRequestRecord,
  type RoomMutationResult,
  type RoomQueueEntry,
  type RoomQueueMutationResult,
  type RoomState,
  type RoomSyncSnapshot,
  type SaveMemoryFactInput,
  type SavedCharacterItem,
  type SessionSummaryItem,
  type StoreRollbackResult,
  type StoredMemoryFact,
  type StoredMessage,
} from "./types"

interface InMemoryPackRecord {
  ownerGuestId: string
  ownerUserId: string | null
  pack: AdventurePack
  updatedAt: string
}

interface InMemorySavedCharacterRecord extends SavedCharacterItem {
  ownerGuestId: string
  ownerUserId: string | null
}

interface InMemoryCampaignRecord {
  ownerGuestId: string
  ownerUserId: string | null
  members: RawMemberRow[]
  queue: RawQueueRow[]
  joinRequests: RoomJoinRequestRecord[]
  roomCode: string | null
  roomChannelSecret: string | null
  roomPaused: boolean
  roomSettings: {
    modelId: string | null
    reasoningEffort: string | null
    rollMode: "digital" | "hybrid"
  } | null
  stateVersion: number
  turnLockOwnerGuestId: string | null
  turnLockActorId: string | null
  turnLockExpiresAtMs: number | null
  campaignId: string
  sessionId: string
  sessionNumber: number
  title: string
  adventureId: string
  adventurePack: AdventurePack
  ruleset: RulesetProfile
  engine: CampaignEngine
  worldSummary: string
  initialState: GameState
  state: GameState
  logHeadSeq: number
  events: GameEvent[]
  messages: StoredMessage[]
  sessions: SessionSummaryItem[]
  memoryFacts: StoredMemoryFact[]
  createdAtMs: number
  updatedAt: string
}

/**
 * Deterministic in-memory GameStore for unit/integration tests without Postgres.
 */
export class InMemoryGameStore implements GameStore {
  private campaigns = new Map<string, InMemoryCampaignRecord>()
  private packs = new Map<string, InMemoryPackRecord>()
  private savedCharacters = new Map<string, InMemorySavedCharacterRecord>()

  private matchesLibraryOwner(
    row: { ownerGuestId: string; ownerUserId: string | null },
    owner: LibraryOwnerRef
  ): boolean {
    if (owner.userId && row.ownerUserId === owner.userId) return true
    return row.ownerGuestId === owner.guestId
  }

  async upsertAdventurePack(
    guestId: string,
    pack: AdventurePack,
    ownerUserId?: string | null
  ): Promise<AdventurePackSummary> {
    const updatedAt = new Date().toISOString()
    const normalizedUserId = ownerUserId ?? null
    const existingEntry = Array.from(this.packs.entries()).find(
      ([, rec]) =>
        rec.pack.id === pack.id &&
        this.matchesLibraryOwner(rec, { guestId, userId: normalizedUserId })
    )
    const key = existingEntry?.[0] ?? `${guestId}:${pack.id}`
    this.packs.set(key, {
      ownerGuestId: existingEntry?.[1].ownerGuestId ?? guestId,
      ownerUserId: normalizedUserId ?? existingEntry?.[1].ownerUserId ?? null,
      pack,
      updatedAt,
    })
    return summarizeAdventurePack(pack, { builtin: false, updatedAt })
  }

  async listAdventurePacks(
    guestId: string,
    ownerUserId?: string | null
  ): Promise<AdventurePackSummary[]> {
    const owner: LibraryOwnerRef = { guestId, userId: ownerUserId ?? null }
    const bySlug = new Map<string, InMemoryPackRecord>()
    for (const rec of this.packs.values()) {
      if (!this.matchesLibraryOwner(rec, owner)) continue
      const prev = bySlug.get(rec.pack.id)
      if (!prev || rec.updatedAt > prev.updatedAt) {
        bySlug.set(rec.pack.id, rec)
      }
    }
    const custom = Array.from(bySlug.values())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ pack, updatedAt }) =>
        summarizeAdventurePack(pack, { builtin: false, updatedAt })
      )
    return [...listBuiltinAdventurePackSummaries(), ...custom]
  }

  async getAdventurePack(
    id: string,
    guestId: string,
    ownerUserId?: string | null
  ): Promise<AdventurePack | null> {
    const builtin = getBuiltinAdventurePack(id)
    if (builtin) return builtin
    const owner: LibraryOwnerRef = { guestId, userId: ownerUserId ?? null }
    for (const rec of this.packs.values()) {
      if (rec.pack.id === id && this.matchesLibraryOwner(rec, owner)) {
        return rec.pack
      }
    }
    return null
  }

  async deleteAdventurePack(
    slug: string,
    guestId: string,
    ownerUserId?: string | null
  ): Promise<boolean> {
    const owner: LibraryOwnerRef = { guestId, userId: ownerUserId ?? null }
    let deleted = false
    for (const [key, rec] of this.packs.entries()) {
      if (rec.pack.id === slug && this.matchesLibraryOwner(rec, owner)) {
        this.packs.delete(key)
        deleted = true
      }
    }
    return deleted
  }

  private toSavedCharacterItem(
    rec: InMemorySavedCharacterRecord
  ): SavedCharacterItem {
    return {
      id: rec.id,
      name: rec.name,
      classId: rec.classId,
      className: rec.className,
      ...(rec.speciesId ? { speciesId: rec.speciesId } : {}),
      species: rec.species,
      level: rec.level,
      hpMax: rec.hpMax,
      ac: rec.ac,
      sheet: structuredClone(rec.sheet),
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    }
  }

  async listSavedCharacters(
    owner: LibraryOwnerRef
  ): Promise<SavedCharacterItem[]> {
    return Array.from(this.savedCharacters.values())
      .filter((rec) => this.matchesLibraryOwner(rec, owner))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((rec) => this.toSavedCharacterItem(rec))
  }

  async getSavedCharacter(
    id: string,
    owner: LibraryOwnerRef
  ): Promise<SavedCharacterItem | null> {
    const rec = this.savedCharacters.get(id)
    if (!rec || !this.matchesLibraryOwner(rec, owner)) return null
    return this.toSavedCharacterItem(rec)
  }

  async upsertSavedCharacter(
    owner: LibraryOwnerRef,
    input: { id?: string; sheet: Character }
  ): Promise<SavedCharacterItem> {
    const nowIso = new Date().toISOString()
    const existing = input.id ? this.savedCharacters.get(input.id) : undefined
    const canUpdate = existing && this.matchesLibraryOwner(existing, owner)
    const id = canUpdate ? existing.id : randomUUID()
    const sheet = structuredClone(input.sheet)
    const rec: InMemorySavedCharacterRecord = {
      id,
      ownerGuestId: canUpdate ? existing.ownerGuestId : owner.guestId,
      ownerUserId: (owner.userId ?? (canUpdate ? existing.ownerUserId : null)) || null,
      name: sheet.name,
      classId: sheet.classId ?? "fighter",
      className: sheet.className,
      ...(sheet.speciesId ? { speciesId: sheet.speciesId } : {}),
      species: sheet.species,
      level: sheet.level,
      hpMax: sheet.hp.max,
      ac: sheet.ac,
      sheet,
      createdAt: canUpdate ? existing.createdAt : nowIso,
      updatedAt: nowIso,
    }
    this.savedCharacters.set(id, rec)
    return this.toSavedCharacterItem(rec)
  }

  async deleteSavedCharacter(
    id: string,
    owner: LibraryOwnerRef
  ): Promise<boolean> {
    const rec = this.savedCharacters.get(id)
    if (!rec || !this.matchesLibraryOwner(rec, owner)) return false
    return this.savedCharacters.delete(id)
  }

  private hasAccess(record: InMemoryCampaignRecord, guestId: string): boolean {
    return (
      record.ownerGuestId === guestId ||
      record.members.some((m) => m.guestId === guestId)
    )
  }

  private getRole(record: InMemoryCampaignRecord, guestId: string): string {
    if (record.ownerGuestId === guestId) return "owner"
    return record.members.find((m) => m.guestId === guestId)?.role ?? "player"
  }

  async createCampaign(input: CreateCampaignInput): Promise<LoadedCampaign> {
    const campaignId = randomUUID()
    const sessionId = randomUUID()
    const mode = input.mode === "hybrid" ? "hybrid" : "digital"
    const party = normalizePartyInput(input, mode)
    const requestedAdventureId = input.adventureId?.trim() || "aguas-quietas"
    const resolvedPack = await this.getAdventurePack(
      requestedAdventureId,
      input.guestId,
      input.ownerUserId
    )
    if (!resolvedPack && input.adventureId?.trim()) {
      throw new Error(`ADVENTURE_PACK_NOT_FOUND:${requestedAdventureId}`)
    }
    const pack = resolvedPack ?? getFallbackAdventurePack()
    const ruleset: RulesetProfile =
      input.ruleset === "5e-full" || input.ruleset === "5e-lite"
        ? input.ruleset
        : pack.recommendedRuleset
    const title = input.title?.trim() || pack.titleEs
    const engine = normalizeCampaignEngine(input.engine)
    const worldSummary = pack.worldSummaryEs

    const initialState = buildInitialPartyCampaignState({
      campaignId,
      sessionId,
      party,
      mode,
      ruleset,
      adventurePack: pack,
    })
    const partyChars = Object.values(initialState.characters)
    const nowIso = new Date().toISOString()

    const record: InMemoryCampaignRecord = {
      ownerGuestId: input.guestId,
      ownerUserId: input.ownerUserId ?? null,
      members: [
        {
          id: randomUUID(),
          guestId: input.guestId,
          actorId: partyChars[0]?.id ?? null,
          displayName: partyChars[0]?.playerName ?? null,
          role: "owner",
          joinedAt: nowIso,
        },
      ],
      queue: [],
      joinRequests: [],
      roomCode: null,
      roomChannelSecret: null,
      roomPaused: false,
      roomSettings: { ...DEFAULT_ROOM_SETTINGS },
      stateVersion: 1,
      turnLockOwnerGuestId: null,
      turnLockActorId: null,
      turnLockExpiresAtMs: null,
      campaignId,
      sessionId,
      sessionNumber: 1,
      title,
      adventureId: pack.id,
      adventurePack: pack,
      ruleset,
      engine,
      worldSummary,
      initialState,
      state: initialState,
      logHeadSeq: 0,
      events: [],
      messages: [],
      sessions: [
        {
          id: sessionId,
          sessionNumber: 1,
          summary: "",
          startedAt: nowIso,
          endedAt: null,
        },
      ],
      memoryFacts: [],
      createdAtMs: Date.now(),
      updatedAt: nowIso,
    }
    this.campaigns.set(campaignId, record)
    return (await this.loadCampaign(campaignId, input.guestId))!
  }

  async getLatestCampaignForGuest(
    guestId: string
  ): Promise<LoadedCampaign | null> {
    const list = Array.from(this.campaigns.values()).filter((c) =>
      this.hasAccess(c, guestId)
    )
    const latest = list.at(-1)
    if (!latest) return null
    return this.loadCampaign(latest.campaignId, guestId)
  }

  async listCampaignsForGuest(
    guestId: string,
    options?: { limit?: number; offset?: number }
  ): Promise<PaginatedCampaignList> {
    const limit = Math.min(50, Math.max(1, Math.trunc(options?.limit ?? 20)))
    const offset = Math.max(0, Math.trunc(options?.offset ?? 0))
    const accessible = Array.from(this.campaigns.values())
      .filter((c) => this.hasAccess(c, guestId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

    const slice = accessible.slice(offset, offset + limit)
    return {
      items: slice.map((c) => {
        const scene = c.adventurePack.scenes[c.state.sceneId]
        return {
          campaignId: c.campaignId,
          title: c.title,
          adventureId: c.adventureId,
          ruleset: c.ruleset,
          engine: c.engine,
          sceneId: c.state.sceneId,
          ...(scene
            ? { sceneTitleEs: scene.shortLabelEs ?? scene.titleEs }
            : {}),
          lastSeq: c.state.lastSeq,
          role: this.getRole(c, guestId),
          roomCode: c.roomCode,
          memberCount: Math.max(1, c.members.length),
          updatedAt: c.updatedAt,
        }
      }),
      total: accessible.length,
      limit,
      offset,
    }
  }

  async addCampaignMember(
    campaignId: string,
    ownerGuestId: string,
    memberGuestId: string,
    role = "player"
  ): Promise<boolean> {
    const found = this.campaigns.get(campaignId)
    if (!found || found.ownerGuestId !== ownerGuestId) {
      return false
    }
    if (!found.members.some((m) => m.guestId === memberGuestId)) {
      found.members.push({
        id: randomUUID(),
        guestId: memberGuestId,
        actorId: null,
        displayName: null,
        role,
        joinedAt: new Date().toISOString(),
      })
      found.stateVersion += 1
      found.updatedAt = new Date().toISOString()
    }
    return true
  }

  async setCampaignEngine(
    campaignId: string,
    guestId: string,
    engine: CampaignEngine
  ): Promise<boolean> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return false
    }
    const normalized = normalizeCampaignEngine(engine)
    if (found.engine !== normalized) {
      found.engine = normalized
      found.updatedAt = new Date().toISOString()
    }
    return true
  }

  async deleteCampaign(campaignId: string, guestId: string): Promise<boolean> {
    const found = this.campaigns.get(campaignId)
    if (!found || found.ownerGuestId !== guestId) {
      return false
    }
    return this.campaigns.delete(campaignId)
  }

  async deleteAllCampaignsForGuest(
    guestId: string,
    options?: { exceptCampaignId?: string }
  ): Promise<number> {
    const rawExcept = options?.exceptCampaignId?.trim()
    const validExceptId =
      rawExcept && UUID_REGEX.test(rawExcept) ? rawExcept : undefined
    let deletedCount = 0
    for (const [id, record] of Array.from(this.campaigns.entries())) {
      if (record.ownerGuestId !== guestId) continue
      if (validExceptId && id === validExceptId) continue
      this.campaigns.delete(id)
      deletedCount += 1
    }
    return deletedCount
  }

  async loadCampaign(
    campaignId: string,
    guestId: string
  ): Promise<LoadedCampaign | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return null
    }
    const activeInitial: GameState = {
      ...found.initialState,
      sessionId: found.sessionId,
    }
    return {
      campaignId: found.campaignId,
      sessionId: found.sessionId,
      sessionNumber: found.sessionNumber,
      title: found.title,
      adventureId: found.adventureId,
      adventurePack: found.adventurePack,
      ruleset: found.ruleset,
      engine: found.engine,
      worldSummary: found.worldSummary,
      initialState: activeInitial,
      state: reduceEvents(activeInitial, found.events),
      logHeadSeq: computeLogHeadSeq(found.events),
      events: found.events.map((e) => ({ ...e })),
      messages: found.messages
        .filter((m) => m.revertedBySeq == null)
        .map((m) => ({ ...m })),
      sessionSummaries: found.sessions.map((s) => ({ ...s })),
      memoryFacts: sortMemoryFacts(
        found.memoryFacts.filter((f) => f.revertedBySeq == null)
      ).map((f) => ({ ...f })),
      room: buildRoomState({
        ownerGuestId: found.ownerGuestId,
        viewerGuestId: guestId,
        roomCode: found.roomCode,
        roomChannelSecret: found.roomChannelSecret,
        roomPaused: found.roomPaused,
        roomSettings: found.roomSettings,
        stateVersion: found.stateVersion,
        turnLockOwnerGuestId: found.turnLockOwnerGuestId,
        turnLockActorId: found.turnLockActorId,
        turnLockExpiresAtMs: found.turnLockExpiresAtMs,
        members: found.members,
        queue: found.queue,
        joinRequests: found.joinRequests,
      }),
    }
  }

  async getCampaignAccess(
    campaignId: string,
    guestId: string
  ): Promise<CampaignAccessInfo | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return null
    }
    return {
      campaignId: found.campaignId,
      sessionId: found.sessionId,
      ownerGuestId: found.ownerGuestId,
      isHost: found.ownerGuestId === guestId,
      logHeadSeq: computeLogHeadSeq(found.events),
    }
  }

  async listMemoryFacts(
    campaignId: string,
    guestId: string
  ): Promise<StoredMemoryFact[] | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return null
    }
    return sortMemoryFacts(
      found.memoryFacts.filter((f) => f.revertedBySeq == null)
    ).map((f) => ({ ...f }))
  }

  async startNewSession(
    campaignId: string,
    guestId: string,
    options?: { closingSummary?: string; worldSummary?: string }
  ): Promise<LoadedCampaign | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return null
    }
    const nowIso = new Date().toISOString()
    const currentSession = found.sessions.at(-1)
    if (currentSession) {
      currentSession.endedAt = nowIso
      currentSession.summary =
        options?.closingSummary?.trim() ||
        `Sesión #${found.sessionNumber} cerrada en escena ${found.state.sceneId} (seq ${found.state.lastSeq}).`
    }
    if (options?.worldSummary !== undefined) {
      found.worldSummary = options.worldSummary
    }
    const nextSessionNumber = found.sessionNumber + 1
    const nextSessionId = randomUUID()
    found.sessionId = nextSessionId
    found.sessionNumber = nextSessionNumber
    found.stateVersion += 1
    found.updatedAt = nowIso
    found.sessions.push({
      id: nextSessionId,
      sessionNumber: nextSessionNumber,
      summary: "",
      startedAt: nowIso,
      endedAt: null,
    })
    return this.loadCampaign(campaignId, guestId)
  }

  async seedOpeningIntro(
    campaignId: string,
    guestId: string
  ): Promise<LoadedCampaign | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return null
    }
    const activeMessages = found.messages.filter((m) => m.revertedBySeq == null)
    if (activeMessages.length > 0) {
      return this.loadCampaign(campaignId, guestId)
    }

    const loaded = (await this.loadCampaign(campaignId, guestId))!
    if (found.messages.some((m) => m.revertedBySeq == null)) {
      return loaded
    }
    const introParts = buildSeededIntroParts(loaded.state, loaded.adventurePack)
    found.messages.push({
      id: randomUUID(),
      role: "assistant",
      parts: introParts,
      createdAt: new Date().toISOString(),
      eventSeq: 0,
      revertedBySeq: null,
    })
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    return this.loadCampaign(campaignId, guestId)
  }

  async appendEvent(
    campaignId: string,
    _sessionId: string,
    event: GameEvent,
    nextState: GameState,
    expectedSeq?: number
  ): Promise<void> {
    const found = this.campaigns.get(campaignId)
    if (!found) {
      throw new Error(`Campaña inexistente: ${campaignId}`)
    }
    const maxSeq = computeLogHeadSeq(found.events)
    if (expectedSeq !== undefined && expectedSeq !== maxSeq) {
      throw new StaleSeqError(expectedSeq, maxSeq)
    }
    const nextSeq = maxSeq + 1
    event.seq = nextSeq
    nextState.lastSeq = nextSeq
    found.events = [...found.events, event]
    found.state = nextState
    found.logHeadSeq = nextSeq
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
  }

  async rollbackCampaign(
    campaignId: string,
    guestId: string,
    targetSeq: number
  ): Promise<StoreRollbackResult> {
    const found = await this.loadCampaign(campaignId, guestId)
    if (!found) {
      return {
        ok: false,
        code: "INVALID_TARGET_SEQ",
        messageEs: "Campaña no encontrada.",
      }
    }
    if (!isCampaignHost(found.room)) {
      return {
        ok: false,
        code: "FORBIDDEN",
        messageEs: "Solo el anfitrión de la sala puede revertir la campaña.",
      }
    }

    const rb = rollbackToSeq(found.initialState, found.events, targetSeq, {
      createId: () => randomUUID(),
      now: () => new Date().toISOString(),
      actor: Object.keys(found.state.characters)[0] ?? "system",
    })
    if (!rb.ok) return rb

    const stored = this.campaigns.get(campaignId)!
    const currentHead = computeLogHeadSeq(stored.events)
    if (currentHead !== found.logHeadSeq) {
      throw new StaleSeqError(found.logHeadSeq, currentHead)
    }
    stored.events = rb.events
    stored.state = rb.state
    stored.logHeadSeq = computeLogHeadSeq(rb.events)
    stored.queue = []
    stored.stateVersion += 1
    stored.updatedAt = new Date().toISOString()
    for (const msg of stored.messages) {
      if (
        msg.eventSeq != null &&
        msg.eventSeq > targetSeq &&
        msg.revertedBySeq == null
      ) {
        msg.revertedBySeq = rb.rollbackEvent.seq
      }
    }
    for (const fact of stored.memoryFacts) {
      if (fact.eventSeq > targetSeq && fact.revertedBySeq == null) {
        fact.revertedBySeq = rb.rollbackEvent.seq
      }
    }
    return rb
  }

  async updateTableMode(
    campaignId: string,
    guestId: string,
    mode: "digital" | "hybrid"
  ): Promise<LoadedCampaign | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) return null

    const rollAuth = mode === "hybrid" ? "player-declared" : "engine-rolled"
    const auth = createDefaultAuthority(mode)
    const updatedChars: Record<string, Character> = {}
    for (const [id, char] of Object.entries(found.initialState.characters)) {
      updatedChars[id] = {
        ...char,
        authority: auth,
        rollAuthority: rollAuth,
      }
    }

    found.initialState = {
      ...found.initialState,
      characters: updatedChars,
    }
    const reducedState = reduceEvents(found.initialState, found.events)
    const nextChars: Record<string, Character> = {}
    for (const [id, char] of Object.entries(reducedState.characters)) {
      nextChars[id] = {
        ...char,
        authority: auth,
        rollAuthority: rollAuth,
      }
    }
    found.state = {
      ...reducedState,
      characters: nextChars,
    }
    found.logHeadSeq = computeLogHeadSeq(found.events)
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    return this.loadCampaign(campaignId, guestId)
  }

  async saveMessages(
    campaignId: string,
    _sessionId: string,
    entries: Array<{
      id?: string
      role: "user" | "assistant" | "system"
      parts: unknown[]
    }>,
    currentSeq?: number
  ): Promise<void> {
    const found = this.campaigns.get(campaignId)
    if (!found || entries.length === 0) return
    const now = new Date().toISOString()
    const nextMessages = [...found.messages]
    for (const m of entries) {
      const existingIdx = m.id
        ? nextMessages.findIndex(
            (msg) => msg.id === m.id && msg.revertedBySeq == null
          )
        : -1
      if (existingIdx >= 0) {
        nextMessages[existingIdx] = {
          ...nextMessages[existingIdx]!,
          parts: m.parts,
          eventSeq: currentSeq ?? nextMessages[existingIdx]!.eventSeq ?? null,
        }
      } else {
        nextMessages.push({
          id: m.id || randomUUID(),
          role: m.role,
          parts: m.parts,
          createdAt: now,
          eventSeq: currentSeq ?? null,
          revertedBySeq: null,
        })
      }
    }
    found.messages = nextMessages
    found.stateVersion += 1
    found.updatedAt = now
  }

  async updateMessageText(
    campaignId: string,
    guestId: string,
    messageId: string,
    text: string,
    fallbackPreviousText?: string
  ): Promise<StoredMessage | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) return null

    let target = found.messages.find(
      (m) =>
        m.id === messageId && m.role === "assistant" && m.revertedBySeq == null
    )

    if (!target && fallbackPreviousText) {
      const needle = fallbackPreviousText.trim()
      for (let i = found.messages.length - 1; i >= 0; i -= 1) {
        const candidate = found.messages[i]
        if (
          candidate &&
          candidate.role === "assistant" &&
          candidate.revertedBySeq == null &&
          extractMessageConcatenatedText(candidate.parts) === needle
        ) {
          target = candidate
          break
        }
      }
    }

    if (!target) return null
    target.parts = replaceMessagePartsText(target.parts, text)
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    return { ...target, parts: [...target.parts] }
  }

  async saveMemoryFacts(
    campaignId: string,
    sessionId: string,
    facts: SaveMemoryFactInput[]
  ): Promise<StoredMemoryFact[]> {
    const found = this.campaigns.get(campaignId)
    if (!found || facts.length === 0) return []
    const seen = new Set(
      found.memoryFacts
        .filter((f) => f.revertedBySeq == null)
        .map((f) => `${f.eventSeq}::${f.content}`)
    )
    const created: StoredMemoryFact[] = []
    const now = new Date().toISOString()

    for (const fact of facts) {
      const content = fact.content.trim()
      if (!content) continue
      const eventSeq = Math.max(0, Math.trunc(fact.eventSeq))
      const dedupeKey = `${eventSeq}::${content}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      const row: StoredMemoryFact = {
        id: randomUUID(),
        campaignId,
        sessionId,
        category: fact.category,
        content,
        importance: Math.min(10, Math.max(1, Math.trunc(fact.importance ?? 5))),
        eventSeq,
        revertedBySeq: null,
        source: fact.source ?? "engine",
        createdAt: now,
      }
      found.memoryFacts.push(row)
      created.push({ ...row })
    }
    return created
  }

  async updateMemoryFact(
    campaignId: string,
    guestId: string,
    factId: string,
    updates: {
      category?: MemoryFactCategory
      content?: string
      importance?: number
    }
  ): Promise<StoredMemoryFact | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) return null

    const idx = found.memoryFacts.findIndex(
      (f) => f.id === factId && f.revertedBySeq == null
    )
    if (idx < 0) return null

    const prev = found.memoryFacts[idx]!
    const trimmedContent =
      updates.content !== undefined ? updates.content.trim() : prev.content
    if (!trimmedContent) return null

    const next: StoredMemoryFact = {
      ...prev,
      category: updates.category ?? prev.category,
      content: trimmedContent,
      importance:
        updates.importance !== undefined
          ? Math.max(1, Math.min(10, Math.trunc(updates.importance)))
          : prev.importance,
    }
    found.memoryFacts[idx] = next
    return { ...next }
  }

  async deleteMemoryFact(
    campaignId: string,
    guestId: string,
    factId: string
  ): Promise<boolean> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) return false

    const before = found.memoryFacts.length
    found.memoryFacts = found.memoryFacts.filter((f) => f.id !== factId)
    if (found.memoryFacts.length < before) {
      found.stateVersion += 1
      found.updatedAt = new Date().toISOString()
      return true
    }
    return false
  }

  private buildRecordRoom(
    record: InMemoryCampaignRecord,
    viewerGuestId: string
  ): RoomState {
    return buildRoomState({
      ownerGuestId: record.ownerGuestId,
      viewerGuestId,
      roomCode: record.roomCode,
      roomChannelSecret: record.roomChannelSecret,
      roomPaused: record.roomPaused,
      roomSettings: record.roomSettings,
      stateVersion: record.stateVersion,
      turnLockOwnerGuestId: record.turnLockOwnerGuestId,
      turnLockActorId: record.turnLockActorId,
      turnLockExpiresAtMs: record.turnLockExpiresAtMs,
      members: record.members,
      queue: record.queue,
      joinRequests: record.joinRequests,
    })
  }

  private generateUniqueMemoryRoomCode(): string {
    const existing = new Set(
      Array.from(this.campaigns.values())
        .map((c) => c.roomCode)
        .filter((c): c is string => Boolean(c))
    )
    for (let i = 0; i < 10; i += 1) {
      const code = generateRoomCode()
      if (!existing.has(code)) return code
    }
    return generateRoomCode()
  }

  async openRoom(
    campaignId: string,
    ownerGuestId: string
  ): Promise<RoomState | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || found.ownerGuestId !== ownerGuestId) return null
    if (!found.roomCode || !found.roomChannelSecret) {
      found.roomCode = this.generateUniqueMemoryRoomCode()
      found.roomChannelSecret = generateRoomChannelSecret()
      found.stateVersion += 1
      found.updatedAt = new Date().toISOString()
    }
    return this.buildRecordRoom(found, ownerGuestId)
  }

  async regenerateRoomCode(
    campaignId: string,
    ownerGuestId: string
  ): Promise<RoomState | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || found.ownerGuestId !== ownerGuestId) return null
    found.roomCode = this.generateUniqueMemoryRoomCode()
    found.roomChannelSecret = generateRoomChannelSecret()
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    return this.buildRecordRoom(found, ownerGuestId)
  }

  async closeRoom(
    campaignId: string,
    ownerGuestId: string
  ): Promise<RoomState | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || found.ownerGuestId !== ownerGuestId) return null
    found.roomCode = null
    found.roomChannelSecret = null
    found.roomPaused = false
    found.members = found.members.filter(
      (m) => m.role === "owner" || m.guestId === ownerGuestId
    )
    found.queue = []
    found.joinRequests = found.joinRequests.filter((r) => r.status !== "pending")
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    return this.buildRecordRoom(found, ownerGuestId)
  }

  async setRoomPaused(
    campaignId: string,
    ownerGuestId: string,
    paused: boolean
  ): Promise<RoomState | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || found.ownerGuestId !== ownerGuestId) return null
    found.roomPaused = paused
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    return this.buildRecordRoom(found, ownerGuestId)
  }

  async setRoomSettings(
    campaignId: string,
    ownerGuestId: string,
    settings: Partial<{
      modelId: string | null
      reasoningEffort: string | null
      rollMode: "digital" | "hybrid"
      shareHostModel?: boolean
    }>
  ): Promise<RoomState | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || found.ownerGuestId !== ownerGuestId) return null
    found.roomSettings = {
      ...DEFAULT_ROOM_SETTINGS,
      ...(found.roomSettings ?? {}),
      ...settings,
    }
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    return this.buildRecordRoom(found, ownerGuestId)
  }

  async joinRoomByCode(
    rawRoomCode: string,
    guestId: string,
    displayName?: string
  ): Promise<JoinRoomResult> {
    const normalized = normalizeRoomCode(rawRoomCode)
    if (!normalized) {
      return {
        ok: false,
        code: "ROOM_NOT_FOUND",
        messageEs: "El código de sala no es válido.",
      }
    }

    const found = Array.from(this.campaigns.values()).find(
      (c) => c.roomCode === normalized
    )
    if (!found) {
      return {
        ok: false,
        code: "ROOM_NOT_FOUND",
        messageEs: "No se encontró ninguna sala activa con ese código.",
      }
    }

    const cleanName = displayName?.trim().slice(0, 40) || null
    const existing = found.members.find((m) => m.guestId === guestId)
    if (existing || found.ownerGuestId === guestId) {
      if (existing && cleanName && existing.displayName !== cleanName) {
        existing.displayName = cleanName
        found.stateVersion += 1
        found.updatedAt = new Date().toISOString()
      }
      return {
        ok: true,
        campaign: (await this.loadCampaign(found.campaignId, guestId))!,
      }
    }

    if (found.members.length >= MAX_ROOM_MEMBERS) {
      return {
        ok: false,
        code: "ROOM_FULL",
        messageEs: `La sala alcanzó el límite de ${MAX_ROOM_MEMBERS} integrantes.`,
      }
    }

    found.members.push({
      id: randomUUID(),
      guestId,
      actorId: null,
      displayName: cleanName,
      role: "player",
      joinedAt: new Date().toISOString(),
    })
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()

    return {
      ok: true,
      campaign: (await this.loadCampaign(found.campaignId, guestId))!,
    }
  }

  async claimActor(
    campaignId: string,
    guestId: string,
    actorId: string | null,
    options?: {
      targetMemberId?: string
      displayName?: string
      reclaim?: boolean
    }
  ): Promise<ClaimActorResult> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Campaña no encontrada para esta sesión.",
      }
    }

    const isHost = found.ownerGuestId === guestId
    const selfMember = found.members.find((m) => m.guestId === guestId)
    const targetMemberId = options?.targetMemberId?.trim() || selfMember?.id
    if (!targetMemberId) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Integrante no encontrado.",
      }
    }
    if (selfMember && targetMemberId !== selfMember.id && !isHost) {
      return {
        ok: false,
        code: "FORBIDDEN",
        messageEs:
          "Solo el anfitrión puede reasignar el personaje de otro jugador.",
      }
    }

    const targetMember = found.members.find((m) => m.id === targetMemberId)
    if (!targetMember) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Integrante no encontrado en la sala.",
      }
    }

    const currentState = reduceEvents(
      { ...found.initialState, sessionId: found.sessionId },
      found.events
    )
    if (actorId !== null && !(actorId in currentState.characters)) {
      return {
        ok: false,
        code: "ACTOR_NOT_FOUND",
        messageEs: "Ese personaje no forma parte del grupo activo.",
      }
    }

    if (options?.reclaim && !isHost) {
      return {
        ok: false,
        code: "FORBIDDEN",
        messageEs:
          "Solo el anfitrión puede reasignar un personaje ya ocupado.",
      }
    }

    const currentHolder =
      actorId !== null
        ? found.members.find(
            (m) => m.actorId === actorId && m.id !== targetMember.id
          )
        : undefined
    if (currentHolder && !isHost) {
      return {
        ok: false,
        code: "ACTOR_ALREADY_CLAIMED",
        messageEs: "Ese personaje ya fue reclamado por otro jugador.",
      }
    }
    if (currentHolder && isHost) {
      const targetName = (
        (options?.displayName !== undefined
          ? options.displayName.trim().slice(0, 40)
          : targetMember.displayName) ?? ""
      )
        .trim()
        .toLowerCase()
      const holderName = (currentHolder.displayName ?? "").trim().toLowerCase()
      if (
        options?.reclaim &&
        currentHolder.guestId !== found.ownerGuestId &&
        currentHolder.role !== "owner" &&
        targetName.length > 0 &&
        targetName === holderName
      ) {
        found.members = found.members.filter((m) => m.id !== currentHolder.id)
      } else {
        currentHolder.actorId = null
      }
    }

    targetMember.actorId = actorId
    if (options?.displayName !== undefined) {
      targetMember.displayName = options.displayName.trim().slice(0, 40) || null
    }
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()

    return { ok: true, room: this.buildRecordRoom(found, guestId) }
  }

  async removeRoomMember(
    campaignId: string,
    guestId: string,
    targetMemberId?: string
  ): Promise<RoomMutationResult> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Campaña no encontrada.",
      }
    }
    const isHost = found.ownerGuestId === guestId
    const target = targetMemberId
      ? found.members.find((m) => m.id === targetMemberId)
      : found.members.find((m) => m.guestId === guestId)

    if (!target) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Integrante no encontrado.",
      }
    }
    if (target.guestId === found.ownerGuestId) {
      return {
        ok: false,
        code: "INVALID_ACTION",
        messageEs: "El anfitrión no puede salir de su propia campaña.",
      }
    }
    if (!isHost && target.guestId !== guestId) {
      return {
        ok: false,
        code: "FORBIDDEN",
        messageEs: "Solo el anfitrión puede expulsar a otros jugadores.",
      }
    }

    found.members = found.members.filter((m) => m.id !== target.id)
    found.queue = found.queue.filter((q) => q.guestId !== target.guestId)
    found.joinRequests = found.joinRequests.filter(
      (r) => !(r.guestId === target.guestId && r.status === "pending")
    )
    if (isHost && target.guestId !== guestId) {
      found.roomChannelSecret = generateRoomChannelSecret()
      if (found.roomCode) {
        found.roomCode = generateRoomCode()
      }
    }
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()

    return { ok: true, room: this.buildRecordRoom(found, guestId) }
  }

  async createRoomJoinRequest(
    campaignId: string,
    guestId: string,
    input: {
      userId?: string | null
      displayName?: string
      savedCharacterId?: string | null
      character: Character
    }
  ): Promise<RoomJoinRequestMutationResult> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Sala no encontrada para esta sesión.",
      }
    }

    const nowIso = new Date().toISOString()
    const cleanName = input.displayName?.trim().slice(0, 40) || null
    const snapshot = structuredClone(input.character)
    const existingPending = found.joinRequests.find(
      (r) => r.guestId === guestId && r.status === "pending"
    )

    let savedReq: RoomJoinRequestRecord
    if (existingPending) {
      existingPending.userId = input.userId ?? existingPending.userId
      existingPending.displayName = cleanName ?? existingPending.displayName
      existingPending.savedCharacterId = input.savedCharacterId ?? null
      existingPending.characterSnapshot = snapshot
      existingPending.createdAt = nowIso
      savedReq = existingPending
    } else {
      savedReq = {
        id: randomUUID(),
        campaignId,
        guestId,
        userId: input.userId ?? null,
        displayName: cleanName,
        savedCharacterId: input.savedCharacterId ?? null,
        characterSnapshot: snapshot,
        status: "pending",
        note: null,
        createdAt: nowIso,
        resolvedAt: null,
      }
      found.joinRequests.push(savedReq)
    }

    found.stateVersion += 1
    found.updatedAt = nowIso
    return {
      ok: true,
      request: { ...savedReq, characterSnapshot: structuredClone(savedReq.characterSnapshot) },
      room: this.buildRecordRoom(found, guestId),
    }
  }

  async getRoomJoinRequest(
    campaignId: string,
    requestId: string
  ): Promise<RoomJoinRequestRecord | null> {
    const found = this.campaigns.get(campaignId)
    if (!found) return null
    const req = found.joinRequests.find((r) => r.id === requestId)
    return req
      ? { ...req, characterSnapshot: structuredClone(req.characterSnapshot) }
      : null
  }

  async resolveRoomJoinRequest(
    campaignId: string,
    ownerGuestId: string,
    requestId: string,
    decision: { status: "approved" | "rejected"; note?: string }
  ): Promise<RoomMutationResult> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, ownerGuestId)) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Campaña no encontrada.",
      }
    }
    if (found.ownerGuestId !== ownerGuestId) {
      return {
        ok: false,
        code: "FORBIDDEN",
        messageEs: "Solo el anfitrión puede resolver solicitudes de ingreso.",
      }
    }
    const target = found.joinRequests.find((r) => r.id === requestId)
    if (!target) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Solicitud no encontrada.",
      }
    }
    if (target.status !== "pending") {
      return {
        ok: false,
        code: "INVALID_ACTION",
        messageEs: "La solicitud ya fue resuelta anteriormente.",
      }
    }

    const nowIso = new Date().toISOString()
    target.status = decision.status
    target.note = decision.note?.trim().slice(0, 160) || null
    target.resolvedAt = nowIso
    found.stateVersion += 1
    found.updatedAt = nowIso
    return { ok: true, room: this.buildRecordRoom(found, ownerGuestId) }
  }

  async cancelRoomJoinRequest(
    campaignId: string,
    guestId: string,
    requestId: string
  ): Promise<RoomMutationResult> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Sala no encontrada.",
      }
    }
    const idx = found.joinRequests.findIndex((r) => r.id === requestId)
    if (idx < 0) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Solicitud no encontrada.",
      }
    }
    const target = found.joinRequests[idx]!
    if (target.guestId !== guestId) {
      return {
        ok: false,
        code: "FORBIDDEN",
        messageEs: "Solo podés cancelar tu propia solicitud.",
      }
    }
    if (target.status !== "pending") {
      return {
        ok: false,
        code: "INVALID_ACTION",
        messageEs: "Solo se pueden cancelar solicitudes pendientes.",
      }
    }
    found.joinRequests.splice(idx, 1)
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    return { ok: true, room: this.buildRecordRoom(found, guestId) }
  }

  async clearActorFromRoom(campaignId: string, actorId: string): Promise<void> {
    const found = this.campaigns.get(campaignId)
    if (!found) return
    let changed = false
    for (const m of found.members) {
      if (m.actorId === actorId) {
        m.actorId = null
        changed = true
      }
    }
    const beforeQ = found.queue.length
    found.queue = found.queue.filter((q) => q.actorId !== actorId)
    if (found.queue.length !== beforeQ) changed = true
    if (changed) {
      found.stateVersion += 1
      found.updatedAt = new Date().toISOString()
    }
  }

  async enqueueRoomAction(
    campaignId: string,
    guestId: string,
    actorId: string,
    text: string
  ): Promise<RoomQueueMutationResult> {
    const cleanText = text.trim()
    if (!cleanText) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "La acción no puede estar vacía.",
      }
    }
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return { ok: false, code: "NOT_FOUND", messageEs: "Sala no encontrada." }
    }
    found.queue.push({
      id: randomUUID(),
      guestId,
      actorId,
      text: cleanText,
      createdAt: new Date().toISOString(),
    })
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    const room = this.buildRecordRoom(found, guestId)
    return { ok: true, queue: room.queue, stateVersion: room.stateVersion }
  }

  async removeQueuedRoomAction(
    campaignId: string,
    guestId: string,
    entryId?: string
  ): Promise<RoomQueueMutationResult> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) {
      return { ok: false, code: "NOT_FOUND", messageEs: "Sala no encontrada." }
    }
    const isHost = found.ownerGuestId === guestId
    if (!entryId) {
      if (!isHost) {
        return {
          ok: false,
          code: "FORBIDDEN",
          messageEs: "Solo el anfitrión puede vaciar toda la cola grupal.",
        }
      }
      found.queue = []
    } else {
      const target = found.queue.find((q) => q.id === entryId)
      if (!target) {
        return {
          ok: false,
          code: "ALREADY_CONSUMED",
          messageEs: "Esa acción ya fue enviada al DM.",
        }
      }
      if (!isHost && target.guestId !== guestId) {
        return {
          ok: false,
          code: "FORBIDDEN",
          messageEs: "No podés quitar esa acción de la cola.",
        }
      }
      found.queue = found.queue.filter((q) => q.id !== entryId)
    }
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    const room = this.buildRecordRoom(found, guestId)
    return { ok: true, queue: room.queue, stateVersion: room.stateVersion }
  }

  async consumeRoomQueue(
    campaignId: string,
    ownerGuestId: string
  ): Promise<{ entries: RoomQueueEntry[]; stateVersion: number } | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || found.ownerGuestId !== ownerGuestId) return null
    const roomBefore = this.buildRecordRoom(found, ownerGuestId)
    const entries = roomBefore.queue
    found.queue = []
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    return { entries, stateVersion: found.stateVersion }
  }

  async acquireTurnLock(
    campaignId: string,
    guestId: string,
    actorId: string | null,
    ttlMs = DEFAULT_TURN_LOCK_TTL_MS
  ): Promise<AcquireTurnLockResult> {
    const found = this.campaigns.get(campaignId)
    if (!found) {
      return { acquired: false, busyActorId: null }
    }
    const nowMs = Date.now()
    const lockActive =
      found.turnLockOwnerGuestId !== null &&
      found.turnLockExpiresAtMs !== null &&
      found.turnLockExpiresAtMs > nowMs
    if (lockActive) {
      return { acquired: false, busyActorId: found.turnLockActorId }
    }
    found.turnLockOwnerGuestId = guestId
    found.turnLockActorId = actorId
    found.turnLockExpiresAtMs = nowMs + ttlMs
    found.stateVersion += 1
    return { acquired: true, stateVersion: found.stateVersion }
  }

  async releaseTurnLock(campaignId: string, guestId: string): Promise<number> {
    const found = this.campaigns.get(campaignId)
    if (!found || found.turnLockOwnerGuestId !== guestId) return 0
    found.turnLockOwnerGuestId = null
    found.turnLockActorId = null
    found.turnLockExpiresAtMs = null
    found.stateVersion += 1
    found.updatedAt = new Date().toISOString()
    return found.stateVersion
  }

  async getRoomSyncState(
    campaignId: string,
    guestId: string
  ): Promise<RoomSyncSnapshot | null> {
    const found = this.campaigns.get(campaignId)
    if (!found || !this.hasAccess(found, guestId)) return null
    const nowMs = Date.now()
    const dmBusy = Boolean(
      found.turnLockOwnerGuestId &&
      found.turnLockExpiresAtMs !== null &&
      found.turnLockExpiresAtMs > nowMs
    )
    return {
      stateVersion: found.stateVersion,
      dmBusy,
      dmBusyActorId: dmBusy ? found.turnLockActorId : null,
    }
  }

  async patchAssistantToolOutput(
    campaignId: string,
    toolCallId: string,
    output: unknown,
    options?: { fallbackTextIfEmpty?: string }
  ): Promise<boolean> {
    const found = this.campaigns.get(campaignId)
    if (!found || !toolCallId) return false
    for (let i = found.messages.length - 1; i >= 0; i -= 1) {
      const msg = found.messages[i]
      if (!msg || msg.role !== "assistant" || msg.revertedBySeq != null) {
        continue
      }
      const patched = patchToolOutputInParts(
        msg.parts,
        toolCallId,
        output,
        options
      )
      if (patched.updated) {
        msg.parts = patched.parts
        found.stateVersion += 1
        found.updatedAt = new Date().toISOString()
        return true
      }
    }
    return false
  }
}

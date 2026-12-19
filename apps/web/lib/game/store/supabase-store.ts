import { randomUUID } from "node:crypto"
import {
  createDefaultAuthority,
  reduceEvents,
  rollbackToSeq,
  seedNpcsFromAdventurePack,
  type AdventurePack,
  type Character,
  type GameEvent,
  type GameState,
  type RulesetProfile,
} from "@dungeons/rules"
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm"

import { getDb } from "@/lib/db/client"
import {
  adventurePacks,
  campaignMembers,
  campaigns,
  characters,
  eventLog,
  gameStateSnapshots,
  memoryFacts,
  messages,
  roomActionQueue,
  roomJoinRequests,
  savedCharacters,
  sessions,
} from "@/lib/db/schema"
import {
  type AdventurePackSummary,
  getBuiltinAdventurePack,
  getCachedAdventurePack,
  getFallbackAdventurePack,
  invalidateCachedAdventurePack,
  listBuiltinAdventurePackSummaries,
  setCachedAdventurePack,
  summarizeAdventurePack,
} from "@/lib/game/adventure-packs"
import { buildSeededIntroParts } from "@/lib/game/intro"
import { isCampaignHost } from "@/lib/game/permissions"
import { buildInitialPartyCampaignState } from "@/lib/game/presets"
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
  replaceMessagePartsText,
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
  type StoreRollbackResult,
  type StoredMemoryFact,
  type StoredMessage,
} from "./types"

function mapJoinRequestRow(
  r: typeof roomJoinRequests.$inferSelect
): RoomJoinRequestRecord {
  return {
    id: r.id,
    campaignId: r.campaignId,
    guestId: r.guestId,
    userId: r.userId ?? null,
    displayName: r.displayName ?? null,
    savedCharacterId: r.savedCharacterId ?? null,
    characterSnapshot: r.characterSnapshot,
    status:
      r.status === "approved" || r.status === "rejected" ? r.status : "pending",
    note: r.note ?? null,
    createdAt: r.createdAt.toISOString(),
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
  }
}

function mapSavedCharacterRow(
  r: typeof savedCharacters.$inferSelect
): SavedCharacterItem {
  return {
    id: r.id,
    name: r.name,
    classId: r.classId,
    className: r.sheet.className,
    ...(r.speciesId ? { speciesId: r.speciesId } : {}),
    species: r.sheet.species,
    level: r.level,
    hpMax: r.sheet.hp.max,
    ac: r.sheet.ac,
    sheet: r.sheet,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }
}

function isUniqueViolation(err: unknown, constraintHint: string): boolean {
  const code =
    typeof err === "object" && err !== null
      ? ((err as { code?: unknown; cause?: { code?: unknown } }).code ??
        (err as { cause?: { code?: unknown } }).cause?.code)
      : undefined
  return (
    code === "23505" ||
    (err instanceof Error && err.message.includes(constraintHint))
  )
}

function isUniqueSeqViolation(err: unknown): boolean {
  return isUniqueViolation(err, "event_log_campaign_seq_idx")
}

function mapEventRow(row: typeof eventLog.$inferSelect): GameEvent {
  return {
    id: row.id,
    campaignId: row.campaignId,
    sessionId: row.sessionId,
    seq: row.seq,
    type: row.type as GameEvent["type"],
    source: row.source,
    visibility: row.visibility,
    actor: row.actor,
    checkId: row.checkId,
    declaredTotal: row.declaredTotal,
    dieResults: row.dieResults,
    payload: row.payload,
    stateDelta: row.stateDelta,
    revertedByEventId: row.revertedByEventId,
    createdAt: row.createdAt.toISOString(),
  }
}

function mapMemoryFactRow(
  row: typeof memoryFacts.$inferSelect
): StoredMemoryFact {
  return {
    id: row.id,
    campaignId: row.campaignId,
    sessionId: row.sessionId,
    category: row.category,
    content: row.content,
    importance: row.importance,
    eventSeq: row.eventSeq,
    revertedBySeq: row.revertedBySeq,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
  }
}

function buildInitialFromRows(params: {
  campaign: typeof campaigns.$inferSelect
  session: typeof sessions.$inferSelect
  characterRows: Array<typeof characters.$inferSelect>
  adventurePack?: AdventurePack
}): GameState {
  const pack = params.adventurePack ?? getFallbackAdventurePack()
  const charRecord: Record<string, Character> = {}
  for (const row of params.characterRows) {
    charRecord[row.actorId] = row.sheet
  }

  const npcs = seedNpcsFromAdventurePack(pack)

  return {
    campaignId: params.campaign.id,
    sessionId: params.session.id,
    adventureId: params.campaign.adventureId || pack.id,
    ruleset: params.campaign.ruleset,
    sceneId: pack.initialSceneId,
    lastSeq: 0,
    characters: charRecord,
    flags: {},
    unlockedClues: {},
    scenes: pack.scenes,
    ...(npcs && Object.keys(npcs).length > 0 ? { npcs } : {}),
  }
}

export class SupabaseGameStore implements GameStore {
  private packCacheKey(
    slug: string,
    guestId: string,
    ownerUserId?: string | null
  ): string {
    return `${ownerUserId ? `u:${ownerUserId}` : `g:${guestId}`}:${slug}`
  }

  private packOwnerWhere(guestId: string, ownerUserId?: string | null) {
    return ownerUserId
      ? or(
          eq(adventurePacks.ownerUserId, ownerUserId),
          eq(adventurePacks.ownerGuestId, guestId)
        )
      : eq(adventurePacks.ownerGuestId, guestId)
  }

  private savedCharacterOwnerWhere(owner: LibraryOwnerRef) {
    return owner.userId
      ? or(
          eq(savedCharacters.ownerUserId, owner.userId),
          eq(savedCharacters.ownerGuestId, owner.guestId)
        )
      : eq(savedCharacters.ownerGuestId, owner.guestId)
  }

  async upsertAdventurePack(
    guestId: string,
    pack: AdventurePack,
    ownerUserId?: string | null
  ): Promise<AdventurePackSummary> {
    const db = getDb()
    const now = new Date()
    const normalizedUserId = ownerUserId ?? null

    if (normalizedUserId) {
      const [existingByUser] = await db
        .select({
          id: adventurePacks.id,
          ownerGuestId: adventurePacks.ownerGuestId,
        })
        .from(adventurePacks)
        .where(
          and(
            eq(adventurePacks.slug, pack.id),
            eq(adventurePacks.ownerUserId, normalizedUserId)
          )
        )
        .limit(1)
      if (existingByUser) {
        const [updated] = await db
          .update(adventurePacks)
          .set({
            title: pack.titleEs,
            rulesetRecommended: pack.recommendedRuleset,
            pack,
            updatedAt: now,
          })
          .where(eq(adventurePacks.id, existingByUser.id))
          .returning({ updatedAt: adventurePacks.updatedAt })
        setCachedAdventurePack(this.packCacheKey(pack.id, guestId, normalizedUserId), pack)
    if (normalizedUserId) {
      invalidateCachedAdventurePack(this.packCacheKey(pack.id, guestId, null))
    }

    return summarizeAdventurePack(pack, {
          builtin: false,
          updatedAt: (updated?.updatedAt ?? now).toISOString(),
        })
      }
    }

    const [row] = await db
      .insert(adventurePacks)
      .values({
        ownerGuestId: guestId,
        ownerUserId: normalizedUserId,
        slug: pack.id,
        title: pack.titleEs,
        rulesetRecommended: pack.recommendedRuleset,
        pack,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [adventurePacks.ownerGuestId, adventurePacks.slug],
        set: {
          ...(normalizedUserId ? { ownerUserId: normalizedUserId } : {}),
          title: pack.titleEs,
          rulesetRecommended: pack.recommendedRuleset,
          pack,
          updatedAt: now,
        },
      })
      .returning({ updatedAt: adventurePacks.updatedAt })

    setCachedAdventurePack(this.packCacheKey(pack.id, guestId, normalizedUserId), pack)
    if (normalizedUserId) {
      invalidateCachedAdventurePack(this.packCacheKey(pack.id, guestId, null))
    }

    return summarizeAdventurePack(pack, {
      builtin: false,
      updatedAt: (row?.updatedAt ?? now).toISOString(),
    })
  }

  async listAdventurePacks(
    guestId: string,
    ownerUserId?: string | null
  ): Promise<AdventurePackSummary[]> {
    const db = getDb()
    const rows = await db
      .select({
        pack: adventurePacks.pack,
        updatedAt: adventurePacks.updatedAt,
      })
      .from(adventurePacks)
      .where(this.packOwnerWhere(guestId, ownerUserId))
      .orderBy(desc(adventurePacks.updatedAt))

    const seenSlugs = new Set<string>()
    const custom: AdventurePackSummary[] = []
    for (const r of rows) {
      if (seenSlugs.has(r.pack.id)) continue
      seenSlugs.add(r.pack.id)
      custom.push(
        summarizeAdventurePack(r.pack, {
          builtin: false,
          updatedAt: r.updatedAt.toISOString(),
        })
      )
    }

    return [...listBuiltinAdventurePackSummaries(), ...custom]
  }

  async getAdventurePack(
    id: string,
    guestId: string,
    ownerUserId?: string | null
  ): Promise<AdventurePack | null> {
    const builtin = getBuiltinAdventurePack(id)
    if (builtin) return builtin

    const cacheKey = this.packCacheKey(id, guestId, ownerUserId)
    const cached = getCachedAdventurePack(cacheKey)
    if (cached) return cached

    const db = getDb()
    const [row] = await db
      .select({ pack: adventurePacks.pack })
      .from(adventurePacks)
      .where(
        and(
          this.packOwnerWhere(guestId, ownerUserId),
          eq(adventurePacks.slug, id)
        )
      )
      .orderBy(desc(adventurePacks.updatedAt))
      .limit(1)

    if (row?.pack) {
      setCachedAdventurePack(cacheKey, row.pack)
      return row.pack
    }
    return null
  }

  async deleteAdventurePack(
    slug: string,
    guestId: string,
    ownerUserId?: string | null
  ): Promise<boolean> {
    const db = getDb()
    const deleted = await db
      .delete(adventurePacks)
      .where(
        and(
          this.packOwnerWhere(guestId, ownerUserId),
          eq(adventurePacks.slug, slug)
        )
      )
      .returning({ id: adventurePacks.id })
    invalidateCachedAdventurePack(this.packCacheKey(slug, guestId, ownerUserId))
    if (ownerUserId) {
      invalidateCachedAdventurePack(this.packCacheKey(slug, guestId, null))
    }
    return deleted.length > 0
  }

  async listSavedCharacters(
    owner: LibraryOwnerRef
  ): Promise<SavedCharacterItem[]> {
    const db = getDb()
    const rows = await db
      .select()
      .from(savedCharacters)
      .where(this.savedCharacterOwnerWhere(owner))
      .orderBy(desc(savedCharacters.updatedAt))
    return rows.map(mapSavedCharacterRow)
  }

  async getSavedCharacter(
    id: string,
    owner: LibraryOwnerRef
  ): Promise<SavedCharacterItem | null> {
    if (!UUID_REGEX.test(id)) return null
    const db = getDb()
    const [row] = await db
      .select()
      .from(savedCharacters)
      .where(
        and(
          eq(savedCharacters.id, id),
          this.savedCharacterOwnerWhere(owner)
        )
      )
      .limit(1)
    return row ? mapSavedCharacterRow(row) : null
  }

  async upsertSavedCharacter(
    owner: LibraryOwnerRef,
    input: { id?: string; sheet: Character }
  ): Promise<SavedCharacterItem> {
    const db = getDb()
    const now = new Date()
    const normalizedUserId = owner.userId ?? null
    const sheet = structuredClone(input.sheet)

    if (input.id && UUID_REGEX.test(input.id)) {
      const [updated] = await db
        .update(savedCharacters)
        .set({
          ...(normalizedUserId ? { ownerUserId: normalizedUserId } : {}),
          name: sheet.name,
          classId: sheet.classId ?? "fighter",
          speciesId: sheet.speciesId ?? null,
          level: sheet.level,
          sheet,
          updatedAt: now,
        })
        .where(
          and(
            eq(savedCharacters.id, input.id),
            this.savedCharacterOwnerWhere(owner)
          )
        )
        .returning()
      if (updated) {
        return mapSavedCharacterRow(updated)
      }
    }

    const [inserted] = await db
      .insert(savedCharacters)
      .values({
        ownerGuestId: owner.guestId,
        ownerUserId: normalizedUserId,
        name: sheet.name,
        classId: sheet.classId ?? "fighter",
        speciesId: sheet.speciesId ?? null,
        level: sheet.level,
        sheet,
        createdAt: now,
        updatedAt: now,
      })
      .returning()

    return mapSavedCharacterRow(inserted!)
  }

  async deleteSavedCharacter(
    id: string,
    owner: LibraryOwnerRef
  ): Promise<boolean> {
    if (!UUID_REGEX.test(id)) return false
    const db = getDb()
    const deleted = await db
      .delete(savedCharacters)
      .where(
        and(
          eq(savedCharacters.id, id),
          this.savedCharacterOwnerWhere(owner)
        )
      )
      .returning({ id: savedCharacters.id })
    return deleted.length > 0
  }

  async createCampaign(input: CreateCampaignInput): Promise<LoadedCampaign> {
    const db = getDb()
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
    const now = new Date()

    const ownerMemberId = await db.transaction(async (tx) => {
      await tx.insert(campaigns).values({
        id: campaignId,
        ownerGuestId: input.guestId,
        ownerUserId: input.ownerUserId ?? null,
        title,
        adventureId: pack.id,
        ruleset,
        engine,
        worldSummary,
      })

      await tx.insert(sessions).values({
        id: sessionId,
        campaignId,
        sessionNumber: 1,
        summary: "",
        startedAt: now,
      })

      const insertedChars = await tx
        .insert(characters)
        .values(
          partyChars.map((ch) => ({
            campaignId,
            actorId: ch.id,
            ownerGuestId: input.guestId,
            name: ch.name,
            sheet: ch,
          }))
        )
        .returning({ id: characters.id })

      const createdMemberId = randomUUID()
      const firstActorId = partyChars[0]?.id ?? null

      await tx.insert(campaignMembers).values({
        id: createdMemberId,
        campaignId,
        guestId: input.guestId,
        characterId: insertedChars[0]?.id ?? null,
        actorId: firstActorId,
        displayName: partyChars[0]?.playerName ?? null,
        role: "owner",
      })

      await tx.insert(gameStateSnapshots).values({
        campaignId,
        lastSeq: 0,
        sceneId: initialState.sceneId,
        state: initialState,
      })

      return createdMemberId
    })

    const ownerFirstActorId = partyChars[0]?.id ?? null
    const ownerDisplayName = partyChars[0]?.playerName ?? null
    return {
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
      sessionSummaries: [
        {
          id: sessionId,
          sessionNumber: 1,
          summary: "",
          startedAt: now.toISOString(),
          endedAt: null,
        },
      ],
      memoryFacts: [],
      room: buildRoomState({
        ownerGuestId: input.guestId,
        viewerGuestId: input.guestId,
        roomCode: null,
        roomChannelSecret: null,
        roomPaused: false,
        stateVersion: 1,
        turnLockOwnerGuestId: null,
        turnLockActorId: null,
        turnLockExpiresAtMs: null,
        members: [
          {
            id: ownerMemberId,
            guestId: input.guestId,
            actorId: ownerFirstActorId,
            displayName: ownerDisplayName,
            role: "owner",
            joinedAt: now.toISOString(),
          },
        ],
        queue: [],
      }),
    }
  }

  async getLatestCampaignForGuest(
    guestId: string
  ): Promise<LoadedCampaign | null> {
    const db = getDb()
    const memberCampaigns = db
      .select({ campaignId: campaignMembers.campaignId })
      .from(campaignMembers)
      .where(eq(campaignMembers.guestId, guestId))

    const [latest] = await db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(
        or(
          eq(campaigns.ownerGuestId, guestId),
          inArray(campaigns.id, memberCampaigns)
        )
      )
      .orderBy(desc(campaigns.updatedAt), desc(campaigns.createdAt))
      .limit(1)

    if (!latest) {
      return null
    }
    return this.loadCampaign(latest.id, guestId)
  }

  async listCampaignsForGuest(
    guestId: string,
    options?: { limit?: number; offset?: number }
  ): Promise<PaginatedCampaignList> {
    const limit = Math.min(50, Math.max(1, Math.trunc(options?.limit ?? 20)))
    const offset = Math.max(0, Math.trunc(options?.offset ?? 0))
    const db = getDb()

    const memberCampaigns = db
      .select({ campaignId: campaignMembers.campaignId })
      .from(campaignMembers)
      .where(eq(campaignMembers.guestId, guestId))
    const accessFilter = or(
      eq(campaigns.ownerGuestId, guestId),
      inArray(campaigns.id, memberCampaigns)
    )

    const [countRow] = await db
      .select({ count: sql<number>`count(*)` })
      .from(campaigns)
      .where(accessFilter)

    const rows = await db
      .select({
        id: campaigns.id,
        ownerGuestId: campaigns.ownerGuestId,
        ownerUserId: campaigns.ownerUserId,
        title: campaigns.title,
        adventureId: campaigns.adventureId,
        ruleset: campaigns.ruleset,
        engine: campaigns.engine,
        roomCode: campaigns.roomCode,
        updatedAt: campaigns.updatedAt,
      })
      .from(campaigns)
      .where(accessFilter)
      .orderBy(desc(campaigns.updatedAt), desc(campaigns.createdAt))
      .limit(limit)
      .offset(offset)

    if (rows.length === 0) {
      return { items: [], total: Number(countRow?.count ?? 0), limit, offset }
    }

    const ids = rows.map((r) => r.id)
    const customSlugs = Array.from(
      new Set(
        rows
          .map((r) => r.adventureId)
          .filter((slug) => !getBuiltinAdventurePack(slug))
      )
    )
    const ownerGuestIds = Array.from(new Set(rows.map((r) => r.ownerGuestId)))
    const ownerUserIds = Array.from(
      new Set(
        rows
          .map((r) => r.ownerUserId)
          .filter((id): id is string => typeof id === "string" && id.length > 0)
      )
    )
    const [snapshots, allMemberRows, customPackRows] = await Promise.all([
      db
        .select({
          campaignId: gameStateSnapshots.campaignId,
          sceneId: gameStateSnapshots.sceneId,
          lastSeq: gameStateSnapshots.lastSeq,
        })
        .from(gameStateSnapshots)
        .where(inArray(gameStateSnapshots.campaignId, ids)),
      db
        .select({
          campaignId: campaignMembers.campaignId,
          guestId: campaignMembers.guestId,
          role: campaignMembers.role,
        })
        .from(campaignMembers)
        .where(inArray(campaignMembers.campaignId, ids)),
      customSlugs.length > 0
        ? db
            .select({
              ownerGuestId: adventurePacks.ownerGuestId,
              ownerUserId: adventurePacks.ownerUserId,
              slug: adventurePacks.slug,
              pack: adventurePacks.pack,
            })
            .from(adventurePacks)
            .where(
              and(
                ownerUserIds.length > 0
                  ? or(
                      inArray(adventurePacks.ownerGuestId, ownerGuestIds),
                      inArray(adventurePacks.ownerUserId, ownerUserIds)
                    )
                  : inArray(adventurePacks.ownerGuestId, ownerGuestIds),
                inArray(adventurePacks.slug, customSlugs)
              )
            )
        : Promise.resolve([]),
    ])

    const snapByCampaign = new Map(snapshots.map((s) => [s.campaignId, s]))
    const roleByCampaign = new Map<string, string>()
    const memberCountByCampaign = new Map<string, number>()
    for (const m of allMemberRows) {
      memberCountByCampaign.set(
        m.campaignId,
        (memberCountByCampaign.get(m.campaignId) ?? 0) + 1
      )
      if (m.guestId === guestId) {
        roleByCampaign.set(m.campaignId, m.role)
      }
    }
    // Los packs custom se buscan por la cookie de invitado original y, si rotó,
    // por el usuario autenticado dueño de la campaña: de lo contrario caerían
    // al pack built-in de Aguas Quietas y se mezclarían dos aventuras.
    const customPackByOwnerAndSlug = new Map(
      customPackRows.map((p) => [`${p.ownerGuestId}:${p.slug}`, p.pack])
    )
    const customPackByUserAndSlug = new Map(
      customPackRows
        .filter((p) => p.ownerUserId)
        .map((p) => [`${p.ownerUserId}:${p.slug}`, p.pack])
    )

    return {
      items: rows.map((c) => {
        const snap = snapByCampaign.get(c.id)
        const pack =
          getBuiltinAdventurePack(c.adventureId) ??
          customPackByOwnerAndSlug.get(`${c.ownerGuestId}:${c.adventureId}`) ??
          (c.ownerUserId
            ? customPackByUserAndSlug.get(`${c.ownerUserId}:${c.adventureId}`)
            : undefined) ??
          getFallbackAdventurePack()
        const sceneId = snap?.sceneId ?? pack.initialSceneId
        const scene = pack.scenes[sceneId]
        return {
          campaignId: c.id,
          title: c.title,
          adventureId: c.adventureId,
          ruleset: c.ruleset,
          engine: normalizeCampaignEngine(c.engine),
          sceneId,
          ...(scene
            ? { sceneTitleEs: scene.shortLabelEs ?? scene.titleEs }
            : {}),
          lastSeq: snap?.lastSeq ?? 0,
          role:
            c.ownerGuestId === guestId
              ? "owner"
              : (roleByCampaign.get(c.id) ?? "player"),
          roomCode: c.roomCode ?? null,
          memberCount: Math.max(1, memberCountByCampaign.get(c.id) ?? 1),
          updatedAt: c.updatedAt.toISOString(),
        }
      }),
      total: Number(countRow?.count ?? 0),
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
    if (!UUID_REGEX.test(campaignId)) {
      return false
    }
    const db = getDb()
    const [campaign] = await db
      .select({ id: campaigns.id, ownerGuestId: campaigns.ownerGuestId })
      .from(campaigns)
      .where(
        and(
          eq(campaigns.id, campaignId),
          eq(campaigns.ownerGuestId, ownerGuestId)
        )
      )
      .limit(1)

    if (!campaign) {
      return false
    }

    await db
      .insert(campaignMembers)
      .values({
        campaignId,
        guestId: memberGuestId,
        characterId: null,
        role,
      })
      .onConflictDoNothing({
        target: [campaignMembers.campaignId, campaignMembers.guestId],
      })

    return true
  }

  async setCampaignEngine(
    campaignId: string,
    guestId: string,
    engine: CampaignEngine
  ): Promise<boolean> {
    if (!UUID_REGEX.test(campaignId)) return false
    const db = getDb()
    const [existing] = await db
      .select({ id: campaigns.id, ownerGuestId: campaigns.ownerGuestId })
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1)
    if (!existing) return false
    if (existing.ownerGuestId !== guestId) {
      const [member] = await db
        .select({ id: campaignMembers.id })
        .from(campaignMembers)
        .where(
          and(
            eq(campaignMembers.campaignId, campaignId),
            eq(campaignMembers.guestId, guestId)
          )
        )
        .limit(1)
      if (!member) return false
    }
    const normalized = normalizeCampaignEngine(engine)
    await db
      .update(campaigns)
      .set({ engine: normalized, updatedAt: new Date() })
      .where(eq(campaigns.id, campaignId))
    return true
  }

  async deleteCampaign(campaignId: string, guestId: string): Promise<boolean> {
    if (!UUID_REGEX.test(campaignId)) {
      return false
    }
    const db = getDb()
    const deleted = await db
      .delete(campaigns)
      .where(
        and(eq(campaigns.id, campaignId), eq(campaigns.ownerGuestId, guestId))
      )
      .returning({ id: campaigns.id })

    return deleted.length > 0
  }

  async deleteAllCampaignsForGuest(
    guestId: string,
    options?: { exceptCampaignId?: string }
  ): Promise<number> {
    const db = getDb()
    const rawExcept = options?.exceptCampaignId?.trim()
    const validExceptId =
      rawExcept && UUID_REGEX.test(rawExcept) ? rawExcept : undefined
    const whereClause = validExceptId
      ? and(
          eq(campaigns.ownerGuestId, guestId),
          ne(campaigns.id, validExceptId)
        )
      : eq(campaigns.ownerGuestId, guestId)

    const deleted = await db
      .delete(campaigns)
      .where(whereClause)
      .returning({ id: campaigns.id })

    return deleted.length
  }

  async loadCampaign(
    campaignId: string,
    guestId: string
  ): Promise<LoadedCampaign | null> {
    if (!UUID_REGEX.test(campaignId)) {
      return null
    }

    const db = getDb()
    const [campaign] = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1)

    if (!campaign) {
      return null
    }

    if (campaign.ownerGuestId !== guestId) {
      const [member] = await db
        .select({ id: campaignMembers.id })
        .from(campaignMembers)
        .where(
          and(
            eq(campaignMembers.campaignId, campaignId),
            eq(campaignMembers.guestId, guestId)
          )
        )
        .limit(1)
      if (!member) {
        return null
      }
    }

    const sessionRows = await db
      .select()
      .from(sessions)
      .where(eq(sessions.campaignId, campaign.id))
      .orderBy(asc(sessions.sessionNumber))

    const activeSession = sessionRows.at(-1)
    if (!activeSession) {
      return null
    }

    const [
      charRows,
      eventRows,
      messageRows,
      factRows,
      memberRows,
      queueRows,
      snapshotRows,
      joinRequestRows,
    ] = await Promise.all([
      db
        .select()
        .from(characters)
        .where(eq(characters.campaignId, campaign.id)),
      db
        .select()
        .from(eventLog)
        .where(eq(eventLog.campaignId, campaign.id))
        .orderBy(asc(eventLog.seq)),
      db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.campaignId, campaign.id),
            isNull(messages.revertedBySeq)
          )
        )
        .orderBy(asc(messages.createdAt)),
      db
        .select()
        .from(memoryFacts)
        .where(
          and(
            eq(memoryFacts.campaignId, campaign.id),
            isNull(memoryFacts.revertedBySeq)
          )
        )
        .orderBy(desc(memoryFacts.importance), desc(memoryFacts.eventSeq)),
      db
        .select()
        .from(campaignMembers)
        .where(eq(campaignMembers.campaignId, campaign.id))
        .orderBy(asc(campaignMembers.joinedAt)),
      db
        .select()
        .from(roomActionQueue)
        .where(eq(roomActionQueue.campaignId, campaign.id))
        .orderBy(asc(roomActionQueue.createdAt)),
      db
        .select({
          lastSeq: gameStateSnapshots.lastSeq,
          state: gameStateSnapshots.state,
        })
        .from(gameStateSnapshots)
        .where(eq(gameStateSnapshots.campaignId, campaign.id))
        .limit(1),
      db
        .select()
        .from(roomJoinRequests)
        .where(
          and(
            eq(roomJoinRequests.campaignId, campaign.id),
            inArray(roomJoinRequests.status, ["pending", "rejected"])
          )
        )
        .orderBy(desc(roomJoinRequests.createdAt)),
    ])

    const pack =
      (await this.getAdventurePack(
        campaign.adventureId,
        campaign.ownerGuestId,
        campaign.ownerUserId
      )) ?? getFallbackAdventurePack()
    const initialState = buildInitialFromRows({
      campaign,
      session: activeSession,
      characterRows: charRows,
      adventurePack: pack,
    })
    const events = eventRows.map(mapEventRow)
    const logHeadSeq = computeLogHeadSeq(events)
    const snapshot = snapshotRows[0]
    const canReuseSnapshot =
      Boolean(snapshot?.state) &&
      snapshot!.lastSeq === logHeadSeq &&
      events.every((e) => e.revertedByEventId === null && e.type !== "ROLLBACK")
    const state = canReuseSnapshot
      ? {
          ...snapshot!.state,
          campaignId: campaign.id,
          sessionId: activeSession.id,
        }
      : reduceEvents(initialState, events)

    const room = buildRoomState({
      ownerGuestId: campaign.ownerGuestId,
      viewerGuestId: guestId,
      roomCode: campaign.roomCode ?? null,
      roomChannelSecret: campaign.roomChannelSecret ?? null,
      roomPaused: campaign.roomPaused,
      roomSettings: campaign.roomSettings ?? null,
      stateVersion: campaign.stateVersion,
      turnLockOwnerGuestId: campaign.turnLockOwnerGuestId ?? null,
      turnLockActorId: campaign.turnLockActorId ?? null,
      turnLockExpiresAtMs: campaign.turnLockExpiresAt
        ? campaign.turnLockExpiresAt.getTime()
        : null,
      members: memberRows.map((m) => ({
        id: m.id,
        guestId: m.guestId,
        actorId: m.actorId ?? null,
        displayName: m.displayName ?? null,
        role: m.role,
        joinedAt: m.joinedAt.toISOString(),
      })),
      queue: queueRows.map((q) => ({
        id: q.id,
        guestId: q.guestId,
        actorId: q.actorId,
        text: q.text,
        createdAt: q.createdAt.toISOString(),
      })),
      joinRequests: joinRequestRows.map(mapJoinRequestRow),
    })

    return {
      campaignId: campaign.id,
      sessionId: activeSession.id,
      sessionNumber: activeSession.sessionNumber,
      title: campaign.title,
      adventureId: campaign.adventureId,
      adventurePack: pack,
      ruleset: campaign.ruleset,
      engine: normalizeCampaignEngine(campaign.engine),
      worldSummary: campaign.worldSummary,
      initialState,
      state,
      logHeadSeq,
      events,
      messages: messageRows.map((m) => ({
        id: m.id,
        role: m.role,
        parts: m.parts,
        createdAt: m.createdAt.toISOString(),
        eventSeq: m.eventSeq,
        revertedBySeq: m.revertedBySeq,
      })),
      sessionSummaries: sessionRows.map((s) => ({
        id: s.id,
        sessionNumber: s.sessionNumber,
        summary: s.summary,
        startedAt: s.startedAt.toISOString(),
        endedAt: s.endedAt ? s.endedAt.toISOString() : null,
      })),
      memoryFacts: factRows.map(mapMemoryFactRow),
      room,
    }
  }

  async getCampaignAccess(
    campaignId: string,
    guestId: string
  ): Promise<CampaignAccessInfo | null> {
    if (!UUID_REGEX.test(campaignId)) {
      return null
    }
    const db = getDb()
    const [campaign] = await db
      .select({
        id: campaigns.id,
        ownerGuestId: campaigns.ownerGuestId,
      })
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1)
    if (!campaign) {
      return null
    }

    const isHost = campaign.ownerGuestId === guestId
    if (!isHost) {
      const [member] = await db
        .select({ id: campaignMembers.id })
        .from(campaignMembers)
        .where(
          and(
            eq(campaignMembers.campaignId, campaignId),
            eq(campaignMembers.guestId, guestId)
          )
        )
        .limit(1)
      if (!member) {
        return null
      }
    }

    const [sessionRows, seqRows] = await Promise.all([
      db
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.campaignId, campaignId))
        .orderBy(desc(sessions.sessionNumber))
        .limit(1),
      db
        .select({
          maxSeq: sql<number>`coalesce(max(${eventLog.seq}), 0)`,
        })
        .from(eventLog)
        .where(eq(eventLog.campaignId, campaignId)),
    ])
    const activeSession = sessionRows[0]
    if (!activeSession) {
      return null
    }

    return {
      campaignId: campaign.id,
      sessionId: activeSession.id,
      ownerGuestId: campaign.ownerGuestId,
      isHost,
      logHeadSeq: Number(seqRows[0]?.maxSeq ?? 0),
    }
  }

  async listMemoryFacts(
    campaignId: string,
    guestId: string
  ): Promise<StoredMemoryFact[] | null> {
    const access = await this.getCampaignAccess(campaignId, guestId)
    if (!access) {
      return null
    }
    const db = getDb()
    const factRows = await db
      .select()
      .from(memoryFacts)
      .where(
        and(
          eq(memoryFacts.campaignId, campaignId),
          isNull(memoryFacts.revertedBySeq)
        )
      )
      .orderBy(desc(memoryFacts.importance), desc(memoryFacts.eventSeq))

    return factRows.map(mapMemoryFactRow)
  }

  async startNewSession(
    campaignId: string,
    guestId: string,
    options?: { closingSummary?: string; worldSummary?: string }
  ): Promise<LoadedCampaign | null> {
    const loaded = await this.loadCampaign(campaignId, guestId)
    if (!loaded) {
      return null
    }

    const db = getDb()
    const now = new Date()
    const nextSessionId = randomUUID()
    const closingSummary =
      options?.closingSummary?.trim() ||
      `Sesión #${loaded.sessionNumber} cerrada en escena ${loaded.state.sceneId} (seq ${loaded.state.lastSeq}).`

    await db.transaction(async (tx) => {
      await tx
        .update(sessions)
        .set({
          summary: closingSummary,
          endedAt: now,
        })
        .where(eq(sessions.id, loaded.sessionId))

      await tx
        .update(campaigns)
        .set({
          updatedAt: now,
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          ...(options?.worldSummary !== undefined
            ? { worldSummary: options.worldSummary }
            : {}),
        })
        .where(eq(campaigns.id, campaignId))

      await tx.insert(sessions).values({
        id: nextSessionId,
        campaignId,
        sessionNumber: loaded.sessionNumber + 1,
        summary: "",
        startedAt: now,
      })
    })

    return this.loadCampaign(campaignId, guestId)
  }

  async seedOpeningIntro(
    campaignId: string,
    guestId: string
  ): Promise<LoadedCampaign | null> {
    const loaded = await this.loadCampaign(campaignId, guestId)
    if (!loaded) {
      return null
    }
    if (loaded.messages.length > 0) {
      return loaded
    }

    const introParts = buildSeededIntroParts(loaded.state, loaded.adventurePack)
    const db = getDb()
    const now = new Date()
    await db.transaction(async (tx) => {
      // Serializar llamadas paralelas a /intro sobre la misma campaña (AUD-04).
      await tx
        .select({ id: campaigns.id })
        .from(campaigns)
        .where(eq(campaigns.id, loaded.campaignId))
        .for("update")

      const existing = await tx
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            eq(messages.campaignId, loaded.campaignId),
            isNull(messages.revertedBySeq)
          )
        )
        .limit(1)
      if (existing.length > 0) {
        return
      }

      await tx.insert(messages).values({
        campaignId: loaded.campaignId,
        sessionId: loaded.sessionId,
        role: "assistant",
        parts: introParts,
        eventSeq: 0,
        createdAt: now,
      })
      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(campaigns.id, loaded.campaignId))
    })

    return this.loadCampaign(campaignId, guestId)
  }

  async appendEvent(
    campaignId: string,
    sessionId: string,
    event: GameEvent,
    nextState: GameState,
    expectedSeq?: number
  ): Promise<void> {
    const db = getDb()
    let retriedUniqueConflict = false
    for (;;) {
      try {
        await db.transaction(async (tx) => {
          // Optimistic check: no SELECT FOR UPDATE (postgres.js client); the
          // unique (campaign_id, seq) index is the final arbiter.
          const [row] = await tx
            .select({
              maxSeq: sql<number>`coalesce(max(${eventLog.seq}), 0)`,
            })
            .from(eventLog)
            .where(eq(eventLog.campaignId, campaignId))
          const currentMax = Number(row?.maxSeq ?? 0)
          if (expectedSeq !== undefined && expectedSeq !== currentMax) {
            throw new StaleSeqError(expectedSeq, currentMax)
          }

          const nextSeq = currentMax + 1
          event.seq = nextSeq
          nextState.lastSeq = nextSeq

          await tx.insert(eventLog).values({
            id: event.id,
            campaignId,
            sessionId,
            seq: nextSeq,
            type: event.type,
            source: event.source,
            visibility: event.visibility,
            actor: event.actor,
            checkId: event.checkId,
            declaredTotal: event.declaredTotal,
            dieResults: event.dieResults,
            payload: event.payload,
            stateDelta: event.stateDelta,
            revertedByEventId: event.revertedByEventId,
          })

          const now = new Date()
          await tx
            .update(gameStateSnapshots)
            .set({
              state: nextState,
              lastSeq: nextSeq,
              sceneId: nextState.sceneId,
              updatedAt: now,
            })
            .where(eq(gameStateSnapshots.campaignId, campaignId))

          await tx
            .update(campaigns)
            .set({
              stateVersion: sql`${campaigns.stateVersion} + 1`,
              updatedAt: now,
            })
            .where(eq(campaigns.id, campaignId))
        })
        return
      } catch (err) {
        if (isUniqueSeqViolation(err)) {
          if (expectedSeq !== undefined) {
            throw new StaleSeqError(expectedSeq, expectedSeq + 1)
          }
          if (!retriedUniqueConflict) {
            retriedUniqueConflict = true
            continue
          }
        }
        throw err
      }
    }
  }

  async rollbackCampaign(
    campaignId: string,
    guestId: string,
    targetSeq: number
  ): Promise<StoreRollbackResult> {
    const loaded = await this.loadCampaign(campaignId, guestId)
    if (!loaded) {
      return {
        ok: false,
        code: "INVALID_TARGET_SEQ",
        messageEs: "Campaña no encontrada para este jugador.",
      }
    }
    if (!isCampaignHost(loaded.room)) {
      return {
        ok: false,
        code: "FORBIDDEN",
        messageEs: "Solo el anfitrión de la sala puede revertir la campaña.",
      }
    }

    const rb = rollbackToSeq(loaded.initialState, loaded.events, targetSeq, {
      createId: () => randomUUID(),
      now: () => new Date().toISOString(),
      actor: Object.keys(loaded.state.characters)[0] ?? "system",
    })

    if (!rb.ok) {
      return rb
    }

    const revertedIds = (
      rb.rollbackEvent.payload.revertedEventIds as string[] | undefined
    )?.filter((id) => UUID_REGEX.test(id))

    const db = getDb()
    try {
      await db.transaction(async (tx) => {
        const [maxRow] = await tx
          .select({
            maxSeq: sql<number>`coalesce(max(${eventLog.seq}), 0)`,
          })
          .from(eventLog)
          .where(eq(eventLog.campaignId, campaignId))
        const currentMax = Number(maxRow?.maxSeq ?? 0)
        if (currentMax !== loaded.logHeadSeq) {
          throw new StaleSeqError(loaded.logHeadSeq, currentMax)
        }

        if (revertedIds && revertedIds.length > 0) {
          await tx
            .update(eventLog)
            .set({ revertedByEventId: rb.rollbackEvent.id })
            .where(
              and(
                eq(eventLog.campaignId, campaignId),
                inArray(eventLog.id, revertedIds)
              )
            )
        }

        await tx
          .update(messages)
          .set({ revertedBySeq: rb.rollbackEvent.seq })
          .where(
            and(
              eq(messages.campaignId, campaignId),
              gt(messages.eventSeq, targetSeq),
              isNull(messages.revertedBySeq)
            )
          )

        await tx
          .update(memoryFacts)
          .set({ revertedBySeq: rb.rollbackEvent.seq })
          .where(
            and(
              eq(memoryFacts.campaignId, campaignId),
              gt(memoryFacts.eventSeq, targetSeq),
              isNull(memoryFacts.revertedBySeq)
            )
          )

        await tx.insert(eventLog).values({
          id: rb.rollbackEvent.id,
          campaignId,
          sessionId: loaded.sessionId,
          seq: rb.rollbackEvent.seq,
          type: rb.rollbackEvent.type,
          source: rb.rollbackEvent.source,
          visibility: rb.rollbackEvent.visibility,
          actor: rb.rollbackEvent.actor,
          checkId: rb.rollbackEvent.checkId,
          declaredTotal: rb.rollbackEvent.declaredTotal,
          dieResults: rb.rollbackEvent.dieResults,
          payload: rb.rollbackEvent.payload,
          stateDelta: rb.rollbackEvent.stateDelta,
          revertedByEventId: null,
        })

        const now = new Date()
        await tx
          .update(gameStateSnapshots)
          .set({
            state: rb.state,
            lastSeq: rb.state.lastSeq,
            sceneId: rb.state.sceneId,
            updatedAt: now,
          })
          .where(eq(gameStateSnapshots.campaignId, campaignId))

        await tx
          .delete(roomActionQueue)
          .where(eq(roomActionQueue.campaignId, campaignId))

        await tx
          .update(campaigns)
          .set({
            stateVersion: sql`${campaigns.stateVersion} + 1`,
            updatedAt: now,
          })
          .where(eq(campaigns.id, campaignId))
      })
    } catch (err) {
      if (isUniqueSeqViolation(err)) {
        throw new StaleSeqError(loaded.logHeadSeq, rb.rollbackEvent.seq)
      }
      throw err
    }

    return rb
  }

  async updateTableMode(
    campaignId: string,
    guestId: string,
    mode: "digital" | "hybrid"
  ): Promise<LoadedCampaign | null> {
    const loaded = await this.loadCampaign(campaignId, guestId)
    if (!loaded) {
      return null
    }

    const rollAuth = mode === "hybrid" ? "player-declared" : "engine-rolled"
    const auth = createDefaultAuthority(mode)
    const updatedCharsRecord: Record<string, Character> = {}
    for (const [id, char] of Object.entries(loaded.initialState.characters)) {
      updatedCharsRecord[id] = {
        ...char,
        authority: auth,
        rollAuthority: rollAuth,
      }
    }

    const updatedInitial: GameState = {
      ...loaded.initialState,
      characters: updatedCharsRecord,
    }
    const reducedState = reduceEvents(updatedInitial, loaded.events)
    const nextCharacters: Record<string, Character> = {}
    for (const [id, char] of Object.entries(reducedState.characters)) {
      nextCharacters[id] = {
        ...char,
        authority: auth,
        rollAuthority: rollAuth,
      }
    }
    const nextState: GameState = {
      ...reducedState,
      characters: nextCharacters,
    }

    const db = getDb()
    await db.transaction(async (tx) => {
      for (const updatedChar of Object.values(updatedCharsRecord)) {
        await tx
          .update(characters)
          .set({
            sheet: updatedChar,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(characters.campaignId, campaignId),
              eq(characters.actorId, updatedChar.id)
            )
          )
      }

      const now = new Date()
      await tx
        .update(gameStateSnapshots)
        .set({
          state: nextState,
          lastSeq: nextState.lastSeq,
          sceneId: nextState.sceneId,
          updatedAt: now,
        })
        .where(eq(gameStateSnapshots.campaignId, campaignId))

      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(campaigns.id, campaignId))
    })

    return {
      ...loaded,
      initialState: updatedInitial,
      state: nextState,
      room: {
        ...loaded.room,
        stateVersion: loaded.room.stateVersion + 1,
      },
    }
  }

  async saveMessages(
    campaignId: string,
    sessionId: string,
    entries: Array<{
      id?: string
      role: "user" | "assistant" | "system"
      parts: unknown[]
    }>,
    currentSeq?: number
  ): Promise<void> {
    if (entries.length === 0) return
    const db = getDb()
    const now = new Date()
    await db.transaction(async (tx) => {
      for (const m of entries) {
        let updatedExisting = false
        if (m.id && UUID_REGEX.test(m.id)) {
          const updated = await tx
            .update(messages)
            .set({
              parts: m.parts,
              eventSeq: currentSeq ?? null,
            })
            .where(
              and(
                eq(messages.id, m.id),
                eq(messages.campaignId, campaignId),
                isNull(messages.revertedBySeq)
              )
            )
            .returning({ id: messages.id })
          updatedExisting = updated.length > 0
        }
        if (!updatedExisting) {
          const providedId = m.id && UUID_REGEX.test(m.id) ? m.id : null
          const inserted = await tx
            .insert(messages)
            .values({
              // Igual que InMemoryGameStore: si el llamador provee un id de
              // mensaje hay que persistirlo, porque `updateMessageText` (y el
              // modo "Continuar narración") lo usan para recuperar la misma fila.
              ...(providedId ? { id: providedId } : {}),
              campaignId,
              sessionId,
              role: m.role,
              parts: m.parts,
              eventSeq: currentSeq ?? null,
            })
            .onConflictDoNothing()
            .returning({ id: messages.id })
          if (providedId && inserted.length === 0) {
            // El id ya existe (p. ej. un mensaje revertido o de otra campaña):
            // no pisamos esa fila y guardamos el mensaje con un id propio.
            await tx.insert(messages).values({
              campaignId,
              sessionId,
              role: m.role,
              parts: m.parts,
              eventSeq: currentSeq ?? null,
            })
          }
        }
      }
      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(campaigns.id, campaignId))
    })
  }

  async updateMessageText(
    campaignId: string,
    guestId: string,
    messageId: string,
    text: string,
    fallbackPreviousText?: string
  ): Promise<StoredMessage | null> {
    const access = await this.getCampaignAccess(campaignId, guestId)
    if (!access) return null

    const db = getDb()
    const assistantRows = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.campaignId, campaignId),
          eq(messages.role, "assistant"),
          isNull(messages.revertedBySeq)
        )
      )
      .orderBy(asc(messages.createdAt))

    const mapped: StoredMessage[] = assistantRows.map((m) => ({
      id: m.id,
      role: m.role,
      parts: m.parts,
      createdAt: m.createdAt.toISOString(),
      eventSeq: m.eventSeq,
      revertedBySeq: m.revertedBySeq,
    }))

    let target = UUID_REGEX.test(messageId)
      ? mapped.find((m) => m.id === messageId)
      : undefined

    if (!target && fallbackPreviousText) {
      const needle = fallbackPreviousText.trim()
      for (let i = mapped.length - 1; i >= 0; i -= 1) {
        const candidate = mapped[i]
        if (
          candidate &&
          extractMessageConcatenatedText(candidate.parts) === needle
        ) {
          target = candidate
          break
        }
      }
    }

    if (!target) return null

    const updatedParts = replaceMessagePartsText(target.parts, text)
    const now = new Date()
    await db.transaction(async (tx) => {
      await tx
        .update(messages)
        .set({ parts: updatedParts })
        .where(
          and(eq(messages.id, target.id), eq(messages.campaignId, campaignId))
        )
      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(campaigns.id, campaignId))
    })

    return {
      ...target,
      parts: updatedParts,
    }
  }

  async saveMemoryFacts(
    campaignId: string,
    sessionId: string,
    facts: SaveMemoryFactInput[]
  ): Promise<StoredMemoryFact[]> {
    if (facts.length === 0) return []
    const db = getDb()
    const existingRows = await db
      .select({
        content: memoryFacts.content,
        eventSeq: memoryFacts.eventSeq,
      })
      .from(memoryFacts)
      .where(
        and(
          eq(memoryFacts.campaignId, campaignId),
          isNull(memoryFacts.revertedBySeq)
        )
      )

    const seen = new Set(existingRows.map((r) => `${r.eventSeq}::${r.content}`))
    const toInsert: Array<{
      campaignId: string
      sessionId: string
      category: string
      content: string
      importance: number
      eventSeq: number
      source: string
    }> = []

    for (const fact of facts) {
      const content = fact.content.trim()
      if (!content) continue
      const eventSeq = Math.max(0, Math.trunc(fact.eventSeq))
      const dedupeKey = `${eventSeq}::${content}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      toInsert.push({
        campaignId,
        sessionId,
        category: fact.category,
        content,
        importance: Math.min(10, Math.max(1, Math.trunc(fact.importance ?? 5))),
        eventSeq,
        source: fact.source ?? "engine",
      })
    }

    if (toInsert.length === 0) return []
    const inserted = await db.insert(memoryFacts).values(toInsert).returning()
    await db
      .update(campaigns)
      .set({
        stateVersion: sql`${campaigns.stateVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, campaignId))
    return inserted.map(mapMemoryFactRow)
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
    const db = getDb()
    const accessible = await this.getCampaignAccess(campaignId, guestId)
    if (!accessible) return null

    const patch: Partial<typeof memoryFacts.$inferInsert> = {}
    if (updates.category !== undefined) patch.category = updates.category
    if (updates.content !== undefined) {
      const trimmed = updates.content.trim()
      if (!trimmed) return null
      patch.content = trimmed
    }
    if (updates.importance !== undefined) {
      patch.importance = Math.max(
        1,
        Math.min(10, Math.trunc(updates.importance))
      )
    }
    if (Object.keys(patch).length === 0) return null

    const [updated] = await db
      .update(memoryFacts)
      .set(patch)
      .where(
        and(
          eq(memoryFacts.id, factId),
          eq(memoryFacts.campaignId, campaignId),
          isNull(memoryFacts.revertedBySeq)
        )
      )
      .returning()

    if (updated) {
      await db
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaignId))
    }

    return updated ? mapMemoryFactRow(updated) : null
  }

  async deleteMemoryFact(
    campaignId: string,
    guestId: string,
    factId: string
  ): Promise<boolean> {
    const db = getDb()
    const accessible = await this.getCampaignAccess(campaignId, guestId)
    if (!accessible) return false

    const deleted = await db
      .delete(memoryFacts)
      .where(
        and(eq(memoryFacts.id, factId), eq(memoryFacts.campaignId, campaignId))
      )
      .returning({ id: memoryFacts.id })

    if (deleted.length > 0) {
      await db
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaignId))
    }

    return deleted.length > 0
  }

  private async loadRoomState(
    campaignId: string,
    viewerGuestId: string
  ): Promise<RoomState | null> {
    if (!UUID_REGEX.test(campaignId)) return null
    const db = getDb()
    const [campaign] = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1)
    if (!campaign) return null

    const [memberRows, queueRows, joinRequestRows] = await Promise.all([
      db
        .select()
        .from(campaignMembers)
        .where(eq(campaignMembers.campaignId, campaignId))
        .orderBy(asc(campaignMembers.joinedAt)),
      db
        .select()
        .from(roomActionQueue)
        .where(eq(roomActionQueue.campaignId, campaignId))
        .orderBy(asc(roomActionQueue.createdAt)),
      db
        .select()
        .from(roomJoinRequests)
        .where(
          and(
            eq(roomJoinRequests.campaignId, campaignId),
            inArray(roomJoinRequests.status, ["pending", "rejected"])
          )
        )
        .orderBy(desc(roomJoinRequests.createdAt)),
    ])

    const hasAccess =
      campaign.ownerGuestId === viewerGuestId ||
      memberRows.some((m) => m.guestId === viewerGuestId)
    if (!hasAccess) return null

    return buildRoomState({
      ownerGuestId: campaign.ownerGuestId,
      viewerGuestId,
      roomCode: campaign.roomCode ?? null,
      roomChannelSecret: campaign.roomChannelSecret ?? null,
      roomPaused: campaign.roomPaused,
      roomSettings: campaign.roomSettings ?? null,
      stateVersion: campaign.stateVersion,
      turnLockOwnerGuestId: campaign.turnLockOwnerGuestId ?? null,
      turnLockActorId: campaign.turnLockActorId ?? null,
      turnLockExpiresAtMs: campaign.turnLockExpiresAt
        ? campaign.turnLockExpiresAt.getTime()
        : null,
      members: memberRows.map((m) => ({
        id: m.id,
        guestId: m.guestId,
        actorId: m.actorId ?? null,
        displayName: m.displayName ?? null,
        role: m.role,
        joinedAt: m.joinedAt.toISOString(),
      })),
      queue: queueRows.map((q) => ({
        id: q.id,
        guestId: q.guestId,
        actorId: q.actorId,
        text: q.text,
        createdAt: q.createdAt.toISOString(),
      })),
      joinRequests: joinRequestRows.map(mapJoinRequestRow),
    })
  }

  private async assignUniqueRoomCode(
    campaignId: string,
    ownerGuestId: string
  ): Promise<boolean> {
    const db = getDb()
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateRoomCode()
      const secret = generateRoomChannelSecret()
      try {
        const updated = await db
          .update(campaigns)
          .set({
            roomCode: code,
            roomChannelSecret: secret,
            stateVersion: sql`${campaigns.stateVersion} + 1`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(campaigns.id, campaignId),
              eq(campaigns.ownerGuestId, ownerGuestId)
            )
          )
          .returning({ id: campaigns.id })
        return updated.length > 0
      } catch (err) {
        if (isUniqueViolation(err, "campaigns_room_code_uidx")) {
          continue
        }
        throw err
      }
    }
    throw new Error("No se pudo generar un código de sala único.")
  }

  async openRoom(
    campaignId: string,
    ownerGuestId: string
  ): Promise<RoomState | null> {
    if (!UUID_REGEX.test(campaignId)) return null
    const db = getDb()
    const [campaign] = await db
      .select({
        id: campaigns.id,
        ownerGuestId: campaigns.ownerGuestId,
        roomCode: campaigns.roomCode,
        roomChannelSecret: campaigns.roomChannelSecret,
      })
      .from(campaigns)
      .where(
        and(
          eq(campaigns.id, campaignId),
          eq(campaigns.ownerGuestId, ownerGuestId)
        )
      )
      .limit(1)
    if (!campaign) return null

    if (!campaign.roomCode || !campaign.roomChannelSecret) {
      const ok = await this.assignUniqueRoomCode(campaignId, ownerGuestId)
      if (!ok) return null
    }

    return this.loadRoomState(campaignId, ownerGuestId)
  }

  async regenerateRoomCode(
    campaignId: string,
    ownerGuestId: string
  ): Promise<RoomState | null> {
    if (!UUID_REGEX.test(campaignId)) return null
    const ok = await this.assignUniqueRoomCode(campaignId, ownerGuestId)
    if (!ok) return null
    return this.loadRoomState(campaignId, ownerGuestId)
  }

  async closeRoom(
    campaignId: string,
    ownerGuestId: string
  ): Promise<RoomState | null> {
    if (!UUID_REGEX.test(campaignId)) return null
    const db = getDb()
    const updated = await db.transaction(async (tx) => {
      const rows = await tx
        .update(campaigns)
        .set({
          roomCode: null,
          roomChannelSecret: null,
          roomPaused: false,
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(campaigns.id, campaignId),
            eq(campaigns.ownerGuestId, ownerGuestId)
          )
        )
        .returning({ id: campaigns.id })
      if (rows.length === 0) return rows

      await tx
        .delete(campaignMembers)
        .where(
          and(
            eq(campaignMembers.campaignId, campaignId),
            ne(campaignMembers.role, "owner")
          )
        )
      await tx
        .delete(roomActionQueue)
        .where(eq(roomActionQueue.campaignId, campaignId))
      await tx
        .delete(roomJoinRequests)
        .where(
          and(
            eq(roomJoinRequests.campaignId, campaignId),
            eq(roomJoinRequests.status, "pending")
          )
        )
      return rows
    })
    if (updated.length === 0) return null
    return this.loadRoomState(campaignId, ownerGuestId)
  }

  async setRoomPaused(
    campaignId: string,
    ownerGuestId: string,
    paused: boolean
  ): Promise<RoomState | null> {
    if (!UUID_REGEX.test(campaignId)) return null
    const db = getDb()
    const updated = await db
      .update(campaigns)
      .set({
        roomPaused: paused,
        stateVersion: sql`${campaigns.stateVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(campaigns.id, campaignId),
          eq(campaigns.ownerGuestId, ownerGuestId)
        )
      )
      .returning({ id: campaigns.id })
    if (updated.length === 0) return null
    return this.loadRoomState(campaignId, ownerGuestId)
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
    if (!UUID_REGEX.test(campaignId)) return null
    const db = getDb()
    const existing = await db
      .select({ roomSettings: campaigns.roomSettings })
      .from(campaigns)
      .where(
        and(
          eq(campaigns.id, campaignId),
          eq(campaigns.ownerGuestId, ownerGuestId)
        )
      )
      .limit(1)
    if (existing.length === 0) return null
    const merged = {
      modelId: null,
      reasoningEffort: null,
      rollMode: "digital" as const,
      shareHostModel: false,
      ...(existing[0]?.roomSettings ?? {}),
      ...settings,
    }
    const updated = await db
      .update(campaigns)
      .set({
        roomSettings: merged,
        stateVersion: sql`${campaigns.stateVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(campaigns.id, campaignId),
          eq(campaigns.ownerGuestId, ownerGuestId)
        )
      )
      .returning({ id: campaigns.id })
    if (updated.length === 0) return null
    return this.loadRoomState(campaignId, ownerGuestId)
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

    const db = getDb()
    const [campaign] = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.roomCode, normalized))
      .limit(1)

    if (!campaign) {
      return {
        ok: false,
        code: "ROOM_NOT_FOUND",
        messageEs: "No se encontró ninguna sala activa con ese código.",
      }
    }

    const cleanName = displayName?.trim().slice(0, 40) || null
    const existingMembers = await db
      .select()
      .from(campaignMembers)
      .where(eq(campaignMembers.campaignId, campaign.id))
    const existingSelf = existingMembers.find((m) => m.guestId === guestId)

    if (existingSelf || campaign.ownerGuestId === guestId) {
      if (existingSelf && cleanName && existingSelf.displayName !== cleanName) {
        await db.transaction(async (tx) => {
          await tx
            .update(campaignMembers)
            .set({ displayName: cleanName })
            .where(eq(campaignMembers.id, existingSelf.id))
          await tx
            .update(campaigns)
            .set({
              stateVersion: sql`${campaigns.stateVersion} + 1`,
              updatedAt: new Date(),
            })
            .where(eq(campaigns.id, campaign.id))
        })
      }
      const loaded = await this.loadCampaign(campaign.id, guestId)
      if (!loaded) {
        return {
          ok: false,
          code: "ROOM_NOT_FOUND",
          messageEs: "No se pudo cargar la campaña de la sala.",
        }
      }
      return { ok: true, campaign: loaded }
    }

    if (existingMembers.length >= MAX_ROOM_MEMBERS) {
      return {
        ok: false,
        code: "ROOM_FULL",
        messageEs: `La sala alcanzó el límite de ${MAX_ROOM_MEMBERS} integrantes.`,
      }
    }

    await db.transaction(async (tx) => {
      await tx
        .insert(campaignMembers)
        .values({
          campaignId: campaign.id,
          guestId,
          characterId: null,
          actorId: null,
          displayName: cleanName,
          role: "player",
        })
        .onConflictDoNothing({
          target: [campaignMembers.campaignId, campaignMembers.guestId],
        })
      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaign.id))
    })

    const loaded = await this.loadCampaign(campaign.id, guestId)
    if (!loaded) {
      return {
        ok: false,
        code: "ROOM_NOT_FOUND",
        messageEs: "No se pudo cargar la campaña tras unirte.",
      }
    }
    return { ok: true, campaign: loaded }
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
    const loaded = await this.loadCampaign(campaignId, guestId)
    if (!loaded) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Campaña no encontrada para esta sesión.",
      }
    }

    const isHost = loaded.room.myRole === "owner"
    const targetMemberId =
      options?.targetMemberId?.trim() || loaded.room.myMemberId
    if (targetMemberId !== loaded.room.myMemberId && !isHost) {
      return {
        ok: false,
        code: "FORBIDDEN",
        messageEs:
          "Solo el anfitrión puede reasignar el personaje de otro jugador.",
      }
    }

    const targetMember = loaded.room.members.find(
      (m) => m.memberId === targetMemberId
    )
    if (!targetMember) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Integrante no encontrado en la sala.",
      }
    }

    if (actorId !== null && !(actorId in loaded.state.characters)) {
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
        ? loaded.room.members.find(
            (m) => m.actorId === actorId && m.memberId !== targetMemberId
          )
        : undefined
    if (currentHolder && !isHost) {
      return {
        ok: false,
        code: "ACTOR_ALREADY_CLAIMED",
        messageEs: "Ese personaje ya fue reclamado por otro jugador.",
      }
    }

    const cleanName =
      options?.displayName !== undefined
        ? options.displayName.trim().slice(0, 40) || null
        : undefined

    const effectiveTargetName = (
      cleanName ??
      targetMember.displayName ??
      ""
    )
      .trim()
      .toLowerCase()
    const holderName = (currentHolder?.displayName ?? "").trim().toLowerCase()
    const shouldDropDuplicateGhost = Boolean(
      isHost &&
        options?.reclaim &&
        currentHolder &&
        currentHolder.role !== "owner" &&
        UUID_REGEX.test(currentHolder.memberId) &&
        effectiveTargetName.length > 0 &&
        effectiveTargetName === holderName
    )

    const db = getDb()
    try {
      await db.transaction(async (tx) => {
        if (currentHolder && isHost) {
          if (shouldDropDuplicateGhost) {
            await tx
              .delete(campaignMembers)
              .where(
                and(
                  eq(campaignMembers.campaignId, campaignId),
                  eq(campaignMembers.id, currentHolder.memberId)
                )
              )
          } else {
            await tx
              .update(campaignMembers)
              .set({ actorId: null })
              .where(
                and(
                  eq(campaignMembers.campaignId, campaignId),
                  eq(campaignMembers.id, currentHolder.memberId)
                )
              )
          }
        }

        if (UUID_REGEX.test(targetMemberId)) {
          await tx
            .update(campaignMembers)
            .set({
              actorId,
              ...(cleanName !== undefined ? { displayName: cleanName } : {}),
            })
            .where(
              and(
                eq(campaignMembers.campaignId, campaignId),
                eq(campaignMembers.id, targetMemberId)
              )
            )
        } else {
          await tx
            .update(campaignMembers)
            .set({
              actorId,
              ...(cleanName !== undefined ? { displayName: cleanName } : {}),
            })
            .where(
              and(
                eq(campaignMembers.campaignId, campaignId),
                eq(campaignMembers.guestId, guestId)
              )
            )
        }

        await tx
          .update(campaigns)
          .set({
            stateVersion: sql`${campaigns.stateVersion} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(campaigns.id, campaignId))
      })
    } catch (err) {
      if (isUniqueViolation(err, "campaign_members_campaign_actor_uidx")) {
        return {
          ok: false,
          code: "ACTOR_ALREADY_CLAIMED",
          messageEs: "Otro jugador reclamó ese personaje al mismo tiempo.",
        }
      }
      throw err
    }

    const room = await this.loadRoomState(campaignId, guestId)
    if (!room) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "No se pudo recargar el estado de la sala.",
      }
    }
    return { ok: true, room }
  }

  async removeRoomMember(
    campaignId: string,
    guestId: string,
    targetMemberId?: string
  ): Promise<RoomMutationResult> {
    if (!UUID_REGEX.test(campaignId)) {
      return { ok: false, code: "NOT_FOUND", messageEs: "Campaña inválida." }
    }
    const db = getDb()
    const [campaign] = await db
      .select({
        id: campaigns.id,
        ownerGuestId: campaigns.ownerGuestId,
        roomCode: campaigns.roomCode,
      })
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1)
    if (!campaign) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Campaña no encontrada.",
      }
    }

    const isHost = campaign.ownerGuestId === guestId
    const members = await db
      .select()
      .from(campaignMembers)
      .where(eq(campaignMembers.campaignId, campaignId))

    const target = targetMemberId
      ? members.find((m) => m.id === targetMemberId)
      : members.find((m) => m.guestId === guestId)

    if (!target) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Integrante no encontrado.",
      }
    }
    if (target.guestId === campaign.ownerGuestId) {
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

    await db.transaction(async (tx) => {
      await tx
        .delete(roomActionQueue)
        .where(
          and(
            eq(roomActionQueue.campaignId, campaignId),
            eq(roomActionQueue.guestId, target.guestId)
          )
        )
      await tx
        .delete(roomJoinRequests)
        .where(
          and(
            eq(roomJoinRequests.campaignId, campaignId),
            eq(roomJoinRequests.guestId, target.guestId),
            eq(roomJoinRequests.status, "pending")
          )
        )
      await tx.delete(campaignMembers).where(eq(campaignMembers.id, target.id))
      const shouldRotateSecret = isHost && target.guestId !== guestId
      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: new Date(),
          ...(shouldRotateSecret
            ? {
                roomChannelSecret: generateRoomChannelSecret(),
                ...(campaign.roomCode ? { roomCode: generateRoomCode() } : {}),
              }
            : {}),
        })
        .where(eq(campaigns.id, campaignId))
    })

    if (target.guestId === guestId) {
      return {
        ok: true,
        room: buildRoomState({
          ownerGuestId: campaign.ownerGuestId,
          viewerGuestId: guestId,
          roomCode: null,
          roomChannelSecret: null,
          roomPaused: false,
          stateVersion: 0,
          turnLockOwnerGuestId: null,
          turnLockActorId: null,
          turnLockExpiresAtMs: null,
          members: [],
          queue: [],
        }),
      }
    }

    const room = await this.loadRoomState(campaignId, guestId)
    if (!room) {
      return { ok: false, code: "NOT_FOUND", messageEs: "Sala no encontrada." }
    }
    return { ok: true, room }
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
    if (!UUID_REGEX.test(campaignId)) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Sala no encontrada.",
      }
    }
    const db = getDb()
    const [campaign] = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1)
    if (!campaign) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Campaña no encontrada.",
      }
    }
    const [member] = await db
      .select({ id: campaignMembers.id })
      .from(campaignMembers)
      .where(
        and(
          eq(campaignMembers.campaignId, campaignId),
          eq(campaignMembers.guestId, guestId)
        )
      )
      .limit(1)
    if (!member && campaign.ownerGuestId !== guestId) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Sala no encontrada para esta sesión.",
      }
    }

    const now = new Date()
    const cleanName = input.displayName?.trim().slice(0, 40) || null
    const snapshot = structuredClone(input.character)
    const validSavedId =
      input.savedCharacterId && UUID_REGEX.test(input.savedCharacterId)
        ? input.savedCharacterId
        : null

    const savedRow = await db.transaction(async (tx) => {
      const [existingPending] = await tx
        .select()
        .from(roomJoinRequests)
        .where(
          and(
            eq(roomJoinRequests.campaignId, campaignId),
            eq(roomJoinRequests.guestId, guestId),
            eq(roomJoinRequests.status, "pending")
          )
        )
        .limit(1)

      let row: typeof roomJoinRequests.$inferSelect
      if (existingPending) {
        const [updated] = await tx
          .update(roomJoinRequests)
          .set({
            userId: input.userId ?? existingPending.userId,
            displayName: cleanName ?? existingPending.displayName,
            savedCharacterId: validSavedId,
            characterSnapshot: snapshot,
            createdAt: now,
          })
          .where(eq(roomJoinRequests.id, existingPending.id))
          .returning()
        row = updated!
      } else {
        const [inserted] = await tx
          .insert(roomJoinRequests)
          .values({
            campaignId,
            guestId,
            userId: input.userId ?? null,
            displayName: cleanName,
            savedCharacterId: validSavedId,
            characterSnapshot: snapshot,
            status: "pending",
            createdAt: now,
          })
          .returning()
        row = inserted!
      }

      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(campaigns.id, campaignId))

      return row
    })

    const room = await this.loadRoomState(campaignId, guestId)
    if (!room) {
      return { ok: false, code: "NOT_FOUND", messageEs: "Sala no encontrada." }
    }
    return {
      ok: true,
      request: mapJoinRequestRow(savedRow),
      room,
    }
  }

  async getRoomJoinRequest(
    campaignId: string,
    requestId: string
  ): Promise<RoomJoinRequestRecord | null> {
    if (!UUID_REGEX.test(campaignId) || !UUID_REGEX.test(requestId)) {
      return null
    }
    const db = getDb()
    const [row] = await db
      .select()
      .from(roomJoinRequests)
      .where(
        and(
          eq(roomJoinRequests.id, requestId),
          eq(roomJoinRequests.campaignId, campaignId)
        )
      )
      .limit(1)
    return row ? mapJoinRequestRow(row) : null
  }

  async resolveRoomJoinRequest(
    campaignId: string,
    ownerGuestId: string,
    requestId: string,
    decision: { status: "approved" | "rejected"; note?: string }
  ): Promise<RoomMutationResult> {
    if (!UUID_REGEX.test(campaignId) || !UUID_REGEX.test(requestId)) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Solicitud no encontrada.",
      }
    }
    const db = getDb()
    const [campaign] = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1)
    if (!campaign) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Campaña no encontrada.",
      }
    }
    if (campaign.ownerGuestId !== ownerGuestId) {
      return {
        ok: false,
        code: "FORBIDDEN",
        messageEs: "Solo el anfitrión puede resolver solicitudes de ingreso.",
      }
    }

    const [target] = await db
      .select()
      .from(roomJoinRequests)
      .where(
        and(
          eq(roomJoinRequests.id, requestId),
          eq(roomJoinRequests.campaignId, campaignId)
        )
      )
      .limit(1)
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

    const now = new Date()
    await db.transaction(async (tx) => {
      await tx
        .update(roomJoinRequests)
        .set({
          status: decision.status,
          note: decision.note?.trim().slice(0, 160) || null,
          resolvedAt: now,
        })
        .where(eq(roomJoinRequests.id, target.id))
      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(campaigns.id, campaignId))
    })

    const room = await this.loadRoomState(campaignId, ownerGuestId)
    if (!room) {
      return { ok: false, code: "NOT_FOUND", messageEs: "Sala no encontrada." }
    }
    return { ok: true, room }
  }

  async cancelRoomJoinRequest(
    campaignId: string,
    guestId: string,
    requestId: string
  ): Promise<RoomMutationResult> {
    if (!UUID_REGEX.test(campaignId) || !UUID_REGEX.test(requestId)) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Solicitud no encontrada.",
      }
    }
    const db = getDb()
    const [target] = await db
      .select()
      .from(roomJoinRequests)
      .where(
        and(
          eq(roomJoinRequests.id, requestId),
          eq(roomJoinRequests.campaignId, campaignId)
        )
      )
      .limit(1)
    if (!target) {
      return {
        ok: false,
        code: "NOT_FOUND",
        messageEs: "Solicitud no encontrada.",
      }
    }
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

    const now = new Date()
    await db.transaction(async (tx) => {
      await tx.delete(roomJoinRequests).where(eq(roomJoinRequests.id, target.id))
      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(campaigns.id, campaignId))
    })

    const room = await this.loadRoomState(campaignId, guestId)
    if (!room) {
      return { ok: false, code: "NOT_FOUND", messageEs: "Sala no encontrada." }
    }
    return { ok: true, room }
  }

  async clearActorFromRoom(campaignId: string, actorId: string): Promise<void> {
    if (!UUID_REGEX.test(campaignId)) return
    const db = getDb()
    await db.transaction(async (tx) => {
      await tx
        .update(campaignMembers)
        .set({ actorId: null })
        .where(
          and(
            eq(campaignMembers.campaignId, campaignId),
            eq(campaignMembers.actorId, actorId)
          )
        )
      await tx
        .delete(roomActionQueue)
        .where(
          and(
            eq(roomActionQueue.campaignId, campaignId),
            eq(roomActionQueue.actorId, actorId)
          )
        )
      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaignId))
    })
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
    const room = await this.loadRoomState(campaignId, guestId)
    if (!room) {
      return { ok: false, code: "NOT_FOUND", messageEs: "Sala no encontrada." }
    }

    const db = getDb()
    await db.transaction(async (tx) => {
      await tx.insert(roomActionQueue).values({
        campaignId,
        guestId,
        actorId,
        text: cleanText,
      })
      await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaignId))
    })

    const refreshed = await this.loadRoomState(campaignId, guestId)
    return {
      ok: true,
      queue: refreshed?.queue ?? [],
      stateVersion: refreshed?.stateVersion ?? room.stateVersion + 1,
    }
  }

  async removeQueuedRoomAction(
    campaignId: string,
    guestId: string,
    entryId?: string
  ): Promise<RoomQueueMutationResult> {
    const room = await this.loadRoomState(campaignId, guestId)
    if (!room) {
      return { ok: false, code: "NOT_FOUND", messageEs: "Sala no encontrada." }
    }
    const isHost = room.myRole === "owner"
    const db = getDb()

    if (!entryId) {
      if (!isHost) {
        return {
          ok: false,
          code: "FORBIDDEN",
          messageEs: "Solo el anfitrión puede vaciar toda la cola grupal.",
        }
      }
      await db.transaction(async (tx) => {
        await tx
          .delete(roomActionQueue)
          .where(eq(roomActionQueue.campaignId, campaignId))
        await tx
          .update(campaigns)
          .set({
            stateVersion: sql`${campaigns.stateVersion} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(campaigns.id, campaignId))
      })
    } else {
      if (!UUID_REGEX.test(entryId)) {
        return {
          ok: false,
          code: "INVALID_INPUT",
          messageEs: "Identificador de acción inválido.",
        }
      }
      const deleted = await db.transaction(async (tx) => {
        const cond = isHost
          ? and(
              eq(roomActionQueue.id, entryId),
              eq(roomActionQueue.campaignId, campaignId)
            )
          : and(
              eq(roomActionQueue.id, entryId),
              eq(roomActionQueue.campaignId, campaignId),
              eq(roomActionQueue.guestId, guestId)
            )
        const rows = await tx
          .delete(roomActionQueue)
          .where(cond)
          .returning({ id: roomActionQueue.id })
        if (rows.length > 0) {
          await tx
            .update(campaigns)
            .set({
              stateVersion: sql`${campaigns.stateVersion} + 1`,
              updatedAt: new Date(),
            })
            .where(eq(campaigns.id, campaignId))
        }
        return rows
      })
      if (deleted.length === 0) {
        const [stillQueued] = await db
          .select({ id: roomActionQueue.id })
          .from(roomActionQueue)
          .where(
            and(
              eq(roomActionQueue.id, entryId),
              eq(roomActionQueue.campaignId, campaignId)
            )
          )
          .limit(1)
        if (!stillQueued) {
          return {
            ok: false,
            code: "ALREADY_CONSUMED",
            messageEs: "Esa acción ya fue enviada al DM.",
          }
        }
        return {
          ok: false,
          code: "FORBIDDEN",
          messageEs: "No podés quitar esa acción de la cola.",
        }
      }
    }

    const refreshed = await this.loadRoomState(campaignId, guestId)
    return {
      ok: true,
      queue: refreshed?.queue ?? [],
      stateVersion: refreshed?.stateVersion ?? room.stateVersion + 1,
    }
  }

  async consumeRoomQueue(
    campaignId: string,
    ownerGuestId: string
  ): Promise<{ entries: RoomQueueEntry[]; stateVersion: number } | null> {
    if (!UUID_REGEX.test(campaignId)) return null
    const db = getDb()
    return db.transaction(async (tx) => {
      const [campaign] = await tx
        .select({ id: campaigns.id, ownerGuestId: campaigns.ownerGuestId })
        .from(campaigns)
        .where(
          and(
            eq(campaigns.id, campaignId),
            eq(campaigns.ownerGuestId, ownerGuestId)
          )
        )
        .limit(1)
      if (!campaign) return null

      const memberRows = await tx
        .select({
          guestId: campaignMembers.guestId,
          displayName: campaignMembers.displayName,
        })
        .from(campaignMembers)
        .where(eq(campaignMembers.campaignId, campaignId))
      const nameByGuest = new Map(
        memberRows.map((m) => [m.guestId, m.displayName ?? null])
      )

      const deletedRows = await tx
        .delete(roomActionQueue)
        .where(eq(roomActionQueue.campaignId, campaignId))
        .returning()

      deletedRows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())

      const [updatedCampaign] = await tx
        .update(campaigns)
        .set({
          stateVersion: sql`${campaigns.stateVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaignId))
        .returning({ stateVersion: campaigns.stateVersion })

      return {
        entries: deletedRows.map((q) => ({
          id: q.id,
          actorId: q.actorId,
          displayName: nameByGuest.get(q.guestId) ?? null,
          text: q.text,
          createdAt: q.createdAt.toISOString(),
          isMine: q.guestId === ownerGuestId,
        })),
        stateVersion: updatedCampaign?.stateVersion ?? 1,
      }
    })
  }

  async acquireTurnLock(
    campaignId: string,
    guestId: string,
    actorId: string | null,
    ttlMs = DEFAULT_TURN_LOCK_TTL_MS
  ): Promise<AcquireTurnLockResult> {
    if (!UUID_REGEX.test(campaignId)) {
      return { acquired: false, busyActorId: null }
    }
    const db = getDb()
    const now = new Date()
    const expiresAt = new Date(now.getTime() + ttlMs)

    const updated = await db
      .update(campaigns)
      .set({
        turnLockOwnerGuestId: guestId,
        turnLockActorId: actorId,
        turnLockExpiresAt: expiresAt,
        stateVersion: sql`${campaigns.stateVersion} + 1`,
      })
      .where(
        and(
          eq(campaigns.id, campaignId),
          or(
            isNull(campaigns.turnLockOwnerGuestId),
            lt(campaigns.turnLockExpiresAt, now)
          )
        )
      )
      .returning({ stateVersion: campaigns.stateVersion })

    if (updated.length > 0) {
      return {
        acquired: true,
        stateVersion: updated[0]!.stateVersion,
      }
    }

    const [current] = await db
      .select({ turnLockActorId: campaigns.turnLockActorId })
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1)

    return {
      acquired: false,
      busyActorId: current?.turnLockActorId ?? null,
    }
  }

  async releaseTurnLock(campaignId: string, guestId: string): Promise<number> {
    if (!UUID_REGEX.test(campaignId)) return 0
    const db = getDb()
    const updated = await db
      .update(campaigns)
      .set({
        turnLockOwnerGuestId: null,
        turnLockActorId: null,
        turnLockExpiresAt: null,
        stateVersion: sql`${campaigns.stateVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(campaigns.id, campaignId),
          eq(campaigns.turnLockOwnerGuestId, guestId)
        )
      )
      .returning({ stateVersion: campaigns.stateVersion })

    return updated[0]?.stateVersion ?? 0
  }

  async getRoomSyncState(
    campaignId: string,
    guestId: string
  ): Promise<RoomSyncSnapshot | null> {
    if (!UUID_REGEX.test(campaignId)) return null
    const db = getDb()
    const [campaign] = await db
      .select({
        id: campaigns.id,
        ownerGuestId: campaigns.ownerGuestId,
        stateVersion: campaigns.stateVersion,
        turnLockOwnerGuestId: campaigns.turnLockOwnerGuestId,
        turnLockActorId: campaigns.turnLockActorId,
        turnLockExpiresAt: campaigns.turnLockExpiresAt,
      })
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1)

    if (!campaign) return null
    if (campaign.ownerGuestId !== guestId) {
      const [member] = await db
        .select({ id: campaignMembers.id })
        .from(campaignMembers)
        .where(
          and(
            eq(campaignMembers.campaignId, campaignId),
            eq(campaignMembers.guestId, guestId)
          )
        )
        .limit(1)
      if (!member) return null
    }

    const nowMs = Date.now()
    const dmBusy = Boolean(
      campaign.turnLockOwnerGuestId &&
      campaign.turnLockExpiresAt &&
      campaign.turnLockExpiresAt.getTime() > nowMs
    )
    return {
      stateVersion: campaign.stateVersion,
      dmBusy,
      dmBusyActorId: dmBusy ? (campaign.turnLockActorId ?? null) : null,
    }
  }

  async patchAssistantToolOutput(
    campaignId: string,
    toolCallId: string,
    output: unknown,
    options?: { fallbackTextIfEmpty?: string }
  ): Promise<boolean> {
    if (!UUID_REGEX.test(campaignId) || !toolCallId) return false
    const db = getDb()
    const recent = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.campaignId, campaignId),
          eq(messages.role, "assistant"),
          isNull(messages.revertedBySeq)
        )
      )
      .orderBy(desc(messages.createdAt))
      .limit(25)

    for (const msg of recent) {
      const patched = patchToolOutputInParts(
        msg.parts,
        toolCallId,
        output,
        options
      )
      if (patched.updated) {
        await db.transaction(async (tx) => {
          await tx
            .update(messages)
            .set({ parts: patched.parts })
            .where(eq(messages.id, msg.id))
          await tx
            .update(campaigns)
            .set({
              stateVersion: sql`${campaigns.stateVersion} + 1`,
              updatedAt: new Date(),
            })
            .where(eq(campaigns.id, campaignId))
        })
        return true
      }
    }
    return false
  }
}

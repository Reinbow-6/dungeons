import {
  CharacterSchema,
  MAX_LOCAL_PARTY_SIZE,
  type GameEvent,
} from "@dungeons/rules";

import { summarizeCharacterForJoinRequest } from "@/lib/game/character-exchange";
import {
  type CharacterPresetId,
  isPresetId,
  type PartyMemberSpec,
  resolveCustomPartyMember,
} from "@/lib/game/presets";
import {
  DEFAULT_ROOM_SETTINGS,
  type RoomJoinRequestSummary,
} from "@/lib/game/permissions";
import type {
  CreateCampaignInput,
  RoomJoinRequestRecord,
  RoomMemberRole,
  RoomMemberSummary,
  RoomQueueEntry,
  RoomSettings,
  RoomState,
  StoredMemoryFact,
} from "./types";

export const MAX_ROOM_MEMBERS = 8;
export const DEFAULT_TURN_LOCK_TTL_MS = 90_000;

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function computeLogHeadSeq(events: GameEvent[]): number {
  return events.reduce((max, e) => (e.seq > max ? e.seq : max), 0);
}

export function sortMemoryFacts(
  facts: StoredMemoryFact[],
): StoredMemoryFact[] {
  return facts.slice().sort((a, b) => {
    if (b.importance !== a.importance) return b.importance - a.importance;
    return b.eventSeq - a.eventSeq;
  });
}

export function normalizePartyInput(
  input: CreateCampaignInput,
  mode: "digital" | "hybrid",
): PartyMemberSpec[] {
  const rawParty = input.party ?? [];
  if (rawParty.length > MAX_LOCAL_PARTY_SIZE) {
    throw new Error(
      `PARTY_MAX_SIZE_EXCEEDED:La mesa local admite hasta ${MAX_LOCAL_PARTY_SIZE} personajes.`,
    );
  }

  const seenActorIds = new Set<string>();
  const out: PartyMemberSpec[] = [];

  for (const item of rawParty) {
    if ("presetId" in item && typeof item.presetId === "string") {
      if (!isPresetId(item.presetId)) {
        throw new Error(`INVALID_PRESET_ID:${item.presetId}`);
      }
      if (seenActorIds.has(item.presetId)) {
        throw new Error(`DUPLICATE_ACTOR_ID:${item.presetId}`);
      }
      seenActorIds.add(item.presetId);
      const cleanName = item.playerName?.trim().slice(0, 40);
      out.push({
        presetId: item.presetId,
        ...(cleanName ? { playerName: cleanName } : {}),
      });
    } else if ("custom" in item && item.custom !== undefined) {
      const resolved = resolveCustomPartyMember(
        item.custom,
        mode,
        item.playerName,
      );
      if (!resolved.ok) {
        throw new Error(`INVALID_CUSTOM_CHARACTER:${resolved.messageEs}`);
      }
      if (seenActorIds.has(resolved.character.id)) {
        throw new Error(`DUPLICATE_ACTOR_ID:${resolved.character.id}`);
      }
      seenActorIds.add(resolved.character.id);
      out.push({
        custom: resolved.custom,
        ...(resolved.playerName ? { playerName: resolved.playerName } : {}),
      });
    } else if ("character" in item && item.character !== undefined) {
      const parsedChar = CharacterSchema.safeParse(item.character);
      if (!parsedChar.success) {
        throw new Error("INVALID_CUSTOM_CHARACTER:Personaje guardado inválido.");
      }
      const cleanName = item.playerName?.trim().slice(0, 40);
      out.push({
        character: parsedChar.data,
        ...(cleanName ? { playerName: cleanName } : {}),
      });
    }
  }

  if (out.length === 0) {
    const fallbackPreset: CharacterPresetId =
      input.presetId && isPresetId(input.presetId) ? input.presetId : "pc_kael";
    out.push({ presetId: fallbackPreset });
  }
  return out;
}

export function extractMessageConcatenatedText(parts: unknown[]): string {
  return parts
    .filter(
      (p): p is { type: "text"; text: string } =>
        Boolean(p) &&
        typeof p === "object" &&
        (p as { type?: unknown }).type === "text" &&
        typeof (p as { text?: unknown }).text === "string",
    )
    .map((p) => p.text)
    .join("")
    .trim();
}

export function replaceMessagePartsText(
  parts: unknown[],
  text: string,
): unknown[] {
  const nextParts: unknown[] = [];
  let inserted = false;
  for (const part of parts) {
    const isText =
      Boolean(part) &&
      typeof part === "object" &&
      (part as { type?: unknown }).type === "text";
    if (isText) {
      if (!inserted) {
        nextParts.push({ type: "text", text });
        inserted = true;
      }
    } else {
      nextParts.push(part);
    }
  }
  if (!inserted) {
    nextParts.push({ type: "text", text });
  }
  return nextParts;
}

export function patchToolOutputInParts(
  parts: unknown[],
  toolCallId: string,
  output: unknown,
  options?: { fallbackTextIfEmpty?: string },
): { updated: boolean; parts: unknown[] } {
  let updated = false;
  const nextParts = parts.map((part) => {
    if (
      part &&
      typeof part === "object" &&
      (part as { toolCallId?: unknown }).toolCallId === toolCallId
    ) {
      updated = true;
      return {
        ...(part as Record<string, unknown>),
        state: "output-available",
        output,
      };
    }
    return part;
  });

  if (updated && options?.fallbackTextIfEmpty?.trim()) {
    const hasText = nextParts.some(
      (part) =>
        Boolean(part) &&
        typeof part === "object" &&
        (part as { type?: unknown }).type === "text" &&
        typeof (part as { text?: unknown }).text === "string" &&
        (part as { text: string }).text.trim().length > 0,
    );
    const hasRemainingPendingInteractive = nextParts.some(
      (part) =>
        Boolean(part) &&
        typeof part === "object" &&
        ((part as { type?: unknown }).type === "tool-declare_check" ||
          (part as { type?: unknown }).type === "tool-ask_user") &&
        (part as { state?: unknown }).state !== "output-available",
    );
    if (!hasText && !hasRemainingPendingInteractive) {
      nextParts.push({
        type: "text",
        text: options.fallbackTextIfEmpty.trim(),
      });
    }
  }

  return { updated, parts: nextParts };
}

export interface RawMemberRow {
  id: string;
  guestId: string;
  actorId: string | null;
  displayName: string | null;
  role: string;
  joinedAt: string;
}

export interface RawQueueRow {
  id: string;
  guestId: string;
  actorId: string;
  text: string;
  createdAt: string;
}

export function buildRoomState(params: {
  ownerGuestId: string;
  viewerGuestId: string;
  roomCode: string | null;
  roomChannelSecret: string | null;
  roomPaused: boolean;
  roomSettings?: RoomSettings | null;
  stateVersion: number;
  turnLockOwnerGuestId: string | null;
  turnLockActorId: string | null;
  turnLockExpiresAtMs: number | null;
  members: readonly RawMemberRow[];
  queue: readonly RawQueueRow[];
  joinRequests?: readonly RoomJoinRequestRecord[];
  nowMs?: number;
}): RoomState {
  const nowMs = params.nowMs ?? Date.now();
  const dmBusy = Boolean(
    params.turnLockOwnerGuestId &&
      params.turnLockExpiresAtMs !== null &&
      params.turnLockExpiresAtMs > nowMs,
  );
  const dmBusyActorId = dmBusy ? params.turnLockActorId : null;

  const memberByGuest = new Map<string, RawMemberRow>();
  for (const row of params.members) {
    memberByGuest.set(row.guestId, row);
  }
  const normalizedRows: RawMemberRow[] = [...params.members];
  if (!memberByGuest.has(params.ownerGuestId)) {
    const syntheticOwner: RawMemberRow = {
      id: `owner:${params.ownerGuestId}`,
      guestId: params.ownerGuestId,
      actorId: null,
      displayName: null,
      role: "owner",
      joinedAt: new Date(nowMs).toISOString(),
    };
    normalizedRows.unshift(syntheticOwner);
    memberByGuest.set(params.ownerGuestId, syntheticOwner);
  }

  const members: RoomMemberSummary[] = normalizedRows.map((m) => ({
    memberId: m.id,
    role:
      m.guestId === params.ownerGuestId || m.role === "owner"
        ? "owner"
        : "player",
    actorId: m.actorId,
    displayName: m.displayName,
    joinedAt: m.joinedAt,
    isSelf: m.guestId === params.viewerGuestId,
  }));

  const selfMember = members.find((m) => m.isSelf);
  const myRole: RoomMemberRole =
    params.viewerGuestId === params.ownerGuestId ? "owner" : "player";

  const queue: RoomQueueEntry[] = params.queue.map((q) => ({
    id: q.id,
    actorId: q.actorId,
    displayName: memberByGuest.get(q.guestId)?.displayName ?? null,
    text: q.text,
    createdAt: q.createdAt,
    isMine: q.guestId === params.viewerGuestId,
  }));

  const allRequests = params.joinRequests ?? [];
  const visibleRequests: RoomJoinRequestSummary[] = (() => {
    if (myRole === "owner") {
      return allRequests
        .filter((r) => r.status === "pending")
        .map((r) => ({
          id: r.id,
          memberId: memberByGuest.get(r.guestId)?.id ?? null,
          displayName:
            r.displayName ?? memberByGuest.get(r.guestId)?.displayName ?? null,
          status: r.status,
          note: r.note,
          isMine: r.guestId === params.viewerGuestId,
          createdAt: r.createdAt,
          characterSummary: summarizeCharacterForJoinRequest(
            r.characterSnapshot,
          ),
        }));
    }
    const minePending = allRequests.find(
      (r) => r.guestId === params.viewerGuestId && r.status === "pending",
    );
    const mineLatestRejected = minePending
      ? undefined
      : allRequests
          .filter(
            (r) =>
              r.guestId === params.viewerGuestId && r.status === "rejected",
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const target = minePending ?? mineLatestRejected;
    if (!target) return [];
    return [
      {
        id: target.id,
        memberId: memberByGuest.get(target.guestId)?.id ?? null,
        displayName:
          target.displayName ??
          memberByGuest.get(target.guestId)?.displayName ??
          null,
        status: target.status,
        note: target.note,
        isMine: true,
        createdAt: target.createdAt,
        characterSummary: summarizeCharacterForJoinRequest(
          target.characterSnapshot,
        ),
      },
    ];
  })();

  return {
    roomCode: params.roomCode,
    roomChannelSecret: params.roomChannelSecret,
    paused: params.roomPaused,
    settings: {
      ...DEFAULT_ROOM_SETTINGS,
      ...(params.roomSettings ?? {}),
    },
    stateVersion: params.stateVersion,
    dmBusy,
    dmBusyActorId,
    myRole,
    myMemberId: selfMember?.memberId ?? `member:${params.viewerGuestId}`,
    myActorId: selfMember?.actorId ?? null,
    members,
    queue,
    joinRequests: visibleRequests,
  };
}

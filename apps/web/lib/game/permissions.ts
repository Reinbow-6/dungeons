import type { GameState } from "@dungeons/rules";

import type { JoinRequestCharacterSummary } from "@/lib/game/character-exchange";

export type RoomMemberRole = "owner" | "player";

export interface RoomJoinRequestSummary {
  id: string;
  memberId: string | null;
  displayName: string | null;
  status: "pending" | "approved" | "rejected";
  note: string | null;
  isMine: boolean;
  createdAt: string;
  characterSummary: JoinRequestCharacterSummary;
}

export interface RoomMemberSummary {
  memberId: string;
  role: RoomMemberRole;
  actorId: string | null;
  displayName: string | null;
  joinedAt: string;
  isSelf: boolean;
}

export interface RoomQueueEntry {
  id: string;
  actorId: string;
  displayName: string | null;
  text: string;
  createdAt: string;
  isMine: boolean;
}

export interface RoomSettings {
  modelId: string | null;
  reasoningEffort: string | null;
  rollMode: "digital" | "hybrid";
  shareHostModel?: boolean;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  modelId: null,
  reasoningEffort: null,
  rollMode: "digital",
  shareHostModel: false,
};

export interface RoomState {
  roomCode: string | null;
  roomChannelSecret: string | null;
  paused: boolean;
  settings?: RoomSettings;
  stateVersion: number;
  dmBusy: boolean;
  dmBusyActorId: string | null;
  myRole: RoomMemberRole;
  myMemberId: string;
  myActorId: string | null;
  members: RoomMemberSummary[];
  queue: RoomQueueEntry[];
  joinRequests?: RoomJoinRequestSummary[];
}

export function isCampaignHost(room: RoomState | null | undefined): boolean {
  return !room || room.myRole === "owner";
}

export function isRemoteRoomActive(
  room: RoomState | null | undefined,
): boolean {
  if (!room) return false;
  return room.roomCode !== null || room.members.length > 1;
}

export function getActorOwnerMember(
  room: RoomState | null | undefined,
  actorId: string | null | undefined,
): RoomMemberSummary | undefined {
  if (!room || !actorId) return undefined;
  return room.members.find((m) => m.actorId === actorId);
}

/**
 * Checks whether the current user can control `actorId` (send actions, enqueue, declare physical rolls).
 * - Solo / local tables (not remote) always allow the owner.
 * - In remote rooms:
 *   - Claimed by self -> allowed.
 *   - Unclaimed -> allowed for Host only.
 *   - Claimed by another member -> denied for players; allowed for Host only when `allowHostOverride` is true.
 */
export function canControlActor(
  room: RoomState | null | undefined,
  actorId: string | null | undefined,
  options?: { allowHostOverride?: boolean },
): boolean {
  if (!room) return true;
  if (!isRemoteRoomActive(room)) {
    return room.myRole === "owner";
  }
  if (!actorId) {
    return room.myRole === "owner";
  }

  const owner = getActorOwnerMember(room, actorId);
  if (owner) {
    if (owner.isSelf) return true;
    return room.myRole === "owner" && Boolean(options?.allowHostOverride);
  }

  return room.myRole === "owner";
}

export interface CombatActionPermission {
  allowed: boolean;
  code?: "ACTOR_NOT_OWNED" | "NOT_YOUR_TURN";
  messageEs?: string;
  expectedActorId?: string;
}

/**
 * Enforces actor ownership and strict combat turn order in remote rooms.
 */
export function canActInCombat(
  state: GameState | null | undefined,
  room: RoomState | null | undefined,
  actorId: string | null | undefined,
  options?: { allowHostOverride?: boolean },
): CombatActionPermission {
  if (!room || !isRemoteRoomActive(room)) {
    return { allowed: true };
  }

  if (state?.combat?.active) {
    const activeCombatant = state.combat.combatants[state.combat.turnIndex];
    if (activeCombatant?.kind === "pc") {
      const turnActorId = activeCombatant.actorId ?? activeCombatant.id;
      const turnOwner = getActorOwnerMember(room, turnActorId);

      if (actorId && actorId !== turnActorId) {
        if (room.myRole === "owner" && options?.allowHostOverride) {
          return { allowed: true };
        }
        const turnCharName =
          state.characters[turnActorId]?.name ?? activeCombatant.name;
        const ownerLabel = turnOwner?.displayName
          ? ` (${turnOwner.displayName})`
          : "";
        return {
          allowed: false,
          code: "NOT_YOUR_TURN",
          expectedActorId: turnActorId,
          messageEs: `En combate es el turno de ${turnCharName}${ownerLabel}.`,
        };
      }

      if (!canControlActor(room, turnActorId, options)) {
        const turnCharName =
          state.characters[turnActorId]?.name ?? activeCombatant.name;
        const ownerLabel = turnOwner?.displayName
          ? ` (${turnOwner.displayName})`
          : "";
        return {
          allowed: false,
          code: "NOT_YOUR_TURN",
          expectedActorId: turnActorId,
          messageEs: `Esperando el turno de ${turnCharName}${ownerLabel}.`,
        };
      }
      return { allowed: true };
    }
    if (activeCombatant) {
      if (room.myRole === "owner") {
        return { allowed: true };
      }
      return {
        allowed: false,
        code: "NOT_YOUR_TURN",
        messageEs: `Es el turno de ${activeCombatant.name}. Esperá tu turno.`,
      };
    }
  }

  if (!canControlActor(room, actorId, options)) {
    return {
      allowed: false,
      code: "ACTOR_NOT_OWNED",
      messageEs: room.myActorId
        ? "Solo podés actuar con tu personaje asignado."
        : "Reclamá un personaje libre en la sala antes de actuar.",
    };
  }

  return { allowed: true };
}

export function assertHostPermission(
  room: RoomState | null | undefined,
): { ok: true } | { ok: false; status: 403; code: "HOST_ONLY"; messageEs: string } {
  if (isCampaignHost(room)) {
    return { ok: true };
  }
  return {
    ok: false,
    status: 403,
    code: "HOST_ONLY",
    messageEs: "Solo el anfitrión de la sala puede realizar esta acción.",
  };
}

/** Formats user input live as `XXXX-XXXX` in uppercase. */
export function formatRoomCodeInput(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
  if (cleaned.length <= 4) return cleaned;
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
}

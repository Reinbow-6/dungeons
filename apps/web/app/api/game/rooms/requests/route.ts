import { randomUUID } from "node:crypto";
import { addPartyMember, createRng } from "@dungeons/rules";
import { z } from "zod";

import { extractDeterministicFactsFromEvent } from "@/agent/subagents/memory/agent";
import { resolveLibraryOwner } from "@/lib/auth/library-owner";
import {
  prepareCharacterForCampaign,
  resolveCharacterSource,
} from "@/lib/game/character-exchange";
import { serializeCampaignPayload } from "@/lib/game/operations";
import { assertHostPermission } from "@/lib/game/permissions";
import { getDefaultGameStore, isStaleSeqError } from "@/lib/game/store";
import { jsonWithGuestCookie, serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const CreateRequestSchema = z.object({
  action: z.literal("create"),
  campaignId: z.string().trim().min(1),
  displayName: z.string().trim().max(40).optional(),
  savedCharacterId: z.string().trim().min(1).max(64).optional(),
  character: z.unknown().optional(),
});

const CancelRequestSchema = z.object({
  action: z.literal("cancel"),
  campaignId: z.string().trim().min(1),
  requestId: z.string().trim().min(1),
});

const ApproveRequestSchema = z.object({
  action: z.literal("approve"),
  campaignId: z.string().trim().min(1),
  requestId: z.string().trim().min(1),
});

const RejectRequestSchema = z.object({
  action: z.literal("reject"),
  campaignId: z.string().trim().min(1),
  requestId: z.string().trim().min(1),
  note: z.string().trim().max(160).optional(),
});

const RoomRequestBodySchema = z.union([
  CreateRequestSchema,
  CancelRequestSchema,
  ApproveRequestSchema,
  RejectRequestSchema,
]);

export async function POST(req: Request) {
  let owner;
  try {
    owner = await resolveLibraryOwner(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/requests",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonWithGuestCookie(
      { ok: false, code: "INVALID_JSON", messageEs: "JSON inválido." },
      400,
      owner.setCookieHeader,
    );
  }

  const parsed = RoomRequestBodySchema.safeParse(body);
  if (!parsed.success) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Parámetros inválidos para la solicitud de sala.",
      },
      400,
      owner.setCookieHeader,
    );
  }

  const guestIdHash = hashGuestId(owner.guestId);
  try {
    const store = getDefaultGameStore();
    const loaded = await store.loadCampaign(
      parsed.data.campaignId,
      owner.guestId,
    );
    if (!loaded) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "CAMPAIGN_NOT_FOUND",
          messageEs: "Sala o campaña no encontrada.",
        },
        404,
        owner.setCookieHeader,
      );
    }

    if (parsed.data.action === "create") {
      if (loaded.room.myActorId) {
        return jsonWithGuestCookie(
          {
            ok: false,
            code: "ALREADY_HAS_ACTOR",
            messageEs:
              "Ya tenés un personaje asignado en esta sala. Liberá tu personaje actual antes de solicitar entrar con otro.",
          },
          409,
          owner.setCookieHeader,
        );
      }

      if (
        !parsed.data.savedCharacterId &&
        parsed.data.character === undefined
      ) {
        return jsonWithGuestCookie(
          {
            ok: false,
            code: "INVALID_INPUT",
            messageEs: "Elegí un personaje guardado o importá un JSON válido.",
          },
          400,
          owner.setCookieHeader,
        );
      }

      const resolvedChar = await resolveCharacterSource({
        store,
        owner,
        savedCharacterId: parsed.data.savedCharacterId,
        rawCharacter: parsed.data.character,
      });
      if (!resolvedChar.ok) {
        return jsonWithGuestCookie(
          {
            ok: false,
            code: resolvedChar.code,
            messageEs: resolvedChar.messageEs,
            ...(resolvedChar.errors ? { errors: resolvedChar.errors } : {}),
          },
          resolvedChar.status,
          owner.setCookieHeader,
        );
      }

      const created = await store.createRoomJoinRequest(
        loaded.campaignId,
        owner.guestId,
        {
          userId: owner.userId,
          displayName: parsed.data.displayName,
          savedCharacterId: resolvedChar.savedCharacterId,
          character: resolvedChar.character,
        },
      );
      if (!created.ok) {
        return jsonWithGuestCookie(
          { ok: false, code: created.code, messageEs: created.messageEs },
          400,
          owner.setCookieHeader,
        );
      }
      return jsonWithGuestCookie(
        { ok: true, room: created.room },
        200,
        owner.setCookieHeader,
      );
    }

    if (parsed.data.action === "cancel") {
      const res = await store.cancelRoomJoinRequest(
        loaded.campaignId,
        owner.guestId,
        parsed.data.requestId,
      );
      if (!res.ok) {
        const status =
          res.code === "FORBIDDEN"
            ? 403
            : res.code === "INVALID_ACTION"
              ? 409
              : 404;
        return jsonWithGuestCookie(
          { ok: false, code: res.code, messageEs: res.messageEs },
          status,
          owner.setCookieHeader,
        );
      }
      return jsonWithGuestCookie(
        { ok: true, room: res.room },
        200,
        owner.setCookieHeader,
      );
    }

    const hostCheck = assertHostPermission(loaded.room);
    if (!hostCheck.ok) {
      return jsonWithGuestCookie(
        { ok: false, code: hostCheck.code, messageEs: hostCheck.messageEs },
        hostCheck.status,
        owner.setCookieHeader,
      );
    }

    if (parsed.data.action === "reject") {
      const res = await store.resolveRoomJoinRequest(
        loaded.campaignId,
        owner.guestId,
        parsed.data.requestId,
        { status: "rejected", note: parsed.data.note },
      );
      if (!res.ok) {
        const status =
          res.code === "FORBIDDEN"
            ? 403
            : res.code === "INVALID_ACTION"
              ? 409
              : 404;
        return jsonWithGuestCookie(
          { ok: false, code: res.code, messageEs: res.messageEs },
          status,
          owner.setCookieHeader,
        );
      }
      return jsonWithGuestCookie(
        { ok: true, room: res.room },
        200,
        owner.setCookieHeader,
      );
    }

    // action === "approve"
    const joinReq = await store.getRoomJoinRequest(
      loaded.campaignId,
      parsed.data.requestId,
    );
    if (!joinReq) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "NOT_FOUND",
          messageEs: "Solicitud de ingreso no encontrada.",
        },
        404,
        owner.setCookieHeader,
      );
    }
    if (joinReq.status !== "pending") {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "INVALID_ACTION",
          messageEs: "Esta solicitud ya fue resuelta.",
        },
        409,
        owner.setCookieHeader,
      );
    }

    const firstChar = Object.values(loaded.state.characters)[0];
    const tableMode: "digital" | "hybrid" =
      firstChar?.rollAuthority === "player-declared" ? "hybrid" : "digital";

    const prepared = prepareCharacterForCampaign(joinReq.characterSnapshot, {
      tableMode,
      playerName: joinReq.displayName ?? undefined,
      existingIds: Object.keys(loaded.state.characters),
    });

    const added = addPartyMember(
      loaded.state,
      { character: prepared },
      {
        rng: createRng(randomUUID()),
        createId: () => randomUUID(),
        now: () => new Date().toISOString(),
      },
    );
    if (!added.ok) {
      return jsonWithGuestCookie(
        { ok: false, code: added.code, messageEs: added.messageEs },
        422,
        owner.setCookieHeader,
      );
    }

    try {
      await store.appendEvent(
        loaded.campaignId,
        loaded.sessionId,
        added.event,
        added.nextState,
        loaded.logHeadSeq,
      );
    } catch (err) {
      if (isStaleSeqError(err)) {
        return jsonWithGuestCookie(
          {
            ok: false,
            code: "STALE_SEQ",
            messageEs:
              "La mesa cambió en paralelo. Reintentá aprobar la solicitud.",
          },
          409,
          owner.setCookieHeader,
        );
      }
      throw err;
    }

    const derived = extractDeterministicFactsFromEvent(
      added.event,
      added.nextState,
    );
    if (derived.length > 0) {
      try {
        await store.saveMemoryFacts(
          loaded.campaignId,
          loaded.sessionId,
          derived,
        );
      } catch {
        // Non-fatal memory write
      }
    }

    const requesterSummary = loaded.room.members.find((m) =>
      loaded.room.joinRequests?.some(
        (r) => r.id === joinReq.id && r.memberId === m.memberId,
      ),
    );
    if (requesterSummary) {
      await store.claimActor(
        loaded.campaignId,
        owner.guestId,
        added.character.id,
        {
          targetMemberId: requesterSummary.memberId,
          ...(joinReq.displayName ? { displayName: joinReq.displayName } : {}),
        },
      );
    }

    await store.resolveRoomJoinRequest(
      loaded.campaignId,
      owner.guestId,
      joinReq.id,
      { status: "approved" },
    );

    const reloaded = await store.loadCampaign(loaded.campaignId, owner.guestId);
    if (!reloaded) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "CAMPAIGN_NOT_FOUND",
          messageEs: "No se pudo recargar la campaña.",
        },
        404,
        owner.setCookieHeader,
      );
    }

    return jsonWithGuestCookie(
      { ok: true, ...serializeCampaignPayload(reloaded) },
      200,
      owner.setCookieHeader,
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/requests",
      err,
      publicMessageEs: "Error interno al procesar la solicitud de sala.",
      status: 500,
      errorCode: "ROOM_REQUEST_ERROR",
      setCookieHeader: owner.setCookieHeader,
      guestIdHash,
    });
  }
}

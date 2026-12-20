import { z } from "zod";

import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { resolveRequestAccess } from "@/lib/auth/whitelist";
import { assertHostPermission } from "@/lib/game/permissions";
import { getDefaultGameStore } from "@/lib/game/store";
import { jsonWithGuestCookie, serverErrorResponse } from "@/lib/http/errors";
import { isModelAllowedForTier } from "@/lib/models";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const RoomAdminActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["open", "close", "regenerate"]),
    campaignId: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal("set_paused"),
    campaignId: z.string().trim().min(1),
    paused: z.boolean(),
  }),
  z.object({
    action: z.literal("set_settings"),
    campaignId: z.string().trim().min(1),
    modelId: z.string().trim().min(1).nullable().optional(),
    reasoningEffort: z.string().trim().min(1).nullable().optional(),
    rollMode: z.enum(["digital", "hybrid"]).optional(),
    shareHostModel: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("kick"),
    campaignId: z.string().trim().min(1),
    memberId: z.string().trim().min(1),
  }),
]);

export async function POST(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms",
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
      guest.setCookieHeader,
    );
  }

  const parsed = RoomAdminActionSchema.safeParse(body);
  if (!parsed.success) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Parámetros inválidos para administrar la sala.",
      },
      400,
      guest.setCookieHeader,
    );
  }

  const guestIdHash = hashGuestId(guest.guestId);
  try {
    const store = getDefaultGameStore();
    const loaded = await store.loadCampaign(
      parsed.data.campaignId,
      guest.guestId,
    );
    if (!loaded) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "CAMPAIGN_NOT_FOUND",
          messageEs: "Campaña no encontrada para esta sesión.",
        },
        404,
        guest.setCookieHeader,
      );
    }

    const hostCheck = assertHostPermission(loaded.room);
    if (!hostCheck.ok) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: hostCheck.code,
          messageEs: hostCheck.messageEs,
        },
        hostCheck.status,
        guest.setCookieHeader,
      );
    }

    if (parsed.data.action === "kick") {
      const removed = await store.removeRoomMember(
        loaded.campaignId,
        guest.guestId,
        parsed.data.memberId,
      );
      if (!removed.ok) {
        const status =
          removed.code === "FORBIDDEN"
            ? 403
            : removed.code === "INVALID_ACTION"
              ? 400
              : 404;
        return jsonWithGuestCookie(
          {
            ok: false,
            code: removed.code,
            messageEs: removed.messageEs,
          },
          status,
          guest.setCookieHeader,
        );
      }
      return jsonWithGuestCookie(
        { ok: true, room: removed.room },
        200,
        guest.setCookieHeader,
      );
    }

    let room = null;
    if (parsed.data.action === "open") {
      room = await store.openRoom(loaded.campaignId, guest.guestId);
      if (room) {
        const expectedRollMode = Object.values(loaded.state.characters).some(
          (c) => c.rollAuthority === "player-declared",
        )
          ? "hybrid"
          : "digital";
        if (room.settings?.rollMode !== expectedRollMode) {
          const syncedRoom = await store.setRoomSettings(
            loaded.campaignId,
            guest.guestId,
            { rollMode: expectedRollMode },
          );
          if (syncedRoom) room = syncedRoom;
        }
      }
    } else if (parsed.data.action === "regenerate") {
      room = await store.regenerateRoomCode(loaded.campaignId, guest.guestId);
    } else if (parsed.data.action === "close") {
      room = await store.closeRoom(loaded.campaignId, guest.guestId);
    } else if (parsed.data.action === "set_paused") {
      room = await store.setRoomPaused(
        loaded.campaignId,
        guest.guestId,
        parsed.data.paused,
      );
    } else if (parsed.data.action === "set_settings") {
      if (
        parsed.data.shareHostModel === true ||
        (parsed.data.modelId &&
          !isModelAllowedForTier(parsed.data.modelId, "guest"))
      ) {
        const access = await resolveRequestAccess(req);
        if (access.tier !== "whitelisted") {
          return jsonWithGuestCookie(
            {
              ok: false,
              code: "AUTH_WHITELIST_REQUIRED",
              messageEs:
                "Necesitás una cuenta autorizada (whitelist) para configurar o compartir modelos pagos en la sala.",
            },
            403,
            guest.setCookieHeader,
          );
        }
      }
      room = await store.setRoomSettings(loaded.campaignId, guest.guestId, {
        ...(parsed.data.modelId !== undefined
          ? { modelId: parsed.data.modelId }
          : {}),
        ...(parsed.data.reasoningEffort !== undefined
          ? { reasoningEffort: parsed.data.reasoningEffort }
          : {}),
        ...(parsed.data.rollMode !== undefined
          ? { rollMode: parsed.data.rollMode }
          : {}),
        ...(parsed.data.shareHostModel !== undefined
          ? { shareHostModel: parsed.data.shareHostModel }
          : {}),
      });
    }

    if (!room) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "ROOM_UPDATE_FAILED",
          messageEs: "No se pudo actualizar la sala.",
        },
        404,
        guest.setCookieHeader,
      );
    }

    return jsonWithGuestCookie({ ok: true, room }, 200, guest.setCookieHeader);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms",
      err,
      publicMessageEs: "Error interno al administrar la sala remota.",
      status: 500,
      errorCode: "ROOM_ADMIN_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

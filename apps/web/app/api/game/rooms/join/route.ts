import { z } from "zod";

import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { resolveLibraryOwner } from "@/lib/auth/library-owner";
import { resolveCharacterSource } from "@/lib/game/character-exchange";
import { serializeCampaignPayload } from "@/lib/game/operations";
import { getDefaultGameStore } from "@/lib/game/store";
import {
  chatRateLimiter,
  checkRateLimitPersistent,
  extractClientIp,
} from "@/lib/guardrails/rate-limit";
import { jsonWithGuestCookie, serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const JoinRoomBodySchema = z.object({
  roomCode: z.string().trim().min(4).max(20),
  displayName: z.string().trim().max(40).optional(),
  savedCharacterId: z.string().trim().min(1).max(64).optional(),
  character: z.unknown().optional(),
});

const LeaveRoomBodySchema = z.object({
  campaignId: z.string().trim().min(1),
});

export async function POST(req: Request) {
  let guest;
  try {
    guest = await resolveLibraryOwner(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/join",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  const guestIdHash = hashGuestId(guest.guestId);
  const clientIp = extractClientIp(req);

  try {
    const rate = await checkRateLimitPersistent(guest.guestId, clientIp, {
      ...chatRateLimiter.config,
      scope: "room-join",
    });
    if (!rate.allowed) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "RATE_LIMITED",
          messageEs: `Demasiados intentos de ingreso. Esperá ${rate.retryAfterSec} segundos.`,
        },
        429,
        guest.setCookieHeader,
        { "Retry-After": String(rate.retryAfterSec) },
      );
    }
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/join",
      err,
      publicMessageEs: "Error interno al verificar límite de frecuencia.",
      status: 500,
      errorCode: "RATE_LIMIT_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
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

  const parsed = JoinRoomBodySchema.safeParse(body);
  if (!parsed.success) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Ingresá un código de sala válido (ej. K7M2-P9QX).",
      },
      400,
      guest.setCookieHeader,
    );
  }

  try {
    const store = getDefaultGameStore();

    let requestedChar:
      | { character: import("@dungeons/rules").Character; savedCharacterId: string | null }
      | null = null;
    if (
      parsed.data.savedCharacterId ||
      parsed.data.character !== undefined
    ) {
      const resolvedChar = await resolveCharacterSource({
        store,
        owner: guest,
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
          guest.setCookieHeader,
        );
      }
      requestedChar = {
        character: resolvedChar.character,
        savedCharacterId: resolvedChar.savedCharacterId,
      };
    }

    const joined = await store.joinRoomByCode(
      parsed.data.roomCode,
      guest.guestId,
      parsed.data.displayName,
    );

    if (!joined.ok) {
      const status = joined.code === "ROOM_FULL" ? 409 : 404;
      return jsonWithGuestCookie(
        { ok: false, code: joined.code, messageEs: joined.messageEs },
        status,
        guest.setCookieHeader,
      );
    }

    let finalCampaign = joined.campaign;
    if (requestedChar) {
      const reqRes = await store.createRoomJoinRequest(
        joined.campaign.campaignId,
        guest.guestId,
        {
          userId: guest.userId,
          displayName: parsed.data.displayName,
          savedCharacterId: requestedChar.savedCharacterId,
          character: requestedChar.character,
        },
      );
      if (reqRes.ok) {
        const reloaded = await store.loadCampaign(
          joined.campaign.campaignId,
          guest.guestId,
        );
        if (reloaded) {
          finalCampaign = reloaded;
        }
      }
    }

    return jsonWithGuestCookie(
      {
        ok: true,
        ...serializeCampaignPayload(finalCampaign),
      },
      200,
      guest.setCookieHeader,
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/join",
      err,
      publicMessageEs: "Error interno al unirse a la sala.",
      status: 500,
      errorCode: "ROOM_JOIN_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

export async function DELETE(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/join",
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

  const parsed = LeaveRoomBodySchema.safeParse(body);
  if (!parsed.success) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Falta indicar la campaña para salir de la sala.",
      },
      400,
      guest.setCookieHeader,
    );
  }

  const guestIdHash = hashGuestId(guest.guestId);
  try {
    const store = getDefaultGameStore();
    const res = await store.removeRoomMember(
      parsed.data.campaignId,
      guest.guestId,
    );
    if (!res.ok) {
      const status =
        res.code === "INVALID_ACTION"
          ? 400
          : res.code === "FORBIDDEN"
            ? 403
            : 404;
      return jsonWithGuestCookie(
        { ok: false, code: res.code, messageEs: res.messageEs },
        status,
        guest.setCookieHeader,
      );
    }

    return jsonWithGuestCookie({ ok: true }, 200, guest.setCookieHeader);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/join",
      err,
      publicMessageEs: "Error interno al salir de la sala.",
      status: 500,
      errorCode: "ROOM_LEAVE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

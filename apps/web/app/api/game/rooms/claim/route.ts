import { z } from "zod";

import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { getDefaultGameStore } from "@/lib/game/store";
import { jsonWithGuestCookie, serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const ClaimActorSchema = z.object({
  campaignId: z.string().trim().min(1),
  actorId: z.string().trim().min(1).nullable(),
  memberId: z.string().trim().min(1).optional(),
  displayName: z.string().trim().max(40).optional(),
  reclaim: z.boolean().optional(),
});

export async function POST(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/claim",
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

  const parsed = ClaimActorSchema.safeParse(body);
  if (!parsed.success) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Datos inválidos para reclamar personaje.",
      },
      400,
      guest.setCookieHeader,
    );
  }

  const guestIdHash = hashGuestId(guest.guestId);
  try {
    const store = getDefaultGameStore();
    const res = await store.claimActor(
      parsed.data.campaignId,
      guest.guestId,
      parsed.data.actorId,
      {
        targetMemberId: parsed.data.memberId,
        displayName: parsed.data.displayName,
        reclaim: parsed.data.reclaim,
      },
    );

    if (!res.ok) {
      const status =
        res.code === "FORBIDDEN"
          ? 403
          : res.code === "ACTOR_ALREADY_CLAIMED"
            ? 409
            : res.code === "ACTOR_NOT_FOUND"
              ? 422
              : 404;
      return jsonWithGuestCookie(
        { ok: false, code: res.code, messageEs: res.messageEs },
        status,
        guest.setCookieHeader,
      );
    }

    return jsonWithGuestCookie({ ok: true, room: res.room }, 200, guest.setCookieHeader);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/claim",
      err,
      publicMessageEs: "Error interno al asignar personaje.",
      status: 500,
      errorCode: "ROOM_CLAIM_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

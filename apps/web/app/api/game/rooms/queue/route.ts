import { z } from "zod"

import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session"
import { canControlActor } from "@/lib/game/permissions"
import { getDefaultGameStore } from "@/lib/game/store"
import { jsonWithGuestCookie, serverErrorResponse } from "@/lib/http/errors"
import { hashGuestId } from "@/lib/observability/logger"

export const runtime = "nodejs"

const EnqueueActionSchema = z.object({
  campaignId: z.string().trim().min(1),
  actorId: z.string().trim().min(1),
  text: z.string().trim().min(1).max(2000),
  hostOverride: z.boolean().optional(),
})

const DeleteQueuedSchema = z.object({
  campaignId: z.string().trim().min(1),
  entryId: z.string().trim().min(1).optional(),
})

export async function POST(req: Request) {
  let guest
  try {
    guest = resolveGuestSessionFromRequest(req)
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/queue",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return jsonWithGuestCookie(
      { ok: false, code: "INVALID_JSON", messageEs: "JSON inválido." },
      400,
      guest.setCookieHeader
    )
  }

  const parsed = EnqueueActionSchema.safeParse(body)
  if (!parsed.success) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Acción inválida para la cola grupal.",
      },
      400,
      guest.setCookieHeader
    )
  }

  const guestIdHash = hashGuestId(guest.guestId)
  try {
    const store = getDefaultGameStore()
    const loaded = await store.loadCampaign(
      parsed.data.campaignId,
      guest.guestId
    )
    if (!loaded) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "CAMPAIGN_NOT_FOUND",
          messageEs: "Campaña no encontrada.",
        },
        404,
        guest.setCookieHeader
      )
    }

    if (!(parsed.data.actorId in loaded.state.characters)) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "ACTOR_NOT_FOUND",
          messageEs: "Personaje no encontrado en el grupo.",
        },
        422,
        guest.setCookieHeader
      )
    }

    if (
      !canControlActor(loaded.room, parsed.data.actorId, {
        allowHostOverride: parsed.data.hostOverride,
      })
    ) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "ACTOR_NOT_OWNED",
          messageEs: "Solo podés encolar acciones para tu personaje asignado.",
        },
        403,
        guest.setCookieHeader
      )
    }

    const res = await store.enqueueRoomAction(
      loaded.campaignId,
      guest.guestId,
      parsed.data.actorId,
      parsed.data.text
    )
    if (!res.ok) {
      const status =
        res.code === "FORBIDDEN"
          ? 403
          : res.code === "INVALID_INPUT"
            ? 400
            : 404
      return jsonWithGuestCookie(
        { ok: false, code: res.code, messageEs: res.messageEs },
        status,
        guest.setCookieHeader
      )
    }

    return jsonWithGuestCookie(
      {
        ok: true,
        queue: res.queue,
        stateVersion: res.stateVersion,
      },
      200,
      guest.setCookieHeader
    )
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/queue",
      err,
      publicMessageEs: "Error interno al encolar la acción grupal.",
      status: 500,
      errorCode: "ROOM_QUEUE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    })
  }
}

export async function DELETE(req: Request) {
  let guest
  try {
    guest = resolveGuestSessionFromRequest(req)
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/queue",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return jsonWithGuestCookie(
      { ok: false, code: "INVALID_JSON", messageEs: "JSON inválido." },
      400,
      guest.setCookieHeader
    )
  }

  const parsed = DeleteQueuedSchema.safeParse(body)
  if (!parsed.success) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Parámetros inválidos para quitar de la cola.",
      },
      400,
      guest.setCookieHeader
    )
  }

  const guestIdHash = hashGuestId(guest.guestId)
  try {
    const store = getDefaultGameStore()
    const res = await store.removeQueuedRoomAction(
      parsed.data.campaignId,
      guest.guestId,
      parsed.data.entryId
    )
    if (!res.ok) {
      const status =
        res.code === "FORBIDDEN"
          ? 403
          : res.code === "INVALID_INPUT"
            ? 400
            : res.code === "ALREADY_CONSUMED"
              ? 409
              : 404
      return jsonWithGuestCookie(
        { ok: false, code: res.code, messageEs: res.messageEs },
        status,
        guest.setCookieHeader
      )
    }

    return jsonWithGuestCookie(
      {
        ok: true,
        queue: res.queue,
        stateVersion: res.stateVersion,
      },
      200,
      guest.setCookieHeader
    )
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/queue",
      err,
      publicMessageEs: "Error interno al quitar acción de la cola.",
      status: 500,
      errorCode: "ROOM_QUEUE_DELETE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    })
  }
}

import { z } from "zod";

import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { getDefaultGameStore } from "@/lib/game/store";
import { serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const PatchMessageBodySchema = z.object({
  campaignId: z.string().trim().min(1),
  messageId: z.string().trim().min(1),
  text: z.string().trim().min(1).max(20000),
  previousText: z.string().max(20000).optional(),
});

export async function PATCH(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/messages",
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
    return Response.json(
      { ok: false, code: "INVALID_JSON", messageEs: "JSON inválido." },
      { status: 400 },
    );
  }

  const parsed = PatchMessageBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "El texto editado no puede estar vacío ni superar 20.000 caracteres.",
      },
      { status: 400 },
    );
  }

  const guestIdHash = hashGuestId(guest.guestId);
  try {
    const store = getDefaultGameStore();
    const access = await store.getCampaignAccess(
      parsed.data.campaignId,
      guest.guestId,
    );
    if (!access) {
      return Response.json(
        {
          ok: false,
          code: "CAMPAIGN_NOT_FOUND",
          messageEs: "Campaña no encontrada para esta sesión.",
        },
        { status: 404 },
      );
    }
    if (!access.isHost) {
      return Response.json(
        {
          ok: false,
          code: "HOST_ONLY",
          messageEs: "Solo el anfitrión de la sala puede realizar esta acción.",
        },
        { status: 403 },
      );
    }

    const updated = await store.updateMessageText(
      parsed.data.campaignId,
      guest.guestId,
      parsed.data.messageId,
      parsed.data.text,
      parsed.data.previousText,
    );
    if (!updated) {
      return Response.json(
        {
          ok: false,
          code: "MESSAGE_NOT_FOUND",
          messageEs: "No se encontró el mensaje de narración para editar.",
        },
        { status: 404 },
      );
    }

    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }

    return Response.json(
      { ok: true, message: updated },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/messages",
      err,
      publicMessageEs: "Error interno al guardar la narración editada.",
      status: 500,
      errorCode: "UPDATE_MESSAGE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

import { z } from "zod";

import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { assertHostPermission } from "@/lib/game/permissions";
import { getDefaultGameStore } from "@/lib/game/store";
import { serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const MemoryCategorySchema = z.enum([
  "npc",
  "promise",
  "milestone",
  "scene",
  "item",
]);

const CreateMemoryFactSchema = z.object({
  campaignId: z.string().min(1),
  category: MemoryCategorySchema,
  content: z.string().trim().min(1).max(320),
  importance: z.number().int().min(1).max(10).optional(),
});

const UpdateMemoryFactSchema = z
  .object({
    campaignId: z.string().min(1),
    factId: z.string().min(1),
    category: MemoryCategorySchema.optional(),
    content: z.string().trim().min(1).max(320).optional(),
    importance: z.number().int().min(1).max(10).optional(),
  })
  .refine(
    (v) =>
      v.category !== undefined ||
      v.content !== undefined ||
      v.importance !== undefined,
    { message: "Debe enviarse al menos un campo a actualizar." },
  );

const DeleteMemoryFactSchema = z.object({
  campaignId: z.string().min(1),
  factId: z.string().min(1),
});

async function parseJsonBody(req: Request): Promise<unknown | Response> {
  try {
    return await req.json();
  } catch {
    return Response.json(
      { ok: false, code: "INVALID_JSON", messageEs: "JSON inválido." },
      { status: 400 },
    );
  }
}

export async function POST(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/memory",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  const body = await parseJsonBody(req);
  if (body instanceof Response) return body;

  const parsed = CreateMemoryFactSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Datos inválidos para guardar el recuerdo.",
      },
      { status: 400 },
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
      return Response.json(
        {
          ok: false,
          code: "CAMPAIGN_NOT_FOUND",
          messageEs: "Campaña no encontrada para esta sesión.",
        },
        { status: 404 },
      );
    }

    const created = await store.saveMemoryFacts(
      loaded.campaignId,
      loaded.sessionId,
      [
        {
          category: parsed.data.category,
          content: parsed.data.content,
          importance: parsed.data.importance ?? 4,
          eventSeq: loaded.logHeadSeq,
          source: "player",
        },
      ],
    );
    const refreshed = await store.loadCampaign(
      parsed.data.campaignId,
      guest.guestId,
    );

    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }

    return Response.json(
      {
        ok: true,
        fact: created[0] ?? null,
        memoryFacts: refreshed?.memoryFacts ?? loaded.memoryFacts,
      },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/memory",
      err,
      publicMessageEs: "Error interno al guardar el recuerdo.",
      status: 500,
      errorCode: "MEMORY_CREATE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

export async function PATCH(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/memory",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  const body = await parseJsonBody(req);
  if (body instanceof Response) return body;

  const parsed = UpdateMemoryFactSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Datos inválidos para editar el recuerdo.",
      },
      { status: 400 },
    );
  }

  const guestIdHash = hashGuestId(guest.guestId);
  try {
    const store = getDefaultGameStore();
    const existing = await store.loadCampaign(
      parsed.data.campaignId,
      guest.guestId,
    );
    if (!existing) {
      return Response.json(
        {
          ok: false,
          code: "MEMORY_NOT_FOUND",
          messageEs: "Recuerdo o campaña no encontrada.",
        },
        { status: 404 },
      );
    }
    const hostCheck = assertHostPermission(existing.room);
    if (!hostCheck.ok) {
      return Response.json(
        { ok: false, code: hostCheck.code, messageEs: hostCheck.messageEs },
        { status: hostCheck.status },
      );
    }

    const updated = await store.updateMemoryFact(
      parsed.data.campaignId,
      guest.guestId,
      parsed.data.factId,
      {
        category: parsed.data.category,
        content: parsed.data.content,
        importance: parsed.data.importance,
      },
    );
    if (!updated) {
      return Response.json(
        {
          ok: false,
          code: "MEMORY_NOT_FOUND",
          messageEs: "Recuerdo o campaña no encontrada.",
        },
        { status: 404 },
      );
    }

    const refreshed = await store.loadCampaign(
      parsed.data.campaignId,
      guest.guestId,
    );

    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }

    return Response.json(
      {
        ok: true,
        fact: updated,
        memoryFacts: refreshed?.memoryFacts ?? [updated],
      },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/memory",
      err,
      publicMessageEs: "Error interno al actualizar el recuerdo.",
      status: 500,
      errorCode: "MEMORY_UPDATE_ERROR",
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
      route: "/api/game/memory",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  const body = await parseJsonBody(req);
  if (body instanceof Response) return body;

  const parsed = DeleteMemoryFactSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Datos inválidos para borrar el recuerdo.",
      },
      { status: 400 },
    );
  }

  const guestIdHash = hashGuestId(guest.guestId);
  try {
    const store = getDefaultGameStore();
    const existing = await store.loadCampaign(
      parsed.data.campaignId,
      guest.guestId,
    );
    if (!existing) {
      return Response.json(
        {
          ok: false,
          code: "MEMORY_NOT_FOUND",
          messageEs: "Recuerdo o campaña no encontrada.",
        },
        { status: 404 },
      );
    }
    const hostCheck = assertHostPermission(existing.room);
    if (!hostCheck.ok) {
      return Response.json(
        { ok: false, code: hostCheck.code, messageEs: hostCheck.messageEs },
        { status: hostCheck.status },
      );
    }

    const deleted = await store.deleteMemoryFact(
      parsed.data.campaignId,
      guest.guestId,
      parsed.data.factId,
    );
    if (!deleted) {
      return Response.json(
        {
          ok: false,
          code: "MEMORY_NOT_FOUND",
          messageEs: "Recuerdo o campaña no encontrada.",
        },
        { status: 404 },
      );
    }

    const refreshed = await store.loadCampaign(
      parsed.data.campaignId,
      guest.guestId,
    );

    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }

    return Response.json(
      {
        ok: true,
        deletedId: parsed.data.factId,
        memoryFacts: refreshed?.memoryFacts ?? [],
      },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/memory",
      err,
      publicMessageEs: "Error interno al borrar el recuerdo.",
      status: 500,
      errorCode: "MEMORY_DELETE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

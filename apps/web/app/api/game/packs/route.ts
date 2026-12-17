import {
  AdventurePackSchema,
  validateAdventurePackGraph,
} from "@dungeons/rules";
import { z } from "zod";

import { resolveLibraryOwner } from "@/lib/auth/library-owner";
import { isBuiltinAdventurePack } from "@/lib/game/adventure-packs";
import { getDefaultGameStore } from "@/lib/game/store";
import {
  checkRateLimitPersistent,
  extractClientIp,
} from "@/lib/guardrails/rate-limit";
import { jsonWithGuestCookie, serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const MAX_PACK_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_CUSTOM_PACKS_PER_GUEST = 20;

const DeletePackQuerySchema = z.object({
  slug: z.string().min(1).max(64),
});

export async function GET(req: Request) {
  let owner;
  try {
    owner = await resolveLibraryOwner(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/packs",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  const guestIdHash = hashGuestId(owner.guestId);
  try {
    const store = getDefaultGameStore();
    const url = new URL(req.url);
    const slug = url.searchParams.get("slug")?.trim();
    if (slug) {
      const pack = await store.getAdventurePack(
        slug,
        owner.guestId,
        owner.userId,
      );
      if (!pack) {
        return jsonWithGuestCookie(
          {
            ok: false,
            code: "PACK_NOT_FOUND",
            messageEs: "Pack de aventura no encontrado para esta sesión.",
          },
          404,
          owner.setCookieHeader,
        );
      }
      return jsonWithGuestCookie(
        { ok: true, pack },
        200,
        owner.setCookieHeader,
      );
    }

    const items = await store.listAdventurePacks(owner.guestId, owner.userId);
    return jsonWithGuestCookie({ ok: true, items }, 200, owner.setCookieHeader);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/packs",
      err,
      publicMessageEs: "Error interno al listar packs de aventura.",
      status: 500,
      errorCode: "STORE_ERROR",
      setCookieHeader: owner.setCookieHeader,
      guestIdHash,
    });
  }
}

export async function POST(req: Request) {
  let guest;
  try {
    guest = await resolveLibraryOwner(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/packs",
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
      windowMs: 60_000,
      maxRequestsPerGuest: 10,
      maxRequestsPerIp: 20,
      scope: "pack-upload",
    });
    if (!rate.allowed) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "RATE_LIMITED",
          messageEs: `Demasiados intentos de carga de módulos. Esperá ${rate.retryAfterSec} segundos.`,
        },
        429,
        guest.setCookieHeader,
        { "Retry-After": String(rate.retryAfterSec) },
      );
    }
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/packs",
      err,
      publicMessageEs: "Error interno al verificar límite de frecuencia.",
      status: 500,
      errorCode: "RATE_LIMIT_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }

  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return jsonWithGuestCookie(
      { ok: false, code: "INVALID_BODY", messageEs: "No se pudo leer el archivo." },
      400,
      guest.setCookieHeader,
    );
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_PACK_BYTES) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "PACK_TOO_LARGE",
        messageEs: "El pack JSON supera el límite permitido de 2 MB.",
      },
      413,
      guest.setCookieHeader,
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(rawText);
  } catch {
    return jsonWithGuestCookie(
      { ok: false, code: "INVALID_JSON", messageEs: "Archivo JSON inválido." },
      400,
      guest.setCookieHeader,
    );
  }

  const candidate =
    body &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    "pack" in body &&
    !("scenes" in body)
      ? (body as { pack: unknown }).pack
      : body;

  const parsed = AdventurePackSchema.safeParse(candidate);
  if (!parsed.success) {
    const errors = parsed.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join(".") || "pack"}: ${issue.message}`);
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_PACK_SCHEMA",
        messageEs: "El JSON no cumple el esquema AdventurePack v1.",
        errors,
      },
      400,
      guest.setCookieHeader,
    );
  }

  if (isBuiltinAdventurePack(parsed.data.id)) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "BUILTIN_ID_CONFLICT",
        messageEs: `El slug "${parsed.data.id}" está reservado para una campaña integrada. Usá otro id.`,
        errors: [`ID reservado: "${parsed.data.id}"`],
      },
      400,
      guest.setCookieHeader,
    );
  }

  const graphCheck = validateAdventurePackGraph(parsed.data);
  if (!graphCheck.valid) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_PACK_GRAPH",
        messageEs: "El grafo de escenas o pistas tiene referencias inválidas.",
        errors: graphCheck.errors,
        warnings: graphCheck.warnings,
      },
      400,
      guest.setCookieHeader,
    );
  }

  try {
    const store = getDefaultGameStore();
    const existingPacks = await store.listAdventurePacks(
      guest.guestId,
      guest.userId,
    );
    const customPacks = existingPacks.filter((p) => !p.builtin);
    const isUpdatingExisting = customPacks.some((p) => p.id === parsed.data.id);
    if (!isUpdatingExisting && customPacks.length >= MAX_CUSTOM_PACKS_PER_GUEST) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "PACK_LIMIT_REACHED",
          messageEs: `Alcanzaste el límite de ${MAX_CUSTOM_PACKS_PER_GUEST} módulos personalizados por sesión.`,
        },
        429,
        guest.setCookieHeader,
      );
    }
    const summary = await store.upsertAdventurePack(
      guest.guestId,
      parsed.data,
      guest.userId,
    );
    return jsonWithGuestCookie(
      {
        ok: true,
        pack: summary,
        warnings: graphCheck.warnings,
        stats: graphCheck.stats,
      },
      200,
      guest.setCookieHeader,
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/packs",
      err,
      publicMessageEs: "Error interno al guardar el pack de aventura.",
      status: 500,
      errorCode: "STORE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

export async function DELETE(req: Request) {
  let guest;
  try {
    guest = await resolveLibraryOwner(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/packs",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  const url = new URL(req.url);
  const parsed = DeletePackQuerySchema.safeParse({
    slug: url.searchParams.get("slug") ?? "",
  });
  if (!parsed.success) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Indicá ?slug=... del pack a eliminar.",
      },
      400,
      guest.setCookieHeader,
    );
  }

  if (isBuiltinAdventurePack(parsed.data.slug)) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "CANNOT_DELETE_BUILTIN",
        messageEs: "No se puede borrar una aventura integrada.",
      },
      400,
      guest.setCookieHeader,
    );
  }

  const guestIdHash = hashGuestId(guest.guestId);
  try {
    const store = getDefaultGameStore();
    const deleted = await store.deleteAdventurePack(
      parsed.data.slug,
      guest.guestId,
      guest.userId,
    );
    if (!deleted) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "PACK_NOT_FOUND",
          messageEs: "Pack de aventura no encontrado para esta sesión.",
        },
        404,
        guest.setCookieHeader,
      );
    }
    return jsonWithGuestCookie(
      { ok: true, deletedSlug: parsed.data.slug },
      200,
      guest.setCookieHeader,
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/packs",
      err,
      publicMessageEs: "Error interno al eliminar el pack.",
      status: 500,
      errorCode: "STORE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

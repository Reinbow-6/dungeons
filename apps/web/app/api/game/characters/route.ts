import { z } from "zod";

import { resolveLibraryOwner } from "@/lib/auth/library-owner";
import {
  MAX_CHARACTER_JSON_BYTES,
  MAX_SAVED_CHARACTERS_PER_OWNER,
  parseImportedCharacter,
} from "@/lib/game/character-exchange";
import { getDefaultGameStore } from "@/lib/game/store";
import {
  checkRateLimitPersistent,
  extractClientIp,
} from "@/lib/guardrails/rate-limit";
import { jsonWithGuestCookie, serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const SaveCharacterEnvelopeSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  character: z.unknown().optional(),
});

const DeleteCharacterQuerySchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export async function GET(req: Request) {
  let owner;
  try {
    owner = await resolveLibraryOwner(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/characters",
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
    const id = url.searchParams.get("id")?.trim();
    if (id) {
      const item = await store.getSavedCharacter(id, owner);
      if (!item) {
        return jsonWithGuestCookie(
          {
            ok: false,
            code: "SAVED_CHARACTER_NOT_FOUND",
            messageEs: "Personaje no encontrado en tu biblioteca.",
          },
          404,
          owner.setCookieHeader,
        );
      }
      return jsonWithGuestCookie(
        { ok: true, item },
        200,
        owner.setCookieHeader,
      );
    }

    const items = await store.listSavedCharacters(owner);
    return jsonWithGuestCookie({ ok: true, items }, 200, owner.setCookieHeader);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/characters",
      err,
      publicMessageEs: "Error interno al listar personajes guardados.",
      status: 500,
      errorCode: "STORE_ERROR",
      setCookieHeader: owner.setCookieHeader,
      guestIdHash,
    });
  }
}

export async function POST(req: Request) {
  let owner;
  try {
    owner = await resolveLibraryOwner(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/characters",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  const guestIdHash = hashGuestId(owner.guestId);
  const clientIp = extractClientIp(req);
  try {
    const rate = await checkRateLimitPersistent(owner.guestId, clientIp, {
      windowMs: 60_000,
      maxRequestsPerGuest: 20,
      maxRequestsPerIp: 40,
      scope: "character-save",
    });
    if (!rate.allowed) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "RATE_LIMITED",
          messageEs: `Demasiados guardados seguidos. Esperá ${rate.retryAfterSec} segundos.`,
        },
        429,
        owner.setCookieHeader,
        { "Retry-After": String(rate.retryAfterSec) },
      );
    }
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/characters",
      err,
      publicMessageEs: "Error interno al verificar límite de frecuencia.",
      status: 500,
      errorCode: "RATE_LIMIT_ERROR",
      setCookieHeader: owner.setCookieHeader,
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
      owner.setCookieHeader,
    );
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_CHARACTER_JSON_BYTES) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "CHARACTER_TOO_LARGE",
        messageEs: "El archivo de personaje supera el límite permitido de 256 KB.",
      },
      413,
      owner.setCookieHeader,
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(rawText);
  } catch {
    return jsonWithGuestCookie(
      { ok: false, code: "INVALID_JSON", messageEs: "Archivo JSON inválido." },
      400,
      owner.setCookieHeader,
    );
  }

  const envelope = SaveCharacterEnvelopeSchema.safeParse(body);
  const targetId = envelope.success ? envelope.data.id : undefined;
  const rawCandidate =
    envelope.success && envelope.data.character !== undefined
      ? envelope.data.character
      : body;

  const parsedChar = parseImportedCharacter(rawCandidate);
  if (!parsedChar.ok) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: parsedChar.code,
        messageEs: parsedChar.messageEs,
        errors: parsedChar.errors,
      },
      400,
      owner.setCookieHeader,
    );
  }

  try {
    const store = getDefaultGameStore();
    const existing = await store.listSavedCharacters(owner);
    const isUpdating = Boolean(targetId && existing.some((c) => c.id === targetId));
    if (!isUpdating && existing.length >= MAX_SAVED_CHARACTERS_PER_OWNER) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "CHARACTER_LIMIT_REACHED",
          messageEs: `Alcanzaste el límite de ${MAX_SAVED_CHARACTERS_PER_OWNER} personajes guardados en tu biblioteca.`,
        },
        429,
        owner.setCookieHeader,
      );
    }

    const item = await store.upsertSavedCharacter(owner, {
      id: targetId,
      sheet: parsedChar.character,
    });
    return jsonWithGuestCookie({ ok: true, item }, 200, owner.setCookieHeader);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/characters",
      err,
      publicMessageEs: "Error interno al guardar el personaje.",
      status: 500,
      errorCode: "STORE_ERROR",
      setCookieHeader: owner.setCookieHeader,
      guestIdHash,
    });
  }
}

export async function DELETE(req: Request) {
  let owner;
  try {
    owner = await resolveLibraryOwner(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/characters",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  const url = new URL(req.url);
  const parsed = DeleteCharacterQuerySchema.safeParse({
    id: url.searchParams.get("id") ?? "",
  });
  if (!parsed.success) {
    return jsonWithGuestCookie(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Indicá ?id=... del personaje a eliminar.",
      },
      400,
      owner.setCookieHeader,
    );
  }

  const guestIdHash = hashGuestId(owner.guestId);
  try {
    const store = getDefaultGameStore();
    const deleted = await store.deleteSavedCharacter(parsed.data.id, owner);
    if (!deleted) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "SAVED_CHARACTER_NOT_FOUND",
          messageEs: "Personaje no encontrado en tu biblioteca.",
        },
        404,
        owner.setCookieHeader,
      );
    }
    return jsonWithGuestCookie(
      { ok: true, deletedId: parsed.data.id },
      200,
      owner.setCookieHeader,
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/characters",
      err,
      publicMessageEs: "Error interno al eliminar el personaje.",
      status: 500,
      errorCode: "STORE_ERROR",
      setCookieHeader: owner.setCookieHeader,
      guestIdHash,
    });
  }
}

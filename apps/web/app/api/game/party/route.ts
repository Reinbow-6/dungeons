import { randomUUID } from "node:crypto";
import {
  addPartyMember,
  createRng,
  removePartyMember,
  type Character,
} from "@dungeons/rules";
import { z } from "zod";

import { extractDeterministicFactsFromEvent } from "@/agent/subagents/memory/agent";
import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { resolveLibraryOwner } from "@/lib/auth/library-owner";
import {
  prepareCharacterForCampaign,
  resolveCharacterSource,
} from "@/lib/game/character-exchange";
import { assertHostPermission } from "@/lib/game/permissions";
import {
  createPresetCharacter,
  resolveCustomPartyMember,
} from "@/lib/game/presets";
import { getDefaultGameStore, isStaleSeqError } from "@/lib/game/store";
import { serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const PresetIdSchema = z.enum([
  "pc_seraphina",
  "pc_theron",
  "pc_malakor",
  "pc_kurok",
  "pc_brenna",
  "pc_lilly",
  "pc_kael",
  "pc_pip",
]);

const AddMemberBodySchema = z.union([
  z
    .object({
      campaignId: z.string().min(1),
      presetId: PresetIdSchema,
      playerName: z.string().trim().max(40).optional(),
    })
    .strict(),
  z
    .object({
      campaignId: z.string().min(1),
      custom: z.unknown(),
      playerName: z.string().trim().max(40).optional(),
    })
    .strict()
    .refine(
      (obj) =>
        obj.custom !== undefined &&
        obj.custom !== null &&
        typeof obj.custom === "object" &&
        !Array.isArray(obj.custom),
      "Personaje personalizado inválido.",
    ),
  z
    .object({
      campaignId: z.string().min(1),
      savedCharacterId: z.string().trim().min(1).max(64),
      playerName: z.string().trim().max(40).optional(),
    })
    .strict(),
  z
    .object({
      campaignId: z.string().min(1),
      character: z.unknown(),
      playerName: z.string().trim().max(40).optional(),
    })
    .strict()
    .refine(
      (obj) =>
        obj.character !== undefined &&
        obj.character !== null &&
        typeof obj.character === "object" &&
        !Array.isArray(obj.character),
      "Personaje importado inválido.",
    ),
]);

const RemoveMemberBodySchema = z.object({
  campaignId: z.string().min(1),
  actorId: z.string().min(1),
  reason: z.string().trim().max(160).optional(),
});

export async function POST(req: Request) {
  let guest;
  try {
    guest = await resolveLibraryOwner(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/party",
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

  const parsed = AddMemberBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Datos inválidos para sumar personaje a la mesa.",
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

    const hostCheck = assertHostPermission(loaded.room);
    if (!hostCheck.ok) {
      return Response.json(
        { ok: false, code: hostCheck.code, messageEs: hostCheck.messageEs },
        { status: hostCheck.status },
      );
    }

    const firstChar = Object.values(loaded.state.characters)[0];
    const tableMode =
      firstChar?.rollAuthority === "player-declared" ? "hybrid" : "digital";
    let character: Character;
    if ("presetId" in parsed.data) {
      character = createPresetCharacter(parsed.data.presetId, tableMode, {
        playerName: parsed.data.playerName,
      });
    } else if ("custom" in parsed.data) {
      const resolved = resolveCustomPartyMember(
        parsed.data.custom,
        tableMode,
        parsed.data.playerName,
      );
      if (!resolved.ok) {
        return Response.json(
          {
            ok: false,
            code: resolved.code,
            messageEs: resolved.messageEs,
          },
          { status: 400 },
        );
      }
      character = resolved.character;
    } else {
      const resolvedChar = await resolveCharacterSource({
        store,
        owner: guest,
        savedCharacterId:
          "savedCharacterId" in parsed.data
            ? parsed.data.savedCharacterId
            : undefined,
        rawCharacter:
          "character" in parsed.data ? parsed.data.character : undefined,
      });
      if (!resolvedChar.ok) {
        return Response.json(
          {
            ok: false,
            code: resolvedChar.code,
            messageEs: resolvedChar.messageEs,
          },
          { status: resolvedChar.status },
        );
      }
      character = prepareCharacterForCampaign(resolvedChar.character, {
        tableMode,
        playerName: parsed.data.playerName,
        existingIds: Object.keys(loaded.state.characters),
      });
    }

    const result = addPartyMember(
      loaded.state,
      { character },
      {
        rng: createRng(randomUUID()),
        createId: () => randomUUID(),
        now: () => new Date().toISOString(),
      },
    );

    if (!result.ok) {
      return Response.json(
        { ok: false, code: result.code, messageEs: result.messageEs },
        { status: 422 },
      );
    }

    const authoritativeState = result.nextState;
    try {
      await store.appendEvent(
        loaded.campaignId,
        loaded.sessionId,
        result.event,
        result.nextState,
        loaded.logHeadSeq,
      );
    } catch (err) {
      if (isStaleSeqError(err)) {
        return Response.json(
          {
            ok: false,
            code: "STALE_SEQ",
            messageEs:
              "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
          },
          { status: 409 },
        );
      }
      throw err;
    }

    const derived = extractDeterministicFactsFromEvent(
      result.event,
      authoritativeState,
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

    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }

    return Response.json(
      { ok: true, state: authoritativeState, event: result.event },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/party",
      err,
      publicMessageEs: "Error interno al sumar personaje al grupo.",
      status: 500,
      errorCode: "PARTY_ADD_ERROR",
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
      route: "/api/game/party",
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

  const parsed = RemoveMemberBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Datos inválidos para retirar personaje de la mesa.",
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

    const hostCheck = assertHostPermission(loaded.room);
    if (!hostCheck.ok) {
      return Response.json(
        { ok: false, code: hostCheck.code, messageEs: hostCheck.messageEs },
        { status: hostCheck.status },
      );
    }

    const result = removePartyMember(
      loaded.state,
      {
        actorId: parsed.data.actorId,
        ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
      },
      {
        rng: createRng(randomUUID()),
        createId: () => randomUUID(),
        now: () => new Date().toISOString(),
      },
    );

    if (!result.ok) {
      return Response.json(
        { ok: false, code: result.code, messageEs: result.messageEs },
        { status: 422 },
      );
    }

    const authoritativeState = result.nextState;
    try {
      await store.appendEvent(
        loaded.campaignId,
        loaded.sessionId,
        result.event,
        result.nextState,
        loaded.logHeadSeq,
      );
    } catch (err) {
      if (isStaleSeqError(err)) {
        return Response.json(
          {
            ok: false,
            code: "STALE_SEQ",
            messageEs:
              "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
          },
          { status: 409 },
        );
      }
      throw err;
    }

    await store.clearActorFromRoom(loaded.campaignId, parsed.data.actorId);

    const derived = extractDeterministicFactsFromEvent(
      result.event,
      authoritativeState,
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

    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }

    return Response.json(
      { ok: true, state: authoritativeState, event: result.event },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/party",
      err,
      publicMessageEs: "Error interno al retirar personaje del grupo.",
      status: 500,
      errorCode: "PARTY_REMOVE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

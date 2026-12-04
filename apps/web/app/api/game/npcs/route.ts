import { randomUUID } from "node:crypto";
import { createRng, resolveNpcUpdate } from "@dungeons/rules";
import { z } from "zod";

import { extractDeterministicFactsFromEvent } from "@/agent/subagents/memory/agent";
import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { commitEventWithRetry } from "@/lib/game/operations";
import { assertHostPermission } from "@/lib/game/permissions";
import { getDefaultGameStore, isStaleSeqError } from "@/lib/game/store";
import { serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const NpcVoiceArchetypeBodySchema = z.enum([
  "authority",
  "elder",
  "rogue",
  "creature",
  "merchant",
]);

const UpdateNpcBodySchema = z.object({
  campaignId: z.string().min(1),
  npcId: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  roleEs: z.string().trim().max(120).optional(),
  affinity: z.number().int().min(-5).max(5).optional(),
  affinityDelta: z.number().int().min(-10).max(10).optional(),
  disposition: z.enum(["friendly", "neutral", "hostile"]).optional(),
  voiceArchetype: NpcVoiceArchetypeBodySchema.optional(),
  voiceId: z.string().trim().max(64).optional(),
  addSceneId: z.string().trim().min(1).optional(),
  sceneIds: z.array(z.string().trim().min(1)).optional(),
  addMemory: z.string().trim().min(1).max(240).optional(),
  removeMemory: z.string().trim().min(1).max(240).optional(),
  memories: z.array(z.string().trim().min(1).max(240)).optional(),
  encountered: z.boolean().optional(),
});

export async function POST(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/npcs",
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

  const parsed = UpdateNpcBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Datos inválidos para registrar o actualizar NPC.",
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

    const d = parsed.data;
    const result = resolveNpcUpdate(
      loaded.state,
      {
        npcId: d.npcId,
        name: d.name,
        roleEs: d.roleEs,
        affinity: d.affinity,
        affinityDelta: d.affinityDelta,
        disposition: d.disposition,
        voiceArchetype: d.voiceArchetype,
        voiceId: d.voiceId,
        addSceneId: d.addSceneId,
        sceneIds: d.sceneIds,
        addMemory: d.addMemory,
        removeMemory: d.removeMemory,
        memories: d.memories,
        encountered: d.encountered,
        source: "player-declared",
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

    let authoritativeState = result.state;
    try {
      const outcome = await commitEventWithRetry({
        store,
        campaignId: loaded.campaignId,
        sessionId: loaded.sessionId,
        guestId: guest.guestId,
        event: result.event,
        nextState: result.state,
        expectedSeq: loaded.logHeadSeq,
      });
      if (outcome.reloaded) {
        authoritativeState = outcome.state;
      }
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
        npc: authoritativeState.npcs?.[result.npc.id] ?? result.npc,
        state: authoritativeState,
        event: result.event,
        memoryFacts: refreshed?.memoryFacts ?? loaded.memoryFacts,
      },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/npcs",
      err,
      publicMessageEs: "Error interno al guardar cambios del NPC.",
      status: 500,
      errorCode: "NPC_UPDATE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

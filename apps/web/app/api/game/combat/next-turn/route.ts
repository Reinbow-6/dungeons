import { randomUUID } from "node:crypto";
import { advanceCombatTurn, createRng } from "@dungeons/rules";
import { z } from "zod";

import { extractDeterministicFactsFromEvent } from "@/agent/subagents/memory/agent";
import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { commitEventWithRetry } from "@/lib/game/operations";
import {
  assertHostPermission,
  canControlActor,
  isRemoteRoomActive,
} from "@/lib/game/permissions";
import { getDefaultGameStore, isStaleSeqError } from "@/lib/game/store";
import { serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const NextTurnBodySchema = z.object({
  campaignId: z.string().min(1),
});

export async function POST(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/combat/next-turn",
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

  const parsed = NextTurnBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Falta indicar `campaignId` válido.",
      },
      { status: 400 },
    );
  }

  const guestIdHash = hashGuestId(guest.guestId);
  const headers = new Headers();
  if (guest.setCookieHeader) {
    headers.set("Set-Cookie", guest.setCookieHeader);
  }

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
          messageEs: "No se encontró la campaña para esta sesión.",
        },
        { status: 404, headers },
      );
    }

    const combat = loaded.state.combat;
    if (!combat || !combat.active) {
      return Response.json(
        {
          ok: false,
          code: "NO_ACTIVE_COMBAT",
          messageEs: "No hay ningún combate activo para avanzar el turno.",
        },
        { status: 422, headers },
      );
    }

    if (isRemoteRoomActive(loaded.room)) {
      const activeCombatant = combat.combatants[combat.turnIndex];
      if (activeCombatant?.kind === "pc") {
        const actorId = activeCombatant.actorId ?? activeCombatant.id;
        if (
          !canControlActor(loaded.room, actorId, { allowHostOverride: true })
        ) {
          return Response.json(
            {
              ok: false,
              code: "NOT_YOUR_TURN",
              messageEs: `Solo el dueño de ${activeCombatant.name} o el anfitrión pueden pasar su turno.`,
            },
            { status: 403, headers },
          );
        }
      } else {
        const hostCheck = assertHostPermission(loaded.room);
        if (!hostCheck.ok) {
          return Response.json(
            { ok: false, code: hostCheck.code, messageEs: hostCheck.messageEs },
            { status: hostCheck.status, headers },
          );
        }
      }
    }

    const res = advanceCombatTurn(
      loaded.state,
      { sceneId: loaded.state.sceneId },
      {
        rng: createRng(randomUUID()),
        createId: () => randomUUID(),
        now: () => new Date().toISOString(),
      },
    );

    if (!res.ok) {
      return Response.json(
        { ok: false, code: res.code, messageEs: res.messageEs },
        { status: 422, headers },
      );
    }

    let authoritativeState = res.nextState;
    try {
      const outcome = await commitEventWithRetry({
        store,
        campaignId: loaded.campaignId,
        sessionId: loaded.sessionId,
        guestId: guest.guestId,
        event: res.event,
        nextState: res.nextState,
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
          { status: 409, headers },
        );
      }
      throw err;
    }

    const derivedFacts = extractDeterministicFactsFromEvent(
      res.event,
      authoritativeState,
    );
    if (derivedFacts.length > 0) {
      try {
        await store.saveMemoryFacts(
          loaded.campaignId,
          loaded.sessionId,
          derivedFacts,
        );
      } catch {
        // Non-fatal memory write
      }
    }

    return Response.json(
      {
        ok: true,
        state: authoritativeState,
        event: res.event,
        activeCombatant: res.activeCombatant,
        round: res.round,
        expiredEffects: res.expiredEffects,
      },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/combat/next-turn",
      err,
      publicMessageEs: "Error interno al avanzar el turno de combate.",
      status: 500,
      errorCode: "COMBAT_NEXT_TURN_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

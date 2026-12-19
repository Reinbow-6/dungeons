import { randomUUID } from "node:crypto";
import {
  moveCombatantOnBoard,
  updateCombatBoard,
  type BoardTileKind,
  type GameState,
} from "@dungeons/rules";
import { z } from "zod";

import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import {
  assertHostPermission,
  canControlActor,
  isRemoteRoomActive,
  type RoomState,
} from "@/lib/game/permissions";
import { getDefaultGameStore, isStaleSeqError } from "@/lib/game/store";
import { serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const MoveTokenBodySchema = z.object({
  campaignId: z.string().min(1),
  action: z.literal("move_token"),
  combatantId: z.string().min(1),
  to: z.object({
    x: z.number().int().min(0).max(23),
    y: z.number().int().min(0).max(23),
  }),
  forced: z.boolean().optional(),
});

const SetTileBodySchema = z.object({
  campaignId: z.string().min(1),
  action: z.literal("set_tile"),
  x: z.number().int().min(0).max(23),
  y: z.number().int().min(0).max(23),
  kind: z.enum(["obstacle", "water", "difficult"]).nullable(),
});

const ResizeBoardBodySchema = z.object({
  campaignId: z.string().min(1),
  action: z.literal("resize"),
  cols: z.number().int().min(4).max(24),
  rows: z.number().int().min(4).max(24),
});

const ResetOrClearBodySchema = z.object({
  campaignId: z.string().min(1),
  action: z.enum(["reset_layout", "clear_tiles"]),
});

const SetRulesBodySchema = z.object({
  campaignId: z.string().min(1),
  action: z.literal("set_rules"),
  enforceRange: z.boolean(),
});

const BoardRequestBodySchema = z.discriminatedUnion("action", [
  MoveTokenBodySchema,
  SetTileBodySchema,
  ResizeBoardBodySchema,
  ResetOrClearBodySchema,
  SetRulesBodySchema,
]);

type BoardRequestBody = z.infer<typeof BoardRequestBodySchema>;

function checkBoardPermission(
  state: GameState,
  room: RoomState | null,
  body: BoardRequestBody,
): { ok: true } | { ok: false; status: number; code: string; messageEs: string } {
  if (!room || !isRemoteRoomActive(room)) {
    return { ok: true };
  }

  if (body.action === "move_token") {
    if (room.myRole === "owner") {
      return { ok: true };
    }
    const target = state.combat?.combatants.find(
      (c) => c.id === body.combatantId || c.actorId === body.combatantId,
    );
    if (!target) {
      return {
        ok: false,
        status: 404,
        code: "COMBATANT_NOT_FOUND",
        messageEs: "No se encontró el combatiente en el tablero.",
      };
    }
    if (target.kind !== "pc") {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN_BOARD_TOKEN",
        messageEs: "En sala remota solo el anfitrión puede mover enemigos o aliados.",
      };
    }
    const actorId = target.actorId ?? target.id;
    if (!canControlActor(room, actorId)) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN_BOARD_TOKEN",
        messageEs: "Solo podés mover tu propio personaje en el tablero.",
      };
    }
    return { ok: true };
  }

  const hostCheck = assertHostPermission(room);
  if (!hostCheck.ok) {
    return {
      ok: false,
      status: hostCheck.status,
      code: hostCheck.code,
      messageEs: hostCheck.messageEs,
    };
  }
  return { ok: true };
}

function executeBoardMutation(
  state: GameState,
  room: RoomState | null,
  body: BoardRequestBody,
) {
  const ctx = {
    createId: () => randomUUID(),
    now: () => new Date().toISOString(),
  };
  const actorId = room?.myActorId ?? "player";

  if (body.action === "move_token") {
    return moveCombatantOnBoard(
      state,
      {
        combatantId: body.combatantId,
        to: body.to,
        actorId,
        source: "engine",
        ...(body.forced ? { forced: true } : {}),
      },
      ctx,
    );
  }

  if (body.action === "set_rules") {
    return updateCombatBoard(
      state,
      {
        action: "set_rules",
        enforceRange: body.enforceRange,
        actorId,
      },
      ctx,
    );
  }

  if (body.action === "set_tile") {
    return updateCombatBoard(
      state,
      {
        action: "set_tile",
        x: body.x,
        y: body.y,
        kind: body.kind as BoardTileKind | null,
        actorId,
      },
      ctx,
    );
  }

  if (body.action === "resize") {
    return updateCombatBoard(
      state,
      {
        action: "resize",
        cols: body.cols,
        rows: body.rows,
        actorId,
      },
      ctx,
    );
  }

  return updateCombatBoard(
    state,
    {
      action: body.action,
      actorId,
    },
    ctx,
  );
}

export async function POST(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/board",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json(
      { ok: false, code: "INVALID_JSON", messageEs: "JSON inválido." },
      { status: 400 },
    );
  }

  const parsed = BoardRequestBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Parámetros de tablero inválidos.",
      },
      { status: 400 },
    );
  }

  const body = parsed.data;
  const guestIdHash = hashGuestId(guest.guestId);
  const headers = new Headers();
  if (guest.setCookieHeader) {
    headers.set("Set-Cookie", guest.setCookieHeader);
  }

  try {
    const store = getDefaultGameStore();
    let loaded = await store.loadCampaign(body.campaignId, guest.guestId);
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

    const perm = checkBoardPermission(loaded.state, loaded.room ?? null, body);
    if (!perm.ok) {
      return Response.json(
        { ok: false, code: perm.code, messageEs: perm.messageEs },
        { status: perm.status, headers },
      );
    }

    let res = executeBoardMutation(loaded.state, loaded.room ?? null, body);
    if (!res.ok) {
      const status = res.code === "CELL_OCCUPIED" ? 409 : 422;
      return Response.json(
        { ok: false, code: res.code, messageEs: res.messageEs },
        { status, headers },
      );
    }

    let authoritativeState = res.nextState;
    try {
      await store.appendEvent(
        loaded.campaignId,
        loaded.sessionId,
        res.event,
        res.nextState,
        loaded.logHeadSeq,
      );
    } catch (err) {
      if (!isStaleSeqError(err)) {
        throw err;
      }
      // Retry once transparently against latest head when another player moved in parallel
      loaded = await store.loadCampaign(body.campaignId, guest.guestId);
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
      const retryPerm = checkBoardPermission(
        loaded.state,
        loaded.room ?? null,
        body,
      );
      if (!retryPerm.ok) {
        return Response.json(
          { ok: false, code: retryPerm.code, messageEs: retryPerm.messageEs },
          { status: retryPerm.status, headers },
        );
      }
      res = executeBoardMutation(loaded.state, loaded.room ?? null, body);
      if (!res.ok) {
        const status = res.code === "CELL_OCCUPIED" ? 409 : 422;
        return Response.json(
          { ok: false, code: res.code, messageEs: res.messageEs },
          { status, headers },
        );
      }
      try {
        await store.appendEvent(
          loaded.campaignId,
          loaded.sessionId,
          res.event,
          res.nextState,
          loaded.logHeadSeq,
        );
        authoritativeState = res.nextState;
      } catch (retryErr) {
        if (isStaleSeqError(retryErr)) {
          return Response.json(
            {
              ok: false,
              code: "STALE_SEQ",
              messageEs:
                "El tablero cambió en paralelo. Recargá el estado e intentá de nuevo.",
            },
            { status: 409, headers },
          );
        }
        throw retryErr;
      }
    }

    return Response.json(
      {
        ok: true,
        state: authoritativeState,
        event: res.event,
        ...("costFeet" in res
          ? {
              costFeet: res.costFeet,
              difficultSquares: res.difficultSquares,
              movementRemainingAfter: res.movementRemainingAfter,
              opportunityAttackTriggers: res.opportunityAttackTriggers,
            }
          : {}),
      },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/board",
      err,
      publicMessageEs: "Error interno al actualizar el tablero.",
      status: 500,
      errorCode: "BOARD_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

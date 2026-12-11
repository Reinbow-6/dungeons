import { randomUUID } from "node:crypto";
import {
  createRng,
  resolveCurrencyChange,
  resolveEquipItem,
  resolveTrade,
} from "@dungeons/rules";
import { z } from "zod";

import { extractDeterministicFactsFromEvent } from "@/agent/subagents/memory/agent";
import { lookupShopCatalogFallback } from "@/agent/tools/economy-transaction";
import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { commitEventWithRetry } from "@/lib/game/operations";
import { canControlActor, isCampaignHost } from "@/lib/game/permissions";
import { getDefaultGameStore, isStaleSeqError } from "@/lib/game/store";
import { serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const EconomyBodySchema = z.object({
  campaignId: z.string().min(1),
  action: z.enum(["buy", "sell", "equip", "unequip", "transfer"]),
  actorId: z.string().min(1),
  itemId: z.string().min(1).optional(),
  itemName: z.string().min(1).optional(),
  quantity: z.number().int().min(1).max(99).optional(),
  unitPriceGold: z.number().int().min(1).optional(),
  unitPrice: z.number().int().min(1).optional(),
  merchantName: z.string().min(1).max(100).optional(),
  targetActorId: z.string().min(1).optional(),
  amount: z.number().int().min(1).optional(),
  goldDelta: z.number().int().optional(),
  reason: z.string().trim().min(1).max(300).optional(),
});

async function commitAndRecordFacts(params: {
  store: ReturnType<typeof getDefaultGameStore>;
  campaignId: string;
  sessionId: string;
  guestId: string;
  event: Parameters<typeof commitEventWithRetry>[0]["event"];
  nextState: Parameters<typeof commitEventWithRetry>[0]["nextState"];
  expectedSeq: number;
}) {
  const outcome = await commitEventWithRetry(params);
  const authoritativeState = outcome.reloaded
    ? outcome.state
    : params.nextState;

  const derivedFacts = extractDeterministicFactsFromEvent(
    params.event,
    authoritativeState,
  );
  if (derivedFacts.length > 0) {
    try {
      await params.store.saveMemoryFacts(
        params.campaignId,
        params.sessionId,
        derivedFacts,
      );
    } catch {
      // Non-fatal memory write
    }
  }

  return {
    authoritativeState,
    logHeadSeq: outcome.logHeadSeq,
  };
}

export async function POST(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/economy",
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

  const parsed = EconomyBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Parámetros inválidos para la operación de economía o equipo.",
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
          messageEs: "Campaña no encontrada para esta sesión.",
        },
        { status: 404, headers },
      );
    }

    if (
      !canControlActor(loaded.room, parsed.data.actorId, {
        allowHostOverride: true,
      })
    ) {
      return Response.json(
        {
          ok: false,
          code: "ACTOR_NOT_OWNED",
          messageEs:
            "Solo el jugador dueño de este personaje (o el anfitrión) puede modificar su equipo u oro.",
        },
        { status: 403, headers },
      );
    }

    const ctx = {
      rng: createRng(randomUUID()),
      createId: () => randomUUID(),
      now: () => new Date().toISOString(),
    };
    const data = parsed.data;

    if (data.action === "buy" || data.action === "sell") {
      if (loaded.state.combat?.active) {
        return Response.json(
          {
            ok: false,
            code: "IN_COMBAT",
            messageEs: "No se puede comerciar durante un combate activo.",
          },
          { status: 422, headers },
        );
      }

      if (!data.itemId) {
        return Response.json(
          {
            ok: false,
            code: "INVALID_INPUT",
            messageEs: "Falta indicar `itemId` para comprar o vender.",
          },
          { status: 400, headers },
        );
      }

      const catalog = lookupShopCatalogFallback(data.itemId);
      if (!catalog && !isCampaignHost(loaded.room)) {
        return Response.json(
          {
            ok: false,
            code: "FORBIDDEN",
            messageEs:
              "Solo el anfitrión puede fijar precios para objetos fuera del catálogo.",
          },
          { status: 403, headers },
        );
      }
      const authoritativeUnitPrice = catalog
        ? data.action === "buy"
          ? catalog.buyGold
          : catalog.sellGold
        : (data.unitPriceGold ?? data.unitPrice);
      const itemName = data.itemName ?? catalog?.nameEs;

      const tradeRes = resolveTrade(
        loaded.state,
        {
          actorId: data.actorId,
          action: data.action,
          itemId: data.itemId,
          ...(itemName ? { itemName } : {}),
          ...(data.quantity !== undefined ? { quantity: data.quantity } : {}),
          ...(authoritativeUnitPrice !== undefined
            ? { unitPriceGold: authoritativeUnitPrice }
            : {}),
          ...(data.merchantName ? { merchantName: data.merchantName } : {}),
        },
        ctx,
      );

      if (!tradeRes.ok) {
        return Response.json(
          { ok: false, code: tradeRes.code, messageEs: tradeRes.messageEs },
          { status: 422, headers },
        );
      }

      try {
        const committed = await commitAndRecordFacts({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: tradeRes.event,
          nextState: tradeRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });

        return Response.json(
          {
            ok: true,
            action: tradeRes.action,
            state: committed.authoritativeState,
            event: tradeRes.event,
            logHeadSeq: committed.logHeadSeq,
            goldBefore: tradeRes.goldBefore,
            goldAfter: tradeRes.goldAfter,
            totalGold: tradeRes.totalGold,
            quantityAfter: tradeRes.quantityAfter,
          },
          { status: 200, headers },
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
            { status: 409, headers },
          );
        }
        throw err;
      }
    }

    if (data.action === "equip" || data.action === "unequip") {
      if (!data.itemId) {
        return Response.json(
          {
            ok: false,
            code: "INVALID_INPUT",
            messageEs: "Falta indicar `itemId` para equipar o desequipar.",
          },
          { status: 400, headers },
        );
      }

      const equipRes = resolveEquipItem(
        loaded.state,
        {
          actorId: data.actorId,
          itemId: data.itemId,
          equipped: data.action === "equip",
        },
        ctx,
      );

      if (!equipRes.ok) {
        return Response.json(
          { ok: false, code: equipRes.code, messageEs: equipRes.messageEs },
          { status: 422, headers },
        );
      }

      try {
        const committed = await commitAndRecordFacts({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: equipRes.event,
          nextState: equipRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });

        return Response.json(
          {
            ok: true,
            action: data.action,
            state: committed.authoritativeState,
            event: equipRes.event,
            logHeadSeq: committed.logHeadSeq,
            acBefore: equipRes.acBefore,
            acAfter: equipRes.acAfter,
            equippedArmorId: equipRes.equippedArmorId,
            shieldEquipped: equipRes.shieldEquipped,
            ...(equipRes.strRequirementWarningEs
              ? { strRequirementWarningEs: equipRes.strRequirementWarningEs }
              : {}),
          },
          { status: 200, headers },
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
            { status: 409, headers },
          );
        }
        throw err;
      }
    }

    // action === "transfer": supports either peer-to-peer (targetActorId + amount) or single-actor goldDelta
    if (data.targetActorId) {
      if (data.targetActorId === data.actorId) {
        return Response.json(
          {
            ok: false,
            code: "INVALID_INPUT",
            messageEs: "El origen y el destino de la transferencia deben ser distintos.",
          },
          { status: 400, headers },
        );
      }
      const transferAmount = data.amount ?? (data.goldDelta ? Math.abs(data.goldDelta) : 0);
      if (!Number.isInteger(transferAmount) || transferAmount < 1) {
        return Response.json(
          {
            ok: false,
            code: "INVALID_INPUT",
            messageEs: "Indicá un monto entero positivo en piezas de oro (`amount >= 1`).",
          },
          { status: 400, headers },
        );
      }
      const sourceChar = loaded.state.characters[data.actorId];
      const targetChar = loaded.state.characters[data.targetActorId];
      if (!sourceChar || !targetChar) {
        return Response.json(
          {
            ok: false,
            code: "UNKNOWN_ACTOR",
            messageEs: "Uno de los personajes indicados para la transferencia no existe en el grupo.",
          },
          { status: 422, headers },
        );
      }

      const debitRes = resolveCurrencyChange(
        loaded.state,
        {
          actorId: data.actorId,
          goldDelta: -transferAmount,
          reason:
            data.reason ?? `Transferencia de ${transferAmount} po a ${targetChar.name}`,
        },
        ctx,
      );
      if (!debitRes.ok) {
        return Response.json(
          { ok: false, code: debitRes.code, messageEs: debitRes.messageEs },
          { status: 422, headers },
        );
      }

      const creditRes = resolveCurrencyChange(
        debitRes.nextState,
        {
          actorId: data.targetActorId,
          goldDelta: transferAmount,
          reason:
            data.reason ?? `Transferencia de ${transferAmount} po desde ${sourceChar.name}`,
        },
        ctx,
      );
      if (!creditRes.ok) {
        return Response.json(
          { ok: false, code: creditRes.code, messageEs: creditRes.messageEs },
          { status: 422, headers },
        );
      }

      try {
        const debitCommit = await commitAndRecordFacts({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: debitRes.event,
          nextState: debitRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });
        const creditCommit = await commitAndRecordFacts({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: creditRes.event,
          nextState: creditRes.nextState,
          expectedSeq: debitCommit.logHeadSeq,
        });

        return Response.json(
          {
            ok: true,
            action: "transfer",
            state: creditCommit.authoritativeState,
            event: creditRes.event,
            events: [debitRes.event, creditRes.event],
            logHeadSeq: creditCommit.logHeadSeq,
            amount: transferAmount,
            fromActorId: data.actorId,
            toActorId: data.targetActorId,
          },
          { status: 200, headers },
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
            { status: 409, headers },
          );
        }
        throw err;
      }
    }

    if (data.goldDelta === undefined || data.goldDelta === 0) {
      return Response.json(
        {
          ok: false,
          code: "INVALID_INPUT",
          messageEs:
            "Indicá `targetActorId` + `amount` o un `goldDelta` distinto de 0 para ajustar oro.",
        },
        { status: 400, headers },
      );
    }

    if (!isCampaignHost(loaded.room)) {
      return Response.json(
        {
          ok: false,
          code: "FORBIDDEN",
          messageEs: "Solo el anfitrión puede ajustar oro directamente.",
        },
        { status: 403, headers },
      );
    }

    const currencyRes = resolveCurrencyChange(
      loaded.state,
      {
        actorId: data.actorId,
        goldDelta: data.goldDelta,
        reason: data.reason ?? "Ajuste de oro",
      },
      ctx,
    );
    if (!currencyRes.ok) {
      return Response.json(
        { ok: false, code: currencyRes.code, messageEs: currencyRes.messageEs },
        { status: 422, headers },
      );
    }

    try {
      const committed = await commitAndRecordFacts({
        store,
        campaignId: loaded.campaignId,
        sessionId: loaded.sessionId,
        guestId: guest.guestId,
        event: currencyRes.event,
        nextState: currencyRes.nextState,
        expectedSeq: loaded.logHeadSeq,
      });

      return Response.json(
        {
          ok: true,
          action: "transfer",
          state: committed.authoritativeState,
          event: currencyRes.event,
          logHeadSeq: committed.logHeadSeq,
          goldBefore: currencyRes.goldBefore,
          goldAfter: currencyRes.goldAfter,
          goldDelta: currencyRes.goldDelta,
        },
        { status: 200, headers },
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
          { status: 409, headers },
        );
      }
      throw err;
    }
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/economy",
      err,
      publicMessageEs: "Error interno al procesar la operación de economía.",
      status: 500,
      errorCode: "ECONOMY_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

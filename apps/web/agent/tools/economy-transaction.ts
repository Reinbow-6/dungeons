import {
  getMerchantContext,
  getShopItemSpec,
  resolveCurrencyChange,
  resolveEquipItem,
  resolveTrade,
} from "@dungeons/rules";
import {
  listPurchasableSrdEquipment,
  type PurchasableSrdItem,
} from "@dungeons/srd";
import { tool } from "ai";
import { z } from "zod";

import type { EconomyTransactionToolOutput } from "@/agent/types";
import { isStaleSeqError } from "@/lib/game/store";
import type { DmToolRuntime } from "./runtime";

export interface CatalogItemPriceMatch {
  id: string;
  nameEs: string;
  buyGold: number;
  sellGold: number;
  source: "rules" | "srd";
}

let cachedSrdByIndex: Map<string, PurchasableSrdItem> | null = null;

function getSrdByIndexMap(): Map<string, PurchasableSrdItem> {
  if (!cachedSrdByIndex) {
    cachedSrdByIndex = new Map(
      listPurchasableSrdEquipment().map((item) => [
        item.index.trim().toLowerCase(),
        item,
      ]),
    );
  }
  return cachedSrdByIndex;
}

/**
 * Looks up integer-gold (`po`) pricing from `@dungeons/rules` shop catalog first,
 * then falls back to `@dungeons/srd` purchasable equipment.
 */
export function lookupShopCatalogFallback(
  itemId: string,
): CatalogItemPriceMatch | null {
  const normalized = itemId.trim().toLowerCase();
  if (!normalized) return null;

  const rulesSpec = getShopItemSpec(normalized);
  if (rulesSpec) {
    return {
      id: rulesSpec.id,
      nameEs: rulesSpec.nameEs,
      buyGold: rulesSpec.goldPrice,
      sellGold: Math.max(1, Math.floor(rulesSpec.goldPrice / 2)),
      source: "rules",
    };
  }

  const srdItem = getSrdByIndexMap().get(normalized);
  if (srdItem) {
    return {
      id: srdItem.index,
      nameEs: srdItem.nameEs,
      buyGold: srdItem.goldPrice,
      sellGold: Math.max(1, Math.floor(srdItem.goldPrice / 2)),
      source: "srd",
    };
  }

  return null;
}

export function createEconomyTransactionTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Gestiona transacciones de oro en piezas de oro enteras (po), compra/venta con mercaderes (solo fuera de combate) y equipamiento/desequipamiento de armadura y escudo recalculando la CA.",
    inputSchema: z
      .object({
        sceneId: z.string().min(1),
        actorId: z.string().min(1),
        kind: z.enum(["currency", "buy", "sell", "equip", "unequip"]),
        goldDelta: z
          .number()
          .int()
          .refine((v) => v !== 0, "goldDelta no puede ser 0.")
          .optional(),
        itemId: z.string().min(1).optional(),
        itemName: z.string().min(1).optional(),
        quantity: z.number().int().min(1).max(99).optional(),
        unitPriceGold: z.number().int().min(1).optional(),
        merchantName: z.string().min(1).max(100).optional(),
        reason: z.string().min(1).max(300).optional(),
      })
      .strict(),
    execute: async (input): Promise<EconomyTransactionToolOutput> => {
      const state = rt.getState();
      const ctx = {
        rng: rt.rng,
        createId: rt.createId,
        now: rt.now,
      };

      if (input.kind === "currency") {
        if (input.goldDelta === undefined) {
          return {
            ok: false,
            code: "INVALID_INPUT",
            messageEs:
              "Debés indicar `goldDelta` distinto de 0 para ajustar monedas de oro (po).",
          };
        }
        const res = resolveCurrencyChange(
          state,
          {
            sceneId: input.sceneId,
            actorId: input.actorId,
            goldDelta: input.goldDelta,
            reason: input.reason ?? "Ajuste de oro en escena",
          },
          ctx,
        );
        if (!res.ok) {
          return { ok: false, code: res.code, messageEs: res.messageEs };
        }
        try {
          await rt.commitEvent(
            res.event,
            res.nextState,
            rt.getLogHeadSeq?.(),
          );
        } catch (err) {
          if (isStaleSeqError(err)) {
            return { ok: false, code: "STALE_SEQ", messageEs: err.message };
          }
          throw err;
        }
        return {
          ok: true,
          kind: "currency",
          actorId: res.actorId,
          actorName: res.actorName,
          goldBefore: res.goldBefore,
          goldAfter: res.goldAfter,
          goldDelta: res.goldDelta,
          messageEs: `${res.actorName}: ${res.goldDelta >= 0 ? `+${res.goldDelta}` : res.goldDelta} po (saldo ${res.goldAfter} po).`,
          seq: res.event.seq,
        };
      }

      if (input.kind === "buy" || input.kind === "sell") {
        if (state.combat?.active) {
          return {
            ok: false,
            code: "IN_COMBAT",
            messageEs: "No se puede comprar ni vender durante un combate activo.",
          };
        }
        if (!input.itemId) {
          return {
            ok: false,
            code: "INVALID_INPUT",
            messageEs: "Debés indicar `itemId` para completar el comercio.",
          };
        }
        const merchantContext = getMerchantContext(state);
        if (!merchantContext.available) {
          return {
            ok: false,
            code: "NO_MERCHANT_PRESENT",
            messageEs: merchantContext.reasonEs,
          };
        }
        const catalog = lookupShopCatalogFallback(input.itemId);
        const unitPriceGold = catalog
          ? input.kind === "buy"
            ? catalog.buyGold
            : catalog.sellGold
          : input.unitPriceGold;
        const itemName = input.itemName ?? catalog?.nameEs;

        const res = resolveTrade(
          state,
          {
            sceneId: input.sceneId,
            actorId: input.actorId,
            action: input.kind,
            itemId: input.itemId,
            ...(itemName ? { itemName } : {}),
            ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
            ...(unitPriceGold !== undefined ? { unitPriceGold } : {}),
            ...(input.merchantName ? { merchantName: input.merchantName } : {}),
          },
          ctx,
        );
        if (!res.ok) {
          return { ok: false, code: res.code, messageEs: res.messageEs };
        }
        try {
          await rt.commitEvent(
            res.event,
            res.nextState,
            rt.getLogHeadSeq?.(),
          );
        } catch (err) {
          if (isStaleSeqError(err)) {
            return { ok: false, code: "STALE_SEQ", messageEs: err.message };
          }
          throw err;
        }
        const verb = input.kind === "buy" ? "compró" : "vendió";
        return {
          ok: true,
          kind: input.kind,
          actorId: res.actorId,
          actorName: res.actorName,
          itemId: res.itemId,
          itemName: res.itemName,
          quantity: res.quantity,
          unitPriceGold: res.unitPriceGold,
          totalGold: res.totalGold,
          goldBefore: res.goldBefore,
          goldAfter: res.goldAfter,
          messageEs: `${res.actorName} ${verb} ${res.quantity}× ${res.itemName} por ${res.totalGold} po (saldo ${res.goldAfter} po).`,
          seq: res.event.seq,
        };
      }

      if (!input.itemId) {
        return {
          ok: false,
          code: "INVALID_INPUT",
          messageEs: "Debés indicar `itemId` para equipar o desequipar equipo.",
        };
      }
      const equipped = input.kind === "equip";
      const res = resolveEquipItem(
        state,
        {
          sceneId: input.sceneId,
          actorId: input.actorId,
          itemId: input.itemId,
          equipped,
        },
        ctx,
      );
      if (!res.ok) {
        return { ok: false, code: res.code, messageEs: res.messageEs };
      }
      try {
        await rt.commitEvent(
          res.event,
          res.nextState,
          rt.getLogHeadSeq?.(),
        );
      } catch (err) {
        if (isStaleSeqError(err)) {
          return { ok: false, code: "STALE_SEQ", messageEs: err.message };
        }
        throw err;
      }
      const acNote =
        res.acAfter !== res.acBefore
          ? ` (CA ${res.acBefore} → ${res.acAfter})`
          : ` (CA ${res.acAfter})`;
      const strWarn = res.strRequirementWarningEs
        ? ` Aviso: ${res.strRequirementWarningEs}`
        : "";
      return {
        ok: true,
        kind: input.kind,
        actorId: res.actorId,
        actorName: res.actorName,
        itemId: res.itemId,
        itemName: res.itemName,
        equipped: res.equipped,
        acBefore: res.acBefore,
        acAfter: res.acAfter,
        messageEs: `${res.actorName} ${res.equipped ? "equipó" : "desequipó"} ${res.itemName}${acNote}.${strWarn}`,
        seq: res.event.seq,
      };
    },
  });
}

import {
  AGUAS_QUIETAS_PACK,
  endCombat,
  resolveAwardXp,
} from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { CombatEndToolOutput, XpAwardEntryOutput } from "@/agent/types";
import { isStaleSeqError } from "@/lib/game/store";
import type { DmToolRuntime } from "./runtime";

export function createCombatEndTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Finaliza el combate activo registrando el desenlace (victory, fled o truce), limpiando el tracker de iniciativa y otorgando automáticamente PX si es victory.",
    inputSchema: z
      .object({
        sceneId: z.string().min(1),
        outcome: z.enum(["victory", "fled", "truce"]),
        reason: z.string().min(1),
      })
      .strict(),
    execute: async (input): Promise<CombatEndToolOutput> => {
      const state = rt.getState();
      const ctx = {
        rng: rt.rng,
        createId: rt.createId,
        now: rt.now,
      };
      const bestiary = rt.adventurePack?.bestiary ?? AGUAS_QUIETAS_PACK.bestiary;
      const res = endCombat(state, input, ctx, { bestiary });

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

      let xpAwards: XpAwardEntryOutput[] | undefined;
      let xpSeq: number | undefined;
      let xpNote = "";

      if (input.outcome === "victory" && (res.enemyXpTotal ?? 0) > 0) {
        const xpRes = resolveAwardXp(
          res.nextState,
          {
            sceneId: input.sceneId,
            amount: res.enemyXpTotal!,
            splitAcrossParty: true,
            reason: `Victoria en combate: ${input.reason}`,
          },
          ctx,
        );
        if (xpRes.ok) {
          try {
            await rt.commitEvent(
              xpRes.event,
              xpRes.nextState,
              rt.getLogHeadSeq?.(),
            );
            xpAwards = xpRes.awards;
            xpSeq = xpRes.event.seq;
            const readyNames = xpRes.awards
              .filter((a) => a.canLevelUp)
              .map((a) => a.actorName);
            xpNote =
              xpRes.awards.length > 1
                ? ` Se repartieron ${res.enemyXpTotal} PX (${xpRes.awards[0]?.xpGained ?? 0} PX por PJ).`
                : ` Se otorgaron +${res.enemyXpTotal} PX.`;
            if (readyNames.length > 0) {
              xpNote += ` Listos para subir de nivel: ${readyNames.join(", ")}.`;
            }
          } catch (err) {
            if (isStaleSeqError(err)) {
              return { ok: false, code: "STALE_SEQ", messageEs: err.message };
            }
            throw err;
          }
        }
      }

      const outcomeLabel =
        input.outcome === "victory"
          ? "Victoria"
          : input.outcome === "fled"
            ? "Retirada"
            : "Tregua";

      const expiredNote =
        res.expiredEffects.length > 0
          ? ` Expiraron: ${res.expiredEffects.map((e) => `${e.labelEs} (${e.targetName})`).join(", ")}.`
          : "";
      return {
        ok: true,
        messageEs: `Combate finalizado (${outcomeLabel}) tras ${res.roundsElapsed} ronda(s): ${input.reason}${expiredNote}${xpNote}`,
        outcome: input.outcome,
        reason: input.reason,
        roundsElapsed: res.roundsElapsed,
        ...(res.enemyXpTotal !== undefined
          ? { enemyXpTotal: res.enemyXpTotal }
          : {}),
        ...(xpAwards ? { xpAwards } : {}),
        ...(xpSeq !== undefined ? { xpSeq } : {}),
        ...(res.expiredEffects.length > 0
          ? { expiredEffects: res.expiredEffects }
          : {}),
        seq: res.event.seq,
      };
    },
  });
}

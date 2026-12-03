import { resolveAwardXp } from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { AwardXpToolOutput } from "@/agent/types";
import { isStaleSeqError } from "@/lib/game/store";
import type { DmToolRuntime } from "./runtime";

export function createAwardXpTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Otorga puntos de experiencia (PX) deterministas a uno o todos los PJs por hitos narrativos, misiones o soluciones sin combate (los combates ganados con combat_end ya otorgan PX automáticamente).",
    inputSchema: z
      .object({
        sceneId: z.string().min(1),
        amount: z.number().int().min(1).max(100_000),
        actorIds: z.array(z.string().min(1)).min(1).optional(),
        splitAcrossParty: z.boolean().optional(),
        reason: z.string().min(1).max(300),
      })
      .strict(),
    execute: async (input): Promise<AwardXpToolOutput> => {
      const state = rt.getState();
      const res = resolveAwardXp(state, input, {
        rng: rt.rng,
        createId: rt.createId,
        now: rt.now,
      });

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

      const readyNames = res.awards
        .filter((a) => a.canLevelUp)
        .map((a) => a.actorName);
      const summary = res.awards
        .map((a) => `${a.actorName}: +${a.xpGained} PX (${a.xpAfter} PX)`)
        .join(", ");
      const levelHint =
        readyNames.length > 0
          ? ` Listos para subir de nivel: ${readyNames.join(", ")}.`
          : "";

      return {
        ok: true,
        messageEs: `Experiencia otorgada (${summary}).${levelHint}`,
        amount: input.amount,
        splitAcrossParty: Boolean(input.splitAcrossParty),
        reason: input.reason,
        awards: res.awards,
        seq: res.event.seq,
      };
    },
  });
}

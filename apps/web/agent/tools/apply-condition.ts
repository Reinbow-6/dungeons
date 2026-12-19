import { resolveConditionChange } from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { ApplyConditionToolOutput } from "@/agent/types";
import { isStaleSeqError } from "@/lib/game/store";
import { Condition5eZod, type DmToolRuntime } from "./runtime";

export function createApplyConditionTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Aplica o remueve condiciones oficiales SRD 5.2.1 (blinded, frightened, prone, restrained, poisoned, paralyzed, stunned, unconscious, invisible, incapacitated, exhaustion), niveles de agotamiento o concentración sobre un PJ o un combatiente enemigo/aliado activo (respetando sus inmunidades a condiciones).",
    inputSchema: z
      .object({
        sceneId: z.string().min(1),
        actorId: z.string().min(1),
        addConditions: z.array(Condition5eZod).min(1).optional(),
        removeConditions: z.array(Condition5eZod).min(1).optional(),
        exhaustionDelta: z.number().int().min(-6).max(6).optional(),
        concentratingOn: z.string().min(1).nullable().optional(),
        reason: z.string().min(1),
        durationRounds: z.number().int().min(1).max(100).optional(),
        expiryTiming: z
          .enum([
            "start_of_owner_turn",
            "end_of_owner_turn",
            "start_of_source_turn",
            "end_of_source_turn",
          ])
          .optional(),
      })
      .strict(),
    execute: async (input): Promise<ApplyConditionToolOutput> => {
      const state = rt.getState();
      const res = resolveConditionChange(state, input, {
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
          return {
            ok: false,
            code: "STALE_SEQ",
            messageEs: err.message,
          };
        }
        throw err;
      }

      const condText =
        res.conditionsAfter.length > 0
          ? res.conditionsAfter.join(", ")
          : "ninguna";
      const immuneNote =
        res.immuneConditions && res.immuneConditions.length > 0
          ? ` (inmune a: ${res.immuneConditions.join(", ")})`
          : "";
      return {
        ok: true,
        messageEs: `Estado actualizado para ${res.actorId}: condiciones [${condText}]${immuneNote}, agotamiento ${res.exhaustionLevelAfter}, concentración ${res.concentratingOnAfter ?? "ninguna"}.`,
        actorId: res.actorId,
        conditionsAfter: res.conditionsAfter,
        exhaustionLevelAfter: res.exhaustionLevelAfter,
        concentratingOnAfter: res.concentratingOnAfter,
        ...(res.immuneConditions && res.immuneConditions.length > 0
          ? { immuneConditions: res.immuneConditions }
          : {}),
        seq: res.event.seq,
      };
    },
  });
}

import { resolveUseFeature } from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { UseFeatureToolOutput } from "@/agent/types";
import { isStaleSeqError } from "@/lib/game/store";
import type { DmToolRuntime } from "./runtime";

export function createUseFeatureTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Activa un rasgo de clase o especie con reserva de usos (`second_wind` Tomar aliento, `bardic_inspiration` Inspiración bárdica, `arcane_recovery` Recuperación arcana, `breath_weapon` Arma de aliento, `rage` Furia, `lay_on_hands` Imposición de manos, `innate_sorcery` Hechicería innata) consumiendo su pool en el event_log.",
    inputSchema: z
      .object({
        sceneId: z.string().min(1),
        actorId: z.string().min(1),
        featureId: z.enum([
          "second_wind",
          "bardic_inspiration",
          "arcane_recovery",
          "breath_weapon",
          "rage",
          "lay_on_hands",
          "innate_sorcery",
        ]),
        targetId: z.string().min(1).optional(),
        slotLevels: z.array(z.number().int().min(1).max(5)).optional(),
        amount: z.number().int().min(1).optional(),
        damageType: z.string().min(1).optional(),
        actionCost: z
          .enum(["action", "bonus_action", "reaction", "free"])
          .optional(),
      })
      .strict(),
    execute: async (input): Promise<UseFeatureToolOutput> => {
      const state = rt.getState();
      const res = resolveUseFeature(state, input, {
        rng: rt.rng,
        createId: rt.createId,
        now: rt.now,
      });

      if (!res.ok) {
        if (res.code === "WRONG_MODE") {
          const actorName =
            state.characters[input.actorId]?.name ?? input.actorId;
          return {
            ok: false,
            code: "WRONG_MODE",
            messageEs: `${actorName} juega en modo Manual (player-declared): pedile la tirada física al jugador mediante declare_check en lugar de tirar dados en el servidor.`,
          };
        }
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
        messageEs: res.summaryEs,
        featureId: res.featureId,
        featureNameEs: res.featureNameEs,
        actorId: res.actorId,
        actorName: res.actorName,
        ...(res.targetId ? { targetId: res.targetId } : {}),
        ...(res.targetName ? { targetName: res.targetName } : {}),
        usesBefore: res.usesBefore,
        usesAfter: res.usesAfter,
        usesMax: res.usesMax,
        ...(res.hpHealed !== undefined ? { hpHealed: res.hpHealed } : {}),
        ...(res.hpBefore !== undefined ? { hpBefore: res.hpBefore } : {}),
        ...(res.hpAfter !== undefined ? { hpAfter: res.hpAfter } : {}),
        ...(res.recoveredSlots ? { recoveredSlots: res.recoveredSlots } : {}),
        ...(res.appliedEffectLabelEs
          ? { appliedEffectLabelEs: res.appliedEffectLabelEs }
          : {}),
        ...(res.breathSave ? { breathSave: res.breathSave } : {}),
        seq: res.event.seq,
      };
    },
  });
}

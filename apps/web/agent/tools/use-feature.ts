import { resolveUseFeature } from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { UseFeatureToolOutput } from "@/agent/types";
import { isStaleSeqError } from "@/lib/game/store";
import type { DmToolRuntime } from "./runtime";

export function createUseFeatureTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Activa un rasgo de clase, subclase, especie o dote (`second_wind`, `action_surge`, `tactical_mind`, `bardic_inspiration`, `cutting_words`, `arcane_recovery`, `breath_weapon`, `rage`, `reckless_attack`, `lay_on_hands`, `channel_divinity`, `monks_focus`, `uncanny_metabolism`, `deflect_attacks`, `steady_aim`, `uncanny_dodge`, `wild_shape`, `lands_aid`, `font_of_magic`, `magical_cunning`, `innate_sorcery`, `lucky`) aplicando su efecto determinista en el event_log.",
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
          "action_surge",
          "tactical_mind",
          "steady_aim",
          "uncanny_dodge",
          "reckless_attack",
          "channel_divinity",
          "monks_focus",
          "uncanny_metabolism",
          "deflect_attacks",
          "wild_shape",
          "font_of_magic",
          "magical_cunning",
          "lucky",
          "cutting_words",
          "lands_aid",
        ]),
        targetId: z.string().min(1).optional(),
        mode: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Submodo opcional (p. ej. divine_spark_heal, divine_spark_damage, turn_undead, sacred_weapon, preserve_life, flurry_of_blows, patient_defense, step_of_the_wind, stunning_strike, to_slot, to_points, quickened_spell, empowered_spell, careful_spell, advantage, disadvantage, heal, damage).",
          ),
        beastForm: z
          .enum(["wolf", "brown_bear", "cat", "hawk"])
          .optional()
          .describe("Forma táctica de Forma salvaje del Druida."),
        slotLevel: z.number().int().min(1).max(5).optional(),
        slotLevels: z.array(z.number().int().min(1).max(5)).optional(),
        amount: z.number().int().min(1).optional(),
        damageType: z.string().min(1).optional(),
        declaredRoll: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe(
            "Resultado natural del dado que declaró el jugador (modo Manual), para rasgos que lo requieren: p. ej. second_wind usa el 1d10 (1..10) y breath_weapon el dado de daño. Pasalo solo cuando el jugador ya informó su tirada; nunca inventes el dado.",
          ),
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
        ...(res.damageReduced !== undefined
          ? { damageReduced: res.damageReduced }
          : {}),
        ...(res.tempHpGained !== undefined
          ? { tempHpGained: res.tempHpGained }
          : {}),
        ...(res.beastForm ? { beastForm: res.beastForm } : {}),
        ...(res.breathSave ? { breathSave: res.breathSave } : {}),
        seq: res.event.seq,
      };
    },
  });
}

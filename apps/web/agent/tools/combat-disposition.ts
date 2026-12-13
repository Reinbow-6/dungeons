import { resolveCombatDisposition } from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { CombatDispositionToolOutput } from "@/agent/types";
import { commitToolEvent, type DmToolRuntime } from "./runtime";

export function createCombatDispositionTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Cambia la disposición/bando de un combatiente no-PJ durante el combate ('ally' si se une al grupo, 'neutral' si se rinde/pacifica, 'enemy' si traiciona o vuelve a atacar).",
    inputSchema: z
      .object({
        sceneId: z.string().min(1),
        combatantId: z.string().min(1),
        disposition: z.enum(["ally", "neutral", "enemy"]),
        reasonEs: z.string().min(1).max(300).optional(),
      })
      .strict(),
    execute: async (input): Promise<CombatDispositionToolOutput> => {
      const state = rt.getState();
      const res = resolveCombatDisposition(state, input, {
        rng: rt.rng,
        createId: rt.createId,
        now: rt.now,
      });

      if (!res.ok) {
        return { ok: false, messageEs: res.messageEs };
      }

      const staleErr = await commitToolEvent(rt, res.event, res.nextState);
      if (staleErr) return staleErr;

      const labelEs =
        res.disposition === "ally"
          ? "Aliado"
          : res.disposition === "neutral"
            ? "Neutral"
            : "Enemigo";
      const endHint = res.allEnemiesDefeated
        ? " No quedan enemigos activos: podés cerrar el combate con combat_end."
        : "";

      return {
        ok: true,
        messageEs: `${res.combatantName} cambia su disposición a ${labelEs}.${endHint}`,
        combatantId: res.combatantId,
        combatantName: res.combatantName,
        previousKind: res.previousKind,
        disposition: res.disposition,
        allEnemiesDefeated: res.allEnemiesDefeated,
        seq: res.event.seq,
      };
    },
  });
}

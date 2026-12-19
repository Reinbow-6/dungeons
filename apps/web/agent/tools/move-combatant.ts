import {
  formatMetersLabelEs,
  moveCombatantOnBoard,
  parseGridCoord,
} from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { MoveCombatantToolOutput } from "@/agent/types";
import { commitToolEvent, type DmToolRuntime } from "./runtime";

export function createMoveCombatantTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Mueve un combatiente en el tablero táctico por coordenada (p. ej. 'D4', 1 casilla = 1,5 m) validando movementRemaining, obstáculos, terreno difícil (coste doble) y detectando ataques de oportunidad al salir del alcance amenazado (salvo Disengage o forced: true).",
    inputSchema: z
      .object({
        combatantId: z.string().min(1),
        coord: z
          .string()
          .min(2)
          .max(4)
          .describe("Coordenada destino en la grilla, p. ej. 'C4' o 'E3'."),
        forced: z
          .boolean()
          .optional()
          .describe(
            "Opcional. true para teletransporte o movimiento forzado (ignora coste de movimiento y no provoca ataques de oportunidad).",
          ),
      })
      .strict(),
    execute: async (input): Promise<MoveCombatantToolOutput> => {
      const parsedCoord = parseGridCoord(input.coord);
      if (!parsedCoord) {
        return {
          ok: false,
          code: "INVALID_COORD",
          messageEs: `Coordenada "${input.coord}" inválida. Usá formato letra+número como "C4".`,
        };
      }

      const state = rt.getState();
      const res = moveCombatantOnBoard(
        state,
        {
          combatantId: input.combatantId,
          to: parsedCoord,
          source: "engine",
          ...(input.forced ? { forced: true } : {}),
        },
        {
          createId: rt.createId,
          now: rt.now,
        },
      );

      if (!res.ok) {
        return {
          ok: false,
          code: res.code,
          messageEs: res.messageEs,
        };
      }

      const staleErr = await commitToolEvent(rt, res.event, res.nextState);
      if (staleErr) return staleErr;
      const fromCoord = String(res.event.payload.fromCoord ?? "");
      const toCoord = String(res.event.payload.toCoord ?? input.coord.toUpperCase());
      const costLabel = formatMetersLabelEs(res.costFeet / 5);
      const remLabel = formatMetersLabelEs(res.movementRemainingAfter / 5);
      const diffNote =
        res.difficultSquares > 0
          ? ` (terreno difícil: ${res.difficultSquares} cas.)`
          : "";
      let messageEs = `${res.combatant.name} se movió de ${fromCoord} a ${toCoord} (${res.distance.metersLabelEs}; coste ${costLabel}${diffNote}, restante ${remLabel}).`;
      if (res.opportunityAttackTriggers.length > 0) {
        const names = res.opportunityAttackTriggers
          .map((t) => `${t.attackerName} (${t.attackerId})`)
          .join(", ");
        messageEs += ` · ¡ATAQUE DE OPORTUNIDAD disponible para: ${names}! Resolvelo con combat_attack (actionCost: "reaction") si corresponde.`;
      }

      return {
        ok: true,
        messageEs,
        combatantId: res.combatant.id,
        combatantName: res.combatant.name,
        fromCoord,
        toCoord,
        squares: res.distance.squares,
        metersLabelEs: res.distance.metersLabelEs,
        costFeet: res.costFeet,
        difficultSquares: res.difficultSquares,
        movementRemainingAfter: res.movementRemainingAfter,
        ...(res.opportunityAttackTriggers.length > 0
          ? { opportunityAttackTriggers: res.opportunityAttackTriggers }
          : {}),
        seq: res.event.seq,
      };
    },
  });
}

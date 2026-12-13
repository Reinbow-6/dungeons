import { moveCombatantOnBoard, parseGridCoord } from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { MoveCombatantToolOutput } from "@/agent/types";
import { commitToolEvent, type DmToolRuntime } from "./runtime";

export function createMoveCombatantTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Actualiza la posición de un combatiente en el tablero táctico por coordenada (p. ej. 'D4', donde 1 casilla = 1,5 m) durante combate activo.",
    inputSchema: z
      .object({
        combatantId: z.string().min(1),
        coord: z
          .string()
          .min(2)
          .max(4)
          .describe("Coordenada destino en la grilla, p. ej. 'C4' o 'E3'."),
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

      return {
        ok: true,
        messageEs: `${res.combatant.name} se movió de ${fromCoord} a ${toCoord} (${res.distance.metersLabelEs}).`,
        combatantId: res.combatant.id,
        combatantName: res.combatant.name,
        fromCoord,
        toCoord,
        squares: res.distance.squares,
        metersLabelEs: res.distance.metersLabelEs,
        seq: res.event.seq,
      };
    },
  });
}

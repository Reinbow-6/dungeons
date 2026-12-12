import { lookupRulesDetailed } from "@dungeons/srd";
import { tool } from "ai";
import { z } from "zod";

import type { LookupRulesToolOutput } from "@/agent/types";
import { logServerEvent } from "@/lib/observability/logger";
import type { DmToolRuntime } from "./runtime";

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function createLookupRulesTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Consulta reglas vigentes SRD 5.2.1 en español o inglés (condiciones, habilidades, equipo, conjuros y bestiario de la campaña). " +
      "Usá `index` para un lookup exacto (p. ej. \"poisoned\", \"goblin-warrior\") y `mode: \"full\"` cuando necesites el statblock completo con ataques y rasgos. " +
      "Si no hay resultados, devuelve `hintEs` con el término más parecido: corregí la consulta en vez de improvisar la regla.",
    inputSchema: z
      .object({
        query: z.string().trim().min(1).optional(),
        index: z.string().trim().min(1).optional(),
        category: z
          .enum(["condition", "skill", "equipment", "spell", "monster"])
          .optional(),
        mode: z.enum(["summary", "full"]).optional(),
        limit: z.number().int().min(1).max(15).optional(),
        reason: z.string().trim().max(500).optional(),
      })
      .strict(),
    execute: async (input): Promise<LookupRulesToolOutput> => {
      const limit = input.limit ?? 5;
      const mode = input.mode === "full" ? "full" : "summary";
      const query = (input.query ?? input.index ?? "").trim();

      if (!query) {
        return {
          ok: false,
          results: [],
          hintEs: "Indicá `query` o `index` para consultar las reglas.",
        };
      }

      // El bestiario de campaña sale del pack activo; `@dungeons/srd` usa el pack
      // built-in como default cuando no se le pasa nada (PACK-03).
      const detailed = lookupRulesDetailed(
        {
          query,
          category: input.category,
          limit,
          mode,
          ...(input.index ? { index: input.index } : {}),
        },
        rt.adventurePack
          ? { campaignCreatures: rt.adventurePack.bestiary }
          : {},
      );

      const hintEs = detailed.results.length === 0 ? detailed.hintEs : undefined;
      if (hintEs) {
        logServerEvent({
          requestId: rt.requestId ?? "tool:lookup_rules",
          route: "tool/lookup_rules",
          event: "lookup_rules_miss",
          detail: truncate(
            `${query}${input.index ? ` [index:${input.index}]` : ""}`,
            200,
          ),
        });
      }

      return {
        ok: true,
        results: detailed.results.slice(0, limit),
        ...(hintEs ? { hintEs } : {}),
      };
    },
  });
}

import { lookupRulesDetailed } from "@dungeons/srd";
import type { AdventurePack } from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { LookupRulesToolOutput } from "@/agent/types";
import { logServerEvent } from "@/lib/observability/logger";
import type { DmToolRuntime } from "./runtime";

type LookupEntry = LookupRulesToolOutput["results"][number];

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

function campaignCreatureEntry(
  creature: AdventurePack["bestiary"][number],
  mode: "summary" | "full",
): LookupEntry {
  const attacks = creature.attacks
    .map(
      (a) =>
        `${a.nameEs} (${a.kind === "ranged" ? "a distancia" : "cuerpo a cuerpo"} +${a.attackBonus}, ${a.damageDice} ${a.damageType})`,
    )
    .join("; ");
  const summary = `CR ${creature.cr} · CA ${creature.ac} · PG ${creature.hp} · ${creature.speedTextEs}. Ataques: ${attacks}.${creature.traitsEs.length > 0 ? ` ${creature.traitsEs.join(" ")}` : ""}`;
  return {
    category: "monster",
    index: creature.id,
    name: creature.nameEs,
    nameEs: creature.nameEs,
    summaryEs: truncate(summary, 260),
    ...(mode === "full"
      ? {
          detailsEs: truncate(
            [summary, creature.traitsEs.length > 0 ? `Rasgos: ${creature.traitsEs.join(" ")}` : ""]
              .filter(Boolean)
              .join(" "),
            1600,
          ),
        }
      : {}),
    rulesetVersion: "5.2.1",
  };
}

/** Bestiario del pack: por id exacto o por tokens (AND) sobre nombre y rasgos. */
function matchBestiaryEntries(
  pack: AdventurePack | undefined,
  query: string,
  mode: "summary" | "full",
  exactIndex?: string,
): LookupEntry[] {
  if (!pack || pack.bestiary.length === 0) return [];

  if (exactIndex) {
    const byId = pack.bestiary.find(
      (c) => normalize(c.id) === normalize(exactIndex),
    );
    return byId ? [campaignCreatureEntry(byId, mode)] : [];
  }

  const q = normalize(query);
  if (!q) return [];
  const tokens = q.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);

  return pack.bestiary
    .filter((c) => {
      const hay = normalize(
        `${c.id} ${c.nameEs} ${c.traitsEs.join(" ")}`,
      );
      if (hay.includes(q)) return true;
      return tokens.length > 0 && tokens.every((t) => hay.includes(t));
    })
    .map((c) => campaignCreatureEntry(c, mode));
}

export function createLookupRulesTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Consulta reglas vigentes SRD 5.2.1 en español o inglés (condiciones, habilidades, equipo, conjuros y bestiario). " +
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

      const localMonsters =
        (!input.category || input.category === "monster") && input.index
          ? matchBestiaryEntries(rt.adventurePack, query, mode, input.index)
          : !input.category || input.category === "monster"
            ? matchBestiaryEntries(rt.adventurePack, query, mode)
            : [];

      const detailed = lookupRulesDetailed({
        query,
        category: input.category,
        limit,
        mode,
        ...(input.index ? { index: input.index } : {}),
      });

      const seen = new Set(localMonsters.map((m) => m.index));
      const results = [
        ...localMonsters,
        ...detailed.results.filter((r) => !seen.has(r.index)),
      ].slice(0, limit);

      const hintEs = results.length === 0 ? detailed.hintEs : undefined;
      if (hintEs) {
        logServerEvent({
          requestId: rt.requestId ?? "tool:lookup_rules",
          route: "tool/lookup_rules",
          event: "lookup_rules_miss",
          detail: truncate(`${query}${input.index ? ` [index:${input.index}]` : ""}`, 200),
        });
      }

      return {
        ok: true,
        results,
        ...(hintEs ? { hintEs } : {}),
      };
    },
  });
}

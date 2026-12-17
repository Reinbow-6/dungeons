import {
  AGUAS_QUIETAS_PACK,
  getAbilityModifier,
  startCombat,
  type AdventureCreature,
  type CombatEnemyDefinition,
} from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { CombatStartToolOutput } from "@/agent/types";
import { commitToolEvent, type DmToolRuntime } from "./runtime";

function slugifyAttackId(nameEs: string): string {
  return nameEs
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Parses creature speed text in meters (`9 m`, `7,5 m`) or feet (`30 pies`, `40 ft`)
 * into integer feet, defaulting to 30 ft when unrecognized.
 */
export function parseSpeedFeet(speedTextEs: string): number {
  const meterMatch = /\b(\d+(?:[.,]\d+)?)\s*m\b/i.exec(speedTextEs);
  if (meterMatch) {
    const meters = Number(meterMatch[1]!.replace(",", "."));
    if (Number.isFinite(meters) && meters >= 0) {
      return Math.round(meters / 1.5) * 5;
    }
  }
  const feetMatch = /\b(\d+)\s*(?:ft|pies)\b/i.exec(speedTextEs);
  if (feetMatch) {
    const feet = Number(feetMatch[1]);
    if (Number.isFinite(feet) && feet >= 0) {
      return Math.trunc(feet);
    }
  }
  return 30;
}

/**
 * El bestiario de campaña sale del AdventurePack activo (PACK-03): el pack es la
 * única fuente. Sin pack cargado se usa el built-in de Aguas Quietas, que también
 * es un pack, no una lista paralela.
 */
function bestiaryFor(rt: DmToolRuntime): readonly AdventureCreature[] {
  return rt.adventurePack?.bestiary ?? AGUAS_QUIETAS_PACK.bestiary;
}

function resolveCampaignCreature(
  rt: DmToolRuntime,
  creatureId: string,
): AdventureCreature | null {
  return bestiaryFor(rt).find((c) => c.id === creatureId) ?? null;
}

export function createCombatStartTool(rt: DmToolRuntime) {
  const allowedIds = bestiaryFor(rt).map((c) => c.id);
  const creatureIdSchema =
    allowedIds.length > 0
      ? z.enum(allowedIds as [string, ...string[]])
      : z.string().min(1);

  return tool({
    description:
      "Inicia un encuentro de combate tirando iniciativa para los PJs y criaturas oficiales del bestiario de la campaña actual (PG, CA y ataques declarados en el módulo; prohibido inventar estadísticas).",
    inputSchema: z
      .object({
        sceneId: z.string().min(1),
        enemies: z
          .array(
            z
              .object({
                creatureId: creatureIdSchema,
                count: z.number().int().min(1).max(6),
              })
              .strict(),
          )
          .min(1)
          .max(6),
      })
      .strict(),
    execute: async (input): Promise<CombatStartToolOutput> => {
      const totalEnemies = input.enemies.reduce(
        (sum, group) => sum + group.count,
        0,
      );
      if (totalEnemies > 12) {
        return {
          ok: false,
          messageEs:
            "Demasiados enemigos en un solo encuentro (máximo permitido: 12).",
        };
      }

      const totalsByCreature = new Map<string, number>();
      for (const group of input.enemies) {
        totalsByCreature.set(
          group.creatureId,
          (totalsByCreature.get(group.creatureId) ?? 0) + group.count,
        );
      }

      const indexByCreature = new Map<string, number>();
      const resolvedEnemies: CombatEnemyDefinition[] = [];

      for (const group of input.enemies) {
        const statBlock = resolveCampaignCreature(rt, group.creatureId);
        if (!statBlock) {
          const validIds = (rt.adventurePack?.bestiary ?? [])
            .map((c) => c.id)
            .join(", ");
          return {
            ok: false,
            messageEs: `Criatura desconocida en el bestiario de la campaña: "${group.creatureId}".${validIds ? ` Válidas: ${validIds}.` : ""}`,
          };
        }

        const totalOfKind = totalsByCreature.get(group.creatureId) ?? 1;
        const dexMod = getAbilityModifier(statBlock.abilities.dex);
        const speed = parseSpeedFeet(statBlock.speedTextEs);
        const attacks = statBlock.attacks.map((atk, idx) => ({
          id: slugifyAttackId(atk.nameEs) || `ataque_${idx + 1}`,
          nameEs: atk.nameEs,
          attackBonus: atk.attackBonus,
          damageDice: atk.damageDice,
          damageType: atk.damageType,
        }));

        for (let i = 0; i < group.count; i += 1) {
          const nextNum = (indexByCreature.get(group.creatureId) ?? 0) + 1;
          indexByCreature.set(group.creatureId, nextNum);

          const id =
            totalOfKind === 1
              ? statBlock.id
              : `${statBlock.id}_${nextNum}`;
          const name =
            totalOfKind === 1
              ? statBlock.nameEs
              : `${statBlock.nameEs} #${nextNum}`;

          resolvedEnemies.push({
            id,
            name,
            creatureId: statBlock.id,
            hp: statBlock.hp,
            ac: statBlock.ac,
            speed,
            dexMod,
            abilities: { ...statBlock.abilities },
            attacks,
            vulnerabilities: [...statBlock.vulnerabilities],
            immunities: [...statBlock.immunities],
            ...(statBlock.resistances && statBlock.resistances.length > 0
              ? { resistances: [...statBlock.resistances] }
              : {}),
          });
        }
      }

      const state = rt.getState();
      const res = startCombat(
        state,
        {
          sceneId: input.sceneId,
          enemies: resolvedEnemies,
        },
        {
          rng: rt.rng,
          createId: rt.createId,
          now: rt.now,
        },
      );

      if (!res.ok) {
        return { ok: false, messageEs: res.messageEs };
      }

      const staleErr = await commitToolEvent(rt, res.event, res.nextState);
      if (staleErr) return staleErr;

      const pendingManualInitiatives = Object.values(state.characters)
        .filter((c) => c.hp.current > 0 && c.rollAuthority === "player-declared")
        .map((c) => ({ id: c.id, name: c.name }));

      const messageEs =
        pendingManualInitiatives.length > 0
          ? `Combate iniciado (Ronda ${res.combat.round}). Personajes en modo Manual pendientes de iniciativa física: ${pendingManualInitiatives.map((p) => `${p.name} (${p.id})`).join(", ")}. Llamá AHORA a declare_check con purpose: "initiative" para cada uno ANTES de resolver ningún turno.`
          : `Combate iniciado (Ronda ${res.combat.round}). Comienza el turno de ${res.activeCombatant.name} (iniciativa ${res.activeCombatant.initiative}).`;

      return {
        ok: true,
        messageEs,
        round: res.combat.round,
        ...(pendingManualInitiatives.length > 0
          ? { pendingManualInitiatives }
          : {}),
        activeCombatant: {
          id: res.activeCombatant.id,
          name: res.activeCombatant.name,
          kind: res.activeCombatant.kind,
          initiative: res.activeCombatant.initiative,
        },
        initiativeOrder: res.combat.combatants.map((c) => ({
          id: c.id,
          name: c.name,
          kind: c.kind,
          initiative: c.initiative,
          hp: { ...c.hp },
          ac: c.ac,
          attacks: c.attacks.map((a) => ({ ...a })),
        })),
        seq: res.event.seq,
      };
    },
  });
}

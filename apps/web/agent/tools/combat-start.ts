import {
  AGUAS_QUIETAS_PACK,
  getAbilityModifier,
  isNpcPresentInCurrentScene,
  normalizeNpcSlug,
  parseAttackRangeFeet,
  startCombat,
  type AdventureCreature,
  type CombatEnemyDefinition,
  type NpcProfileState,
} from "@dungeons/rules";
import { getMonster } from "@dungeons/srd";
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
  let maxFeet = -1;
  const meterRegex = /\b(\d+(?:[.,]\d+)?)\s*m\b/gi;
  let meterMatch: RegExpExecArray | null;
  while ((meterMatch = meterRegex.exec(speedTextEs)) !== null) {
    const meters = Number(meterMatch[1]!.replace(",", "."));
    if (Number.isFinite(meters) && meters >= 0) {
      maxFeet = Math.max(maxFeet, Math.round(meters / 1.5) * 5);
    }
  }
  if (maxFeet >= 0) {
    return maxFeet;
  }
  const feetRegex = /\b(\d+)\s*(?:ft|pies)\b/gi;
  let feetMatch: RegExpExecArray | null;
  while ((feetMatch = feetRegex.exec(speedTextEs)) !== null) {
    const feet = Number(feetMatch[1]);
    if (Number.isFinite(feet) && feet >= 0) {
      maxFeet = Math.max(maxFeet, Math.trunc(feet));
    }
  }
  return maxFeet >= 0 ? maxFeet : 30;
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

function findMatchingNpc(
  npcs: Record<string, NpcProfileState>,
  statBlock: AdventureCreature,
): NpcProfileState | null {
  if (npcs[statBlock.id]) return npcs[statBlock.id]!;
  const targetIdSlug = normalizeNpcSlug(statBlock.id);
  const targetNameSlug = normalizeNpcSlug(statBlock.nameEs);
  for (const npc of Object.values(npcs)) {
    if (
      normalizeNpcSlug(npc.id) === targetIdSlug ||
      normalizeNpcSlug(npc.name) === targetNameSlug
    ) {
      return npc;
    }
  }
  return null;
}

function buildCombatDefinitions(
  rt: DmToolRuntime,
  groups: ReadonlyArray<{ creatureId: string; count: number }>,
):
  | { ok: true; definitions: CombatEnemyDefinition[] }
  | { ok: false; messageEs: string } {
  const totalsByCreature = new Map<string, number>();
  for (const group of groups) {
    totalsByCreature.set(
      group.creatureId,
      (totalsByCreature.get(group.creatureId) ?? 0) + group.count,
    );
  }

  const indexByCreature = new Map<string, number>();
  const definitions: CombatEnemyDefinition[] = [];

  for (const group of groups) {
    const statBlock = resolveCampaignCreature(rt, group.creatureId);
    if (!statBlock) {
      const validIds = bestiaryFor(rt)
        .map((c) => c.id)
        .join(", ");
      return {
        ok: false,
        messageEs: `Criatura desconocida en el bestiario de la campaña: "${group.creatureId}".${validIds ? ` Válidas: ${validIds}.` : ""}`,
      };
    }

    const totalOfKind = totalsByCreature.get(group.creatureId) ?? 1;
    const srdBase = statBlock.srdBaseIndex
      ? getMonster(statBlock.srdBaseIndex)
      : undefined;
    const dexMod = getAbilityModifier(statBlock.abilities.dex);
    const speed = parseSpeedFeet(statBlock.speedTextEs);
    const attacks = statBlock.attacks.map((atk, idx) => {
      const parsedRange = parseAttackRangeFeet(atk.rangeText, atk.kind);
      return {
        id: slugifyAttackId(atk.nameEs) || `ataque_${idx + 1}`,
        nameEs: atk.nameEs,
        kind: atk.kind,
        attackBonus: atk.attackBonus,
        damageDice: atk.damageDice,
        damageType: atk.damageType,
        ...(parsedRange.reachFeet !== undefined
          ? { reachFeet: parsedRange.reachFeet }
          : {}),
        ...(parsedRange.rangeFeet !== undefined
          ? { rangeFeet: parsedRange.rangeFeet }
          : {}),
        ...(parsedRange.longRangeFeet !== undefined
          ? { longRangeFeet: parsedRange.longRangeFeet }
          : {}),
      };
    });

    const mergedSavingThrows = {
      ...(srdBase?.savingThrows ?? {}),
      ...(statBlock.savingThrows ?? {}),
    };
    const mergedSkills = {
      ...(srdBase?.skills ?? {}),
      ...(statBlock.skills ?? {}),
    };
    const creatureType = statBlock.creatureType ?? srdBase?.type;
    const vulnerabilities =
      statBlock.vulnerabilities.length > 0
        ? [...statBlock.vulnerabilities]
        : [...(srdBase?.damageVulnerabilities ?? [])];
    const immunities =
      statBlock.immunities.length > 0
        ? [...statBlock.immunities]
        : [...(srdBase?.damageImmunities ?? [])];
    const resistances =
      statBlock.resistances && statBlock.resistances.length > 0
        ? [...statBlock.resistances]
        : [...(srdBase?.damageResistances ?? [])];
    const conditionImmunities =
      statBlock.conditionImmunities && statBlock.conditionImmunities.length > 0
        ? [...statBlock.conditionImmunities]
        : [...(srdBase?.conditionImmunities ?? [])];

    for (let i = 0; i < group.count; i += 1) {
      const nextNum = (indexByCreature.get(group.creatureId) ?? 0) + 1;
      indexByCreature.set(group.creatureId, nextNum);

      const id =
        totalOfKind === 1 ? statBlock.id : `${statBlock.id}_${nextNum}`;
      const name =
        totalOfKind === 1
          ? statBlock.nameEs
          : `${statBlock.nameEs} #${nextNum}`;

      definitions.push({
        id,
        name,
        creatureId: statBlock.id,
        ...(creatureType ? { creatureType: creatureType.toLowerCase() } : {}),
        ...(statBlock.cr !== undefined ? { cr: statBlock.cr } : {}),
        ...(srdBase?.xp !== undefined ? { xp: srdBase.xp } : {}),
        hp: statBlock.hp,
        ac: statBlock.ac,
        speed,
        dexMod,
        abilities: { ...statBlock.abilities },
        ...(Object.keys(mergedSavingThrows).length > 0
          ? { savingThrows: mergedSavingThrows }
          : {}),
        ...(Object.keys(mergedSkills).length > 0 ? { skills: mergedSkills } : {}),
        attacks,
        ...(statBlock.attacksPerAction !== undefined
          ? { attacksPerAction: statBlock.attacksPerAction }
          : {}),
        vulnerabilities,
        immunities,
        ...(resistances.length > 0 ? { resistances } : {}),
        ...(conditionImmunities.length > 0 ? { conditionImmunities } : {}),
        ...(statBlock.traitsEs.length > 0
          ? { traitsEs: [...statBlock.traitsEs] }
          : {}),
      });
    }
  }

  return { ok: true, definitions };
}

export function createCombatStartTool(rt: DmToolRuntime) {
  const allowedIds = bestiaryFor(rt).map((c) => c.id);
  const creatureIdSchema =
    allowedIds.length > 0
      ? z.enum(allowedIds as [string, ...string[]])
      : z.string().min(1);

  return tool({
    description:
      "Inicia un encuentro de combate tirando iniciativa para los PJs, criaturas enemigas oficiales del bestiario y opcionalmente NPCs aliados que tengan su propio statblock en el bestiario, estén en disposición friendly y presentes en la escena actual (prohibido inventar estadísticas o incluir civiles sin statblock).",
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
        allies: z
          .array(
            z
              .object({
                creatureId: creatureIdSchema,
                count: z.number().int().min(1).max(4),
              })
              .strict(),
          )
          .max(4)
          .optional(),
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

      const allyGroups = input.allies ?? [];
      const totalAllies = allyGroups.reduce(
        (sum, group) => sum + group.count,
        0,
      );
      if (totalAllies > 6) {
        return {
          ok: false,
          messageEs:
            "Demasiados aliados en un solo encuentro (máximo permitido: 6).",
        };
      }

      const enemyIds = new Set(input.enemies.map((g) => g.creatureId));
      for (const group of allyGroups) {
        if (enemyIds.has(group.creatureId)) {
          return {
            ok: false,
            messageEs: `La criatura "${group.creatureId}" no puede figurar a la vez como enemiga y aliada.`,
          };
        }
      }

      const state = rt.getState();
      const stateAtScene = { ...state, sceneId: input.sceneId };
      for (const group of allyGroups) {
        const statBlock = resolveCampaignCreature(rt, group.creatureId);
        if (!statBlock) {
          return {
            ok: false,
            messageEs: `El aliado "${group.creatureId}" no tiene statblock propio en el bestiario de la campaña.`,
          };
        }
        const npc = findMatchingNpc(state.npcs ?? {}, statBlock);
        if (!npc) {
          return {
            ok: false,
            messageEs: `"${statBlock.nameEs}" no es un NPC aliado activo en la campaña; solo pueden sumarse como aliados NPCs registrados con disposición amistosa y presentes en escena.`,
          };
        }
        if (npc.disposition !== "friendly") {
          return {
            ok: false,
            messageEs: `"${npc.name}" tiene disposición "${npc.disposition}" (no es aliado/friendly) y no puede entrar al combate del lado del grupo.`,
          };
        }
        if (!isNpcPresentInCurrentScene(npc, stateAtScene, rt.adventurePack)) {
          return {
            ok: false,
            messageEs: `"${npc.name}" no está presente en la escena actual ("${input.sceneId}") y no puede sumarse al combate.`,
          };
        }
      }

      const enemiesBuilt = buildCombatDefinitions(rt, input.enemies);
      if (!enemiesBuilt.ok) return enemiesBuilt;

      const alliesBuilt =
        allyGroups.length > 0
          ? buildCombatDefinitions(rt, allyGroups)
          : { ok: true as const, definitions: [] as CombatEnemyDefinition[] };
      if (!alliesBuilt.ok) return alliesBuilt;

      const res = startCombat(
        state,
        {
          sceneId: input.sceneId,
          enemies: enemiesBuilt.definitions,
          ...(alliesBuilt.definitions.length > 0
            ? { allies: alliesBuilt.definitions }
            : {}),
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
          attacksPerAction: c.attacksPerAction ?? 1,
          attacksRemaining: c.attacksRemaining ?? c.attacksPerAction ?? 1,
        })),
        seq: res.event.seq,
      };
    },
  });
}

import {
  CORE_SPELLS_521,
  parseGridCoord,
  resolveCastSpell,
} from "@dungeons/rules";
import { resolveSpellQuery, spellDisplayName } from "@dungeons/srd";
import { tool } from "ai";
import { z } from "zod";

import type { CastSpellToolOutput } from "@/agent/types";
import { isStaleSeqError } from "@/lib/game/store";
import { RollModeZod, type DmToolRuntime } from "./runtime";

function parseSpellRangeFeet(rangeText: string | undefined): number | undefined {
  if (!rangeText) return undefined;
  const lower = rangeText.trim().toLowerCase();
  if (lower.startsWith("self") || lower.startsWith("personal")) return 0;
  if (lower.startsWith("touch") || lower.startsWith("toque")) return 5;
  const milesMatch = /(\d+)\s*mile/i.exec(lower);
  if (milesMatch) return Number(milesMatch[1]) * 5280;
  const feetMatch = /(\d+)\s*(?:ft|feet|foot|pies)/i.exec(lower);
  if (feetMatch) return Number(feetMatch[1]);
  const meterMatch = /(\d+(?:[.,]\d+)?)\s*m\b/i.exec(lower);
  if (meterMatch) {
    return Math.round(Number(meterMatch[1]!.replace(",", ".")) / 1.5) * 5;
  }
  return undefined;
}

export function createCastSpellTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Lanza un conjuro 5e SRD 5.2.1 de forma determinista: valida y descuenta spellSlots (si nivel >= 1), gestiona concentración y resuelve ataques mágicos, salvaciones, auto-impacto o curación. Nunca inventes números de daño ni CD.",
    inputSchema: z
      .object({
        sceneId: z.string().min(1),
        casterId: z.string().min(1),
        spellId: z
          .string()
          .min(1)
          .describe(
            "Slug SRD del conjuro en minúsculas (p. ej. fire-bolt, guiding-bolt, magic-missile, cure-wounds, healing-word, sacred-flame, burning-hands, bless, shield, sleep).",
          ),
        slotLevel: z.number().int().min(0).max(9).optional(),
        targetId: z.string().min(1).optional(),
        targetIds: z
          .array(z.string().min(1))
          .min(1)
          .max(12)
          .optional()
          .describe(
            "Varios objetivos elegidos (AoE sin grilla, Auxilio/Bendición/Perdición, o reparto 1:1 de rayos/proyectiles permitiendo repetir IDs). Usar targetIds en vez de targetId.",
          ),
        aoeCoord: z
          .string()
          .min(2)
          .max(4)
          .optional()
          .describe(
            "Coordenada de origen del área de efecto en la grilla táctica (p. ej. 'E4') para conjuros AoE (burning-hands, thunderwave, sleep, faerie-fire, entangle, acid-splash).",
          ),
        aoeDirectionCoord: z
          .string()
          .min(2)
          .max(4)
          .optional()
          .describe(
            "Coordenada hacia la que apunta un cono o línea en la grilla táctica (p. ej. 'G4'). Requiere aoeCoord.",
          ),
        actionCost: z
          .enum(["action", "bonus_action", "reaction"])
          .optional(),
        asRitual: z
          .boolean()
          .optional()
          .describe(
            "Si es true y el conjuro es Ritual fuera de combate, lo lanza sin gastar espacio de conjuro.",
          ),
        mode: RollModeZod.optional(),
      })
      .strict(),
    execute: async (input): Promise<CastSpellToolOutput> => {
      const state = rt.getState();
      const caster = state.characters[input.casterId];
      const resolved = resolveSpellQuery(input.spellId, caster?.knownSpells);

      if (!resolved.ok) {
        let messageEs = `No se reconoce el conjuro "${input.spellId}".`;
        if (resolved.reason === "ambiguous" && resolved.suggestions.length > 0) {
          messageEs = `El nombre "${input.spellId}" coincide con varios conjuros: ${resolved.suggestions.map((s) => `«${s.nameEs}»`).join(", ")}. Especificá cuál querés lanzar.`;
        } else if (resolved.suggestions.length > 0) {
          const top = resolved.suggestions[0]!;
          messageEs = `No se reconoce el conjuro "${input.spellId}". ¿Quisiste decir «${top.nameEs}» (${top.index})?`;
        }
        return { ok: false, code: "UNKNOWN_SPELL", messageEs };
      }

      const canonicalId = resolved.spell.index;
      if (
        caster?.knownSpells &&
        caster.knownSpells.length > 0 &&
        !caster.knownSpells.includes(canonicalId)
      ) {
        const knownDisplay = caster.knownSpells
          .map((id) => spellDisplayName(id))
          .join(", ");
        return {
          ok: false,
          code: "SPELL_NOT_KNOWN",
          messageEs: `${caster.name} no conoce «${resolved.spell.nameEs}» (te falta prepararlo o aprenderlo). Conjuros disponibles: ${knownDisplay}.`,
        };
      }

      const srdFallback = !CORE_SPELLS_521[canonicalId]
        ? resolved.spell
        : undefined;

      const coreSpec = CORE_SPELLS_521[canonicalId];
      const canonicalActionCost: "action" | "bonus_action" | "reaction" =
        coreSpec
          ? coreSpec.castingAction === "bonus_action" ||
            coreSpec.castingAction === "reaction"
            ? coreSpec.castingAction
            : "action"
          : srdFallback?.castingTime && /bonus/i.test(srdFallback.castingTime)
            ? "bonus_action"
            : srdFallback?.castingTime && /reaction/i.test(srdFallback.castingTime)
              ? "reaction"
              : (input.actionCost ?? "action");

      if (state.combat?.active && canonicalActionCost !== "reaction") {
        const activeCombatant = state.combat.combatants[state.combat.turnIndex];
        const casterCombatant = state.combat.combatants.find(
          (c) => c.actorId === input.casterId || c.id === input.casterId,
        );
        if (
          activeCombatant &&
          casterCombatant &&
          activeCombatant.id !== casterCombatant.id
        ) {
          return {
            ok: false,
            code: "NOT_ACTIVE_TURN",
            messageEs: `No es el turno de ${casterCombatant.name}: el turno activo es de ${activeCombatant.name}. Avanzá con combat_next_turn hasta su turno antes de lanzar conjuros que consumen acción o acción adicional.`,
          };
        }
      }

      const fallbackDamage = srdFallback?.damageAtSlotLevel
        ? (srdFallback.damageAtSlotLevel[
            String(input.slotLevel ?? srdFallback.level)
          ] ?? Object.values(srdFallback.damageAtSlotLevel)[0])
        : undefined;

      const { aoeCoord, aoeDirectionCoord, ...spellInput } = input;
      if (aoeDirectionCoord && !aoeCoord) {
        return {
          ok: false,
          code: "INVALID_COORD",
          messageEs: "Indicá aoeCoord junto con aoeDirectionCoord.",
        };
      }
      let aoeOrigin:
        | { origin: { x: number; y: number }; direction?: { x: number; y: number } }
        | undefined;
      if (aoeCoord) {
        const origin = parseGridCoord(aoeCoord);
        if (!origin) {
          return {
            ok: false,
            code: "INVALID_COORD",
            messageEs: `Coordenada "${aoeCoord}" inválida. Usá formato letra+número como "E4".`,
          };
        }
        let direction: { x: number; y: number } | undefined;
        if (aoeDirectionCoord) {
          const parsedDir = parseGridCoord(aoeDirectionCoord);
          if (!parsedDir) {
            return {
              ok: false,
              code: "INVALID_COORD",
              messageEs: `Coordenada de dirección "${aoeDirectionCoord}" inválida. Usá formato letra+número como "G4".`,
            };
          }
          direction = parsedDir;
        }
        aoeOrigin = { origin, ...(direction ? { direction } : {}) };
      }

      const res = resolveCastSpell(
        state,
        {
          ...spellInput,
          spellId: canonicalId,
          actionCost: canonicalActionCost,
          ...(aoeOrigin ? { aoeOrigin } : {}),
          ...(srdFallback
            ? {
                spellMetaFallback: {
                  id: srdFallback.index,
                  nameEs: spellDisplayName(canonicalId),
                  level: srdFallback.level,
                  concentration: srdFallback.concentration,
                  castingTime: srdFallback.castingTime,
                  attackType: srdFallback.attackType,
                  damageType: srdFallback.damageType,
                  damageDice: fallbackDamage ?? null,
                  ...(parseSpellRangeFeet(srdFallback.range) !== undefined
                    ? { rangeFeet: parseSpellRangeFeet(srdFallback.range) }
                    : {}),
                  ritual: srdFallback.ritual,
                },
              }
            : {}),
        },
        {
          rng: rt.rng,
          createId: rt.createId,
          now: rt.now,
        },
      );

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
          return { ok: false, code: "STALE_SEQ", messageEs: err.message };
        }
        throw err;
      }

      const parts: string[] = [
        `${res.spellNameEs}${res.castAsRitual ? " (Ritual)" : res.slotLevelUsed > 0 ? ` (Nv.${res.slotLevelUsed})` : " (Truco)"}`,
      ];
      const hasMultiTargets = Boolean(res.targets && res.targets.length > 0);
      if (hasMultiTargets && res.targets) {
        if (res.rawDamage !== undefined && res.rawDamage > 0 && res.targets.some((t) => t.savingThrow)) {
          parts.push(
            `daño base ${res.rawDamage} ${res.damageType ?? ""}`.trim(),
          );
        }
        const targetSummaries = res.targets.map((t) => {
          const bits: string[] = [t.targetName];
          if (t.attackRoll) {
            bits.push(
              t.attackRoll.hit
                ? t.attackRoll.isCritical
                  ? `CRÍTICO (${t.attackRoll.total} vs CA ${t.attackRoll.targetAc})`
                  : `impacto (${t.attackRoll.total} vs CA ${t.attackRoll.targetAc})`
                : `fallo (${t.attackRoll.total} vs CA ${t.attackRoll.targetAc})`,
            );
          }
          if (t.savingThrow) {
            bits.push(
              `salv. ${t.savingThrow.ability.toUpperCase()} ${t.savingThrow.total}/${t.savingThrow.dc} ${t.savingThrow.saved ? "superada" : "fallida"}`,
            );
          }
          if (t.damageApplied !== undefined && t.damageApplied > 0) {
            bits.push(`-${t.damageApplied} PG`);
          }
          if (t.conditionApplied) {
            bits.push(`condición: ${t.conditionApplied}`);
          }
          if (t.hpAfter <= 0 && t.hpBefore > 0) {
            bits.push("¡derrotado!");
          }
          return bits.join(" ");
        });
        parts.push(
          `Objetivos (${res.targets.length}): ${targetSummaries.join(" | ")}`,
        );
      } else {
        if (res.beamAttacks && res.beamAttacks.length > 1) {
          const beamLabel = res.beamAttacks
            .map((b, i) => {
              const outcome = b.hit
                ? b.isCritical
                  ? "CRÍTICO"
                  : "impacto"
                : "fallo";
              return `rayo ${i + 1}: ${outcome} (${b.total} vs CA ${res.attackRoll?.targetAc ?? "?"})`;
            })
            .join(", ");
          parts.push(beamLabel);
        } else if (res.attackRoll) {
          parts.push(
            res.attackRoll.hit
              ? `${res.attackRoll.isCritical ? "CRÍTICO" : "Impacto"} (${res.attackRoll.total} vs CA ${res.attackRoll.targetAc})`
              : `Fallo (${res.attackRoll.total} vs CA ${res.attackRoll.targetAc})`,
          );
        }
        if (res.savingThrow) {
          parts.push(
            `Salvación ${res.savingThrow.ability.toUpperCase()} ${res.savingThrow.total} vs CD ${res.savingThrow.dc} (${res.savingThrow.saved ? "superada" : "fallida"})`,
          );
        }
        if (res.damageApplied !== undefined && res.damageApplied > 0) {
          parts.push(`${res.damageApplied} daño ${res.damageType ?? ""}`.trim());
        }
      }
      if (res.healingBlocked) {
        parts.push("no recupera PG (curación bloqueada)");
      } else if (res.healingApplied !== undefined && res.healingApplied > 0) {
        parts.push(`+${res.healingApplied} PG`);
      }
      if (res.aidApplied && res.aidApplied.length > 0) {
        parts.push(
          `Auxilio: ${res.aidApplied
            .map(
              (a) =>
                `${a.targetName} ${a.hpBefore}→${a.hpAfter} PG (máx. ${a.hpMaxBefore}→${a.hpMaxAfter})`,
            )
            .join(", ")}`,
        );
      }
      const targetDefeated = hasMultiTargets
        ? res.targets!.some((t) => t.hpAfter <= 0 && t.hpBefore > 0)
        : res.targetHpAfter !== undefined
          ? res.targetHpAfter <= 0
          : undefined;
      if (!hasMultiTargets && targetDefeated) {
        parts.push("¡Derrotado!");
      }
      const combatAfter = res.nextState.combat;
      const allEnemiesDefeated = combatAfter?.active
        ? combatAfter.combatants
            .filter((c) => c.kind === "enemy")
            .every((c) => c.defeated || c.hp.current <= 0)
        : undefined;
      if (allEnemiesDefeated) {
        parts.push("Todos los enemigos han caído.");
      }
      if (res.slotPoolAfter) {
        parts.push(
          `slots Nv.${res.slotLevelUsed}: ${res.slotPoolAfter.current}/${res.slotPoolAfter.max}`,
        );
      }
      if (state.combat?.active) {
        const costLabel =
          canonicalActionCost === "bonus_action"
            ? "Acción adicional usada"
            : canonicalActionCost === "reaction"
              ? "Reacción usada"
              : "Acción usada (si terminó su turno, llamá a combat_next_turn)";
        parts.push(costLabel);
      }

      return {
        ok: true,
        messageEs: parts.join(" · "),
        spellId: res.spellId,
        spellNameEs: res.spellNameEs,
        slotLevelUsed: res.slotLevelUsed,
        kind: res.kind,
        concentration: res.concentration,
        spellAttackBonus: res.spellAttackBonus,
        spellSaveDc: res.spellSaveDc,
        targetId: res.targetId,
        targetName: res.targetName,
        ...(res.targets ? { targets: res.targets } : {}),
        ...(res.aoeCells ? { aoeCells: res.aoeCells } : {}),
        attackRoll: res.attackRoll,
        ...(res.beamAttacks ? { beamAttacks: res.beamAttacks } : {}),
        savingThrow: res.savingThrow,
        damageApplied: res.damageApplied,
        damageType: res.damageType,
        healingApplied: res.healingApplied,
        ...(res.healingBlocked ? { healingBlocked: true } : {}),
        ...(res.aidApplied ? { aidApplied: res.aidApplied } : {}),
        targetHpAfter: res.targetHpAfter,
        ...(targetDefeated !== undefined ? { targetDefeated } : {}),
        ...(allEnemiesDefeated !== undefined ? { allEnemiesDefeated } : {}),
        slotPoolAfter: res.slotPoolAfter,
        seq: res.event.seq,
      };
    },
  });
}

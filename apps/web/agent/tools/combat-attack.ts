import { advanceCombatTurn, resolveCombatAttack } from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { CombatAttackToolOutput } from "@/agent/types";
import { commitToolEvent, RollModeZod, type DmToolRuntime } from "./runtime";

export function createCombatAttackTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Resuelve un ataque en combate 5e (tirada 1d20 contra CA, críticos nat 20 / pifias nat 1, dados de daño, vulnerabilidades e inmunidades). Con Ataque adicional (PJ Nv. 5+) o Multiattack, cada llamada consume un ataque de la Acción. El turno avanza automáticamente recién cuando se agotan los ataques de la Acción y el atacante ya gastó su Acción Adicional (salvo keepTurn true); si la Acción Adicional sigue disponible, el turno queda abierto para usarla o cerrarlo con combat_next_turn. En modo híbrido, para ataques de PJs usá declare_check con purpose: 'attack'.",
    inputSchema: z
      .object({
        sceneId: z.string().min(1),
        attackerId: z.string().min(1),
        targetId: z.string().min(1),
        attackId: z.string().min(1).optional(),
        actionCost: z
          .enum(["action", "bonus_action", "reaction"])
          .optional(),
        mode: RollModeZod.optional(),
        keepTurn: z.boolean().optional(),
      })
      .strict(),
    execute: async (input): Promise<CombatAttackToolOutput> => {
      const state = rt.getState();
      const activeCombatantBefore =
        state.combat?.active ? state.combat.combatants[state.combat.turnIndex] : undefined;
      const combatant = state.combat?.combatants.find(
        (c) => c.id === input.attackerId || c.actorId === input.attackerId,
      );
      const attackerChar =
        combatant?.kind === "pc" && combatant.actorId
          ? state.characters[combatant.actorId]
          : state.characters[input.attackerId];
      if (attackerChar?.rollAuthority === "player-declared") {
        return {
          ok: false,
          code: "WRONG_MODE",
          messageEs: `El personaje "${attackerChar.name}" declara sus tiradas en modo híbrido: llamá a declare_check con purpose: "attack", targetId: "${input.targetId}"${input.attackId ? `, attackId: "${input.attackId}"` : ""} para que tire su d20 físico.`,
        };
      }

      if (
        state.combat?.active &&
        activeCombatantBefore &&
        combatant &&
        (input.actionCost ?? "action") !== "reaction" &&
        combatant.id !== activeCombatantBefore.id
      ) {
        return {
          ok: false,
          code: "NOT_ACTIVE_TURN",
          messageEs: `No es el turno de ${combatant.name}: el turno activo es de ${activeCombatantBefore.name}. Llamá primero a combat_next_turn para avanzar el turno (o usá actionCost: "reaction" solo si es un ataque de oportunidad).`,
        };
      }

      const isPendingOa =
        input.actionCost === "reaction" &&
        Boolean(
          state.combat?.pendingOpportunityAttacks?.some(
            (p) =>
              (p.attackerId === combatant?.id || p.attackerId === input.attackerId) &&
              (p.targetId === input.targetId ||
                state.combat?.combatants.find((c) => c.actorId === input.targetId)?.id === p.targetId),
          ),
        );

      const res = resolveCombatAttack(
        state,
        {
          sceneId: input.sceneId,
          attackerId: input.attackerId,
          targetId: input.targetId,
          ...(input.attackId ? { attackId: input.attackId } : {}),
          ...(input.actionCost ? { actionCost: input.actionCost } : {}),
          ...(input.mode ? { mode: input.mode } : {}),
          ...(isPendingOa ? { isOpportunityAttack: true } : {}),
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

      let messageEs: string;
      if (!res.hit) {
        messageEs = res.isCriticalMiss
          ? `${res.attackerName} falla críticamente (1 natural) con ${res.attackNameEs} contra ${res.targetName}.`
          : `${res.attackerName} falla con ${res.attackNameEs} (${res.attackTotal} vs CA ${res.targetAc}) contra ${res.targetName}.`;
      } else {
        const critTag = res.isCritical ? " ¡IMPACTO CRÍTICO!" : "";
        const relTag =
          res.damageRelation === "vulnerable"
            ? " (vulnerable ×2)"
            : res.damageRelation === "resistant"
              ? " (resistente ÷2)"
              : res.damageRelation === "immune"
                ? " (inmune: 0 daño)"
                : "";
        const concTag = res.concentrationCheck
          ? res.concentrationCheck.maintained
            ? ` [Mantiene concentración en ${res.concentrationCheck.spell}]`
            : ` [¡Pierde concentración en ${res.concentrationCheck.spell}!]`
          : "";
        const sneakTag = res.sneakAttackApplied
          ? ` [Ataque furtivo +${res.sneakAttackApplied.total} (${res.sneakAttackApplied.dice})]`
          : "";
        const defeatedTag = res.targetDefeated ? " ¡Derrotado!" : "";
        messageEs = `${res.attackerName} impacta con ${res.attackNameEs} (${res.attackTotal} vs CA ${res.targetAc})${critTag} e inflige ${res.damageApplied} de daño (${res.damageType})${relTag}${sneakTag} a ${res.targetName} (${res.targetHpAfter} PG restantes).${defeatedTag}${concTag}`;
      }

      const attackerAfter = res.combat.combatants.find(
        (c) => c.id === res.attackerId || c.actorId === res.attackerId,
      );
      const attackerIsPc = attackerAfter?.kind === "pc";
      const actionInProgress =
        res.attacksRemaining > 0 && attackerAfter?.actionUsed === false;
      if (actionInProgress) {
        messageEs += ` · Quedan ${res.attacksRemaining} ataque(s) de esta Acción (Ataque adicional/Multiattack): resolvelos con combat_attack en el mismo turno antes de avanzar.`;
      }
      const bonusActionPending =
        attackerIsPc &&
        attackerAfter !== undefined &&
        res.attacksRemaining <= 0 &&
        attackerAfter.actionUsed === true &&
        attackerAfter.bonusActionUsed === false;
      if (
        bonusActionPending &&
        (input.actionCost ?? "action") === "action"
      ) {
        messageEs += ` · Acción agotada; queda la Acción Adicional: usala si el jugador la declara (heal, cast_spell, use_feature o un ataque con actionCost bonus_action) o cerrá el turno con combat_next_turn.`;
      }

      let nextActiveCombatantName: string | undefined;
      let turnAutoAdvanced = false;
      if (
        !input.keepTurn &&
        ((input.actionCost ?? "action") === "action" ||
          input.actionCost === "bonus_action") &&
        res.attacksRemaining <= 0 &&
        attackerAfter?.actionUsed === true &&
        (!attackerIsPc || attackerAfter?.bonusActionUsed === true) &&
        res.combat.active &&
        !res.allEnemiesDefeated &&
        !res.allPcsDefeated &&
        activeCombatantBefore?.id === res.attackerId
      ) {
        const turnRes = advanceCombatTurn(
          res.nextState,
          { sceneId: input.sceneId },
          {
            rng: rt.rng,
            createId: rt.createId,
            now: rt.now,
          },
        );
        if (turnRes.ok) {
          const turnStale = await commitToolEvent(
            rt,
            turnRes.event,
            turnRes.nextState,
          );
          if (!turnStale) {
            nextActiveCombatantName = turnRes.activeCombatant.name;
            turnAutoAdvanced = true;
            messageEs += ` · Siguiente turno: ${turnRes.activeCombatant.name} (Ronda ${turnRes.round}).${turnRes.activeCombatant.kind !== "pc" ? " Es turno de un NPC/enemigo: resolvelo AHORA antes de cerrar tu respuesta." : ""}`;
          }
        }
      }

      return {
        ok: true,
        messageEs,
        attackerId: res.attackerId,
        attackerName: res.attackerName,
        targetId: res.targetId,
        targetName: res.targetName,
        attackId: res.attackId,
        attackNameEs: res.attackNameEs,
        attackRolls: res.attackRolls,
        naturalRoll: res.naturalRoll,
        attackBonus: res.attackBonus,
        ...(res.attackBreakdown ? { attackBreakdown: res.attackBreakdown } : {}),
        attackTotal: res.attackTotal,
        targetBaseAc: res.targetBaseAc,
        targetAc: res.targetAc,
        ...(res.acBreakdown ? { acBreakdown: res.acBreakdown } : {}),
        hit: res.hit,
        isCritical: res.isCritical,
        isCriticalMiss: res.isCriticalMiss,
        attacksPerAction: res.attacksPerAction,
        attacksRemaining: res.attacksRemaining,
        damageType: res.damageType,
        damageExpressionUsed: res.damageExpressionUsed,
        damageRolls: res.damageRolls,
        rawDamage: res.rawDamage,
        damageRelation: res.damageRelation,
        damageApplied: res.damageApplied,
        targetHpBefore: res.targetHpBefore,
        targetHpAfter: res.targetHpAfter,
        targetDefeated: res.targetDefeated,
        allEnemiesDefeated: res.allEnemiesDefeated,
        allPcsDefeated: res.allPcsDefeated,
        ...(nextActiveCombatantName
          ? { nextActiveCombatantName, turnAutoAdvanced }
          : {}),
        ...(res.concentrationCheck
          ? { concentrationCheck: res.concentrationCheck }
          : {}),
        seq: res.event.seq,
      };
    },
  });
}

import { advanceCombatTurn, resolveCombatAction } from "@dungeons/rules";
import { tool } from "ai";
import { z } from "zod";

import type { CombatActionToolOutput } from "@/agent/types";
import { commitToolEvent, type DmToolRuntime } from "./runtime";

export function createCombatActionTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Resuelve una acción estándar de combate SRD 5.2.1 (dodge/Esquivar, dash/Correr, disengage/Retirarse, help/Ayudar, hide/Esconderse, ready/Preparar, grapple/Agarrar, shove/Empujar-Derribar) consumiendo la economía de acciones y aplicando efectos/condiciones deterministas.",
    inputSchema: z
      .object({
        sceneId: z.string().min(1),
        actorId: z.string().min(1),
        action: z.enum([
          "dodge",
          "dash",
          "disengage",
          "help",
          "hide",
          "ready",
          "grapple",
          "shove",
        ]),
        targetId: z.string().min(1).optional(),
        actionCost: z
          .enum(["action", "bonus_action", "reaction", "free"])
          .optional(),
        helpKind: z.enum(["attack", "ability_check"]).optional(),
        dc: z.number().int().min(1).max(40).optional(),
        readyTriggerEs: z.string().trim().min(1).max(200).optional(),
        shoveMode: z.enum(["prone", "push"]).optional(),
        saveAbility: z.enum(["str", "dex"]).optional(),
        keepTurn: z.boolean().optional(),
        reason: z.string().trim().max(500).optional(),
      })
      .strict(),
    execute: async (input): Promise<CombatActionToolOutput> => {
      const state = rt.getState();
      const activeCombatantBefore = state.combat?.active
        ? state.combat.combatants[state.combat.turnIndex]
        : undefined;
      const combatant = state.combat?.combatants.find(
        (c) => c.id === input.actorId || c.actorId === input.actorId,
      );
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
          messageEs: `No es el turno de ${combatant.name}: el turno activo es de ${activeCombatantBefore.name}. Llamá primero a combat_next_turn.`,
        };
      }

      const res = resolveCombatAction(
        state,
        {
          sceneId: input.sceneId,
          actorId: input.actorId,
          action: input.action,
          ...(input.targetId ? { targetId: input.targetId } : {}),
          ...(input.actionCost ? { actionCost: input.actionCost } : {}),
          ...(input.helpKind ? { helpKind: input.helpKind } : {}),
          ...(input.dc !== undefined ? { dc: input.dc } : {}),
          ...(input.readyTriggerEs ? { readyTriggerEs: input.readyTriggerEs } : {}),
          ...(input.shoveMode ? { shoveMode: input.shoveMode } : {}),
          ...(input.saveAbility ? { saveAbility: input.saveAbility } : {}),
          ...(input.reason ? { reason: input.reason } : {}),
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

      const staleErr = await commitToolEvent(rt, res.event, res.nextState);
      if (staleErr) return staleErr;

      let messageEs = res.summaryEs;
      const actorAfter = res.combat.combatants.find(
        (c) => c.id === res.actorId || c.actorId === res.actorId,
      );
      const actorIsPc = actorAfter?.kind === "pc";
      const remainingAttacks = res.attacksRemaining;
      if (remainingAttacks > 0 && actorAfter?.actionUsed === false) {
        messageEs += ` · Quedan ${remainingAttacks} ataque(s) de esta Acción (Ataque adicional/Multiattack): resolvelos antes de avanzar.`;
      }
      const bonusActionPending =
        actorIsPc &&
        actorAfter !== undefined &&
        remainingAttacks <= 0 &&
        actorAfter.actionUsed === true &&
        actorAfter.bonusActionUsed === false;
      if (
        bonusActionPending &&
        (input.actionCost ?? "action") === "action"
      ) {
        messageEs +=
          " · Acción agotada; queda la Acción Adicional: usala si el jugador la declara o cerrá el turno con combat_next_turn.";
      }

      let nextActiveCombatantName: string | undefined;
      let turnAutoAdvanced = false;
      if (
        !input.keepTurn &&
        ((input.actionCost ?? "action") === "action" ||
          input.actionCost === "bonus_action") &&
        remainingAttacks <= 0 &&
        actorAfter?.actionUsed === true &&
        (!actorIsPc || actorAfter?.bonusActionUsed === true) &&
        res.combat.active &&
        activeCombatantBefore?.id === res.actorId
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
            messageEs += ` · Siguiente turno: ${turnRes.activeCombatant.name} (Ronda ${turnRes.round}).${turnRes.activeCombatant.kind !== "pc" ? " Es turno de un NPC/enemigo: resolvelo AHORA." : ""}`;
          }
        }
      }

      return {
        ok: true,
        messageEs,
        action: res.action,
        actorId: res.actorId,
        actorName: res.actorName,
        ...(res.targetId ? { targetId: res.targetId } : {}),
        ...(res.targetName ? { targetName: res.targetName } : {}),
        ...(res.movementAddedFeet !== undefined
          ? { movementAddedFeet: res.movementAddedFeet }
          : {}),
        ...(res.movementRemainingAfter !== undefined
          ? { movementRemainingAfter: res.movementRemainingAfter }
          : {}),
        ...(res.checkResult ? { checkResult: res.checkResult } : {}),
        ...(res.saveResult ? { saveResult: res.saveResult } : {}),
        ...(res.conditionApplied ? { conditionApplied: res.conditionApplied } : {}),
        ...(res.pushedToCoord ? { pushedToCoord: res.pushedToCoord } : {}),
        ...(res.pushedFeet !== undefined ? { pushedFeet: res.pushedFeet } : {}),
        ...(res.effectLabelEs ? { effectLabelEs: res.effectLabelEs } : {}),
        attacksPerAction: res.attacksPerAction,
        attacksRemaining: res.attacksRemaining,
        ...(nextActiveCombatantName ? { nextActiveCombatantName } : {}),
        ...(turnAutoAdvanced ? { turnAutoAdvanced } : {}),
        seq: res.event.seq,
      };
    },
  });
}

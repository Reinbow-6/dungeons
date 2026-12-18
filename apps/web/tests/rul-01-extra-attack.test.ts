import { randomUUID } from "node:crypto";
import {
  AGUAS_QUIETAS_PACK,
  createAguasQuietasInitialState,
  startCombat,
  type CombatState,
  type GameEvent,
  type GameState,
  type Rng,
} from "@dungeons/rules";
import type { ToolExecutionOptions } from "ai";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { POST as declareCheckPost } from "@/app/api/game/declare-check/route";
import { POST as levelUpPost } from "@/app/api/game/level-up/route";
import { createCombatAttackTool } from "@/agent/tools/combat-attack";
import { createCombatStartTool } from "@/agent/tools/combat-start";
import type { DmToolRuntime } from "@/agent/tools/runtime";
import type {
  CombatAttackToolOutput,
  CombatStartToolOutput,
} from "@/agent/types";
import { CombatTracker } from "@/components/game/combat-tracker";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { getDefaultGameStore } from "@/lib/game/store";
import { createPresetCharacter } from "@/lib/game/presets";

const EXEC_OPTS: ToolExecutionOptions<never> = {
  toolCallId: "test-call",
  messages: [],
  context: undefined as never,
};

/** d20 determinista en 15 y dados de daño en su mínimo. */
function makeAttackRng(): Rng {
  return {
    next: () => 0.5,
    nextInt: (min: number, max: number) => (max === 20 ? 15 : min),
  };
}

function makeFakeRuntime(initialState: GameState, rng = makeAttackRng()) {
  let state = initialState;
  const events: GameEvent[] = [];
  let idCounter = 0;
  const rt: DmToolRuntime = {
    campaignId: initialState.campaignId,
    sessionId: initialState.sessionId,
    guestId: "test-guest",
    getState: () => state,
    getInitialState: () => initialState,
    getEvents: () => events,
    commitEvent: async (event, nextState) => {
      events.push(event);
      state = nextState;
    },
    commitRollback: async () => {
      throw new Error("not used");
    },
    adventurePack: AGUAS_QUIETAS_PACK,
    rng,
    createId: () => `evt_${++idCounter}`,
    now: () => "2026-12-18T12:00:00.000Z",
  };
  return { rt, getState: () => state, getEvents: () => events };
}

function makeExtraAttackCombatState(): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: "camp_rul01_web",
    sessionId: "sess_rul01_web",
    ruleset: "5e-full",
  });
  return {
    ...base,
    combat: {
      active: true,
      round: 1,
      turnIndex: 0,
      combatants: [
        {
          id: "pc_kael",
          actorId: "pc_kael",
          kind: "pc",
          name: "Kael",
          initiative: 20,
          hp: { current: 30, max: 30 },
          ac: 16,
          attacks: [
            {
              id: "shortsword",
              nameEs: "Espada corta",
              attackBonus: 5,
              damageDice: "1d6+3",
              damageType: "piercing",
            },
          ],
          vulnerabilities: [],
          immunities: [],
          defeated: false,
          actionUsed: false,
          bonusActionUsed: false,
          reactionUsed: false,
          attacksPerAction: 2,
          attacksRemaining: 2,
        },
        {
          id: "bandit_1",
          kind: "enemy",
          name: "Bandido",
          initiative: 10,
          hp: { current: 40, max: 40 },
          ac: 12,
          attacks: [
            {
              id: "scimitar",
              nameEs: "Cimitarra",
              attackBonus: 4,
              damageDice: "1d6+2",
              damageType: "slashing",
            },
          ],
          vulnerabilities: [],
          immunities: [],
          defeated: false,
          actionUsed: false,
          bonusActionUsed: false,
          reactionUsed: false,
          attacksPerAction: 1,
          attacksRemaining: 1,
        },
      ],
    },
  };
}

async function execAttackTool(
  tool: ReturnType<typeof createCombatAttackTool>,
  input: {
    sceneId: string;
    attackerId: string;
    targetId: string;
    attackId?: string;
    actionCost?: "action" | "bonus_action" | "reaction";
  },
): Promise<CombatAttackToolOutput> {
  return (await tool.execute!(input, EXEC_OPTS)) as CombatAttackToolOutput;
}

describe("RUL-01 · Digital: combat_attack con Ataque adicional", () => {
  it("retiene el turno mientras quede la Acción Adicional y avanza recién al usarla tras agotar la Acción", async () => {
    const state = makeExtraAttackCombatState();
    const { rt, getState, getEvents } = makeFakeRuntime(state);
    const tool = createCombatAttackTool(rt);
    const input = {
      sceneId: state.sceneId,
      attackerId: "pc_kael",
      targetId: "bandit_1",
      attackId: "shortsword",
    };

    const first = await execAttackTool(tool, input);
    expect(first.ok).toBe(true);
    expect(first.hit).toBe(true);
    expect(first.attacksPerAction).toBe(2);
    expect(first.attacksRemaining).toBe(1);
    expect(first.turnAutoAdvanced).toBeUndefined();
    expect(first.nextActiveCombatantName).toBeUndefined();
    expect(first.messageEs).toContain("Quedan 1 ataque(s) de esta Acción");
    const liveAfterFirst = getState();
    expect(liveAfterFirst.combat?.turnIndex).toBe(0);
    const kaelAfterFirst = liveAfterFirst.combat?.combatants.find(
      (c) => c.id === "pc_kael",
    );
    expect(kaelAfterFirst?.actionUsed).toBe(false);
    expect(kaelAfterFirst?.attacksRemaining).toBe(1);

    // Último ataque de la Acción con la Adicional sin gastar: el turno NO avanza.
    const second = await execAttackTool(tool, input);
    expect(second.ok).toBe(true);
    expect(second.attacksRemaining).toBe(0);
    expect(second.turnAutoAdvanced).toBeUndefined();
    expect(second.nextActiveCombatantName).toBeUndefined();
    expect(second.messageEs).toContain("queda la Acción Adicional");
    const liveAfterSecond = getState();
    expect(liveAfterSecond.combat?.turnIndex).toBe(0);
    const kaelAfterSecond = liveAfterSecond.combat?.combatants.find(
      (c) => c.id === "pc_kael",
    );
    expect(kaelAfterSecond?.actionUsed).toBe(true);
    expect(kaelAfterSecond?.bonusActionUsed).toBe(false);
    expect(
      getEvents().filter((e) => e.type === "COMBAT_TURN_ADVANCED"),
    ).toHaveLength(0);

    // El PJ usa su Acción Adicional (p. ej. mano secundaria): ahora sí cierra el turno.
    const bonus = await execAttackTool(tool, {
      ...input,
      actionCost: "bonus_action",
    });
    expect(bonus.ok).toBe(true);
    expect(bonus.attacksRemaining).toBe(0);
    expect(bonus.turnAutoAdvanced).toBe(true);
    expect(bonus.nextActiveCombatantName).toBe("Bandido");
    const liveAfterBonus = getState();
    expect(liveAfterBonus.combat?.turnIndex).toBe(1);
    expect(
      getEvents().filter((e) => e.type === "COMBAT_TURN_ADVANCED"),
    ).toHaveLength(1);
    expect(
      getEvents().filter((e) => e.type === "COMBAT_ATTACK"),
    ).toHaveLength(3);
  });
});

describe("RUL-01 · combat_start propaga Multiattack del bestiario", () => {
  it("inicia con Ataque adicional del PJ y Multiattack 2 del explorador del pack", async () => {
    const base = createAguasQuietasInitialState({
      campaignId: "camp_rul01_start_web",
      sessionId: "sess_rul01_start_web",
      ruleset: "5e-full",
    });
    const kael = createPresetCharacter("pc_kael", "digital");
    const leveledKael = {
      ...kael,
      level: 5,
      features: [
        ...(kael.features ?? []),
        {
          id: "extra_attack",
          nameEs: "Ataque adicional",
          source: "class" as const,
          level: 5,
          descriptionEs: "Atacás dos veces cuando realizás la acción de Atacar.",
        },
      ],
    };
    const state: GameState = {
      ...base,
      characters: { ...base.characters, pc_kael: leveledKael },
    };
    const { rt, getState } = makeFakeRuntime(state);
    const tool = createCombatStartTool(rt);
    const result = (await tool.execute!(
      {
        sceneId: state.sceneId,
        enemies: [{ creatureId: "explorador_espesura", count: 1 }],
      },
      EXEC_OPTS,
    )) as CombatStartToolOutput;
    expect(result.ok, result.ok ? "" : result.messageEs).toBe(true);
    if (!result.ok) return;
    const combatants = getState().combat?.combatants ?? [];
    const kaelCombatant = combatants.find((c) => c.id === "pc_kael");
    expect(kaelCombatant?.attacksPerAction).toBe(2);
    expect(kaelCombatant?.attacksRemaining).toBe(2);
    const enemy = combatants.find((c) => c.id === "explorador_espesura");
    expect(enemy?.attacksPerAction).toBe(2);
    expect(enemy?.attacksRemaining).toBe(2);
  });
});

describe("RUL-01 · Híbrido: declare_check con Ataque adicional", () => {
  it("permite declarar los dos ataques de la Acción antes de avanzar el turno", async () => {
    const guestId = randomUUID();
    const cookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "hybrid",
      ruleset: "5e-full",
    });

    // Subir a Kael a Nv. 5 (Guerrero → Ataque adicional) con hitos.
    for (const payload of [
      { hpMethod: "average", milestone: true },
      { hpMethod: "average", milestone: true },
      { hpMethod: "average", milestone: true, featId: "tough" },
      { hpMethod: "average", milestone: true },
    ]) {
      const res = await levelUpPost(
        new Request("http://localhost:3000/api/game/level-up", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: loaded.campaignId,
            actorId: "pc_kael",
            ...payload,
          }),
        }),
      );
      const text = await res.text();
      expect(res.status, text).toBe(200);
    }
    const afterLv5 = await store.loadCampaign(loaded.campaignId, guestId);
    expect(afterLv5?.state.characters.pc_kael?.level).toBe(5);
    expect(
      afterLv5?.state.characters.pc_kael?.features?.some(
        (f) => f.id === "extra_attack",
      ),
    ).toBe(true);

    // Iniciativa determinista: Kael (d20=15 + DES) actúa antes que el bandido (dexMod -5).
    let hybridCounter = 0;
    const started = startCombat(
      afterLv5!.state,
      {
        sceneId: afterLv5!.state.sceneId,
        enemies: [
          {
            id: "bandit_1",
            name: "Bandido",
            hp: 40,
            ac: 12,
            dexMod: -5,
            attacks: [
              {
                id: "scimitar",
                nameEs: "Cimitarra",
                attackBonus: 3,
                damageDice: "1d6+1",
                damageType: "slashing",
              },
            ],
          },
        ],
      },
      {
        rng: {
          next: () => 0.5,
          nextInt: (min, max) => (max === 20 ? 15 : min),
        },
        createId: () => `hybrid_evt_${++hybridCounter}`,
        now: () => "2026-12-18T12:00:00.000Z",
      },
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    await store.appendEvent(
      loaded.campaignId,
      loaded.sessionId,
      started.event,
      started.nextState,
      afterLv5!.logHeadSeq,
    );

    const postAttack = async (
      actionCost?: "action" | "bonus_action",
    ) => {
      const res = await declareCheckPost(
        new Request("http://localhost:3000/api/game/declare-check", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: loaded.campaignId,
            sceneId: started.nextState.sceneId,
            actorId: "pc_kael",
            purpose: "attack",
            targetId: "bandit_1",
            attackId: "shortsword",
            ...(actionCost ? { actionCost } : {}),
            mode: "normal",
            dieResults: [15],
            damageDieResults: [4],
          }),
        }),
      );
      return res;
    };

    type AttackJson = {
      ok: boolean;
      result: {
        attacksPerAction?: number;
        attacksRemaining?: number;
        remainingAttacksHintEs?: string;
        bonusActionPendingHintEs?: string;
        nextActiveCombatantName?: string;
      };
      state: typeof started.nextState;
    };

    const firstRes = await postAttack();
    expect(firstRes.status).toBe(200);
    const firstJson = (await firstRes.json()) as AttackJson;
    expect(firstJson.ok).toBe(true);
    expect(firstJson.result.attacksPerAction).toBe(2);
    expect(firstJson.result.attacksRemaining).toBe(1);
    expect(firstJson.result.remainingAttacksHintEs).toContain("Quedan 1 ataque");
    expect(firstJson.result.nextActiveCombatantName).toBeUndefined();
    expect(firstJson.state.combat?.turnIndex).toBe(0);
    const kaelAfterFirst = firstJson.state.combat?.combatants.find(
      (c) => c.id === "pc_kael",
    );
    expect(kaelAfterFirst?.actionUsed).toBe(false);
    expect(kaelAfterFirst?.attacksRemaining).toBe(1);

    // Último ataque de la Acción con la Adicional del PJ pendiente: no avanza.
    const secondRes = await postAttack();
    expect(secondRes.status).toBe(200);
    const secondJson = (await secondRes.json()) as AttackJson;
    expect(secondJson.ok).toBe(true);
    expect(secondJson.result.attacksRemaining).toBe(0);
    expect(secondJson.result.bonusActionPendingHintEs).toContain(
      "queda la Acción Adicional",
    );
    expect(secondJson.result.nextActiveCombatantName).toBeUndefined();
    expect(secondJson.state.combat?.turnIndex).toBe(0);
    const kaelAfterSecond = secondJson.state.combat?.combatants.find(
      (c) => c.id === "pc_kael",
    );
    expect(kaelAfterSecond?.actionUsed).toBe(true);
    expect(kaelAfterSecond?.bonusActionUsed).toBe(false);

    // La Acción Adicional del PJ cierra su turno y avanza al enemigo.
    const bonusRes = await postAttack("bonus_action");
    expect(bonusRes.status).toBe(200);
    const bonusJson = (await bonusRes.json()) as AttackJson;
    expect(bonusJson.ok).toBe(true);
    expect(bonusJson.result.nextActiveCombatantName).toBe("Bandido");
    expect(bonusJson.state.combat?.turnIndex).toBe(1);
  });
});

describe("RUL-01 · CombatTracker muestra ataques restantes por Acción", () => {
  it("muestra el badge Atq solo para combatientes con más de un ataque por Acción", () => {
    const combat: CombatState = {
      active: true,
      round: 1,
      turnIndex: 0,
      combatants: [
        {
          id: "pc_fighter",
          actorId: "pc_fighter",
          kind: "pc",
          name: "Guerrero",
          initiative: 20,
          hp: { current: 30, max: 30 },
          ac: 16,
          attacks: [],
          vulnerabilities: [],
          immunities: [],
          defeated: false,
          attacksPerAction: 2,
          attacksRemaining: 1,
        },
        {
          id: "enemy_plain",
          kind: "enemy",
          name: "Bandido",
          initiative: 10,
          hp: { current: 12, max: 12 },
          ac: 12,
          attacks: [],
          vulnerabilities: [],
          immunities: [],
          defeated: false,
          attacksPerAction: 1,
          attacksRemaining: 1,
        },
      ],
    };
    const html = renderToStaticMarkup(
      React.createElement(CombatTracker, { combat }),
    );
    expect(html).toContain("Atq 1/2");
    expect(html).not.toContain("Atq 1/1");
  });
});

import { randomUUID } from "node:crypto";
import { AGUAS_QUIETAS_PACK, createRng, type GameEvent } from "@dungeons/rules";
import type { ToolExecutionOptions } from "ai";
import { describe, expect, it } from "vitest";

import {
  buildDmDynamicTurnContext,
  createDmTools,
  selectActiveDmTools,
  type DmToolRuntime,
} from "@/agent/agent";
import { POST as boardPost } from "@/app/api/game/board/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { describeGameEvent } from "@/lib/game/event-description";
import { getDefaultGameStore } from "@/lib/game/store";

const EXEC_OPTS: ToolExecutionOptions<never> = {
  toolCallId: "tanda9-call",
  messages: [],
  context: undefined as never,
};

async function execTool<T = Record<string, unknown>>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t: { execute?: (...args: any[]) => any },
  input: unknown,
): Promise<T> {
  return (await t.execute!(input, EXEC_OPTS)) as T;
}

describe("Tanda 9 (9C/9D/9E) — web tools, prompts, hybrid boundary & board API", () => {
  async function makeRuntime(mode: "digital" | "hybrid" = "digital") {
    const guestId = randomUUID();
    const cookieHeader = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode,
      ruleset: "5e-full",
    });
    let state = loaded.state;
    let events = loaded.events;
    let logHeadSeq = loaded.logHeadSeq;
    let seqClock = 0;

    const rt: DmToolRuntime = {
      campaignId: loaded.campaignId,
      sessionId: loaded.sessionId,
      guestId,
      adventurePack: AGUAS_QUIETAS_PACK,
      getState: () => state,
      getInitialState: () => loaded.initialState,
      getEvents: () => events,
      getLogHeadSeq: () => logHeadSeq,
      commitEvent: async (event, nextState, expectedSeq) => {
        await store.appendEvent(
          loaded.campaignId,
          loaded.sessionId,
          event,
          nextState,
          expectedSeq,
        );
        state = nextState;
        events = [...events, event];
        logHeadSeq = event.seq;
      },
      commitRollback: async (targetSeq) => {
        const rb = await store.rollbackCampaign(
          loaded.campaignId,
          guestId,
          targetSeq,
        );
        if (rb.ok) {
          state = rb.state;
          events = rb.events;
        }
        return rb;
      },
      rng: createRng("tanda9-web-seed"),
      createId: () => randomUUID(),
      now: () => `2026-12-18T12:${String(++seqClock).padStart(2, "0")}:00.000Z`,
    };

    return {
      store,
      cookieHeader,
      loaded,
      rt,
      getState: () => state,
      setState: (s: typeof state) => {
        state = s;
      },
    };
  }

  it("hydrates SRD creatureType and savingThrows in combat_start and enables non-PC tools in hybrid combat while preserving PC WRONG_MODE", async () => {
    const { rt } = await makeRuntime("hybrid");
    const tools = createDmTools(rt);

    // Outside combat, hybrid mode excludes resolve_check, resolve_save, combat_action
    const before = selectActiveDmTools(tools, rt.getState());
    expect(before.resolve_check).toBeUndefined();
    expect(before.resolve_save).toBeUndefined();
    expect(before.combat_action).toBeUndefined();

    const started = await execTool<{ ok: boolean }>(tools.combat_start, {
      sceneId: "escena_01_orilla",
      enemies: [{ creatureId: "necrofago_de_rio", count: 1 }],
    });
    expect(started.ok).toBe(true);

    const comb = rt
      .getState()
      .combat!.combatants.find((c) => c.id === "necrofago_de_rio")!;
    expect(comb.creatureType).toBe("undead");
    expect(comb.conditionImmunities).toContain("poisoned");

    // During combat with non-PCs, hybrid mode exposes resolve_check/resolve_save/combat_action
    const during = selectActiveDmTools(tools, rt.getState());
    expect(during.combat_action).toBeDefined();
    expect(during.resolve_check).toBeDefined();
    expect(during.resolve_save).toBeDefined();

    // Non-PC resolve_save succeeds; player-declared PC resolve_save returns WRONG_MODE
    const npcSave = await execTool<{ ok: boolean }>(tools.resolve_save, {
      sceneId: "escena_01_orilla",
      actorId: "necrofago_de_rio",
      ability: "wis",
      dc: 12,
    });
    expect(npcSave.ok).toBe(true);

    const pcSave = await execTool<{ ok: boolean; code?: string }>(
      tools.resolve_save,
      {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        ability: "wis",
        dc: 12,
      },
    );
    expect(pcSave.ok).toBe(false);
    expect(pcSave.code).toBe("WRONG_MODE");

    // apply_condition respects conditionImmunities on undead
    const condOut = await execTool<{
      ok: boolean;
      immuneConditions?: string[];
      conditionsAfter?: string[];
    }>(tools.apply_condition, {
      sceneId: "escena_01_orilla",
      actorId: "necrofago_de_rio",
      addConditions: ["poisoned", "prone"],
      reason: "Prueba de veneno",
    });
    expect(condOut.ok).toBe(true);
    expect(condOut.immuneConditions).toContain("poisoned");
    expect(condOut.conditionsAfter).toContain("prone");
  });

  it("handles combat_action, move_combatant OA triggers, prompt summary, and /api/game/board 422 errors", async () => {
    const { store, cookieHeader, loaded, rt, setState } =
      await makeRuntime("digital");
    const tools = createDmTools(rt);

    const started = await execTool<{ ok: boolean }>(tools.combat_start, {
      sceneId: "escena_01_orilla",
      enemies: [{ creatureId: "explorador_espesura", count: 1 }],
    });
    expect(started.ok).toBe(true);

    // Position combatants adjacent and put Kael on active turn with an obstacle at D4
    const cur = structuredClone(rt.getState());
    cur.combat!.turnIndex = cur.combat!.combatants.findIndex(
      (c) => c.id === "pc_kael",
    );
    cur.combat!.board!.tiles = { "3,3": "obstacle", "1,2": "difficult" };
    cur.combat!.combatants = cur.combat!.combatants.map((c) =>
      c.id === "pc_kael"
        ? {
            ...c,
            position: { x: 1, y: 3 },
            movementRemaining: 10,
            bonusActionUsed: false,
            actionUsed: false,
          }
        : { ...c, position: { x: 2, y: 3 }, reactionUsed: false },
    );
    setState(cur);
    await store.appendEvent(
      loaded.campaignId,
      loaded.sessionId,
      {
        id: randomUUID(),
        campaignId: loaded.campaignId,
        sessionId: loaded.sessionId,
        seq: rt.getLogHeadSeq!() + 1,
        type: "BOARD_UPDATED",
        source: "engine",
        visibility: "public",
        actor: "system",
        checkId: null,
        declaredTotal: null,
        dieResults: null,
        payload: { action: "reset_layout" },
        stateDelta: { combat: cur.combat },
        revertedByEventId: null,
        createdAt: new Date().toISOString(),
      },
      cur,
      rt.getLogHeadSeq!(),
    );

    // 1. Obstacle returns 422 TILE_BLOCKED
    const obsRes = await boardPost(
      new Request("http://localhost/api/game/board", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieHeader },
        body: JSON.stringify({
          campaignId: loaded.campaignId,
          action: "move_token",
          combatantId: "pc_kael",
          to: { x: 3, y: 3 },
        }),
      }),
    );
    expect(obsRes.status).toBe(422);
    const obsBody = (await obsRes.json()) as { code: string };
    expect(obsBody.code).toBe("TILE_BLOCKED");

    // 2. Moving away leaves reach of explorador_espesura -> triggers OA!
    const moveRes = await boardPost(
      new Request("http://localhost/api/game/board", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieHeader },
        body: JSON.stringify({
          campaignId: loaded.campaignId,
          action: "move_token",
          combatantId: "pc_kael",
          to: { x: 0, y: 3 },
        }),
      }),
    );
    expect(moveRes.status).toBe(200);
    const moveBody = (await moveRes.json()) as {
      ok: boolean;
      costFeet: number;
      movementRemainingAfter: number;
      opportunityAttackTriggers: Array<{ attackerId: string }>;
      state: typeof cur;
      event: GameEvent;
    };
    expect(moveBody.ok).toBe(true);
    expect(moveBody.costFeet).toBe(5);
    expect(moveBody.movementRemainingAfter).toBe(5);
    expect(moveBody.opportunityAttackTriggers.length).toBe(1);
    expect(moveBody.opportunityAttackTriggers[0]!.attackerId).toBe(
      "explorador_espesura",
    );

    const desc = describeGameEvent(moveBody.event);
    expect(desc.detail).toContain("OA");

    // Prompt exposes pending OA
    const promptCtx = buildDmDynamicTurnContext(
      moveBody.state,
      [moveBody.event],
      undefined,
      AGUAS_QUIETAS_PACK,
    );
    expect(promptCtx.dynamicTurnContext).toContain(
      "Ataques de oportunidad pendientes",
    );
  });

  it("executes combat_action dash and renders event description", async () => {
    const { rt } = await makeRuntime("digital");
    const tools = createDmTools(rt);
    await execTool(tools.combat_start, {
      sceneId: "escena_01_orilla",
      enemies: [{ creatureId: "explorador_espesura", count: 1 }],
    });
    const cur = rt.getState();
    const kael = cur.combat!.combatants.find((c) => c.id === "pc_kael")!;
    if (cur.combat!.combatants[cur.combat!.turnIndex]?.id !== kael.id) {
      await execTool(tools.combat_next_turn, { sceneId: "escena_01_orilla" });
    }
    const dashOut = await execTool<{
      ok: boolean;
      movementAddedFeet?: number;
      action?: string;
    }>(tools.combat_action, {
      sceneId: "escena_01_orilla",
      actorId: "pc_kael",
      action: "dash",
      keepTurn: true,
    });
    expect(dashOut.ok).toBe(true);
    expect(dashOut.action).toBe("dash");
    expect(dashOut.movementAddedFeet).toBeGreaterThan(0);

    const lastEv = rt.getEvents().at(-1)!;
    expect(lastEv.type).toBe("COMBAT_ACTION_TAKEN");
    expect(describeGameEvent(lastEv).title).toContain("dash");
  });
});

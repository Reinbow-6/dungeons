import { randomUUID } from "node:crypto";
import React from "react";
import { AGUAS_QUIETAS_PACK, createRng, type GameEvent } from "@dungeons/rules";
import type { ToolExecutionOptions } from "ai";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  buildDmDynamicTurnContext,
  createDmTools,
  selectActiveDmTools,
  type DmToolRuntime,
} from "@/agent/agent";
import { POST as boardPost } from "@/app/api/game/board/route";
import { TacticalBoard } from "@/components/game/tactical-board";
import { SensoryUIProvider } from "@/components/ui/sensory-ui/config/provider";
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

  it("supports cast_spell AoE (aoeCoord/aoeDirectionCoord), multi-projectile targetIds splitting, event summary and TacticalBoard overlay", async () => {
    const { rt, setState } = await makeRuntime("digital");
    const tools = createDmTools(rt);

    // Prepare a caster with burning-hands and magic-missile in combat with 2 enemies on the board
    await execTool(tools.combat_start, {
      sceneId: "escena_01_orilla",
      enemies: [{ creatureId: "explorador_espesura", count: 2 }],
    });
    const cur = structuredClone(rt.getState());
    cur.characters.pc_kael = {
      ...cur.characters.pc_kael!,
      spellcastingAbility: "int",
      knownSpells: ["burning-hands", "magic-missile"],
      spellSlots: { "1": { current: 4, max: 4 } },
    };
    const kaelIdx = cur.combat!.combatants.findIndex((c) => c.id === "pc_kael");
    cur.combat!.turnIndex = kaelIdx;
    cur.combat!.board = { cols: 10, rows: 8, cellFeet: 5, tiles: {} };
    const enemies = cur.combat!.combatants.filter((c) => c.kind === "enemy");
    cur.combat!.combatants[kaelIdx]!.position = { x: 2, y: 3 };
    cur.combat!.combatants[kaelIdx]!.actionUsed = false;
    enemies[0]!.position = { x: 3, y: 3 };
    enemies[1]!.position = { x: 4, y: 4 };
    setState(cur);

    // Invalid direction without origin -> INVALID_COORD
    const badCoord = await execTool<{ ok: boolean; code?: string }>(
      tools.cast_spell,
      {
        sceneId: "escena_01_orilla",
        casterId: "pc_kael",
        spellId: "burning-hands",
        aoeDirectionCoord: "F4",
      },
    );
    expect(badCoord.ok).toBe(false);
    expect(badCoord.code).toBe("INVALID_COORD");

    // Burning hands cone from C4 towards F4 hits both enemies
    const aoeOut = await execTool<{
      ok: boolean;
      messageEs: string;
      targets?: Array<{ targetId: string; damageApplied?: number }>;
      aoeCells?: Array<{ x: number; y: number }>;
    }>(tools.cast_spell, {
      sceneId: "escena_01_orilla",
      casterId: "pc_kael",
      spellId: "burning-hands",
      aoeCoord: "C4",
      aoeDirectionCoord: "F4",
    });
    expect(aoeOut.ok).toBe(true);
    expect(aoeOut.targets).toHaveLength(2);
    expect(aoeOut.aoeCells && aoeOut.aoeCells.length).toBeGreaterThan(0);
    expect(aoeOut.messageEs).toContain("Objetivos (2):");

    const aoeEv = rt.getEvents().at(-1)!;
    const desc = describeGameEvent(aoeEv);
    expect(desc.text).toContain("2 objetivos");
    expect(desc.detail).toContain("2 objetivos afectados");

    // TacticalBoard renders translucent AoE overlay for lastAoeOverlay
    const html = renderToStaticMarkup(
      React.createElement(
        SensoryUIProvider,
        null,
        React.createElement(TacticalBoard, {
          combat: rt.getState().combat,
          characters: rt.getState().characters,
        }),
      ),
    );
    expect(html).toContain('data-aoe="true"');
    expect(html).toContain("bg-amber-500/20");

    // Reset action economy and test magic-missile 1:1 targetIds splitting with duplicate target
    const nextCur = structuredClone(rt.getState());
    const idx2 = nextCur.combat!.combatants.findIndex((c) => c.id === "pc_kael");
    nextCur.combat!.combatants[idx2]!.actionUsed = false;
    setState(nextCur);

    const mmOut = await execTool<{
      ok: boolean;
      targets?: Array<{ targetId: string }>;
    }>(tools.cast_spell, {
      sceneId: "escena_01_orilla",
      casterId: "pc_kael",
      spellId: "magic-missile",
      targetIds: [enemies[0]!.id, enemies[0]!.id, enemies[1]!.id],
    });
    expect(mmOut.ok).toBe(true);
    expect(mmOut.targets).toHaveLength(3);
  });
});

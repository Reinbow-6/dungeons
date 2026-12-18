import { randomUUID } from "node:crypto";
import {
  AGUAS_QUIETAS_PACK,
  createRng,
  type GameState,
} from "@dungeons/rules";
import type { ToolExecutionOptions } from "ai";
import { describe, expect, it } from "vitest";

import { createCombatStartTool } from "@/agent/tools/combat-start";
import type { DmToolRuntime } from "@/agent/tools/runtime";
import type { CombatStartToolOutput } from "@/agent/types";
import { InMemoryGameStore } from "@/lib/game/store";

const EXEC_OPTS: ToolExecutionOptions<never> = {
  toolCallId: "test-call",
  messages: [],
  context: undefined as never,
};

async function execCombatStart(
  tool: ReturnType<typeof createCombatStartTool>,
  input: Parameters<NonNullable<ReturnType<typeof createCombatStartTool>["execute"]>>[0],
): Promise<CombatStartToolOutput> {
  return (await tool.execute!(input, EXEC_OPTS)) as CombatStartToolOutput;
}

async function makeRuntime(mutate?: (state: GameState) => void): Promise<{
  rt: DmToolRuntime;
  getState: () => GameState;
}> {
  const store = new InMemoryGameStore();
  const guestId = "11111111-1111-4111-8111-111111111111";
  const loaded = await store.createCampaign({
    guestId,
    presetId: "pc_kael",
    mode: "digital",
    ruleset: "5e-full",
  });

  let state = loaded.state;
  let events = loaded.events;
  mutate?.(state);

  let idCounter = 0;
  const rt: DmToolRuntime = {
    campaignId: loaded.campaignId,
    sessionId: loaded.sessionId,
    guestId,
    getState: () => state,
    getInitialState: () => loaded.initialState,
    getEvents: () => events,
    commitEvent: async (event, nextState) => {
      await store.appendEvent(
        loaded.campaignId,
        loaded.sessionId,
        event,
        nextState,
      );
      state = nextState;
      events = [...events, event];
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
    adventurePack: AGUAS_QUIETAS_PACK,
    rng: createRng("combat-start-allies-seed"),
    createId: () => randomUUID(),
    now: () => `2026-12-17T12:${String(++idCounter).padStart(2, "0")}:00.000Z`,
  };

  return { rt, getState: () => state };
}

function makeMireiaNpc(overrides?: Partial<{
  disposition: "friendly" | "neutral" | "hostile";
  affinity: number;
  sceneIds: string[];
}>) {
  return {
    id: "comandante_mireia",
    name: "Comandante Mireia",
    roleEs: "Comandante del puesto fronterizo",
    disposition: overrides?.disposition ?? "friendly",
    affinity: overrides?.affinity ?? 3,
    sceneIds: overrides?.sceneIds ?? ["escena_06_comandante"],
    encountered: true,
    memories: [],
  };
}

describe("combat_start gated allies", () => {
  it("adds a friendly NPC with its own bestiary statblock when present in the scene", async () => {
    const { rt, getState } = await makeRuntime((state) => {
      state.sceneId = "escena_06_comandante";
      state.npcs = {
        ...(state.npcs ?? {}),
        comandante_mireia: makeMireiaNpc({ disposition: "friendly", affinity: 3 }),
      };
    });

    const tool = createCombatStartTool(rt);
    const result = await execCombatStart(tool, {
      sceneId: "escena_06_comandante",
      enemies: [{ creatureId: "patrullero_vado", count: 1 }],
      allies: [{ creatureId: "comandante_mireia", count: 1 }],
    });

    expect(result.ok, result.ok ? "" : result.messageEs).toBe(true);
    if (!result.ok) return;

    const mireia = result.initiativeOrder?.find(
      (c) => c.id === "comandante_mireia",
    );
    expect(mireia).toBeDefined();
    expect(mireia?.kind).toBe("ally");
    expect(mireia?.ac).toBe(15);
    expect(mireia?.hp).toEqual({ current: 38, max: 38 });
    expect(mireia?.attacks.length).toBeGreaterThan(0);

    const liveMireia = getState().combat?.combatants.find(
      (c) => c.id === "comandante_mireia",
    );
    expect(liveMireia?.kind).toBe("ally");
  });

  it("allows a friendly ally who accompanied the party to another scene via sceneIds", async () => {
    const { rt } = await makeRuntime((state) => {
      state.sceneId = "escena_10_patrulla_norte";
      state.npcs = {
        ...(state.npcs ?? {}),
        comandante_mireia: makeMireiaNpc({
          disposition: "friendly",
          affinity: 3,
          sceneIds: ["escena_06_comandante", "escena_10_patrulla_norte"],
        }),
      };
    });

    const tool = createCombatStartTool(rt);
    const result = await execCombatStart(tool, {
      sceneId: "escena_10_patrulla_norte",
      enemies: [{ creatureId: "capitan_vela", count: 1 }],
      allies: [{ creatureId: "comandante_mireia", count: 1 }],
    });

    expect(result.ok, result.ok ? "" : result.messageEs).toBe(true);
    if (!result.ok) return;
    expect(
      result.initiativeOrder?.some(
        (c) => c.id === "comandante_mireia" && c.kind === "ally",
      ),
    ).toBe(true);
  });

  it("rejects an NPC that is not friendly (neutral or hostile)", async () => {
    const { rt } = await makeRuntime((state) => {
      state.sceneId = "escena_06_comandante";
      state.npcs = {
        ...(state.npcs ?? {}),
        comandante_mireia: makeMireiaNpc({ disposition: "neutral", affinity: 0 }),
      };
    });

    const tool = createCombatStartTool(rt);
    const result = await execCombatStart(tool, {
      sceneId: "escena_06_comandante",
      enemies: [{ creatureId: "patrullero_vado", count: 1 }],
      allies: [{ creatureId: "comandante_mireia", count: 1 }],
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.messageEs).toMatch(/disposición/i);
  });

  it("rejects a friendly NPC who is not present in the combat scene", async () => {
    const { rt } = await makeRuntime((state) => {
      state.sceneId = "escena_10_patrulla_norte";
      state.npcs = {
        ...(state.npcs ?? {}),
        comandante_mireia: makeMireiaNpc({
          disposition: "friendly",
          affinity: 3,
          sceneIds: ["escena_06_comandante"],
        }),
      };
    });

    const tool = createCombatStartTool(rt);
    const result = await execCombatStart(tool, {
      sceneId: "escena_10_patrulla_norte",
      enemies: [{ creatureId: "capitan_vela", count: 1 }],
      allies: [{ creatureId: "comandante_mireia", count: 1 }],
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.messageEs).toMatch(/no está presente/i);
  });

  it("rejects civilians without a bestiary statblock and rejects enemy/ally overlap", async () => {
    const { rt } = await makeRuntime((state) => {
      state.sceneId = "escena_06_comandante";
      state.npcs = {
        ...(state.npcs ?? {}),
        comandante_mireia: makeMireiaNpc({ disposition: "friendly", affinity: 3 }),
      };
    });

    const tool = createCombatStartTool(rt);

    const civilianResult = await execCombatStart(tool, {
      sceneId: "escena_06_comandante",
      enemies: [{ creatureId: "patrullero_vado", count: 1 }],
      allies: [{ creatureId: "hermana_bruna" as never, count: 1 }],
    });
    expect(civilianResult.ok).toBe(false);
    if (!civilianResult.ok) {
      expect(civilianResult.messageEs).toMatch(/statblock/i);
    }

    const overlapResult = await execCombatStart(tool, {
      sceneId: "escena_06_comandante",
      enemies: [{ creatureId: "comandante_mireia", count: 1 }],
      allies: [{ creatureId: "comandante_mireia", count: 1 }],
    });
    expect(overlapResult.ok).toBe(false);
    if (!overlapResult.ok) {
      expect(overlapResult.messageEs).toMatch(/a la vez/i);
    }
  });
});

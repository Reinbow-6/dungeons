import { randomUUID } from "node:crypto";
import {
  computeCharacterAc,
  createRng,
  resolveNpcUpdate,
  startCombat,
  type Character,
  type GameState,
} from "@dungeons/rules";
import type { ToolExecutionOptions } from "ai";
import { describe, expect, it } from "vitest";

import { createDmTools, type DmToolRuntime } from "@/agent/agent";
import { parseSpeedFeet } from "@/agent/tools/combat-start";
import { POST as chatPostRoute } from "@/app/api/chat/route";
import { POST as declareCheckRoute } from "@/app/api/game/declare-check/route";
import { POST as roomAdminRoute } from "@/app/api/game/rooms/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { isRemoteRoomActive } from "@/lib/game/permissions";
import {
  CHARACTER_PRESETS,
  createPresetCharacter,
} from "@/lib/game/presets";
import { getDefaultGameStore, InMemoryGameStore } from "@/lib/game/store";
import { DICE_ENGINE_MODEL_ID } from "@/lib/models";

const EXEC_OPTS: ToolExecutionOptions<never> = {
  toolCallId: "bloque-a-test-call",
  messages: [],
  context: undefined as never,
};

async function execTool<I, O>(
  t: {
    execute?: (
      input: I,
      opts: ToolExecutionOptions<never>,
    ) => O | PromiseLike<O> | AsyncIterable<O>;
  },
  input: I,
): Promise<O> {
  if (!t.execute) throw new Error("Tool has no execute function");
  return (await t.execute(input, EXEC_OPTS)) as O;
}

function makeAuthedRequest(
  url: string,
  guestId: string,
  options?: { method?: string; body?: unknown },
): Request {
  const token = createGuestSessionToken(guestId);
  const headers = new Headers({
    cookie: `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}`,
  });
  let body: string | undefined;
  if (options?.body !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(options.body);
  }
  return new Request(url, {
    method: options?.method ?? "POST",
    headers,
    ...(body !== undefined ? { body } : {}),
  });
}

describe("Bloque A backend regressions", () => {
  it("declare-check blocks actionCost: 'free' out of turn in active combat and routes non-attack spell dice cleanly", async () => {
    const store = getDefaultGameStore();
    const hostId = randomUUID();
    const playerId = randomUUID();

    const created = await store.createCampaign({
      guestId: hostId,
      party: [{ presetId: "pc_kael" }, { presetId: "pc_seraphina" }],
      mode: "hybrid",
      ruleset: "5e-full",
    });

    const opened = await store.openRoom(created.campaignId, hostId);
    expect(opened?.roomCode).toBeTruthy();
    await store.joinRoomByCode(opened!.roomCode!, playerId, "Clériga");
    const claimed = await store.claimActor(
      created.campaignId,
      playerId,
      "pc_seraphina",
    );
    expect(claimed.ok).toBe(true);

    // Start combat with pc_kael acting first (deterministic high roll for kael, low for seraphina & enemy)
    let currentState = created.state;
    const combatRes = startCombat(
      currentState,
      {
        sceneId: currentState.sceneId,
        enemies: [
          {
            id: "bandido_1",
            name: "Bandido del río",
            hp: 20,
            ac: 12,
            speed: 30,
            dexMod: 0,
            abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
            attacks: [
              {
                id: "cimitarra",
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
        createId: () => randomUUID(),
        now: () => "2026-12-17T12:00:00.000Z",
      },
    );
    expect(combatRes.ok).toBe(true);
    if (!combatRes.ok) return;

    await store.appendEvent(
      created.campaignId,
      created.sessionId,
      combatRes.event,
      combatRes.nextState,
      created.logHeadSeq,
    );
    currentState = combatRes.nextState;

    // Make sure active combatant is pc_kael (host) and not pc_seraphina
    const activeBefore =
      currentState.combat!.combatants[currentState.combat!.turnIndex]!;
    expect(activeBefore.actorId ?? activeBefore.id).toBe("pc_kael");

    // 1) actionCost: "free" must NOT bypass canActInCombat out of turn
    const freeBypassRes = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", playerId, {
        body: {
          campaignId: created.campaignId,
          sceneId: currentState.sceneId,
          actorId: "pc_seraphina",
          purpose: "spell",
          spellId: "sacred-flame",
          targetId: "bandido_1",
          actionCost: "free",
          dieResults: [5],
        },
      }),
    );
    expect(freeBypassRes.status).toBe(403);
    const freeBypassJson = (await freeBypassRes.json()) as { code?: string };
    expect(freeBypassJson.code).toBe("NOT_YOUR_TURN");

    // 2) Solo hybrid campaign for Seraphina + Theron to test heal, auto_hit, and save spells
    const solo = await store.createCampaign({
      guestId: hostId,
      party: [{ presetId: "pc_seraphina" }, { presetId: "pc_theron" }],
      mode: "hybrid",
      ruleset: "5e-full",
    });

    // 2a) Heal spell (cure-wounds, 2d8 in SRD 5.2.1) with dieResults (no effectDieResults) routes to effectDieResults
    const healRes = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        body: {
          campaignId: solo.campaignId,
          sceneId: solo.state.sceneId,
          actorId: "pc_seraphina",
          purpose: "spell",
          spellId: "cure-wounds",
          targetId: "pc_seraphina",
          dieResults: [5, 6],
          deferEffect: true,
        },
      }),
    );
    expect(healRes.status).toBe(200);
    const healJson = (await healRes.json()) as {
      ok: boolean;
      result: {
        expectedModifier: number;
        healingApplied?: number;
        success: boolean;
      };
    };
    expect(healJson.ok).toBe(true);
    expect(healJson.result.expectedModifier).toBe(0);
    expect(healJson.result.healingApplied).toBeGreaterThanOrEqual(11);
    expect(healJson.result.success).toBe(true);

    const soloAfterHeal = await store.loadCampaign(solo.campaignId, hostId);
    const soloCombat = startCombat(
      soloAfterHeal!.state,
      {
        sceneId: soloAfterHeal!.state.sceneId,
        enemies: [
          {
            id: "bandido_solo",
            name: "Bandido",
            hp: 30,
            ac: 12,
            speed: 30,
            dexMod: 0,
            abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
            attacks: [
              {
                id: "daga",
                nameEs: "Daga",
                attackBonus: 3,
                damageDice: "1d4+1",
                damageType: "piercing",
              },
            ],
          },
        ],
      },
      {
        rng: createRng("solo-spell-test"),
        createId: () => randomUUID(),
        now: () => "2026-12-17T12:00:00.000Z",
      },
    );
    expect(soloCombat.ok).toBe(true);
    if (!soloCombat.ok) return;
    await store.appendEvent(
      solo.campaignId,
      solo.sessionId,
      soloCombat.event,
      soloCombat.nextState,
      soloAfterHeal!.logHeadSeq,
    );

    // 2b) Auto-hit spell (magic-missile) with effectDieResults directly (no dieResults)
    const missileRes = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        body: {
          campaignId: solo.campaignId,
          sceneId: soloCombat.nextState.sceneId,
          actorId: "pc_theron",
          purpose: "spell",
          spellId: "magic-missile",
          targetId: "bandido_solo",
          effectDieResults: [2, 3, 4],
        },
      }),
    );
    expect(missileRes.status).toBe(200);
    const missileJson = (await missileRes.json()) as {
      ok: boolean;
      result: {
        damageApplied?: number;
        expectedModifier: number;
        success: boolean;
      };
    };
    expect(missileJson.ok).toBe(true);
    expect(missileJson.result.damageApplied).toBe(12); // (2+1)+(3+1)+(4+1)
    expect(missileJson.result.expectedModifier).toBe(0);
    expect(missileJson.result.success).toBe(true);

    // 2c) Save spell (sacred-flame) includes savingThrow, spellSaveDc as expectedModifier, and success = !saved
    const saveSpellRes = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        body: {
          campaignId: solo.campaignId,
          sceneId: soloCombat.nextState.sceneId,
          actorId: "pc_seraphina",
          purpose: "spell",
          spellId: "sacred-flame",
          targetId: "bandido_solo",
          dieResults: [7],
        },
      }),
    );
    expect(saveSpellRes.status).toBe(200);
    const saveSpellJson = (await saveSpellRes.json()) as {
      ok: boolean;
      result: {
        dc: number;
        expectedModifier: number;
        success: boolean;
        savingThrow?: {
          ability: string;
          dc: number;
          saved: boolean;
          naturalRoll: number;
        };
      };
    };
    expect(saveSpellJson.ok).toBe(true);
    expect(saveSpellJson.result.savingThrow).toBeDefined();
    expect(saveSpellJson.result.expectedModifier).toBe(
      saveSpellJson.result.savingThrow!.dc,
    );
    expect(saveSpellJson.result.success).toBe(
      !saveSpellJson.result.savingThrow!.saved,
    );
  });

  it("combat-start converts metric speedTextEs to feet and passes creature abilities", async () => {
    expect(parseSpeedFeet("9 m")).toBe(30);
    expect(parseSpeedFeet("7,5 m")).toBe(25);
    expect(parseSpeedFeet("12 m")).toBe(40);
    expect(parseSpeedFeet("9 m, nadar 9 m")).toBe(30);
    expect(parseSpeedFeet("40 pies (vuelo)")).toBe(40);
    expect(parseSpeedFeet("35 ft")).toBe(35);
    expect(parseSpeedFeet("desconocido")).toBe(30);

    const store = new InMemoryGameStore();
    const guestId = randomUUID();
    const loaded = await store.createCampaign({
      guestId,
      party: [{ presetId: "pc_kael" }],
      mode: "digital",
      ruleset: "5e-full",
    });

    let state = loaded.state;
    const rt: DmToolRuntime = {
      campaignId: loaded.campaignId,
      sessionId: loaded.sessionId,
      guestId,
      adventurePack: loaded.adventurePack,
      getState: () => state,
      getInitialState: () => loaded.initialState,
      getEvents: () => loaded.events,
      getLogHeadSeq: () => state.lastSeq,
      commitEvent: async (_ev, nextState) => {
        state = nextState;
      },
      commitRollback: async () => ({
        ok: false,
        code: "FORBIDDEN",
        messageEs: "No usado",
      }),
      rng: createRng("combat-start-speed"),
      createId: () => randomUUID(),
      now: () => "2026-12-17T12:00:00.000Z",
    };

    const tools = createDmTools(rt);
    const out = await execTool(tools.combat_start, {
      sceneId: state.sceneId,
      enemies: [{ creatureId: "explorador_espesura", count: 1 }],
    });
    expect(out.ok).toBe(true);
    const enemy = state.combat?.combatants.find((c) => c.kind === "enemy");
    expect(enemy?.speed).toBe(30);
    expect(enemy?.abilities).toEqual(
      loaded.adventurePack?.bestiary.find((c) => c.id === "explorador_espesura")
        ?.abilities,
    );
  });

  it("/api/chat validates model tier before creating default campaign and enforces ROOM_PAUSED + canActInCombat during active combat", async () => {
    const store = getDefaultGameStore();
    const freshGuestId = randomUUID();

    // 1) Guest with no campaigns requesting paid/disallowed model does NOT leave orphaned campaign
    const forbiddenRes = await chatPostRoute(
      makeAuthedRequest("http://localhost/api/chat", freshGuestId, {
        body: {
          model: DICE_ENGINE_MODEL_ID,
          messages: [
            { id: "m1", role: "user", parts: [{ type: "text", text: "Hola" }] },
          ],
        },
      }),
    );
    expect(forbiddenRes.status).toBe(403);
    expect((await forbiddenRes.json()).code).toBe("AUTH_WHITELIST_REQUIRED");
    const listAfter403 = await store.listCampaignsForGuest(freshGuestId);
    expect(listAfter403.total).toBe(0);

    const invalidModelRes = await chatPostRoute(
      makeAuthedRequest("http://localhost/api/chat", freshGuestId, {
        body: {
          model: "openrouter:nonexistent-model-xyz",
          messages: [
            { id: "m2", role: "user", parts: [{ type: "text", text: "Hola" }] },
          ],
        },
      }),
    );
    expect(invalidModelRes.status).toBe(400);
    expect((await invalidModelRes.json()).code).toBe("MODEL_NOT_ALLOWED");
    expect((await store.listCampaignsForGuest(freshGuestId)).total).toBe(0);

    // 2) Remote room paused during active combat enforces ROOM_PAUSED for user, continueNarration, and assistant
    const hostId = randomUUID();
    const playerId = randomUUID();
    const created = await store.createCampaign({
      guestId: hostId,
      party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
      mode: "hybrid",
    });
    const opened = await store.openRoom(created.campaignId, hostId);
    await store.joinRoomByCode(opened!.roomCode!, playerId, "Sofía");
    await store.claimActor(created.campaignId, playerId, "pc_brenna");

    const combatStarted = startCombat(
      created.state,
      {
        sceneId: created.state.sceneId,
        enemies: [
          {
            id: "lobo_1",
            name: "Lobo",
            hp: 15,
            ac: 13,
            speed: 40,
            dexMod: 2,
            abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 },
            attacks: [
              {
                id: "mordisco",
                nameEs: "Mordisco",
                attackBonus: 4,
                damageDice: "2d4+2",
                damageType: "piercing",
              },
            ],
          },
        ],
      },
      {
        rng: {
          next: () => 0.5,
          nextInt: (min, max) => (max === 20 ? 18 : min),
        },
        createId: () => randomUUID(),
        now: () => "2026-12-17T12:00:00.000Z",
      },
    );
    expect(combatStarted.ok).toBe(true);
    if (!combatStarted.ok) return;
    await store.appendEvent(
      created.campaignId,
      created.sessionId,
      combatStarted.event,
      combatStarted.nextState,
      created.logHeadSeq,
    );

    await store.setRoomPaused(created.campaignId, hostId, true);

    const prevKey = process.env.OPENROUTER_API_KEY;
    process.env.OPENROUTER_API_KEY = "test-openrouter-key";
    try {
      const pausedUserRes = await chatPostRoute(
        makeAuthedRequest("http://localhost/api/chat", playerId, {
          body: {
            campaignId: created.campaignId,
            activeActorId: "pc_brenna",
            messages: [
              {
                id: "u1",
                role: "user",
                parts: [{ type: "text", text: "Ataco al lobo." }],
              },
            ],
          },
        }),
      );
      expect(pausedUserRes.status).toBe(409);
      expect((await pausedUserRes.json()).code).toBe("ROOM_PAUSED");

      const pausedContinueRes = await chatPostRoute(
        makeAuthedRequest("http://localhost/api/chat", hostId, {
          body: {
            campaignId: created.campaignId,
            continueNarration: true,
            messages: [],
          },
        }),
      );
      expect(pausedContinueRes.status).toBe(409);
      expect((await pausedContinueRes.json()).code).toBe("ROOM_PAUSED");

      const pausedAssistantRes = await chatPostRoute(
        makeAuthedRequest("http://localhost/api/chat", playerId, {
          body: {
            campaignId: created.campaignId,
            activeActorId: "pc_brenna",
            messages: [
              {
                id: "a1",
                role: "assistant",
                parts: [{ type: "text", text: "Continuar tras tirada." }],
              },
            ],
          },
        }),
      );
      expect(pausedAssistantRes.status).toBe(409);
      expect((await pausedAssistantRes.json()).code).toBe("ROOM_PAUSED");

      // Unpause: out-of-turn user message still enforces canActInCombat (403 NOT_YOUR_TURN)
      await store.setRoomPaused(created.campaignId, hostId, false);
      const outOfTurnUserRes = await chatPostRoute(
        makeAuthedRequest("http://localhost/api/chat", playerId, {
          body: {
            campaignId: created.campaignId,
            activeActorId: "pc_brenna",
            messages: [
              {
                id: "u2",
                role: "user",
                parts: [{ type: "text", text: "Intento colar turno." }],
              },
            ],
          },
        }),
      );
      expect(outOfTurnUserRes.status).toBe(403);
      expect((await outOfTurnUserRes.json()).code).toBe("NOT_YOUR_TURN");

      // Unmatched/forged assistant continuation is rejected by canonical history check (409 STALE_ROOM_STATE)
      const unmatchedAssistantRes = await chatPostRoute(
        makeAuthedRequest("http://localhost/api/chat", playerId, {
          body: {
            campaignId: created.campaignId,
            activeActorId: "pc_brenna",
            messages: [
              {
                id: "a2",
                role: "assistant",
                parts: [{ type: "text", text: "Intento colar turno." }],
              },
            ],
          },
        }),
      );
      expect(unmatchedAssistantRes.status).toBe(409);
      expect((await unmatchedAssistantRes.json()).code).toBe("STALE_ROOM_STATE");
    } finally {
      if (prevKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = prevKey;
      }
    }
  });

  it("economy-transaction rejects buy/sell without merchant and enforces catalog pricing", async () => {
    const store = new InMemoryGameStore();
    const guestId = randomUUID();
    const loaded = await store.createCampaign({
      guestId,
      party: [{ presetId: "pc_kael" }],
      mode: "digital",
      ruleset: "5e-full",
    });

    let state = loaded.state;
    const rt: DmToolRuntime = {
      campaignId: loaded.campaignId,
      sessionId: loaded.sessionId,
      guestId,
      adventurePack: loaded.adventurePack,
      getState: () => state,
      getInitialState: () => loaded.initialState,
      getEvents: () => loaded.events,
      getLogHeadSeq: () => state.lastSeq,
      commitEvent: async (_ev, nextState) => {
        state = nextState;
      },
      commitRollback: async () => ({
        ok: false,
        code: "FORBIDDEN",
        messageEs: "No usado",
      }),
      rng: createRng("econ-tool-test"),
      createId: () => randomUUID(),
      now: () => "2026-12-17T12:00:00.000Z",
    };

    const tools = createDmTools(rt);

    // 1) No merchant in scene -> NO_MERCHANT_PRESENT
    const noMerchantBuy = await execTool(tools.economy_transaction, {
      sceneId: state.sceneId,
      actorId: "pc_kael",
      kind: "buy",
      itemId: "leather",
      quantity: 1,
    });
    expect(noMerchantBuy.ok).toBe(false);
    expect(noMerchantBuy.code).toBe("NO_MERCHANT_PRESENT");

    const noMerchantSell = await execTool(tools.economy_transaction, {
      sceneId: state.sceneId,
      actorId: "pc_kael",
      kind: "sell",
      itemId: "leather",
      quantity: 1,
    });
    expect(noMerchantSell.ok).toBe(false);
    expect(noMerchantSell.code).toBe("NO_MERCHANT_PRESENT");

    // 2) Add merchant NPC, then LLM unitPriceGold tampering is ignored for catalog items
    const npcRes = resolveNpcUpdate(
      state,
      { name: "Bram el Tendero", roleEs: "Mercader fluvial" },
      {
        rng: createRng("econ-npc"),
        createId: () => randomUUID(),
        now: () => "2026-12-17T12:00:00.000Z",
      },
    );
    if (!npcRes.ok) throw new Error(npcRes.messageEs);
    state = npcRes.state;

    // Plate costs 1500 po in catalog; passing unitPriceGold: 1 must fail INSUFFICIENT_GOLD
    const tamperedBuy = await execTool(tools.economy_transaction, {
      sceneId: state.sceneId,
      actorId: "pc_kael",
      kind: "buy",
      itemId: "plate",
      quantity: 1,
      unitPriceGold: 1,
    });
    expect(tamperedBuy.ok).toBe(false);
    expect(tamperedBuy.code).toBe("INSUFFICIENT_GOLD");

    // Selling leather (catalog buy 10 po -> sell 5 po) with unitPriceGold: 999 sells at 5 po
    const tamperedSell = await execTool(tools.economy_transaction, {
      sceneId: state.sceneId,
      actorId: "pc_kael",
      kind: "sell",
      itemId: "leather",
      quantity: 1,
      unitPriceGold: 999,
    });
    expect(tamperedSell.ok).toBe(true);
    expect(tamperedSell.unitPriceGold).toBe(5);
    expect(tamperedSell.goldAfter).toBe(20);
  });

  it("use_feature and heal surface clear declare_check guidance on WRONG_MODE in Manual mode", async () => {
    const store = new InMemoryGameStore();
    const guestId = randomUUID();
    const loaded = await store.createCampaign({
      guestId,
      party: [{ presetId: "pc_brenna" }, { presetId: "pc_kael" }],
      mode: "hybrid",
      ruleset: "5e-full",
    });

    // Set Brenna wounded and Kael at 0 HP (dying) so heal sources are eligible
    const brenna = loaded.state.characters.pc_brenna!;
    const kael = loaded.state.characters.pc_kael!;
    let state: GameState = {
      ...loaded.state,
      characters: {
        ...loaded.state.characters,
        pc_brenna: {
          ...brenna,
          hp: { ...brenna.hp, current: 5 },
        },
        pc_kael: {
          ...kael,
          hp: { ...kael.hp, current: 0 },
        },
      },
    };

    const rt: DmToolRuntime = {
      campaignId: loaded.campaignId,
      sessionId: loaded.sessionId,
      guestId,
      adventurePack: loaded.adventurePack,
      getState: () => state,
      getInitialState: () => loaded.initialState,
      getEvents: () => loaded.events,
      getLogHeadSeq: () => state.lastSeq,
      commitEvent: async (_ev, nextState) => {
        state = nextState;
      },
      commitRollback: async () => ({
        ok: false,
        code: "FORBIDDEN",
        messageEs: "No usado",
      }),
      rng: createRng("wrong-mode-tools"),
      createId: () => randomUUID(),
      now: () => "2026-12-17T12:00:00.000Z",
    };

    const tools = createDmTools(rt);

    const featOut = await execTool(tools.use_feature, {
      sceneId: state.sceneId,
      actorId: "pc_brenna",
      featureId: "second_wind",
    });
    expect(featOut.ok).toBe(false);
    expect(featOut.code).toBe("WRONG_MODE");
    expect(featOut.messageEs).toContain("declare_check");
    expect(featOut.messageEs).not.toContain("declaredRoll");

    const healPotionOut = await execTool(tools.heal, {
      sceneId: state.sceneId,
      actorId: "pc_brenna",
      targetId: "pc_brenna",
      source: "potion",
      reason: "Curar heridas",
    });
    expect(healPotionOut.ok).toBe(false);
    expect(healPotionOut.code).toBe("WRONG_MODE");
    expect(healPotionOut.messageEs).toContain("declare_check");
    expect(healPotionOut.messageEs).not.toContain("declaredRoll");

    const healMedOut = await execTool(tools.heal, {
      sceneId: state.sceneId,
      actorId: "pc_brenna",
      targetId: "pc_kael",
      source: "medicine_stabilize",
      reason: "Estabilizar a Kael",
    });
    expect(healMedOut.ok).toBe(false);
    expect(healMedOut.code).toBe("WRONG_MODE");
    expect(healMedOut.messageEs).toContain("declare_check");
    expect(healMedOut.messageEs).not.toContain("declaredRoll");
  });

  it("closeRoom removes non-owner members, clears queue/pending requests, and revokes remote access", async () => {
    const store = getDefaultGameStore();
    const hostId = randomUUID();
    const playerId = randomUUID();
    const requesterId = randomUUID();

    const created = await store.createCampaign({
      guestId: hostId,
      party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
      mode: "hybrid",
    });

    const opened = await store.openRoom(created.campaignId, hostId);
    expect(opened?.roomCode).toBeTruthy();

    await store.joinRoomByCode(opened!.roomCode!, playerId, "Sofía");
    await store.claimActor(created.campaignId, playerId, "pc_brenna");
    await store.setRoomPaused(created.campaignId, hostId, true);
    await store.enqueueRoomAction(
      created.campaignId,
      playerId,
      "pc_brenna",
      "Espero en la puerta.",
    );

    await store.joinRoomByCode(
      opened!.roomCode!,
      requesterId,
      "Invitado pendiente",
    );
    const extraChar: Character = {
      ...createPresetCharacter("pc_theron"),
      id: "pc_guest_req",
    };
    const joinReq = await store.createRoomJoinRequest(
      created.campaignId,
      requesterId,
      {
        displayName: "Invitado pendiente",
        character: extraChar,
      },
    );
    expect(joinReq.ok).toBe(true);

    const closeRes = await roomAdminRoute(
      makeAuthedRequest("http://localhost/api/game/rooms", hostId, {
        body: { action: "close", campaignId: created.campaignId },
      }),
    );
    expect(closeRes.status).toBe(200);
    const closeJson = (await closeRes.json()) as {
      ok: boolean;
      room: NonNullable<Awaited<ReturnType<typeof store.closeRoom>>>;
    };
    expect(closeJson.ok).toBe(true);
    expect(closeJson.room.roomCode).toBeNull();
    expect(closeJson.room.roomChannelSecret).toBeNull();
    expect(closeJson.room.paused).toBe(false);
    expect(closeJson.room.members).toHaveLength(1);
    expect(closeJson.room.members[0]?.role).toBe("owner");
    expect(closeJson.room.queue).toHaveLength(0);
    expect(closeJson.room.joinRequests ?? []).toHaveLength(0);
    expect(isRemoteRoomActive(closeJson.room)).toBe(false);

    // Removed guest no longer has access
    expect(await store.loadCampaign(created.campaignId, playerId)).toBeNull();
    expect(await store.getCampaignAccess(created.campaignId, playerId)).toBeNull();
  });

  it("pc_brenna preset matches SRD 5.2.1 Hill Dwarf Fighter stats", () => {
    const brenna = createPresetCharacter("pc_brenna", "digital");
    expect(brenna.speed).toBe(30);
    expect(brenna.resistances).toEqual(["poison"]);
    expect(brenna.weaponMasteries).toHaveLength(3);
    expect(brenna.weaponMasteries).toContain("longsword");
    expect(brenna.features?.some((f) => f.id === "fighting_style:defense")).toBe(
      true,
    );
    expect(brenna.features?.some((f) => f.id === "fighting_style")).toBe(false);
    expect(brenna.ac).toBe(17);
    expect(computeCharacterAc(brenna)).toBe(17);

    const summary = CHARACTER_PRESETS.find((p) => p.id === "pc_brenna");
    expect(summary?.summaryEs).toContain("CA 17");
  });
});

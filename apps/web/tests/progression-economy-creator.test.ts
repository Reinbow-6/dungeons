import { randomUUID } from "node:crypto";
import {
  computeCharacterAc,
  createRng,
  reduceEvents,
  startCombat,
  type CustomCharacterInput,
} from "@dungeons/rules";
import type { ToolExecutionOptions } from "ai";
import { describe, expect, it } from "vitest";

import {
  buildDmDynamicTurnContext,
  createDmTools,
  selectActiveDmTools,
  type DmToolRuntime,
} from "@/agent/agent";
import { extractDeterministicFactsFromEvent } from "@/agent/subagents/memory/agent";
import { POST as campaignsPost } from "@/app/api/game/campaigns/route";
import { POST as economyPost } from "@/app/api/game/economy/route";
import { POST as levelUpPost } from "@/app/api/game/level-up/route";
import { POST as partyPost } from "@/app/api/game/party/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { formatGameEventToast } from "@/lib/game/event-toast";
import { performRollback } from "@/lib/game/operations";
import {
  buildInitialPartyCampaignState,
  CHARACTER_PRESETS,
  createPresetCharacter,
} from "@/lib/game/presets";
import { getDefaultGameStore, InMemoryGameStore } from "@/lib/game/store";

const EXEC_OPTS: ToolExecutionOptions<never> = {
  toolCallId: "test-call",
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
  return (await t.execute!(input, EXEC_OPTS)) as O;
}

function withMemoryEnv<T>(fn: () => Promise<T>): Promise<T> {
  const mutableEnv = process.env as Record<string, string | undefined>;
  const prevDbUrl = mutableEnv.DATABASE_URL;
  const prevNodeEnv = mutableEnv.NODE_ENV;
  delete mutableEnv.DATABASE_URL;
  if (mutableEnv.NODE_ENV === "production") {
    mutableEnv.NODE_ENV = "test";
  }
  return fn().finally(() => {
    if (prevDbUrl === undefined) {
      delete mutableEnv.DATABASE_URL;
    } else {
      mutableEnv.DATABASE_URL = prevDbUrl;
    }
    if (prevNodeEnv === undefined) {
      delete mutableEnv.NODE_ENV;
    } else {
      mutableEnv.NODE_ENV = prevNodeEnv;
    }
  });
}

function makeCookieHeader(guestId: string): string {
  const token = createGuestSessionToken(guestId);
  return `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

function makeSampleCustomHero(
  overrides: Partial<CustomCharacterInput> = {},
): CustomCharacterInput {
  return {
    name: "Doran Escudoferro",
    speciesId: "hill_dwarf",
    classId: "cleric",
    backgroundId: "acolyte",
    abilityMethod: "point-buy",
    baseAbilities: { str: 14, dex: 10, con: 14, int: 8, wis: 15, cha: 10 },
    backgroundBonuses: { wis: 2, con: 1 },
    chosenSkills: ["medicine", "persuasion"],
    ...overrides,
  };
}

describe("P3 Presets, Custom Character Creator, Progression & Integer-Gold Economy", () => {
  it("populates xp=0, gold=15, classId, speciesId, features, and AC-consistent armor/shield on all 6 presets", () => {
    for (const info of CHARACTER_PRESETS) {
      const char = createPresetCharacter(info.id, "digital");
      expect(char.xp).toBe(0);
      expect(char.gold).toBe(15);
      expect(char.classId).toBeDefined();
      expect(char.speciesId).toBeDefined();
      expect(char.features?.length ?? 0).toBeGreaterThan(0);
      expect(char.equippedArmorId).not.toBeUndefined();
      expect(typeof char.shieldEquipped).toBe("boolean");
      expect(computeCharacterAc(char)).toBe(char.ac);
    }

    const mixedState = buildInitialPartyCampaignState({
      campaignId: "camp_mixed",
      sessionId: "sess_mixed",
      party: [
        { presetId: "pc_kael", playerName: "Eze" },
        { presetId: "pc_brenna" },
        { presetId: "pc_lira" },
        { presetId: "pc_seraphina" },
        { custom: makeSampleCustomHero(), playerName: "Sofi" },
      ],
      mode: "hybrid",
      ruleset: "5e-full",
    });

    const ids = Object.keys(mixedState.characters);
    expect(ids).toHaveLength(5);
    expect(ids).toContain("pc_doran_escudoferro");
    expect(mixedState.characters.pc_doran_escudoferro?.playerName).toBe("Sofi");
    expect(mixedState.characters.pc_doran_escudoferro?.rollAuthority).toBe(
      "player-declared",
    );
  });

  it("supports mixed preset + custom party in POST /api/game/campaigns and POST /api/game/party (Zod v3/v4 boundary)", async () => {
    await withMemoryEnv(async () => {
      const guestId = randomUUID();
      const cookie = makeCookieHeader(guestId);

      // Rejects duplicate actor IDs
      const dupRes = await campaignsPost(
        new Request("http://localhost/api/game/campaigns", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            party: [
              { presetId: "pc_kael" },
              { custom: makeSampleCustomHero({ id: "pc_kael" }) },
            ],
          }),
        }),
      );
      expect(dupRes.status).toBe(400);

      // Rejects invalid custom character (point buy over budget)
      const invalidCustomRes = await campaignsPost(
        new Request("http://localhost/api/game/campaigns", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            party: [
              {
                custom: makeSampleCustomHero({
                  baseAbilities: { str: 15, dex: 15, con: 15, int: 15, wis: 15, cha: 15 },
                }),
              },
            ],
          }),
        }),
      );
      expect(invalidCustomRes.status).toBe(400);

      // Rejects > 5 party members
      const tooManyRes = await campaignsPost(
        new Request("http://localhost/api/game/campaigns", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            party: [
              { presetId: "pc_kael" },
              { presetId: "pc_brenna" },
              { presetId: "pc_lira" },
              { presetId: "pc_seraphina" },
              { presetId: "pc_theron" },
              { presetId: "pc_orfeo" },
            ],
          }),
        }),
      );
      expect(tooManyRes.status).toBe(400);

      // Creates mixed campaign cleanly
      const createRes = await campaignsPost(
        new Request("http://localhost/api/game/campaigns", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            mode: "hybrid",
            ruleset: "5e-full",
            party: [
              { presetId: "pc_kael", playerName: "Eze" },
              { custom: makeSampleCustomHero(), playerName: "Sofi" },
            ],
          }),
        }),
      );
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as {
        campaignId: string;
        state: { characters: Record<string, { rollAuthority: string; gold?: number; xp?: number }> };
      };
      expect(Object.keys(created.state.characters)).toEqual([
        "pc_kael",
        "pc_doran_escudoferro",
      ]);
      expect(created.state.characters.pc_doran_escudoferro?.rollAuthority).toBe(
        "player-declared",
      );
      expect(created.state.characters.pc_doran_escudoferro?.gold).toBe(18);
      expect(created.state.characters.pc_doran_escudoferro?.xp).toBe(0);

      // Adds another custom hero mid-campaign via POST /api/game/party
      const addCustomRes = await partyPost(
        new Request("http://localhost/api/game/party", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: created.campaignId,
            playerName: "Mati",
            custom: {
              name: "Vespera Sombra",
              speciesId: "wood_elf",
              classId: "rogue",
              backgroundId: "criminal",
              abilityMethod: "standard-array",
              baseAbilities: { str: 8, dex: 15, con: 13, int: 12, wis: 14, cha: 10 },
              backgroundBonuses: { dex: 2, con: 1 },
              chosenSkills: ["acrobatics", "investigation", "perception", "stealth"],
              expertiseSkills: ["stealth", "perception"],
            },
          }),
        }),
      );
      expect(addCustomRes.status).toBe(200);
      const addedJson = (await addCustomRes.json()) as {
        ok: boolean;
        state: { characters: Record<string, { rollAuthority: string; playerName?: string }> };
      };
      expect(addedJson.ok).toBe(true);
      expect(addedJson.state.characters.pc_vespera_sombra?.playerName).toBe("Mati");
      expect(addedJson.state.characters.pc_vespera_sombra?.rollAuthority).toBe(
        "player-declared",
      );
    });
  });

  it("handles POST /api/game/level-up (XP gate, milestone, ASI/Feat, deterministic facts & rollback)", async () => {
    await withMemoryEnv(async () => {
      const guestId = randomUUID();
      const cookie = makeCookieHeader(guestId);
      const store = getDefaultGameStore();

      const loaded = await store.createCampaign({
        guestId,
        presetId: "pc_theron",
        ruleset: "5e-full",
      });

      // Premature level-up fails with 422 INSUFFICIENT_XP
      const failRes = await levelUpPost(
        new Request("http://localhost/api/game/level-up", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: loaded.campaignId,
            actorId: "pc_theron",
            hpMethod: "average",
          }),
        }),
      );
      expect(failRes.status).toBe(422);
      expect(await failRes.json()).toMatchObject({
        ok: false,
        code: "INSUFFICIENT_XP",
      });

      // Milestone level-ups 1 -> 2 -> 3 -> 4 (with feat + spell)
      for (const payload of [
        { hpMethod: "average", milestone: true, learnSpells: ["thunderwave"] },
        { hpMethod: "average", milestone: true, learnSpells: ["scorching-ray"] },
        {
          hpMethod: "average",
          milestone: true,
          featId: "tough",
          learnSpells: ["misty-step"],
        },
      ]) {
        const res = await levelUpPost(
          new Request("http://localhost/api/game/level-up", {
            method: "POST",
            headers: { "content-type": "application/json", cookie },
            body: JSON.stringify({
              campaignId: loaded.campaignId,
              actorId: "pc_theron",
              ...payload,
            }),
          }),
        );
        expect(res.status).toBe(200);
      }

      const afterLv4 = await store.loadCampaign(loaded.campaignId, guestId);
      const theron = afterLv4!.state.characters.pc_theron!;
      expect(theron.level).toBe(4);
      expect(theron.spellSlots["1"]).toEqual({ current: 4, max: 4 });
      expect(theron.spellSlots["2"]).toEqual({ current: 3, max: 3 });
      expect(theron.knownSpells).toContain("misty-step");
      expect(theron.features?.some((f) => f.id === "tough")).toBe(true);
      expect(
        afterLv4!.memoryFacts.some((f) => f.content.includes("nivel 4")),
      ).toBe(true);

      // Rollback to seq 2 restores level 3 and removes level-4 fact
      const rb = await performRollback({
        campaignId: loaded.campaignId,
        guestId,
        targetSeq: 2,
        store,
      });
      expect(rb.ok).toBe(true);
      if (!rb.ok) return;
      expect(rb.state.characters.pc_theron?.level).toBe(3);
      expect(rb.state.characters.pc_theron?.spellSlots["2"]).toEqual({
        current: 2,
        max: 2,
      });
      expect(
        rb.memoryFacts.some((f) => f.content.includes("nivel 4")),
      ).toBe(false);

      // Also verifies asiIncreases payload format at level 4
      const asiLv4 = await levelUpPost(
        new Request("http://localhost/api/game/level-up", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: loaded.campaignId,
            actorId: "pc_theron",
            hpMethod: "average",
            milestone: true,
            asiIncreases: { int: 2 },
          }),
        }),
      );
      expect(asiLv4.status).toBe(200);
      const afterAsi = (await asiLv4.json()) as {
        state: { characters: Record<string, { abilities: { int: number } }> };
      };
      expect(afterAsi.state.characters.pc_theron?.abilities.int).toBe(18);
    });
  });

  it("handles POST /api/game/economy (buy, SRD fallback, tamper guard, equip/unequip AC, sell, transfer, combat lock)", async () => {
    await withMemoryEnv(async () => {
      const guestId = randomUUID();
      const cookie = makeCookieHeader(guestId);
      const store = getDefaultGameStore();

      const loaded = await store.createCampaign({
        guestId,
        party: [{ presetId: "pc_brenna" }, { presetId: "pc_kael" }],
        ruleset: "5e-full",
      });

      // Transfer gold from kael to brenna (15 -> 5 kael, 15 -> 25 brenna)
      const transferRes = await economyPost(
        new Request("http://localhost/api/game/economy", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: loaded.campaignId,
            action: "transfer",
            actorId: "pc_kael",
            targetActorId: "pc_brenna",
            amount: 10,
            reason: "Fondo común para raciones",
          }),
        }),
      );
      expect(transferRes.status).toBe(200);
      const transferJson = (await transferRes.json()) as {
        state: { characters: Record<string, { gold?: number }> };
      };
      expect(transferJson.state.characters.pc_kael?.gold).toBe(5);
      expect(transferJson.state.characters.pc_brenna?.gold).toBe(25);

      // Client price-tampering on catalog item (plate = 1500 po, NOT 1 po) fails INSUFFICIENT_GOLD
      const tamperRes = await economyPost(
        new Request("http://localhost/api/game/economy", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: loaded.campaignId,
            action: "buy",
            actorId: "pc_brenna",
            itemId: "plate",
            quantity: 1,
            unitPrice: 1,
          }),
        }),
      );
      expect(tamperRes.status).toBe(422);
      expect(await tamperRes.json()).toMatchObject({
        ok: false,
        code: "INSUFFICIENT_GOLD",
      });

      // Buy leather armor (10 po) + SRD item crowbar (2 po)
      const buyCrowbar = await economyPost(
        new Request("http://localhost/api/game/economy", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: loaded.campaignId,
            action: "buy",
            actorId: "pc_brenna",
            itemId: "crowbar",
            quantity: 1,
          }),
        }),
      );
      expect(buyCrowbar.status).toBe(200);
      const afterCrowbar = (await buyCrowbar.json()) as {
        goldAfter: number;
        state: { characters: Record<string, { inventory: Array<{ itemId: string }> }> };
      };
      expect(afterCrowbar.goldAfter).toBe(23);
      expect(
        afterCrowbar.state.characters.pc_brenna?.inventory.some(
          (i) => i.itemId === "crowbar",
        ),
      ).toBe(true);

      // Unequip shield on Brenna -> AC 16 -> 14
      const unequipRes = await economyPost(
        new Request("http://localhost/api/game/economy", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: loaded.campaignId,
            action: "unequip",
            actorId: "pc_brenna",
            itemId: "shield",
          }),
        }),
      );
      expect(unequipRes.status).toBe(200);
      expect(await unequipRes.json()).toMatchObject({
        ok: true,
        acBefore: 16,
        acAfter: 14,
        shieldEquipped: false,
      });

      // Sell shield (+5 po -> 23 -> 28 po)
      const sellRes = await economyPost(
        new Request("http://localhost/api/game/economy", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: loaded.campaignId,
            action: "sell",
            actorId: "pc_brenna",
            itemId: "shield",
            quantity: 1,
          }),
        }),
      );
      expect(sellRes.status).toBe(200);
      expect(await sellRes.json()).toMatchObject({
        ok: true,
        goldAfter: 28,
      });

      // Combat locks market buy/sell
      const reloaded = (await store.loadCampaign(loaded.campaignId, guestId))!;
      const started = startCombat(
        reloaded.state,
        {
          sceneId: reloaded.state.sceneId,
          enemies: [
            {
              id: "scout_1",
              name: "Explorador",
              hp: 10,
              ac: 12,
              dexMod: 2,
              attacks: [
                {
                  id: "bow",
                  nameEs: "Arco",
                  attackBonus: 4,
                  damageDice: "1d6+2",
                  damageType: "piercing",
                },
              ],
            },
          ],
        },
        {
          rng: createRng("econ-combat"),
          createId: () => randomUUID(),
          now: () => new Date().toISOString(),
        },
      );
      if (!started.ok) throw new Error(started.messageEs);
      await store.appendEvent(
        reloaded.campaignId,
        reloaded.sessionId,
        started.event,
        started.nextState,
        reloaded.logHeadSeq,
      );

      const blockedBuy = await economyPost(
        new Request("http://localhost/api/game/economy", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            campaignId: loaded.campaignId,
            action: "buy",
            actorId: "pc_brenna",
            itemId: "rations",
            quantity: 1,
          }),
        }),
      );
      expect(blockedBuy.status).toBe(422);
      expect(await blockedBuy.json()).toMatchObject({
        ok: false,
        code: "IN_COMBAT",
      });
    });
  });

  it("registers award_xp & economy_transaction in both modes, auto-awards XP on victory, updates <game_state>, and formats toasts/facts", async () => {
    const store = new InMemoryGameStore();
    const guestId = randomUUID();
    const loaded = await store.createCampaign({
      guestId,
      party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
      mode: "hybrid",
      ruleset: "5e-full",
    });

    let state = loaded.state;
    let events = loaded.events;
    let headSeq = loaded.logHeadSeq;

    const rt: DmToolRuntime = {
      campaignId: loaded.campaignId,
      sessionId: loaded.sessionId,
      guestId,
      adventurePack: loaded.adventurePack,
      getState: () => state,
      getInitialState: () => loaded.initialState,
      getEvents: () => events,
      getLogHeadSeq: () => headSeq,
      commitEvent: async (event, nextState, expectedSeq) => {
        await store.appendEvent(
          loaded.campaignId,
          loaded.sessionId,
          event,
          nextState,
          expectedSeq ?? headSeq,
        );
        state = nextState;
        events = [...events, event];
        headSeq = event.seq;
      },
      commitRollback: async (targetSeq, reason) => {
        const rb = await performRollback({
          campaignId: loaded.campaignId,
          guestId,
          targetSeq,
          reason,
          store,
        });
        if (rb.ok) {
          state = rb.state;
          events = rb.events;
          headSeq = rb.logHeadSeq;
        }
        return rb;
      },
      rng: createRng("dm-p3-seed"),
      createId: () => randomUUID(),
      now: () => new Date().toISOString(),
    };

    const tools = createDmTools(rt);
    const activeHybrid = selectActiveDmTools(tools, state);
    expect(activeHybrid.award_xp).toBeDefined();
    expect(activeHybrid.economy_transaction).toBeDefined();

    // 1. DM awards XP via award_xp
    const xpOut = await execTool(tools.award_xp, {
      sceneId: state.sceneId,
      amount: 600,
      splitAcrossParty: true,
      reason: "Parlamento resuelto sin bajas",
    });
    expect(xpOut.ok).toBe(true);
    expect(state.characters.pc_kael?.xp).toBe(300);
    expect(state.characters.pc_brenna?.xp).toBe(300);

    // 2. DM runs economy_transaction (currency + buy + equip)
    const goldOut = await execTool(tools.economy_transaction, {
      sceneId: state.sceneId,
      actorId: "pc_kael",
      kind: "currency",
      goldDelta: 50,
      reason: "Adelanto de escolta",
    });
    expect(goldOut.ok).toBe(true);
    expect(state.characters.pc_kael?.gold).toBe(65);

    const buyArmorOut = await execTool(tools.economy_transaction, {
      sceneId: state.sceneId,
      actorId: "pc_kael",
      kind: "buy",
      itemId: "studded-leather",
      quantity: 1,
      merchantName: "Mercader ribereño",
    });
    expect(buyArmorOut.ok).toBe(true);
    expect(state.characters.pc_kael?.gold).toBe(20);

    const equipOut = await execTool(tools.economy_transaction, {
      sceneId: state.sceneId,
      actorId: "pc_kael",
      kind: "equip",
      itemId: "studded-leather",
    });
    expect(equipOut.ok).toBe(true);
    expect(equipOut.acAfter).toBe(15); // 12 + 3 DEX

    // 3. <game_state> includes XP, [SUBIDA DISPONIBLE], gold (po), and features
    const { dynamicTurnContext } = buildDmDynamicTurnContext(state, events);
    expect(dynamicTurnContext).toContain("300/300 PX [SUBIDA DISPONIBLE]");
    expect(dynamicTurnContext).toContain("20 po");
    expect(dynamicTurnContext).toContain("Rasgos y dotes:");

    // 4. combat_end with victory auto-awards enemyXpTotal from defeated bestiary enemies
    const combatStartOut = await execTool(tools.combat_start, {
      sceneId: state.sceneId,
      enemies: [{ creatureId: "explorador_espesura", count: 2 }],
    });
    expect(combatStartOut.ok).toBe(true);

    // Mark both enemies defeated on combat state for deterministic victory test
    const combatEndedState = {
      ...state,
      combat: {
        ...state.combat!,
        combatants: state.combat!.combatants.map((c) =>
          c.kind === "enemy" ? { ...c, hp: { ...c.hp, current: 0 }, defeated: true } : c,
        ),
      },
    };
    state = combatEndedState;

    const victoryOut = await execTool(tools.combat_end, {
      sceneId: state.sceneId,
      outcome: "victory",
      reason: "Exploradores vencidos",
    });
    expect(victoryOut.ok).toBe(true);
    // 2 * explorador_espesura (CR 0.5 = 100 XP each) = 200 XP -> split 100 each
    expect(victoryOut.enemyXpTotal).toBe(200);
    expect(state.characters.pc_kael?.xp).toBe(400);
    expect(state.characters.pc_brenna?.xp).toBe(400);

    // 5. combat_end victory with 0 enemy XP (e.g. enemies with no CR/XP) handles cleanly without error
    const customCombat = startCombat(
      state,
      {
        sceneId: state.sceneId,
        enemies: [
          {
            id: "sombra_sin_cr",
            name: "Ilusión",
            hp: 1,
            ac: 10,
            dexMod: 0,
            attacks: [
              {
                id: "toque",
                nameEs: "Toque",
                attackBonus: 2,
                damageDice: "1d4",
                damageType: "psychic",
              },
            ],
          },
        ],
      },
      {
        rng: createRng("zero-xp"),
        createId: () => randomUUID(),
        now: () => new Date().toISOString(),
      },
    );
    if (!customCombat.ok) throw new Error(customCombat.messageEs);
    state = {
      ...customCombat.nextState,
      combat: {
        ...customCombat.nextState.combat!,
        combatants: customCombat.nextState.combat!.combatants.map((c) =>
          c.kind === "enemy" ? { ...c, hp: { ...c.hp, current: 0 }, defeated: true } : c,
        ),
      },
    };
    const zeroVictoryOut = await execTool(tools.combat_end, {
      sceneId: state.sceneId,
      outcome: "victory",
      reason: "Ilusión disipada",
    });
    expect(zeroVictoryOut.ok).toBe(true);
    expect(zeroVictoryOut.enemyXpTotal).toBe(0);
    expect(zeroVictoryOut.xpSeq).toBeUndefined();
    expect(state.characters.pc_kael?.xp).toBe(400);

    // 6. Toasts & deterministic memory facts cover all new event types
    for (const ev of events) {
      const toast = formatGameEventToast(ev);
      expect(toast.title.length).toBeGreaterThan(0);
      extractDeterministicFactsFromEvent(ev, state);
    }
    const xpEv = events.find((e) => e.type === "XP_AWARDED")!;
    const tradeEv = events.find((e) => e.type === "TRADE_COMPLETED")!;
    const equipEv = events.find((e) => e.type === "EQUIPMENT_CHANGED")!;
    const currEv = events.find((e) => e.type === "CURRENCY_CHANGED")!;
    expect(formatGameEventToast(xpEv).title).toContain("PX");
    expect(formatGameEventToast(tradeEv).title).toContain("Compra");
    expect(formatGameEventToast(equipEv).title).toContain("Equipado");
    expect(formatGameEventToast(currEv).title).toContain("po");
    expect(extractDeterministicFactsFromEvent(xpEv, state)).toHaveLength(1);
    expect(extractDeterministicFactsFromEvent(tradeEv, state)).toHaveLength(1);
    expect(extractDeterministicFactsFromEvent(equipEv, state)).toHaveLength(1);
    expect(extractDeterministicFactsFromEvent(currEv, state)).toHaveLength(1);
    expect(reduceEvents(loaded.initialState, events).characters.pc_kael?.ac).toBe(
      15,
    );
  });
});

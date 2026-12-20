import { randomUUID } from "node:crypto";
import {
  createRng,
  reduceEvents,
  resolveCurrencyTransfer,
  startCombat,
} from "@dungeons/rules";
import { describe, expect, it } from "vitest";

import { POST as introPostRoute } from "@/app/api/game/campaigns/intro/route";
import { POST as declareCheckPostRoute } from "@/app/api/game/declare-check/route";
import { POST as economyPostRoute } from "@/app/api/game/economy/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { describeGameEvent } from "@/lib/game/event-description";
import { getDefaultGameStore } from "@/lib/game/store";

function makeAuthedRequest(
  url: string,
  guestId: string,
  body: unknown,
): Request {
  const token = createGuestSessionToken(guestId);
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}`,
    },
    body: JSON.stringify(body),
  });
}

describe("AUD-04: transferencias atómicas, autoRoll unificado e intro idempotente", () => {
  it("emite un único evento CURRENCY_CHANGED atómico en transferencia P2P y pasa replay", async () => {
    const store = getDefaultGameStore();
    const hostId = randomUUID();
    const created = await store.createCampaign({
      guestId: hostId,
      party: [
        { presetId: "pc_kael" },
        { presetId: "pc_brenna" },
        { presetId: "pc_seraphina" },
      ],
      mode: "digital",
      ruleset: "5e-full",
    });

    const kaelBefore = created.state.characters.pc_kael?.gold ?? 0;
    const brennaBefore = created.state.characters.pc_brenna?.gold ?? 0;
    expect(kaelBefore).toBeGreaterThanOrEqual(5);

    const selfErr = resolveCurrencyTransfer(
      created.state,
      { fromActorId: "pc_kael", toActorId: "pc_kael", amount: 2 },
      {
        rng: createRng("self-transfer"),
        createId: () => randomUUID(),
        now: () => "2026-12-10T21:30:00.000Z",
      },
    );
    expect(selfErr.ok).toBe(false);

    const res = await economyPostRoute(
      makeAuthedRequest("http://localhost/api/game/economy", hostId, {
        campaignId: created.campaignId,
        action: "transfer",
        actorId: "pc_kael",
        targetActorId: "pc_brenna",
        amount: 5,
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      events: Array<{
        type: string;
        seq: number;
        stateDelta: { goldChanges?: Array<{ actorId: string; after: number }> };
      }>;
      state: { characters: Record<string, { gold: number }> };
    };
    expect(json.ok).toBe(true);
    expect(json.events).toHaveLength(1);
    expect(json.events[0]?.type).toBe("CURRENCY_CHANGED");
    expect(json.events[0]?.stateDelta.goldChanges).toHaveLength(2);
    expect(json.state.characters.pc_kael?.gold).toBe(kaelBefore - 5);
    expect(json.state.characters.pc_brenna?.gold).toBe(brennaBefore + 5);

    const reloaded = await store.loadCampaign(created.campaignId, hostId);
    expect(reloaded).not.toBeNull();
    const replayed = reduceEvents(reloaded!.initialState, reloaded!.events);
    expect(replayed.characters.pc_kael?.gold).toBe(kaelBefore - 5);
    expect(replayed.characters.pc_brenna?.gold).toBe(brennaBefore + 5);

    const described = describeGameEvent(reloaded!.events.at(-1)!);
    expect(described.text).toContain("transfirió 5 po");
  });

  it("autoRoll: true resuelve los propósitos sin exigir declared en modo digital", async () => {
    const store = getDefaultGameStore();
    const hostId = randomUUID();
    const created = await store.createCampaign({
      guestId: hostId,
      party: [
        { presetId: "pc_kael" },
        { presetId: "pc_brenna" },
        { presetId: "pc_seraphina" },
      ],
      mode: "digital",
      ruleset: "5e-full",
    });

    // 1. check
    const checkRes = await declareCheckPostRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        campaignId: created.campaignId,
        sceneId: created.state.sceneId,
        actorId: "pc_kael",
        purpose: "check",
        skill: "athletics",
        dc: 12,
        autoRoll: true,
      }),
    );
    expect(checkRes.status).toBe(200);
    const checkJson = (await checkRes.json()) as {
      result: { dieResults: number[] };
    };
    expect(checkJson.result.dieResults.length).toBeGreaterThan(0);

    // 2. investigate
    const invRes = await declareCheckPostRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        campaignId: created.campaignId,
        sceneId: created.state.sceneId,
        actorId: "pc_kael",
        purpose: "investigate",
        skill: "perception",
        autoRoll: true,
      }),
    );
    expect(invRes.status).toBe(200);
    const invJson = (await invRes.json()) as {
      result: { dieResults: number[] };
    };
    expect(invJson.result.dieResults.length).toBeGreaterThan(0);

    // 3. save
    const saveRes = await declareCheckPostRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        campaignId: created.campaignId,
        sceneId: created.state.sceneId,
        actorId: "pc_kael",
        purpose: "save",
        skill: "dex",
        dc: 12,
        autoRoll: true,
      }),
    );
    expect(saveRes.status).toBe(200);

    // 4. damage (con objetivo explícito: una tirada de daño sin targetId ya no
    //    se aplica al propio actor; se rechaza con INVALID_INPUT)
    const dmgRes = await declareCheckPostRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        campaignId: created.campaignId,
        sceneId: created.state.sceneId,
        actorId: "pc_kael",
        targetId: "pc_brenna",
        purpose: "damage",
        diceExpression: "1d8+2",
        autoRoll: true,
      }),
    );
    expect(dmgRes.status).toBe(200);

    // 5. short_rest (after taking 3 HP damage so hit dice / rest can run)
    const afterDmg = (await store.loadCampaign(created.campaignId, hostId))!;
    const hitEvent = {
      id: randomUUID(),
      campaignId: created.campaignId,
      sessionId: created.sessionId,
      seq: afterDmg.logHeadSeq + 1,
      type: "DAMAGE_APPLIED" as const,
      source: "engine" as const,
      visibility: "public" as const,
      actor: "pc_kael",
      checkId: null,
      declaredTotal: null,
      dieResults: null,
      payload: { targetId: "pc_kael", delta: -3 },
      stateDelta: {
        hpChanges: [
          {
            actorId: "pc_kael",
            before: afterDmg.state.characters.pc_kael!.hp.current,
            after: Math.max(1, afterDmg.state.characters.pc_kael!.hp.current - 3),
          },
        ],
      },
      revertedByEventId: null,
      createdAt: "2026-12-10T21:31:00.000Z",
    };
    const nextHpState = reduceEvents(afterDmg.state, [hitEvent]);
    await store.appendEvent(
      created.campaignId,
      created.sessionId,
      hitEvent,
      nextHpState,
      afterDmg.logHeadSeq,
    );

    const restRes = await declareCheckPostRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        campaignId: created.campaignId,
        sceneId: created.state.sceneId,
        actorId: "pc_kael",
        purpose: "short_rest",
        hitDiceToSpend: 1,
        autoRoll: true,
      }),
    );
    expect(restRes.status).toBe(200);

    // 6. initiative + 7. attack in combat
    const initRes = await declareCheckPostRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        campaignId: created.campaignId,
        sceneId: created.state.sceneId,
        actorId: "pc_kael",
        purpose: "initiative",
        autoRoll: true,
      }),
    );
    expect(initRes.status).toBe(200);

    const preCombat = (await store.loadCampaign(created.campaignId, hostId))!;

    const combatStart = startCombat(
      preCombat.state,
      {
        sceneId: preCombat.state.sceneId,
        enemies: [
          {
            id: "lobo_test",
            name: "Lobo",
            hp: 15,
            ac: 12,
            dexMod: 2,
            attacks: [
              {
                id: "bite",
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
        rng: createRng("aud-04-combat"),
        createId: () => randomUUID(),
        now: () => "2026-12-10T21:32:00.000Z",
      },
    );
    if (!combatStart.ok) throw new Error(combatStart.messageEs);
    await store.appendEvent(
      created.campaignId,
      created.sessionId,
      combatStart.event,
      combatStart.nextState,
      preCombat.logHeadSeq,
    );

    const atkRes = await declareCheckPostRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        campaignId: created.campaignId,
        sceneId: created.state.sceneId,
        actorId: "pc_kael",
        purpose: "attack",
        targetId: "lobo_test",
        autoRoll: true,
      }),
    );
    expect(atkRes.status).toBe(200);
    const atkJson = (await atkRes.json()) as {
      result: { dieResults: number[] };
    };
    expect(atkJson.result.dieResults.length).toBeGreaterThan(0);

    // 8. death_save when HP hits 0
    const beforeDown = (await store.loadCampaign(created.campaignId, hostId))!;
    const downEvent = {
      id: randomUUID(),
      campaignId: created.campaignId,
      sessionId: created.sessionId,
      seq: beforeDown.logHeadSeq + 1,
      type: "DAMAGE_APPLIED" as const,
      source: "engine" as const,
      visibility: "public" as const,
      actor: "lobo_test",
      checkId: null,
      declaredTotal: null,
      dieResults: null,
      payload: { targetId: "pc_brenna", delta: -99 },
      stateDelta: {
        hpChanges: [
          {
            actorId: "pc_brenna",
            before: beforeDown.state.characters.pc_brenna!.hp.current,
            after: 0,
          },
        ],
      },
      revertedByEventId: null,
      createdAt: "2026-12-10T21:33:00.000Z",
    };
    const downState = reduceEvents(beforeDown.state, [downEvent]);
    await store.appendEvent(
      created.campaignId,
      created.sessionId,
      downEvent,
      downState,
      beforeDown.logHeadSeq,
    );

    const dsRes = await declareCheckPostRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        campaignId: created.campaignId,
        sceneId: created.state.sceneId,
        actorId: "pc_brenna",
        purpose: "death_save",
        autoRoll: true,
      }),
    );
    expect(dsRes.status).toBe(200);

    // 9. spell (autoRoll)
    const spellRes = await declareCheckPostRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", hostId, {
        campaignId: created.campaignId,
        sceneId: created.state.sceneId,
        actorId: "pc_seraphina",
        purpose: "spell",
        spellId: "healing-word",
        targetId: "pc_kael",
        autoRoll: true,
      }),
    );
    expect(spellRes.status).toBe(200);
  });

  it("dos llamadas paralelas a POST /api/game/campaigns/intro insertan una sola intro", async () => {
    const store = getDefaultGameStore();
    const hostId = randomUUID();
    const created = await store.createCampaign({
      guestId: hostId,
      presetId: "pc_kael",
      mode: "digital",
    });

    const [r1, r2] = await Promise.all([
      introPostRoute(
        makeAuthedRequest("http://localhost/api/game/campaigns/intro", hostId, {
          campaignId: created.campaignId,
        }),
      ),
      introPostRoute(
        makeAuthedRequest("http://localhost/api/game/campaigns/intro", hostId, {
          campaignId: created.campaignId,
        }),
      ),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const loaded = await store.loadCampaign(created.campaignId, hostId);
    expect(loaded?.messages).toHaveLength(1);
  });
});

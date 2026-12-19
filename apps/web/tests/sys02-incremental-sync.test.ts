import { randomUUID } from "node:crypto";
import { AGUAS_QUIETAS_PACK, type GameEvent } from "@dungeons/rules";
import { describe, expect, it } from "vitest";

import { GET as roomSyncRoute } from "@/app/api/game/rooms/sync/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import {
  getCachedAdventurePack,
  invalidateCachedAdventurePack,
  setCachedAdventurePack,
} from "@/lib/game/adventure-packs";
import { getDefaultGameStore } from "@/lib/game/store";

function makeAuthedGet(url: string, guestId: string): Request {
  const cookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
  return new Request(url, { method: "GET", headers: { cookie } });
}

describe("SYS-02 · Sync incremental en /api/game/rooms/sync y caché de AdventurePack", () => {
  it("devuelve payload incremental liviano (sin adventurePack ni presets) cuando se pasa sinceSeq", async () => {
    const store = getDefaultGameStore();
    const hostId = randomUUID();
    const created = await store.createCampaign({
      guestId: hostId,
      presetId: "pc_kael",
      mode: "digital",
      ruleset: "5e-full",
    });

    // Append 2 events sequentially
    const ev1: GameEvent = {
      id: randomUUID(),
      campaignId: created.campaignId,
      sessionId: created.sessionId,
      seq: 1,
      type: "CHECK_RESOLVED",
      source: "engine",
      visibility: "public",
      actor: "system",
      checkId: null,
      declaredTotal: null,
      dieResults: null,
      payload: { key: "k1", value: true },
      stateDelta: { flagsSet: { k1: true } },
      revertedByEventId: null,
      createdAt: "2026-12-19T17:00:00.000Z",
    };
    const state1 = { ...created.state, lastSeq: 1, flags: { k1: true } };
    await store.appendEvent(
      created.campaignId,
      created.sessionId,
      ev1,
      state1,
      0,
    );

    const ev2: GameEvent = {
      ...ev1,
      id: randomUUID(),
      seq: 2,
      payload: { key: "k2", value: true },
      stateDelta: { flagsSet: { k2: true } },
    };
    const state2 = {
      ...state1,
      lastSeq: 2,
      flags: { k1: true, k2: true },
    };
    await store.appendEvent(
      created.campaignId,
      created.sessionId,
      ev2,
      state2,
      1,
    );

    // 1. Sync incremental con sinceSeq=1: solo devuelve ev2, omite adventurePack y presets
    const incRes = await roomSyncRoute(
      makeAuthedGet(
        `http://localhost/api/game/rooms/sync?campaignId=${created.campaignId}&sinceVersion=0&sinceSeq=1`,
        hostId,
      ),
    );
    expect(incRes.status).toBe(200);
    const incJson = (await incRes.json()) as {
      ok: boolean;
      changed: boolean;
      incremental: boolean;
      logHeadSeq: number;
      campaign: {
        events: GameEvent[];
        adventurePack?: unknown;
        presets?: unknown;
        incremental?: boolean;
      };
    };
    expect(incJson.ok).toBe(true);
    expect(incJson.changed).toBe(true);
    expect(incJson.incremental).toBe(true);
    expect(incJson.logHeadSeq).toBe(2);
    expect(incJson.campaign.events.map((e) => e.seq)).toEqual([2]);
    expect("adventurePack" in incJson.campaign).toBe(false);
    expect("presets" in incJson.campaign).toBe(false);

    // 2. Sync con sinceSeq=2 (p. ej. solo cambió la cola o turno): events vacío y sin pack
    const emptyIncRes = await roomSyncRoute(
      makeAuthedGet(
        `http://localhost/api/game/rooms/sync?campaignId=${created.campaignId}&sinceVersion=0&sinceSeq=2`,
        hostId,
      ),
    );
    const emptyIncJson = (await emptyIncRes.json()) as {
      incremental: boolean;
      campaign: { events: GameEvent[]; adventurePack?: unknown };
    };
    expect(emptyIncJson.incremental).toBe(true);
    expect(emptyIncJson.campaign.events).toHaveLength(0);
    expect("adventurePack" in emptyIncJson.campaign).toBe(false);

    // 3. Sync tras rollback (sinceSeq > logHeadSeq): devuelve log completo sin incremental
    const rbRes = await roomSyncRoute(
      makeAuthedGet(
        `http://localhost/api/game/rooms/sync?campaignId=${created.campaignId}&sinceVersion=0&sinceSeq=99`,
        hostId,
      ),
    );
    const rbJson = (await rbRes.json()) as {
      incremental: boolean;
      campaign: { events: GameEvent[]; adventurePack?: unknown };
    };
    expect(rbJson.incremental).toBe(false);
    expect(rbJson.campaign.events.map((e) => e.seq)).toEqual([1, 2]);

    // 4. Sync con includePack=1 o sin sinceSeq mantiene compatibilidad completa
    const fullRes = await roomSyncRoute(
      makeAuthedGet(
        `http://localhost/api/game/rooms/sync?campaignId=${created.campaignId}&sinceVersion=0&sinceSeq=1&includePack=1`,
        hostId,
      ),
    );
    const fullJson = (await fullRes.json()) as {
      campaign: { adventurePack?: unknown; presets?: unknown };
    };
    expect(fullJson.campaign.adventurePack).toBeDefined();
    expect(fullJson.campaign.presets).toBeDefined();
  });

  it("cachea e invalida AdventurePack en servidor", () => {
    const key = `test-owner:${randomUUID()}`;
    expect(getCachedAdventurePack(key)).toBeNull();
    setCachedAdventurePack(key, AGUAS_QUIETAS_PACK);
    expect(getCachedAdventurePack(key)?.id).toBe(AGUAS_QUIETAS_PACK.id);
    invalidateCachedAdventurePack(key);
    expect(getCachedAdventurePack(key)).toBeNull();
  });
});

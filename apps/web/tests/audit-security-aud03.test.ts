import { randomUUID } from "node:crypto";
import { AGUAS_QUIETAS_PACK, createRng } from "@dungeons/rules";
import { describe, expect, it } from "vitest";

import {
  createDmTools,
  selectActiveDmTools,
  type DmToolRuntime,
} from "@/agent/agent";
import { POST as economyPostRoute } from "@/app/api/game/economy/route";
import { POST as levelUpPostRoute } from "@/app/api/game/level-up/route";
import {
  MAX_CUSTOM_PACKS_PER_GUEST,
  POST as packsPostRoute,
} from "@/app/api/game/packs/route";
import { POST as claimPostRoute } from "@/app/api/game/rooms/claim/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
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

async function setupRoomWithHostAndPlayer() {
  const store = getDefaultGameStore();
  const hostId = randomUUID();
  const playerId = randomUUID();
  const created = await store.createCampaign({
    guestId: hostId,
    party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
    mode: "digital",
    ruleset: "5e-full",
  });
  const room = await store.openRoom(created.campaignId, hostId);
  if (!room?.roomCode) {
    throw new Error("No se pudo abrir la sala de prueba.");
  }
  await store.joinRoomByCode(room.roomCode, playerId, "Invitado");
  const claim = await store.claimActor(
    created.campaignId,
    playerId,
    "pc_brenna",
  );
  if (!claim.ok) {
    throw new Error("No se pudo reclamar pc_brenna.");
  }
  return { store, hostId, playerId, created };
}

describe("AUD-03: cierre de permisos en rollback, reclaim, economía, level-up y packs", () => {
  it("bloquea rollbackCampaign y excluye rollback_to_event para no-anfitriones", async () => {
    const { store, playerId, created } = await setupRoomWithHostAndPlayer();

    const rt: DmToolRuntime = {
      campaignId: created.campaignId,
      sessionId: created.sessionId,
      guestId: playerId,
      adventurePack: created.adventurePack,
      getState: () => created.state,
      getInitialState: () => created.initialState,
      getEvents: () => created.events,
      commitEvent: async () => {},
      commitRollback: async () => ({
        ok: false,
        code: "FORBIDDEN",
        messageEs: "Solo el anfitrión de la sala puede revertir la campaña.",
      }),
      rng: createRng("aud-03-rollback"),
      createId: () => randomUUID(),
      now: () => "2026-12-10T21:00:00.000Z",
    };

    const tools = createDmTools(rt);
    const nonHostTools = selectActiveDmTools(tools, created.state, {
      isHost: false,
    });
    expect(nonHostTools.rollback_to_event).toBeUndefined();

    const hostTools = selectActiveDmTools(tools, created.state, {
      isHost: true,
    });
    expect(hostTools.rollback_to_event).toBeDefined();

    const rb = await store.rollbackCampaign(created.campaignId, playerId, 0);
    expect(rb.ok).toBe(false);
    if (!rb.ok) {
      expect(rb.code).toBe("FORBIDDEN");
    }
  });

  it("rechaza con 403 el self-reclaim de no-anfitriones en POST /api/game/rooms/claim", async () => {
    const { playerId, created } = await setupRoomWithHostAndPlayer();

    const res = await claimPostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/claim", playerId, {
        campaignId: created.campaignId,
        actorId: "pc_kael",
        reclaim: true,
      }),
    );
    expect(res.status).toBe(403);
    const json = (await res.json()) as { code?: string };
    expect(json.code).toBe("FORBIDDEN");
  });

  it("rechaza con 403 precios fuera de catálogo y goldDelta libre para no-anfitriones en POST /api/game/economy", async () => {
    const { playerId, created } = await setupRoomWithHostAndPlayer();

    const customPriceRes = await economyPostRoute(
      makeAuthedRequest("http://localhost/api/game/economy", playerId, {
        campaignId: created.campaignId,
        action: "buy",
        actorId: "pc_brenna",
        itemId: "objeto_inventado_gratis",
        itemName: "Corona inventada",
        unitPriceGold: 1,
      }),
    );
    expect(customPriceRes.status).toBe(403);

    const freeGoldRes = await economyPostRoute(
      makeAuthedRequest("http://localhost/api/game/economy", playerId, {
        campaignId: created.campaignId,
        action: "transfer",
        actorId: "pc_brenna",
        goldDelta: 9999,
      }),
    );
    expect(freeGoldRes.status).toBe(403);
  });

  it("rechaza con 403 milestone: true para no-anfitriones en POST /api/game/level-up", async () => {
    const { playerId, created } = await setupRoomWithHostAndPlayer();

    const res = await levelUpPostRoute(
      makeAuthedRequest("http://localhost/api/game/level-up", playerId, {
        campaignId: created.campaignId,
        actorId: "pc_brenna",
        hpMethod: "average",
        milestone: true,
      }),
    );
    expect(res.status).toBe(403);
    const json = (await res.json()) as { code?: string };
    expect(json.code).toBe("FORBIDDEN");
  });

  it("responde 429 ante spam o exceso del tope por invitado en POST /api/game/packs", async () => {
    const spamGuestId = randomUUID();
    const packPayload = {
      ...AGUAS_QUIETAS_PACK,
      id: `custom-spam-${spamGuestId.slice(0, 8)}`,
    };

    let sawRateLimit = false;
    for (let i = 0; i < 12; i += 1) {
      const res = await packsPostRoute(
        makeAuthedRequest(
          "http://localhost/api/game/packs",
          spamGuestId,
          packPayload,
        ),
      );
      if (res.status === 429) {
        const json = (await res.json()) as { code?: string };
        expect(json.code).toBe("RATE_LIMITED");
        sawRateLimit = true;
        break;
      }
      expect(res.status).toBe(200);
    }
    expect(sawRateLimit).toBe(true);

    const capGuestId = randomUUID();
    const store = getDefaultGameStore();
    for (let i = 0; i < MAX_CUSTOM_PACKS_PER_GUEST; i += 1) {
      await store.upsertAdventurePack(capGuestId, {
        ...AGUAS_QUIETAS_PACK,
        id: `custom-cap-${i}-${capGuestId.slice(0, 6)}`,
      });
    }

    const overCapRes = await packsPostRoute(
      makeAuthedRequest("http://localhost/api/game/packs", capGuestId, {
        ...AGUAS_QUIETAS_PACK,
        id: `custom-over-cap-${capGuestId.slice(0, 6)}`,
      }),
    );
    expect(overCapRes.status).toBe(429);
    const overCapJson = (await overCapRes.json()) as { code?: string };
    expect(overCapJson.code).toBe("PACK_LIMIT_REACHED");
  });
});

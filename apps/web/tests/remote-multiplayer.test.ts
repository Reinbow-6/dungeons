import { describe, expect, it } from "vitest";

import { POST as chatPostRoute } from "@/app/api/chat/route";
import { POST as createCampaignRoute } from "@/app/api/game/campaigns/route";
import { POST as declareCheckRoute } from "@/app/api/game/declare-check/route";
import { POST as economyPostRoute } from "@/app/api/game/economy/route";
import { POST as levelUpPostRoute } from "@/app/api/game/level-up/route";
import { PATCH as messagesPatchRoute } from "@/app/api/game/messages/route";
import { PATCH as modePatchRoute } from "@/app/api/game/mode/route";
import { POST as npcsPostRoute } from "@/app/api/game/npcs/route";
import {
  DELETE as partyDeleteRoute,
  POST as partyPostRoute,
} from "@/app/api/game/party/route";
import { POST as rollbackPostRoute } from "@/app/api/game/rollback/route";
import { POST as claimPostRoute } from "@/app/api/game/rooms/claim/route";
import {
  DELETE as leaveRoomRoute,
  POST as joinRoomRoute,
} from "@/app/api/game/rooms/join/route";
import {
  DELETE as queueDeleteRoute,
  POST as queuePostRoute,
} from "@/app/api/game/rooms/queue/route";
import { POST as roomAdminRoute } from "@/app/api/game/rooms/route";
import { GET as roomSyncRoute } from "@/app/api/game/rooms/sync/route";
import { POST as sessionsPostRoute } from "@/app/api/game/sessions/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import {
  assertHostPermission,
  canActInCombat,
  canControlActor,
  formatRoomCodeInput,
} from "@/lib/game/permissions";
import {
  generateRoomChannelSecret,
  generateRoomCode,
  normalizeRoomCode,
} from "@/lib/game/room-code";
import { getDefaultGameStore, InMemoryGameStore } from "@/lib/game/store";

const HOST_ID = "10000000-0000-4000-8000-000000000001";
const PLAYER_A_ID = "20000000-0000-4000-8000-000000000002";
const PLAYER_B_ID = "30000000-0000-4000-8000-000000000003";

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

describe("P4 room codes & formatting", () => {
  it("generates unambiguous XXXX-XXXX codes and normalizes user input", () => {
    const code = generateRoomCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(normalizeRoomCode(code.toLowerCase().replace("-", " "))).toBe(code);
    expect(normalizeRoomCode("0000-1111")).toBeNull();
    expect(normalizeRoomCode("ABC")).toBeNull();
    expect(formatRoomCodeInput("k7m2p9qx")).toBe("K7M2-P9QX");

    const secret = generateRoomChannelSecret();
    expect(secret).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe("P4 InMemoryGameStore room lifecycle, claims, queue & locks", () => {
  it("handles room open, join, code regeneration, claims, queue flush and turn lock TTL", async () => {
    const store = new InMemoryGameStore();
    const created = await store.createCampaign({
      guestId: HOST_ID,
      party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
      mode: "hybrid",
    });

    expect(created.room.roomCode).toBeNull();
    expect(created.room.myRole).toBe("owner");
    expect(created.room.myActorId).toBe("pc_kael");

    const opened = await store.openRoom(created.campaignId, HOST_ID);
    expect(opened?.roomCode).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    const firstCode = opened!.roomCode!;
    const firstSecret = opened!.roomChannelSecret!;

    // Player A joins via lowercase unhyphenated code
    const joinedA = await store.joinRoomByCode(
      firstCode.toLowerCase().replace("-", ""),
      PLAYER_A_ID,
      "Sofía",
    );
    expect(joinedA.ok).toBe(true);
    if (!joinedA.ok) throw new Error("expected join ok");
    expect(joinedA.campaign.room.myRole).toBe("player");
    expect(joinedA.campaign.room.members).toHaveLength(2);

    // Re-joining is idempotent
    const joinedAgain = await store.joinRoomByCode(firstCode, PLAYER_A_ID);
    expect(joinedAgain.ok).toBe(true);
    if (joinedAgain.ok) {
      expect(joinedAgain.campaign.room.members).toHaveLength(2);
    }

    // Player A claims pc_brenna; Player B joins and cannot steal pc_brenna
    const claimA = await store.claimActor(
      created.campaignId,
      PLAYER_A_ID,
      "pc_brenna",
    );
    expect(claimA.ok).toBe(true);

    const joinedB = await store.joinRoomByCode(firstCode, PLAYER_B_ID, "Lucas");
    expect(joinedB.ok).toBe(true);

    const claimConflict = await store.claimActor(
      created.campaignId,
      PLAYER_B_ID,
      "pc_brenna",
    );
    expect(claimConflict.ok).toBe(false);
    if (!claimConflict.ok) {
      expect(claimConflict.code).toBe("ACTOR_ALREADY_CLAIMED");
    }

    // Regenerating code invalidates old code and rotates realtime secret
    const regen = await store.regenerateRoomCode(created.campaignId, HOST_ID);
    expect(regen?.roomCode).not.toBe(firstCode);
    expect(regen?.roomChannelSecret).not.toBe(firstSecret);
    const oldJoin = await store.joinRoomByCode(
      firstCode,
      "40000000-0000-4000-8000-000000000004",
    );
    expect(oldJoin.ok).toBe(false);

    // Shared paused queue + atomic consume
    await store.setRoomPaused(created.campaignId, HOST_ID, true);
    const q1 = await store.enqueueRoomAction(
      created.campaignId,
      HOST_ID,
      "pc_kael",
      "Vigilo el puente.",
    );
    const q2 = await store.enqueueRoomAction(
      created.campaignId,
      PLAYER_A_ID,
      "pc_brenna",
      "Reviso las huellas.",
    );
    expect(q1.ok && q2.ok).toBe(true);
    if (q2.ok) {
      expect(q2.queue).toHaveLength(2);
    }

    // Player cannot consume queue; Host consumes atomically and keeps paused mode active (BUG-01)
    expect(await store.consumeRoomQueue(created.campaignId, PLAYER_A_ID)).toBeNull();
    const firstQueuedId = q1.ok ? q1.queue[0]!.id : null;
    const playerAEntryId = q2.ok
      ? q2.queue.find((entry) => entry.actorId === "pc_brenna")?.id
      : null;
    const foreignDelete = playerAEntryId
      ? await store.removeQueuedRoomAction(
          created.campaignId,
          PLAYER_B_ID,
          playerAEntryId,
        )
      : null;
    expect(foreignDelete?.ok).toBe(false);
    if (foreignDelete && !foreignDelete.ok) {
      expect(foreignDelete.code).toBe("FORBIDDEN");
    }
    const consumed = await store.consumeRoomQueue(created.campaignId, HOST_ID);
    expect(consumed?.entries).toHaveLength(2);
    const consumedDelete = firstQueuedId
      ? await store.removeQueuedRoomAction(
          created.campaignId,
          HOST_ID,
          firstQueuedId,
        )
      : null;
    expect(consumedDelete?.ok).toBe(false);
    if (consumedDelete && !consumedDelete.ok) {
      expect(consumedDelete.code).toBe("ALREADY_CONSUMED");
    }
    const afterConsume = await store.loadCampaign(created.campaignId, HOST_ID);
    expect(afterConsume?.room.paused).toBe(true);
    expect(afterConsume?.room.queue).toHaveLength(0);
    const secondRoundQueue = await store.enqueueRoomAction(
      created.campaignId,
      PLAYER_A_ID,
      "pc_brenna",
      "Mantengo la guardia en la segunda ronda.",
    );
    expect(secondRoundQueue.ok).toBe(true);
    await store.consumeRoomQueue(created.campaignId, HOST_ID);

    // Turn lock blocks concurrent second turn and recovers after TTL
    const lock1 = await store.acquireTurnLock(
      created.campaignId,
      HOST_ID,
      "pc_kael",
      50,
    );
    expect(lock1.acquired).toBe(true);
    const lock2 = await store.acquireTurnLock(
      created.campaignId,
      PLAYER_A_ID,
      "pc_brenna",
      50,
    );
    expect(lock2.acquired).toBe(false);
    if (!lock2.acquired) {
      expect(lock2.busyActorId).toBe("pc_kael");
    }

    await store.releaseTurnLock(created.campaignId, HOST_ID);
    const lock3 = await store.acquireTurnLock(
      created.campaignId,
      PLAYER_A_ID,
      "pc_brenna",
      50,
    );
    expect(lock3.acquired).toBe(true);

    // Patch assistant tool output for remote hybrid declare_check
    await store.saveMessages(
      created.campaignId,
      created.sessionId,
      [
        {
          role: "assistant",
          parts: [
            {
              type: "tool-declare_check",
              toolCallId: "tc_hybrid_1",
              state: "input-available",
              input: { actorId: "pc_brenna", skill: "perception" },
            },
          ],
        },
      ],
      0,
    );
    const patched = await store.patchAssistantToolOutput(
      created.campaignId,
      "tc_hybrid_1",
      { ok: true, declaredTotal: 17, success: true },
    );
    expect(patched).toBe(true);
    const reloadedForHost = await store.loadCampaign(created.campaignId, HOST_ID);
    const patchedPart = reloadedForHost?.messages[0]?.parts[0] as {
      state?: string;
      output?: { declaredTotal?: number };
    };
    expect(patchedPart.state).toBe("output-available");
    expect(patchedPart.output?.declaredTotal).toBe(17);
  });

  it("enforces strict combat turn order and actor ownership in permissions helpers", async () => {
    const store = new InMemoryGameStore();
    const created = await store.createCampaign({
      guestId: HOST_ID,
      party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
    });
    const opened = await store.openRoom(created.campaignId, HOST_ID);
    await store.joinRoomByCode(opened!.roomCode!, PLAYER_A_ID, "Sofía");
    await store.claimActor(created.campaignId, PLAYER_A_ID, "pc_brenna");

    const playerView = (await store.loadCampaign(
      created.campaignId,
      PLAYER_A_ID,
    ))!;
    const hostView = (await store.loadCampaign(created.campaignId, HOST_ID))!;

    expect(assertHostPermission(playerView.room).ok).toBe(false);
    expect(assertHostPermission(hostView.room).ok).toBe(true);

    expect(canControlActor(playerView.room, "pc_brenna")).toBe(true);
    expect(canControlActor(playerView.room, "pc_kael")).toBe(false);
    expect(canControlActor(hostView.room, "pc_brenna")).toBe(false);
    expect(
      canControlActor(hostView.room, "pc_brenna", { allowHostOverride: true }),
    ).toBe(true);

    const combatState = {
      ...playerView.state,
      combat: {
        active: true,
        round: 1,
        turnIndex: 0,
        combatants: [
          {
            id: "pc_kael",
            actorId: "pc_kael",
            kind: "pc" as const,
            name: "Kael",
            hp: { current: 12, max: 12, temp: 0 },
            ac: 16,
            initiative: 15,
            speed: 30,
            conditions: [],
            attacks: [],
            vulnerabilities: [],
            immunities: [],
            defeated: false,
          },
          {
            id: "pc_brenna",
            actorId: "pc_brenna",
            kind: "pc" as const,
            name: "Brenna",
            hp: { current: 10, max: 10, temp: 0 },
            ac: 14,
            initiative: 12,
            speed: 30,
            conditions: [],
            attacks: [],
            vulnerabilities: [],
            immunities: [],
            defeated: false,
          },
        ],
      },
    };

    const playerTurnCheck = canActInCombat(
      combatState,
      playerView.room,
      "pc_brenna",
    );
    expect(playerTurnCheck.allowed).toBe(false);
    expect(playerTurnCheck.code).toBe("NOT_YOUR_TURN");

    const hostTurnCheck = canActInCombat(combatState, hostView.room, "pc_kael");
    expect(hostTurnCheck.allowed).toBe(true);
  });
});

describe("P4 HTTP route permissions, sync & hybrid check enforcement", () => {
  it("enforces Host-only routes, player actor ownership, sync diffing and leaving", async () => {
    // 1. Host creates a 2-PJ hybrid campaign
    const createRes = await createCampaignRoute(
      makeAuthedRequest("http://localhost/api/game/campaigns", HOST_ID, {
        body: {
          party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
          mode: "hybrid",
        },
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      campaignId: string;
      state: { sceneId: string };
    };

    // 2. Host opens room
    const openRes = await roomAdminRoute(
      makeAuthedRequest("http://localhost/api/game/rooms", HOST_ID, {
        body: { action: "open", campaignId: created.campaignId },
      }),
    );
    expect(openRes.status).toBe(200);
    const opened = (await openRes.json()) as {
      ok: boolean;
      room: { roomCode: string; stateVersion: number };
    };
    expect(opened.ok).toBe(true);
    expect(opened.room.roomCode).toBeTruthy();

    // 3. Player A joins and claims pc_brenna
    const joinRes = await joinRoomRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/join", PLAYER_A_ID, {
        body: { roomCode: opened.room.roomCode, displayName: "Sofía" },
      }),
    );
    expect(joinRes.status).toBe(200);

    const claimRes = await claimPostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/claim", PLAYER_A_ID, {
        body: { campaignId: created.campaignId, actorId: "pc_brenna" },
      }),
    );
    expect(claimRes.status).toBe(200);
    const claimedData = (await claimRes.json()) as {
      room: { stateVersion: number };
    };

    // 4. Sync returns changed: false when version matches, changed: true when stale
    const syncSame = await roomSyncRoute(
      makeAuthedRequest(
        `http://localhost/api/game/rooms/sync?campaignId=${created.campaignId}&sinceVersion=${claimedData.room.stateVersion}`,
        HOST_ID,
        { method: "GET" },
      ),
    );
    expect(syncSame.status).toBe(200);
    expect((await syncSame.json()).changed).toBe(false);

    const syncOld = await roomSyncRoute(
      makeAuthedRequest(
        `http://localhost/api/game/rooms/sync?campaignId=${created.campaignId}&sinceVersion=0`,
        HOST_ID,
        { method: "GET" },
      ),
    );
    expect(syncOld.status).toBe(200);
    const syncOldJson = (await syncOld.json()) as {
      changed: boolean;
      campaign: { campaignId: string };
    };
    expect(syncOldJson.changed).toBe(true);
    expect(syncOldJson.campaign.campaignId).toBe(created.campaignId);

    // 5. Player A receives 403 HOST_ONLY on all Host-exclusive endpoints
    const forbiddenChecks = await Promise.all([
      roomAdminRoute(
        makeAuthedRequest("http://localhost/api/game/rooms", PLAYER_A_ID, {
          body: { action: "close", campaignId: created.campaignId },
        }),
      ),
      modePatchRoute(
        makeAuthedRequest("http://localhost/api/game/mode", PLAYER_A_ID, {
          method: "PATCH",
          body: { campaignId: created.campaignId, mode: "digital" },
        }),
      ),
      rollbackPostRoute(
        makeAuthedRequest("http://localhost/api/game/rollback", PLAYER_A_ID, {
          body: { campaignId: created.campaignId, targetSeq: 0 },
        }),
      ),
      messagesPatchRoute(
        makeAuthedRequest("http://localhost/api/game/messages", PLAYER_A_ID, {
          method: "PATCH",
          body: {
            campaignId: created.campaignId,
            messageId: "msg-1",
            text: "editado",
          },
        }),
      ),
      sessionsPostRoute(
        makeAuthedRequest("http://localhost/api/game/sessions", PLAYER_A_ID, {
          body: { campaignId: created.campaignId },
        }),
      ),
      partyPostRoute(
        makeAuthedRequest("http://localhost/api/game/party", PLAYER_A_ID, {
          body: { campaignId: created.campaignId, presetId: "pc_lilly" },
        }),
      ),
      partyDeleteRoute(
        makeAuthedRequest("http://localhost/api/game/party", PLAYER_A_ID, {
          method: "DELETE",
          body: { campaignId: created.campaignId, actorId: "pc_brenna" },
        }),
      ),
      npcsPostRoute(
        makeAuthedRequest("http://localhost/api/game/npcs", PLAYER_A_ID, {
          body: { campaignId: created.campaignId, name: "Aldo" },
        }),
      ),
    ]);

    for (const res of forbiddenChecks) {
      expect(res.status).toBe(403);
      const body = (await res.json()) as { code?: string };
      expect(body.code).toBe("HOST_ONLY");
    }

    // 6. Player A cannot enqueue or declare-check for Host's pc_kael, but CAN for own pc_brenna
    const badQueue = await queuePostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/queue", PLAYER_A_ID, {
        body: {
          campaignId: created.campaignId,
          actorId: "pc_kael",
          text: "Robo el turno de Kael",
        },
      }),
    );
    expect(badQueue.status).toBe(403);

    const goodQueue = await queuePostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/queue", PLAYER_A_ID, {
        body: {
          campaignId: created.campaignId,
          actorId: "pc_brenna",
          text: "Busco pistas en el barro.",
        },
      }),
    );
    expect(goodQueue.status).toBe(200);
    const goodQueueJson = (await goodQueue.json()) as {
      queue: Array<{ id: string }>;
    };
    expect(goodQueueJson.queue).toHaveLength(1);

    // Player A can remove their own queued action
    const delOwnQueue = await queueDeleteRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/queue", PLAYER_A_ID, {
        method: "DELETE",
        body: {
          campaignId: created.campaignId,
          entryId: goodQueueJson.queue[0]!.id,
        },
      }),
    );
    expect(delOwnQueue.status).toBe(200);

    // Removing an entry that is no longer in the queue -> 409 ALREADY_CONSUMED
    const delConsumed = await queueDeleteRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/queue", PLAYER_A_ID, {
        method: "DELETE",
        body: {
          campaignId: created.campaignId,
          entryId: goodQueueJson.queue[0]!.id,
        },
      }),
    );
    expect(delConsumed.status).toBe(409);
    const delConsumedJson = (await delConsumed.json()) as {
      code?: string;
    };
    expect(delConsumedJson.code).toBe("ALREADY_CONSUMED");

    // Hybrid declare-check ownership + tool-output persistence
    const badRoll = await declareCheckRoute(
      makeAuthedRequest(
        "http://localhost/api/game/declare-check",
        PLAYER_A_ID,
        {
          body: {
            campaignId: created.campaignId,
            sceneId: created.state.sceneId,
            actorId: "pc_kael",
            skill: "athletics",
            dc: 12,
            dieResults: [14],
          },
        },
      ),
    );
    expect(badRoll.status).toBe(403);

    // Seed pending assistant declare_check part, then Player A resolves for pc_brenna
    const store = getDefaultGameStore();
    const hostLoaded = (await store.loadCampaign(created.campaignId, HOST_ID))!;
    await store.saveMessages(
      created.campaignId,
      hostLoaded.sessionId,
      [
        {
          role: "assistant",
          parts: [
            {
              type: "tool-declare_check",
              toolCallId: "tc_remote_brenna",
              state: "input-available",
              input: { actorId: "pc_brenna", skill: "stealth", dc: 12 },
            },
          ],
        },
      ],
      hostLoaded.state.lastSeq,
    );

    const goodRoll = await declareCheckRoute(
      makeAuthedRequest(
        "http://localhost/api/game/declare-check",
        PLAYER_A_ID,
        {
          body: {
            campaignId: created.campaignId,
            sceneId: created.state.sceneId,
            actorId: "pc_brenna",
            skill: "stealth",
            dc: 12,
            dieResults: [15],
            checkId: "tc_remote_brenna",
          },
        },
      ),
    );
    expect(goodRoll.status).toBe(200);
    const hostAfterRoll = (await store.loadCampaign(
      created.campaignId,
      HOST_ID,
    ))!;
    const syncedToolPart = hostAfterRoll.messages.at(-1)?.parts[0] as {
      state?: string;
      output?: { ok?: boolean };
    };
    expect(syncedToolPart.state).toBe("output-available");
    expect(syncedToolPart.output?.ok).toBe(true);

    // 7. Player A leaves room -> loses access
    const leaveRes = await leaveRoomRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/join", PLAYER_A_ID, {
        method: "DELETE",
        body: { campaignId: created.campaignId },
      }),
    );
    expect(leaveRes.status).toBe(200);

    const syncAfterLeave = await roomSyncRoute(
      makeAuthedRequest(
        `http://localhost/api/game/rooms/sync?campaignId=${created.campaignId}&sinceVersion=0`,
        PLAYER_A_ID,
        { method: "GET" },
      ),
    );
    expect(syncAfterLeave.status).toBe(404);
  });

  it("enforces /api/chat remote room coordination (STALE_ROOM_STATE, ROOM_PAUSED, DM_BUSY, lock cleanup) and economy/level-up ownership", async () => {
    const createRes = await createCampaignRoute(
      makeAuthedRequest("http://localhost/api/game/campaigns", HOST_ID, {
        body: {
          party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
          mode: "hybrid",
        },
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      campaignId: string;
      room: { stateVersion: number };
    };

    const openRes = await roomAdminRoute(
      makeAuthedRequest("http://localhost/api/game/rooms", HOST_ID, {
        body: { action: "open", campaignId: created.campaignId },
      }),
    );
    const opened = (await openRes.json()) as {
      room: { roomCode: string; stateVersion: number };
    };

    await joinRoomRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/join", PLAYER_A_ID, {
        body: { roomCode: opened.room.roomCode, displayName: "Sofía" },
      }),
    );
    const claimRes = await claimPostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/claim", PLAYER_A_ID, {
        body: { campaignId: created.campaignId, actorId: "pc_brenna" },
      }),
    );
    const claimed = (await claimRes.json()) as {
      room: { stateVersion: number };
    };

    // Player A cannot modify or level up Host's character (403 ACTOR_NOT_OWNED)
    const badEconomyRes = await economyPostRoute(
      makeAuthedRequest("http://localhost/api/game/economy", PLAYER_A_ID, {
        body: {
          campaignId: created.campaignId,
          action: "transfer",
          actorId: "pc_kael",
          goldDelta: -5,
        },
      }),
    );
    expect(badEconomyRes.status).toBe(403);
    expect((await badEconomyRes.json()).code).toBe("ACTOR_NOT_OWNED");

    const badLevelUpRes = await levelUpPostRoute(
      makeAuthedRequest("http://localhost/api/game/level-up", PLAYER_A_ID, {
        body: {
          campaignId: created.campaignId,
          actorId: "pc_kael",
        },
      }),
    );
    expect(badLevelUpRes.status).toBe(403);
    expect((await badLevelUpRes.json()).code).toBe("ACTOR_NOT_OWNED");

    const prevKey = process.env.OPENROUTER_API_KEY;
    process.env.OPENROUTER_API_KEY = "test-openrouter-key";
    const store = getDefaultGameStore();
    try {
      const sampleUserMsg = [
        {
          id: "u-chat-1",
          role: "user",
          parts: [{ type: "text", text: "Exploro el muelle." }],
        },
      ];

      // 1) Stale stateVersion -> 409 STALE_ROOM_STATE
      const staleRes = await chatPostRoute(
        makeAuthedRequest("http://localhost/api/chat", PLAYER_A_ID, {
          body: {
            campaignId: created.campaignId,
            activeActorId: "pc_brenna",
            clientStateVersion: Math.max(0, claimed.room.stateVersion - 1),
            messages: sampleUserMsg,
          },
        }),
      );
      expect(staleRes.status).toBe(409);
      expect((await staleRes.json()).code).toBe("STALE_ROOM_STATE");

      // 2) Paused room -> 409 ROOM_PAUSED
      await roomAdminRoute(
        makeAuthedRequest("http://localhost/api/game/rooms", HOST_ID, {
          body: {
            action: "set_paused",
            campaignId: created.campaignId,
            paused: true,
          },
        }),
      );
      const latestSync = await (
        await roomSyncRoute(
          makeAuthedRequest(
            `http://localhost/api/game/rooms/sync?campaignId=${created.campaignId}&sinceVersion=0`,
            PLAYER_A_ID,
            { method: "GET" },
          ),
        )
      ).json();
      const pausedRes = await chatPostRoute(
        makeAuthedRequest("http://localhost/api/chat", PLAYER_A_ID, {
          body: {
            campaignId: created.campaignId,
            activeActorId: "pc_brenna",
            clientStateVersion: latestSync.stateVersion,
            messages: sampleUserMsg,
          },
        }),
      );
      expect(pausedRes.status).toBe(409);
      expect((await pausedRes.json()).code).toBe("ROOM_PAUSED");

      // 3) Host flushRoomQueue when queue is empty -> 409 STALE_ROOM_STATE & releases turn lock
      const emptyFlushRes = await chatPostRoute(
        makeAuthedRequest("http://localhost/api/chat", HOST_ID, {
          body: {
            campaignId: created.campaignId,
            activeActorId: "pc_kael",
            flushRoomQueue: true,
            messages: sampleUserMsg,
          },
        }),
      );
      expect(emptyFlushRes.status).toBe(409);
      expect((await emptyFlushRes.json()).code).toBe("STALE_ROOM_STATE");
      const lockStateAfterEmptyFlush = await store.getRoomSyncState(
        created.campaignId,
        PLAYER_A_ID,
      );
      expect(lockStateAfterEmptyFlush?.dmBusy).toBe(false);

      // Unpause room & test active turn lock -> 409 DM_BUSY
      await roomAdminRoute(
        makeAuthedRequest("http://localhost/api/game/rooms", HOST_ID, {
          body: {
            action: "set_paused",
            campaignId: created.campaignId,
            paused: false,
          },
        }),
      );
      const unpausedSync = await (
        await roomSyncRoute(
          makeAuthedRequest(
            `http://localhost/api/game/rooms/sync?campaignId=${created.campaignId}&sinceVersion=0`,
            PLAYER_A_ID,
            { method: "GET" },
          ),
        )
      ).json();

      const lock = await store.acquireTurnLock(
        created.campaignId,
        HOST_ID,
        "pc_kael",
      );
      expect(lock.acquired).toBe(true);
      try {
        const busyRes = await chatPostRoute(
          makeAuthedRequest("http://localhost/api/chat", PLAYER_A_ID, {
            body: {
              campaignId: created.campaignId,
              activeActorId: "pc_brenna",
              clientStateVersion: lock.acquired
                ? lock.stateVersion
                : unpausedSync.stateVersion,
              messages: sampleUserMsg,
            },
          }),
        );
        expect(busyRes.status).toBe(409);
        const busyJson = (await busyRes.json()) as {
          code?: string;
          dmBusyActorId?: string;
        };
        expect(busyJson.code).toBe("DM_BUSY");
        expect(busyJson.dmBusyActorId).toBe("pc_kael");
      } finally {
        await store.releaseTurnLock(created.campaignId, HOST_ID);
      }
    } finally {
      if (prevKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = prevKey;
      }
    }
  });

  it("enforces non-reentrant turnLock, rotates room secrets on kick, and blocks declare-check IDOR/tampering/replay", async () => {
    const createRes = await createCampaignRoute(
      makeAuthedRequest("http://localhost/api/game/campaigns", HOST_ID, {
        body: {
          party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
          mode: "hybrid",
        },
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      campaignId: string;
      sessionId: string;
      state: { sceneId: string; lastSeq: number };
    };

    const openRes = await roomAdminRoute(
      makeAuthedRequest("http://localhost/api/game/rooms", HOST_ID, {
        body: { action: "open", campaignId: created.campaignId },
      }),
    );
    const opened = (await openRes.json()) as {
      room: { roomCode: string; roomChannelSecret: string };
    };

    await joinRoomRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/join", PLAYER_A_ID, {
        body: { roomCode: opened.room.roomCode, displayName: "Sofía" },
      }),
    );
    await claimPostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/claim", PLAYER_A_ID, {
        body: { campaignId: created.campaignId, actorId: "pc_brenna" },
      }),
    );

    const store = getDefaultGameStore();

    // #7: same-guest turnLock is non-reentrant
    const lock1 = await store.acquireTurnLock(created.campaignId, HOST_ID, "pc_kael");
    expect(lock1.acquired).toBe(true);
    const lock2 = await store.acquireTurnLock(created.campaignId, HOST_ID, "pc_kael");
    expect(lock2.acquired).toBe(false);
    await store.releaseTurnLock(created.campaignId, HOST_ID);

    // #6: save pending declare_check for Host's pc_kael & test cancel IDOR + tampering + replay
    await store.saveMessages(
      created.campaignId,
      created.sessionId,
      [
        {
          role: "assistant",
          parts: [
            {
              type: "tool-declare_check",
              toolCallId: "chk-host-1",
              state: "input-available",
              input: {
                sceneId: created.state.sceneId,
                actorId: "pc_kael",
                purpose: "check",
                skill: "perception",
                dc: 15,
                mode: "normal",
                promptEs: "Tirá Percepción",
              },
            },
          ],
        },
        {
          role: "assistant",
          parts: [
            {
              type: "tool-declare_check",
              toolCallId: "chk-guest-1",
              state: "input-available",
              input: {
                sceneId: created.state.sceneId,
                actorId: "pc_brenna",
                purpose: "check",
                skill: "athletics",
                dc: 15,
                mode: "normal",
                promptEs: "Tirá Atletismo",
              },
            },
          ],
        },
      ],
      created.state.lastSeq,
    );

    const cancelIdor = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", PLAYER_A_ID, {
        body: {
          action: "cancel",
          campaignId: created.campaignId,
          checkId: "chk-host-1",
          actorId: "pc_brenna",
          reason: "cancelled",
        },
      }),
    );
    expect(cancelIdor.status).toBe(403);
    expect((await cancelIdor.json()).code).toBe("ACTOR_NOT_OWNED");

    const tamperRes = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", PLAYER_A_ID, {
        body: {
          campaignId: created.campaignId,
          sceneId: created.state.sceneId,
          actorId: "pc_brenna",
          purpose: "check",
          skill: "athletics",
          dc: 5,
          mode: "normal",
          dieResults: [10],
          checkId: "chk-guest-1",
        },
      }),
    );
    expect(tamperRes.status).toBe(400);

    const validGuestRes = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", PLAYER_A_ID, {
        body: {
          campaignId: created.campaignId,
          sceneId: created.state.sceneId,
          actorId: "pc_brenna",
          purpose: "check",
          skill: "athletics",
          dc: 15,
          mode: "normal",
          dieResults: [14],
          checkId: "chk-guest-1",
        },
      }),
    );
    expect(validGuestRes.status).toBe(200);

    const replayRes = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", PLAYER_A_ID, {
        body: {
          campaignId: created.campaignId,
          sceneId: created.state.sceneId,
          actorId: "pc_brenna",
          purpose: "check",
          skill: "athletics",
          dc: 15,
          mode: "normal",
          dieResults: [14],
          checkId: "chk-guest-1",
        },
      }),
    );
    expect(replayRes.status).toBe(409);
    expect((await replayRes.json()).code).toBe("CHECK_EXPIRED");

    // #7: kicking a member rotates roomChannelSecret and roomCode
    const loadedBeforeKick = await store.loadCampaign(created.campaignId, HOST_ID);
    const guestMember = loadedBeforeKick?.room.members.find((m) => !m.isSelf);
    expect(guestMember).toBeTruthy();

    const kickRes = await roomAdminRoute(
      makeAuthedRequest("http://localhost/api/game/rooms", HOST_ID, {
        body: {
          action: "kick",
          campaignId: created.campaignId,
          memberId: guestMember!.memberId,
        },
      }),
    );
    expect(kickRes.status).toBe(200);
    const kickedJson = (await kickRes.json()) as {
      room: { roomCode: string; roomChannelSecret: string };
    };
    expect(kickedJson.room.roomChannelSecret).not.toBe(opened.room.roomChannelSecret);
    expect(kickedJson.room.roomCode).not.toBe(opened.room.roomCode);

    // #6: purpose: "save" with autoRoll: true populates dieResults
    const digRes = await createCampaignRoute(
      makeAuthedRequest("http://localhost/api/game/campaigns", HOST_ID, {
        body: { presetId: "pc_kael", mode: "digital" },
      }),
    );
    const dig = (await digRes.json()) as {
      campaignId: string;
      state: { sceneId: string };
    };
    const saveAutoRes = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", HOST_ID, {
        body: {
          campaignId: dig.campaignId,
          sceneId: dig.state.sceneId,
          actorId: "pc_kael",
          purpose: "save",
          skill: "dex",
          dc: 12,
          autoRoll: true,
        },
      }),
    );
    expect(saveAutoRes.status).toBe(200);
    const saveJson = (await saveAutoRes.json()) as {
      result: { dieResults: number[] };
    };
    expect(saveJson.result.dieResults.length).toBeGreaterThan(0);
  });
});

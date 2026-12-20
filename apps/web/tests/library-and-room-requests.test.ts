import { AGUAS_QUIETAS_PACK, type AdventurePack } from "@dungeons/rules";
import { describe, expect, it } from "vitest";

import { POST as createCampaignRoute } from "@/app/api/game/campaigns/route";
import {
  DELETE as deleteCharacterRoute,
  GET as getCharactersRoute,
  POST as postCharacterRoute,
} from "@/app/api/game/characters/route";
import {
  DELETE as deletePackRoute,
  GET as getPacksRoute,
  POST as postPackRoute,
} from "@/app/api/game/packs/route";
import { POST as partyPostRoute } from "@/app/api/game/party/route";
import { POST as joinRoomRoute } from "@/app/api/game/rooms/join/route";
import { POST as roomRequestsRoute } from "@/app/api/game/rooms/requests/route";
import { POST as roomAdminRoute } from "@/app/api/game/rooms/route";
import { GET as roomSyncRoute } from "@/app/api/game/rooms/sync/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import {
  CHARACTER_EXPORT_FORMAT,
  MAX_CHARACTER_JSON_BYTES,
  MAX_SAVED_CHARACTERS_PER_OWNER,
  serializeCharacterExport,
} from "@/lib/game/character-exchange";
import { createPresetCharacter } from "@/lib/game/presets";
import { getDefaultGameStore, InMemoryGameStore } from "@/lib/game/store";

const HOST_ID = "40000000-0000-4000-8000-000000000001";
const PLAYER_A_ID = "50000000-0000-4000-8000-000000000002";
const PLAYER_B_ID = "60000000-0000-4000-8000-000000000003";
const LIMIT_OWNER_ID = "70000000-0000-4000-8000-000000000004";

function makeAuthedRequest(
  url: string,
  guestId: string,
  options?: { method?: string; body?: unknown; rawBody?: string },
): Request {
  const token = createGuestSessionToken(guestId);
  const headers = new Headers({
    cookie: `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}`,
  });
  let body: string | undefined;
  if (options?.rawBody !== undefined) {
    headers.set("content-type", "application/json");
    body = options.rawBody;
  } else if (options?.body !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(options.body);
  }
  return new Request(url, {
    method: options?.method ?? "POST",
    headers,
    ...(body !== undefined ? { body } : {}),
  });
}

describe("Library: saved characters & adventure packs", () => {
  it("supports /api/game/characters CRUD, export envelope, validation, and size/count limits", async () => {
    const hero = {
      ...createPresetCharacter("pc_seraphina", "digital", {
        playerName: "Eze",
      }),
      name: "Seraphina Biblioteca",
      level: 3,
      hp: { current: 24, max: 24, temp: 0 },
    };
    const envelope = serializeCharacterExport(hero);
    expect(envelope.format).toBe(CHARACTER_EXPORT_FORMAT);

    // Create via exported envelope
    const saveRes = await postCharacterRoute(
      makeAuthedRequest("http://localhost/api/game/characters", PLAYER_A_ID, {
        body: envelope,
      }),
    );
    expect(saveRes.status).toBe(200);
    const saveData = (await saveRes.json()) as {
      ok: boolean;
      item: { id: string; name: string; level: number };
    };
    expect(saveData.ok).toBe(true);
    expect(saveData.item.name).toBe("Seraphina Biblioteca");
    expect(saveData.item.level).toBe(3);

    // Update existing by id
    const updateRes = await postCharacterRoute(
      makeAuthedRequest("http://localhost/api/game/characters", PLAYER_A_ID, {
        body: {
          id: saveData.item.id,
          character: { ...hero, level: 4 },
        },
      }),
    );
    expect(updateRes.status).toBe(200);
    const updated = (await updateRes.json()) as {
      item: { id: string; level: number };
    };
    expect(updated.item.id).toBe(saveData.item.id);
    expect(updated.item.level).toBe(4);

    // List & get by id
    const listRes = await getCharactersRoute(
      makeAuthedRequest("http://localhost/api/game/characters", PLAYER_A_ID, {
        method: "GET",
      }),
    );
    const listData = (await listRes.json()) as {
      items: Array<{ id: string }>;
    };
    expect(listData.items.some((i) => i.id === saveData.item.id)).toBe(true);

    const getOneRes = await getCharactersRoute(
      makeAuthedRequest(
        `http://localhost/api/game/characters?id=${encodeURIComponent(saveData.item.id)}`,
        PLAYER_A_ID,
        { method: "GET" },
      ),
    );
    expect(getOneRes.status).toBe(200);

    // Reject invalid schema (Zod v3 boundary)
    const badSchemaRes = await postCharacterRoute(
      makeAuthedRequest("http://localhost/api/game/characters", PLAYER_A_ID, {
        body: { format: CHARACTER_EXPORT_FORMAT, character: { name: "" } },
      }),
    );
    expect(badSchemaRes.status).toBe(400);

    // Reject oversized body (> 256 KB)
    const oversized = "x".repeat(MAX_CHARACTER_JSON_BYTES + 128);
    const oversizedRes = await postCharacterRoute(
      makeAuthedRequest("http://localhost/api/game/characters", PLAYER_A_ID, {
        rawBody: JSON.stringify({ pad: oversized }),
      }),
    );
    expect(oversizedRes.status).toBe(413);

    // Enforce 30 saved character limit
    const store = getDefaultGameStore();
    for (let i = 0; i < MAX_SAVED_CHARACTERS_PER_OWNER; i += 1) {
      await store.upsertSavedCharacter(
        { guestId: LIMIT_OWNER_ID },
        { sheet: { ...hero, name: `Héroe ${i + 1}` } },
      );
    }
    const overLimitRes = await postCharacterRoute(
      makeAuthedRequest(
        "http://localhost/api/game/characters",
        LIMIT_OWNER_ID,
        { body: envelope },
      ),
    );
    expect(overLimitRes.status).toBe(429);

    // Delete
    const delRes = await deleteCharacterRoute(
      makeAuthedRequest(
        `http://localhost/api/game/characters?id=${encodeURIComponent(saveData.item.id)}`,
        PLAYER_A_ID,
        { method: "DELETE" },
      ),
    );
    expect(delRes.status).toBe(200);
  });

  it("supports dual ownership (ownerUserId + ownerGuestId) and pack export via GET ?slug=...", async () => {
    const store = new InMemoryGameStore();
    const hero = createPresetCharacter("pc_kael");
    const saved = await store.upsertSavedCharacter(
      { guestId: "guest-old", userId: "user-123" },
      { sheet: hero },
    );

    // Different guestId, same userId -> can still list, fetch, and delete
    const listedByUser = await store.listSavedCharacters({
      guestId: "guest-new",
      userId: "user-123",
    });
    expect(listedByUser.map((c) => c.id)).toContain(saved.id);

    const fetchedByOtherGuest = await store.getSavedCharacter(saved.id, {
      guestId: "guest-stranger",
      userId: null,
    });
    expect(fetchedByOtherGuest).toBeNull();

    // Custom pack import + export via ?slug=
    const customPack: AdventurePack = {
      ...structuredClone(AGUAS_QUIETAS_PACK),
      id: "pack-biblioteca-test",
      titleEs: "Sombras del Puerto",
    };
    const uploadRes = await postPackRoute(
      makeAuthedRequest("http://localhost/api/game/packs", HOST_ID, {
        body: customPack,
      }),
    );
    expect(uploadRes.status).toBe(200);

    const exportRes = await getPacksRoute(
      makeAuthedRequest(
        "http://localhost/api/game/packs?slug=pack-biblioteca-test",
        HOST_ID,
        { method: "GET" },
      ),
    );
    expect(exportRes.status).toBe(200);
    const exported = (await exportRes.json()) as {
      ok: boolean;
      pack: AdventurePack;
    };
    expect(exported.ok).toBe(true);
    expect(exported.pack.titleEs).toBe("Sombras del Puerto");

    const delPackRes = await deletePackRoute(
      makeAuthedRequest(
        "http://localhost/api/game/packs?slug=pack-biblioteca-test",
        HOST_ID,
        { method: "DELETE" },
      ),
    );
    expect(delPackRes.status).toBe(200);
  });

  it("allows creating a campaign and adding a member from savedCharacterId or imported JSON", async () => {
    const hero = {
      ...createPresetCharacter("pc_theron"),
      name: "Theron Exportado",
      level: 2,
    };
    const saveRes = await postCharacterRoute(
      makeAuthedRequest("http://localhost/api/game/characters", HOST_ID, {
        body: serializeCharacterExport(hero),
      }),
    );
    const { item } = (await saveRes.json()) as { item: { id: string } };

    const campRes = await createCampaignRoute(
      makeAuthedRequest("http://localhost/api/game/campaigns", HOST_ID, {
        body: {
          mode: "hybrid",
          party: [{ savedCharacterId: item.id, playerName: "Ana" }],
        },
      }),
    );
    expect(campRes.status).toBe(201);
    const campData = (await campRes.json()) as {
      campaignId: string;
      state: {
        characters: Record<
          string,
          { name: string; level: number; rollAuthority: string; playerName?: string }
        >;
      };
    };
    const createdChars = Object.values(campData.state.characters);
    expect(createdChars).toHaveLength(1);
    expect(createdChars[0]!.name).toBe("Theron Exportado");
    expect(createdChars[0]!.level).toBe(2);
    expect(createdChars[0]!.rollAuthority).toBe("player-declared");
    expect(createdChars[0]!.playerName).toBe("Ana");

    // Add second member via raw imported character JSON
    const secondChar = {
      ...createPresetCharacter("pc_brenna"),
      name: "Brenna Importada",
    };
    const addRes = await partyPostRoute(
      makeAuthedRequest("http://localhost/api/game/party", HOST_ID, {
        body: {
          campaignId: campData.campaignId,
          character: secondChar,
          playerName: "Leo",
        },
      }),
    );
    expect(addRes.status).toBe(200);
    const addData = (await addRes.json()) as {
      ok: boolean;
      state: { characters: Record<string, { name: string }> };
      event: { type: string };
    };
    expect(addData.ok).toBe(true);
    expect(addData.event.type).toBe("PARTY_MEMBER_ADDED");
    expect(
      Object.values(addData.state.characters).some(
        (c) => c.name === "Brenna Importada",
      ),
    ).toBe(true);
  });
});

describe("Online room join requests with own character", () => {
  it("handles join with saved character, host approval (addPartyMember + claim), rejection, and cancel", async () => {
    // 1. Host creates a hybrid campaign and opens room
    const campRes = await createCampaignRoute(
      makeAuthedRequest("http://localhost/api/game/campaigns", HOST_ID, {
        body: { mode: "hybrid", party: [{ presetId: "pc_kael" }] },
      }),
    );
    const campData = (await campRes.json()) as { campaignId: string };

    const openRes = await roomAdminRoute(
      makeAuthedRequest("http://localhost/api/game/rooms", HOST_ID, {
        body: { action: "open", campaignId: campData.campaignId },
      }),
    );
    const openData = (await openRes.json()) as {
      room: { roomCode: string };
    };
    const roomCode = openData.room.roomCode;

    // 2. Player A saves a level-3 character and joins room with it
    const heroA = {
      ...createPresetCharacter("pc_malakor", "digital"),
      name: "Orfeo Viajero",
      level: 3,
    };
    const savedARes = await postCharacterRoute(
      makeAuthedRequest("http://localhost/api/game/characters", PLAYER_A_ID, {
        body: serializeCharacterExport(heroA),
      }),
    );
    const { item: savedA } = (await savedARes.json()) as {
      item: { id: string };
    };

    const joinARes = await joinRoomRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/join", PLAYER_A_ID, {
        body: {
          roomCode,
          displayName: "Sofía",
          savedCharacterId: savedA.id,
        },
      }),
    );
    expect(joinARes.status).toBe(200);
    const joinAData = (await joinARes.json()) as {
      room: {
        joinRequests?: Array<{
          id: string;
          status: string;
          isMine: boolean;
          characterSummary: { name: string; level: number };
        }>;
      };
    };
    expect(joinAData.room.joinRequests).toHaveLength(1);
    const reqAId = joinAData.room.joinRequests![0]!.id;
    expect(joinAData.room.joinRequests![0]!.characterSummary.name).toBe(
      "Orfeo Viajero",
    );

    // 3. Player B joins without character, sends a request later, and cancels it
    const joinBRes = await joinRoomRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/join", PLAYER_B_ID, {
        body: { roomCode, displayName: "Mateo" },
      }),
    );
    expect(joinBRes.status).toBe(200);

    const heroB = {
      ...createPresetCharacter("pc_lilly"),
      name: "Lira Invitada",
    };
    const createBReqRes = await roomRequestsRoute(
      makeAuthedRequest(
        "http://localhost/api/game/rooms/requests",
        PLAYER_B_ID,
        {
          body: {
            action: "create",
            campaignId: campData.campaignId,
            character: heroB,
          },
        },
      ),
    );
    expect(createBReqRes.status).toBe(200);
    const createBData = (await createBReqRes.json()) as {
      room: { joinRequests: Array<{ id: string }> };
    };
    const reqBId = createBData.room.joinRequests[0]!.id;

    // Host sync sees both pending requests without leaking raw guestId
    const hostSyncRes = await roomSyncRoute(
      makeAuthedRequest(
        `http://localhost/api/game/rooms/sync?campaignId=${encodeURIComponent(campData.campaignId)}`,
        HOST_ID,
        { method: "GET" },
      ),
    );
    const hostSyncData = (await hostSyncRes.json()) as {
      campaign: {
        room: {
          joinRequests: Array<{ id: string; guestId?: unknown }>;
        };
      };
    };
    expect(hostSyncData.campaign.room.joinRequests).toHaveLength(2);
    expect(hostSyncData.campaign.room.joinRequests[0]).not.toHaveProperty(
      "guestId",
    );

    // Non-host cannot approve
    const forbiddenApprove = await roomRequestsRoute(
      makeAuthedRequest(
        "http://localhost/api/game/rooms/requests",
        PLAYER_B_ID,
        {
          body: {
            action: "approve",
            campaignId: campData.campaignId,
            requestId: reqAId,
          },
        },
      ),
    );
    expect(forbiddenApprove.status).toBe(403);

    // Host approves Player A -> adds character to party (hybrid rollAuthority) & claims it
    const approveRes = await roomRequestsRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/requests", HOST_ID, {
        body: {
          action: "approve",
          campaignId: campData.campaignId,
          requestId: reqAId,
        },
      }),
    );
    expect(approveRes.status).toBe(200);
    const approvedData = (await approveRes.json()) as {
      state: {
        characters: Record<
          string,
          { id: string; name: string; rollAuthority: string }
        >;
      };
      events: Array<{ type: string }>;
      room: {
        members: Array<{ displayName: string | null; actorId: string | null }>;
        joinRequests: Array<{ id: string }>;
      };
    };
    const addedOrfeo = Object.values(approvedData.state.characters).find(
      (c) => c.name === "Orfeo Viajero",
    );
    expect(addedOrfeo).toBeDefined();
    expect(addedOrfeo!.rollAuthority).toBe("player-declared");
    expect(
      approvedData.events.some((e) => e.type === "PARTY_MEMBER_ADDED"),
    ).toBe(true);
    expect(
      approvedData.room.members.some(
        (m) => m.displayName === "Sofía" && m.actorId === addedOrfeo!.id,
      ),
    ).toBe(true);

    // Host rejects Player B with note -> Player B sees rejected note in sync
    const rejectRes = await roomRequestsRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/requests", HOST_ID, {
        body: {
          action: "reject",
          campaignId: campData.campaignId,
          requestId: reqBId,
          note: "Traé un PJ nivel 1.",
        },
      }),
    );
    expect(rejectRes.status).toBe(200);

    const bSyncRes = await roomSyncRoute(
      makeAuthedRequest(
        `http://localhost/api/game/rooms/sync?campaignId=${encodeURIComponent(campData.campaignId)}`,
        PLAYER_B_ID,
        { method: "GET" },
      ),
    );
    const bSyncData = (await bSyncRes.json()) as {
      campaign: {
        room: {
          joinRequests: Array<{ status: string; note: string | null }>;
        };
      };
    };
    expect(bSyncData.campaign.room.joinRequests[0]?.status).toBe("rejected");
    expect(bSyncData.campaign.room.joinRequests[0]?.note).toBe(
      "Traé un PJ nivel 1.",
    );

    // Player B sends a new request and cancels it cleanly
    const reReqRes = await roomRequestsRoute(
      makeAuthedRequest(
        "http://localhost/api/game/rooms/requests",
        PLAYER_B_ID,
        {
          body: {
            action: "create",
            campaignId: campData.campaignId,
            character: heroB,
          },
        },
      ),
    );
    const reReqData = (await reReqRes.json()) as {
      room: { joinRequests: Array<{ id: string }> };
    };
    const cancelRes = await roomRequestsRoute(
      makeAuthedRequest(
        "http://localhost/api/game/rooms/requests",
        PLAYER_B_ID,
        {
          body: {
            action: "cancel",
            campaignId: campData.campaignId,
            requestId: reReqData.room.joinRequests[0]!.id,
          },
        },
      ),
    );
    expect(cancelRes.status).toBe(200);
    const cancelData = (await cancelRes.json()) as {
      room: { joinRequests: Array<{ status: string }> };
    };
    expect(
      cancelData.room.joinRequests.some((r) => r.status === "pending"),
    ).toBe(false);
  });
});

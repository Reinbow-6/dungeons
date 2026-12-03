import { randomUUID } from "node:crypto";
import { AGUAS_QUIETAS_PACK } from "@dungeons/rules";
import { describe, expect, it } from "vitest";

import { buildDmDynamicTurnContext } from "@/agent/agent";
import {
  DELETE as memoryDelete,
  PATCH as memoryPatch,
  POST as memoryPost,
} from "@/app/api/game/memory/route";
import { POST as npcsPost } from "@/app/api/game/npcs/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { getDefaultGameStore } from "@/lib/game/store";
import {
  buildSpeakerVoiceMap,
  DEFAULT_TTS_VOICE_CAST,
} from "@/lib/settings/app-settings";

describe("Memoria viva editable, NPCs en escena y casting de voces", () => {
  it("permite crear, editar y eliminar hechos de memoria desde /api/game/memory con verificación de dueño", async () => {
    const store = getDefaultGameStore();
    const guestId = randomUUID();
    const cookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
    const campaign = await store.createCampaign({
      guestId,
      title: "Prueba Memoria",
    });

    const createReq = new Request("http://localhost/api/game/memory", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie,
      },
      body: JSON.stringify({
        campaignId: campaign.campaignId,
        category: "promise",
        content: "Juraron devolver el relicario a la aldea.",
      }),
    });
    const createRes = await memoryPost(createReq);
    expect(createRes.status).toBe(200);
    const createdPayload = (await createRes.json()) as {
      ok: boolean;
      fact: { id: string; content: string; category: string };
      memoryFacts: Array<{ id: string; content: string }>;
    };
    expect(createdPayload.ok).toBe(true);
    expect(createdPayload.fact.content).toBe(
      "Juraron devolver el relicario a la aldea.",
    );

    const patchReq = new Request("http://localhost/api/game/memory", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        cookie,
      },
      body: JSON.stringify({
        campaignId: campaign.campaignId,
        factId: createdPayload.fact.id,
        category: "milestone",
        content: "Devolvieron el relicario antes del anochecer.",
      }),
    });
    const patchRes = await memoryPatch(patchReq);
    expect(patchRes.status).toBe(200);
    const patchPayload = (await patchRes.json()) as {
      ok: boolean;
      fact: { category: string; content: string };
    };
    expect(patchPayload.fact.category).toBe("milestone");
    expect(patchPayload.fact.content).toBe(
      "Devolvieron el relicario antes del anochecer.",
    );

    // Otro usuario no puede borrar el recuerdo
    const intruderCookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(randomUUID())}`;
    const blockedDel = await memoryDelete(
      new Request("http://localhost/api/game/memory", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          cookie: intruderCookie,
        },
        body: JSON.stringify({
          campaignId: campaign.campaignId,
          factId: createdPayload.fact.id,
        }),
      }),
    );
    expect(blockedDel.status).toBe(404);

    const delReq = new Request("http://localhost/api/game/memory", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        cookie,
      },
      body: JSON.stringify({
        campaignId: campaign.campaignId,
        factId: createdPayload.fact.id,
      }),
    });
    const delRes = await memoryDelete(delReq);
    expect(delRes.status).toBe(200);
    const delPayload = (await delRes.json()) as {
      ok: boolean;
      memoryFacts: unknown[];
    };
    expect(delPayload.ok).toBe(true);
    expect(delPayload.memoryFacts).toHaveLength(0);
  });

  it("actualiza NPCs vía /api/game/npcs e inyecta recuerdos cortos al prompt DM solo si el NPC está en la escena actual", async () => {
    const store = getDefaultGameStore();
    const guestId = randomUUID();
    const cookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
    const campaign = await store.createCampaign({
      guestId,
      title: "Prueba NPCs",
    });

    const addNpcReq = new Request("http://localhost/api/game/npcs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie,
      },
      body: JSON.stringify({
        campaignId: campaign.campaignId,
        name: "Maestre Tomas",
        roleEs: "Botánico de la ribera",
        affinity: 3,
        addSceneId: "escena_06_comandante",
        addMemory: "Compartió un mapa secreto del embarcadero.",
      }),
    });
    const npcRes = await npcsPost(addNpcReq);
    expect(npcRes.status).toBe(200);
    const npcPayload = (await npcRes.json()) as {
      ok: boolean;
      state: typeof campaign.state;
    };
    expect(npcPayload.ok).toBe(true);
    expect(npcPayload.state.npcs?.maestre_tomas?.affinity).toBe(3);

    // En la escena inicial escena_01_orilla, Maestre Tomas NO está presente -> NO debe inyectarse
    const contextOffScene = buildDmDynamicTurnContext(
      npcPayload.state,
      [],
      { latestUserText: "Observo el embarcadero" },
      AGUAS_QUIETAS_PACK,
    );
    expect(contextOffScene.dynamicTurnContext).not.toContain(
      "Compartió un mapa secreto del embarcadero.",
    );

    // Al estar en escena_06_comandante, SÍ debe inyectarse su afinidad y recuerdo corto
    const inTowerState = {
      ...npcPayload.state,
      sceneId: "escena_06_comandante",
    };
    const contextInScene = buildDmDynamicTurnContext(
      inTowerState,
      [],
      { latestUserText: "Saludo a Tomas" },
      AGUAS_QUIETAS_PACK,
    );
    expect(contextInScene.dynamicTurnContext).toContain("Maestre Tomas");
    expect(contextInScene.dynamicTurnContext).toContain(
      "Compartió un mapa secreto del embarcadero.",
    );
    expect(contextInScene.dynamicTurnContext).toContain("+3");
  });

  it("buildSpeakerVoiceMap prioriza voz del NPC sobre casting global y arquetipo", () => {
    const map = buildSpeakerVoiceMap(
      {
        mireia: {
          id: "mireia",
          name: "Comandante Mireia",
          voiceArchetype: "authority",
          voiceId: "aaaa1111bbbb2222cccc3333dddd4444",
        },
        explorador: {
          id: "explorador",
          name: "Batidor Gris",
          voiceArchetype: "rogue",
        },
      },
      {
        ...DEFAULT_TTS_VOICE_CAST,
        archetypes: {
          ...DEFAULT_TTS_VOICE_CAST.archetypes,
          authority: "99999999999999999999999999999999",
          rogue: "11112222333344445555666677778888",
        },
      },
    );

    expect(map["Comandante Mireia"]).toBe(
      "aaaa1111bbbb2222cccc3333dddd4444",
    );
    expect(map["Batidor Gris"]).toBe("11112222333344445555666677778888");
  });
});

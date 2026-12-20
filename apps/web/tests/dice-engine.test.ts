import { randomUUID } from "node:crypto";
import { createRng } from "@dungeons/rules";
import { describe, expect, it } from "vitest";

import {
  createDmTools,
  selectActiveDmTools,
  type DmToolRuntime,
} from "@/agent/agent";
import {
  buildDicePass1SystemPrompt,
  buildDicePass2SystemPrompt,
  buildPass15Validation,
  buildSpoilerFreeNarrativeContext,
  selectDicePass1Tools,
  selectDicePass2Tools,
  shouldNarrateDicePass2,
  stripSpoilersFromDynamicContext,
} from "@/agent/dice-engine";
import { POST as chatPost } from "@/app/api/chat/route";
import {
  GET as campaignsGet,
  POST as campaignsPost,
} from "@/app/api/game/campaigns/route";
import { POST as roomsJoinPost } from "@/app/api/game/rooms/join/route";
import { GET as roomsSyncGet } from "@/app/api/game/rooms/sync/route";
import {
  buildOpenRouterSessionId,
  resolveDiceEngineModels,
  resolveLanguageModel,
} from "@/lib/ai/provider";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { serializeCampaignPayload } from "@/lib/game/operations";
import { getDefaultGameStore, InMemoryGameStore } from "@/lib/game/store";
import {
  DICE_ENGINE_MODEL_ID,
  DICE_PASS1_MODEL_ID,
  DICE_PASS2_MODEL_ID,
  findModelOption,
  isDiceEngineModel,
  isModelAllowed,
  isModelAllowedForTier,
} from "@/lib/models";

describe("Dice v2 two-pass engine & cache stickiness", () => {
  it("exposes Dice v2 · Beta as a whitelisted-only model pinned to deepseek-v4.1-flash-1214", () => {
    const opt = findModelOption(DICE_ENGINE_MODEL_ID);
    expect(opt).toBeDefined();
    expect(opt?.name).toBe("Dice v2 · Beta");
    expect(opt?.badge).toBe("Beta");
    expect(opt?.engine).toBe("v2");
    expect(opt?.accessTier).toBe("whitelisted");
    expect(opt?.modelId).toBe("deepseek/deepseek-v4.1-flash-1214");

    expect(isDiceEngineModel(DICE_ENGINE_MODEL_ID)).toBe(true);
    expect(isModelAllowed(DICE_ENGINE_MODEL_ID)).toBe(true);
    expect(isModelAllowedForTier(DICE_ENGINE_MODEL_ID, "guest")).toBe(false);
    expect(isModelAllowedForTier(DICE_ENGINE_MODEL_ID, "whitelisted")).toBe(
      true,
    );
  });

  it("pins Pass 1 & Pass 2 to deepseek-v4.1-flash-1214 with independent OpenRouter session_id affinity keys", () => {
    const env = { OPENROUTER_API_KEY: "test-key" };
    const dice = resolveDiceEngineModels(
      {
        campaignId: "camp-123",
        sessionId: "sess-456",
        reasoningEffort: "medium",
      },
      env,
    );

    expect(dice.pass1.modelId).toBe(DICE_PASS1_MODEL_ID);
    expect(dice.pass2.modelId).toBe(DICE_PASS2_MODEL_ID);
    expect(dice.pass1.reasoningEffort).toBe("none");
    expect(dice.pass2.reasoningEffort).toBe("medium");
    expect(dice.pass1.sessionId).toBe("dungeons:camp-123:sess-456:dice-p1");
    expect(dice.pass2.sessionId).toBe("dungeons:camp-123:sess-456:dice-p2");
    expect(dice.pass1.sessionId).not.toBe(dice.pass2.sessionId);

    const v1Session = buildOpenRouterSessionId("camp-123", "sess-456", "v1");
    const v1 = resolveLanguageModel("openrouter:openrouter/free", env, {
      sessionId: v1Session,
    });
    expect(v1.sessionId).toBe("dungeons:camp-123:sess-456:v1");
  });

  it("returns 403 AUTH_WHITELIST_REQUIRED when a guest attempts to use Dice v2 via /api/chat or /api/game/campaigns", async () => {
    const chatReq = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: DICE_ENGINE_MODEL_ID,
        messages: [
          {
            id: "m1",
            role: "user",
            parts: [{ type: "text", text: "Inspecciono la orilla." }],
          },
        ],
      }),
    });
    const chatRes = await chatPost(chatReq);
    expect(chatRes.status).toBe(403);
    const chatJson = (await chatRes.json()) as { code?: string };
    expect(chatJson.code).toBe("AUTH_WHITELIST_REQUIRED");

    const engineFlagReq = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "openrouter:openrouter/free",
        engine: "v2",
        messages: [
          {
            id: "m2",
            role: "user",
            parts: [{ type: "text", text: "Pruebo activar v2." }],
          },
        ],
      }),
    });
    const engineFlagRes = await chatPost(engineFlagReq);
    expect(engineFlagRes.status).toBe(403);
    const engineFlagJson = (await engineFlagRes.json()) as { code?: string };
    expect(engineFlagJson.code).toBe("AUTH_WHITELIST_REQUIRED");

    const campReq = new Request("http://localhost/api/game/campaigns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        presetId: "pc_kael",
        mode: "digital",
        engine: "v2",
      }),
    });
    const campRes = await campaignsPost(campReq);
    expect(campRes.status).toBe(403);
    const campJson = (await campRes.json()) as { code?: string };
    expect(campJson.code).toBe("AUTH_WHITELIST_REQUIRED");
  });

  it("strips hidden clues, raw DCs, and hidden NPC secrets from Pass 2 narrative context", async () => {
    const store = new InMemoryGameStore();
    const guestId = "11111111-1111-4111-8111-111111111111";
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "digital",
      ruleset: "5e-full",
      engine: "v2",
    });

    expect(loaded.engine).toBe("v2");

    // In escena_01_orilla all clues start hidden; Pass 2 must not see [OCULTA CD ...] or NPC "Oculta:" lines
    const spoilerFree = buildSpoilerFreeNarrativeContext(
      loaded.state,
      loaded.events,
      { latestUserText: "Miro la orilla y a la capitana." },
      loaded.adventurePack,
    );

    expect(spoilerFree.dynamicTurnContext).not.toContain("[OCULTA");
    expect(spoilerFree.dynamicTurnContext).not.toMatch(/-\s*Oculta:/i);
    expect(spoilerFree.dynamicTurnContext).toContain(
      "Ninguna pista descubierta todavía en esta escena.",
    );

    // Unlocked clues keep title/description without leaking raw DC numbers
    const sampleWithUnlocked = [
      "### Pistas en esta escena",
      "- [DESBLOQUEADA CD 14] Huellas frescas: Marcas de botas hacia los juncos.",
      "- [OCULTA CD 16]",
      "### Mentes compartimentadas de NPCs activos/mencionados",
      "- **Capitana** (Líder):",
      "  - Sabe: Hay contrabandistas.",
      "  - Oculta: Robó el sello del alcalde.",
    ].join("\n");
    const stripped = stripSpoilersFromDynamicContext(sampleWithUnlocked);
    expect(stripped).toContain(
      "- [DESBLOQUEADA] Huellas frescas: Marcas de botas hacia los juncos.",
    );
    expect(stripped).not.toContain("[OCULTA");
    expect(stripped).not.toContain("CD 14");
    expect(stripped).not.toContain("Robó el sello");
  });

  it("separates Pass 1 mechanics tools from Pass 2 suggest_actions and validates Pass 1.5 outcomes", async () => {
    const store = new InMemoryGameStore();
    const guestId = "22222222-2222-4222-8222-222222222222";
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "digital",
      ruleset: "5e-full",
    });

    const rt: DmToolRuntime = {
      campaignId: loaded.campaignId,
      sessionId: loaded.sessionId,
      guestId,
      adventurePack: loaded.adventurePack,
      getState: () => loaded.state,
      getInitialState: () => loaded.initialState,
      getEvents: () => loaded.events,
      commitEvent: async () => {},
      commitRollback: async () => ({
        ok: false,
        code: "INVALID_TARGET_SEQ",
        messageEs: "noop",
      }),
      rng: createRng("dice-test"),
      createId: () => randomUUID(),
      now: () => "2026-12-06T12:00:00.000Z",
    };

    const active = selectActiveDmTools(createDmTools(rt), loaded.state);
    const p1Tools = selectDicePass1Tools(active);
    expect(p1Tools.suggest_actions).toBeUndefined();
    expect(p1Tools.resolve_check).toBeDefined();

    const p2Normal = selectDicePass2Tools(active, false);
    expect(Object.keys(p2Normal ?? {})).toEqual(["suggest_actions"]);

    const p2Blocked = selectDicePass2Tools(active, true);
    expect(p2Blocked).toBeUndefined();

    // Pass 2 (Narrador) no corre con una tirada física pendiente: el turno termina
    // en la tarjeta y se narra recién cuando el jugador valida (orden tipo Whale).
    expect(shouldNarrateDicePass2(false)).toBe(true);
    expect(shouldNarrateDicePass2(true)).toBe(false);

    const p1Prompt = buildDicePass1SystemPrompt(
      loaded.state,
      loaded.adventurePack,
    );
    const p2Prompt = buildDicePass2SystemPrompt(
      loaded.state,
      loaded.adventurePack,
    );
    expect(p1Prompt).toContain("Árbitro Mecánico (Pass 1)");
    expect(p2Prompt).toContain("Narrador / Dungeon Master (Pass 2)");
    // Guardas de prompt: Pass 1 resuelve turnos enemigos con tools (nunca en prosa)
    // y Pass 2 copia los objetivos exactos de la resolución y no anuncia turnos sin tool.
    expect(p1Prompt).toContain("Bucle de turnos de combate (obligatorio)");
    expect(p1Prompt).toContain("Tiradas físicas pendientes");
    expect(p2Prompt).toContain("Copiá los resultados con exactitud");
    expect(p2Prompt).toContain("No anuncies de quién es el turno");

    const validation = buildPass15Validation([
      {
        toolCalls: [
          {
            toolCallId: "tc-1",
            toolName: "resolve_check",
            input: { skill: "perception", dc: 12 },
          },
          {
            toolCallId: "tc-2",
            toolName: "cast_spell",
            input: { spellId: "unknown" },
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-1",
            toolName: "resolve_check",
            output: { ok: true, total: 16, success: true },
          },
          {
            toolCallId: "tc-2",
            toolName: "cast_spell",
            output: { ok: false, messageEs: "No conocés ese conjuro." },
          },
        ],
      },
    ]);

    expect(validation.executedTools).toHaveLength(2);
    expect(validation.hasBlockingInteraction).toBe(false);
    expect(validation.turnResolutionBlock).toContain("[CONFIRMADO] resolve_check");
    expect(validation.turnResolutionBlock).toContain(
      "[RECHAZADO] cast_spell: No conocés ese conjuro.",
    );

    // Real Pass 1 interactive tool calls (declare_check / ask_user) arrive without toolResults
    const blockedDeclareValidation = buildPass15Validation([
      {
        toolCalls: [
          {
            toolCallId: "tc-3",
            toolName: "declare_check",
            input: { actorId: "pc_kael", skill: "stealth", dc: 13 },
          },
        ],
        toolResults: [],
      },
    ]);
    expect(blockedDeclareValidation.executedTools).toHaveLength(1);
    expect(blockedDeclareValidation.executedTools[0]?.pending).toBe(true);
    expect(blockedDeclareValidation.executedTools[0]?.output).toBeUndefined();
    expect(blockedDeclareValidation.hasPendingDeclareCheck).toBe(true);
    expect(blockedDeclareValidation.hasPendingAskUser).toBe(false);
    expect(blockedDeclareValidation.hasBlockingInteraction).toBe(true);
    expect(blockedDeclareValidation.turnResolutionBlock).toContain(
      "[PENDIENTE] declare_check",
    );

    const blockedAskValidation = buildPass15Validation([
      {
        toolCalls: [
          {
            toolCallId: "tc-4",
            toolName: "ask_user",
            input: { questions: [{ question: "¿Abrís el cofre?" }] },
          },
        ],
        toolResults: [],
      },
    ]);
    expect(blockedAskValidation.executedTools).toHaveLength(1);
    expect(blockedAskValidation.executedTools[0]?.pending).toBe(true);
    expect(blockedAskValidation.hasPendingAskUser).toBe(true);
    expect(blockedAskValidation.hasBlockingInteraction).toBe(true);
    expect(blockedAskValidation.turnResolutionBlock).toContain(
      "[PENDIENTE] ask_user",
    );
  });

  it("persists campaign engine updates in the game store", async () => {
    const store = new InMemoryGameStore();
    const guestId = "33333333-3333-4333-8333-333333333333";
    const created = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "digital",
    });
    expect(created.engine).toBe("v1");

    const updated = await store.setCampaignEngine(
      created.campaignId,
      guestId,
      "v2",
    );
    expect(updated).toBe(true);

    const reloaded = await store.loadCampaign(created.campaignId, guestId);
    expect(reloaded?.engine).toBe("v2");
  });

  it("includes engine in serializeCampaignPayload and GET /campaigns, /rooms/join, and /rooms/sync responses", async () => {
    const store = getDefaultGameStore();
    const hostGuestId = randomUUID();
    const peerGuestId = randomUUID();
    const hostCookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(hostGuestId)}`;
    const peerCookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(peerGuestId)}`;

    const created = await store.createCampaign({
      guestId: hostGuestId,
      party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
      mode: "digital",
      engine: "v2",
    });

    expect(serializeCampaignPayload(created).engine).toBe("v2");

    const latestRes = await campaignsGet(
      new Request("http://localhost/api/game/campaigns", {
        headers: { cookie: hostCookie },
      }),
    );
    expect(latestRes.status).toBe(200);
    const latestJson = (await latestRes.json()) as { engine?: string };
    expect(latestJson.engine).toBe("v2");

    const byIdRes = await campaignsGet(
      new Request(
        `http://localhost/api/game/campaigns?campaignId=${created.campaignId}`,
        { headers: { cookie: hostCookie } },
      ),
    );
    expect(byIdRes.status).toBe(200);
    const byIdJson = (await byIdRes.json()) as { engine?: string };
    expect(byIdJson.engine).toBe("v2");

    const openedRoom = await store.openRoom(created.campaignId, hostGuestId);
    if (!openedRoom?.roomCode) {
      throw new Error("No se pudo abrir la sala de prueba.");
    }

    const joinRes = await roomsJoinPost(
      new Request("http://localhost/api/game/rooms/join", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: peerCookie,
        },
        body: JSON.stringify({
          roomCode: openedRoom.roomCode,
          displayName: "Compañero",
        }),
      }),
    );
    expect(joinRes.status).toBe(200);
    const joinJson = (await joinRes.json()) as { engine?: string };
    expect(joinJson.engine).toBe("v2");

    const syncRes = await roomsSyncGet(
      new Request(
        `http://localhost/api/game/rooms/sync?campaignId=${created.campaignId}`,
        { headers: { cookie: peerCookie } },
      ),
    );
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as {
      campaign?: { engine?: string };
    };
    expect(syncJson.campaign?.engine).toBe("v2");
  });

  it("Pass 1.5 extracts damageApplied/titleEs, strips dc/dcRef on pending checks, and marks manual check resumes", () => {
    const withRealKeys = buildPass15Validation([
      {
        toolCalls: [
          {
            toolCallId: "tc-atk",
            toolName: "combat_attack",
            input: { attackerId: "pc_kael", targetId: "goblin" },
          },
          {
            toolCallId: "tc-scene",
            toolName: "transition_scene",
            input: { targetSceneId: "escena_03_parlamento", reason: "Avanzar" },
          },
          {
            toolCallId: "tc-decl",
            toolName: "declare_check",
            input: { actorId: "pc_kael", skill: "stealth", dc: 15, dcRef: "pista_1", promptEs: "Tirá sigilo" },
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-atk",
            toolName: "combat_attack",
            output: { ok: true, hit: true, damageApplied: 9, damageType: "slashing", targetHpAfter: 0, targetDefeated: true },
          },
          {
            toolCallId: "tc-scene",
            toolName: "transition_scene",
            output: { ok: true, toSceneId: "escena_03_parlamento", titleEs: "Parlamento de juncos" },
          },
        ],
      },
    ]);

    expect(withRealKeys.turnResolutionBlock).toContain('"damageApplied":9');
    expect(withRealKeys.turnResolutionBlock).toContain('"titleEs":"Parlamento de juncos"');
    expect(withRealKeys.turnResolutionBlock).not.toContain('"dc":15');
    expect(withRealKeys.turnResolutionBlock).not.toContain('"dcRef":"pista_1"');

    const manualResume = buildPass15Validation([], { isManualCheckResume: true });
    expect(manualResume.turnResolutionBlock).toContain("[CONTINUACIÓN]");
    expect(manualResume.turnResolutionBlock).toContain("tirada física pendiente");
  });
});

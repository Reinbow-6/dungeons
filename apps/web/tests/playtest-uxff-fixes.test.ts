import { randomUUID } from "node:crypto";
import {
  createAguasQuietasInitialState,
  createRng,
  startCombat,
  type GameEvent,
  type GameState,
} from "@dungeons/rules";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { createDmTools, type DmChatUIMessage, type DmToolRuntime } from "@/agent/agent";
import { declareCheckTool } from "@/agent/tools/declare-check";
import { POST as chatPostRoute } from "@/app/api/chat/route";
import { POST as declareCheckRoute } from "@/app/api/game/declare-check/route";
import { POST as claimPostRoute } from "@/app/api/game/rooms/claim/route";
import { POST as joinRoomRoute } from "@/app/api/game/rooms/join/route";
import { POST as roomAdminRoute } from "@/app/api/game/rooms/route";
import { ChatMessage } from "@/components/chat-message";
import { CombatStartBanner } from "@/components/game/combat-ribbon";
import { DiceRollCard } from "@/components/game/dice-roll-card";
import { GameSidebar } from "@/components/game/game-sidebar";
import { HybridCheckCard } from "@/components/game/hybrid-check-card";
import { RoomManageDialog } from "@/components/game/room-dialog";
import {
  DmToolPartView,
  extractTurnOutcomeSummary,
} from "@/components/game/tool-parts";
import { SensoryUIProvider } from "@/components/ui/sensory-ui/config/provider";
import { pruneHistoricalToolOutputs } from "@/lib/ai/prune-tool-history";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { resolveCanonicalConversationMessages } from "@/lib/game/conversation";
import { getDefaultGameStore, InMemoryGameStore } from "@/lib/game/store";
import { DEFAULT_MODEL, DICE_ENGINE_MODEL_ID } from "@/lib/models";
import type { ChatUIMessage, DmToolPart } from "@/tools";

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
    method: options?.method ?? (body ? "POST" : "GET"),
    headers,
    body,
  });
}

function wrapSensory(node: React.ReactElement): string {
  return renderToStaticMarkup(
    React.createElement(SensoryUIProvider, null, node),
  );
}

describe("Playtest UXFF-FCPC bug fixes & FEAT-01 regressions", () => {
  it("BUG-11 & BUG-03: validates hybrid spell declare-check without skill and renders spell name + damage in DiceRollCard", async () => {
    const guestId = randomUUID();
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId,
      party: [{ presetId: "pc_theron" }],
      mode: "hybrid",
      ruleset: "5e-full",
    });

    const started = startCombat(
      loaded.state,
      {
        sceneId: loaded.state.sceneId,
        enemies: [
          {
            id: "lobo_terrible_3",
            name: "Lobo Terrible #3",
            hp: 37,
            ac: 14,
            dexMod: -5,
            attacks: [
              {
                id: "mordisco",
                nameEs: "Mordisco",
                attackBonus: 5,
                damageDice: "2d6+3",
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
        now: () => "2026-12-07T20:00:00.000Z",
      },
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    await store.appendEvent(
      loaded.campaignId,
      loaded.sessionId,
      started.event,
      started.nextState,
      loaded.logHeadSeq,
    );

    const step1Res = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", guestId, {
        body: {
          campaignId: loaded.campaignId,
          sceneId: started.nextState.sceneId,
          actorId: "pc_theron",
          purpose: "spell",
          spellId: "fire-bolt",
          targetId: "lobo_terrible_3",
          dieResults: [14],
          deferEffect: true,
        },
      }),
    );
    expect(step1Res.status).toBe(200);
    const step1Json = (await step1Res.json()) as {
      ok: boolean;
      effectPending?: boolean;
      damageExpression?: string;
    };
    expect(step1Json.ok).toBe(true);
    expect(step1Json.effectPending).toBe(true);

    const step2Res = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", guestId, {
        body: {
          campaignId: loaded.campaignId,
          sceneId: started.nextState.sceneId,
          actorId: "pc_theron",
          purpose: "spell",
          spellId: "fire-bolt",
          targetId: "lobo_terrible_3",
          dieResults: [14],
          effectDieResults: [7],
        },
      }),
    );
    expect(step2Res.status).toBe(200);
    const step2Json = (await step2Res.json()) as {
      ok: boolean;
      result: {
        purpose: "spell";
        skill: string;
        spellNameEs?: string;
        damageApplied?: number;
        hit?: boolean;
        targetName?: string;
        declaredTotal: number;
        dc: number;
        dieResults: number[];
        naturalRoll: number;
        expectedModifier: number;
        success: boolean;
        margin: number;
        checkId: string;
      };
      state: {
        combat: { combatants: Array<{ id: string; hp: { current: number }; actionUsed?: boolean }> };
      };
    };
    expect(step2Json.ok).toBe(true);
    expect(step2Json.result.spellNameEs).toBe("Descarga de fuego");
    expect(step2Json.result.damageApplied).toBe(7);
    expect(step2Json.result.hit).toBe(true);

    const wolf = step2Json.state.combat.combatants.find(
      (c) => c.id === "lobo_terrible_3",
    );
    const theron = step2Json.state.combat.combatants.find(
      (c) => c.id === "pc_theron",
    );
    expect(wolf?.hp.current).toBe(30);
    expect(theron?.actionUsed).toBe(true);

    const cardPart = {
      type: "tool-declare_check" as const,
      toolCallId: "tc-spell-1",
      state: "output-available" as const,
      input: {
        sceneId: started.nextState.sceneId,
        actorId: "pc_theron",
        purpose: "spell" as const,
        spellId: "fire-bolt",
        targetId: "lobo_terrible_3",
        promptEs: "Tirá ataque de Descarga de fuego",
      },
      output: step2Json.result,
    };

    const html = renderToStaticMarkup(
      React.createElement(DiceRollCard, { part: cardPart }),
    );
    // Contrato de la tarjeta rediseñada: chip de categoría + título serif sin
    // prefijo, badge MANUAL (parte híbrida) y daño estructurado en fila propia.
    expect(html).toContain("MAGIA");
    expect(html).toContain("Descarga de fuego");
    expect(html).not.toContain("Conjuro ·");
    expect(html).toContain("MANUAL");
    expect(html).toContain("CA 14");
    expect(html).toContain("Impacto");
    expect(html).toContain(">7</span>");
    expect(html).toContain("fire");
    expect(html).toContain("→ Lobo Terrible #3");

    const outcome = extractTurnOutcomeSummary({
      id: "m-spell",
      role: "assistant",
      parts: [cardPart],
    } as ChatUIMessage);
    expect(outcome).toEqual({
      skillLabel: "Descarga de fuego",
      outcomeLabel: "Impacto (7)",
      tone: "emerald",
    });
  });

  it("renders critical attack breakdown above damage row and shows explicit damage modifier math", () => {
    const attackPart = {
      type: "tool-declare_check" as const,
      toolCallId: "tc-crit-longsword",
      state: "output-available" as const,
      input: {
        sceneId: "scene_1",
        actorId: "pc_kael",
        purpose: "attack" as const,
        targetId: "ghoul_2",
        promptEs: "Atacá con Espada larga",
      },
      output: {
        ok: true,
        code: "OK",
        purpose: "attack" as const,
        checkId: "chk-crit-1",
        skill: "Espada larga",
        attackNameEs: "Espada larga",
        dc: 12,
        declaredTotal: 25,
        dieResults: [20],
        naturalRoll: 20,
        expectedModifier: 5,
        breakdown: [
          {
            slug: "weapon:longsword",
            labelEs: "Espada larga",
            value: 5,
            type: "item" as const,
          },
        ],
        success: true,
        hit: true,
        isCritical: true,
        margin: 13,
        damageApplied: 8,
        damageType: "slashing",
        damageRolls: [2, 3],
        diceExpression: "2d8+3",
        targetName: "Necrófago de río #2",
      },
    };

    const html = renderToStaticMarkup(
      React.createElement(DiceRollCard, { part: attackPart }),
    );
    expect(html).toContain("CRÍTICO · 8 daño");
    expect(html).toContain("+ 3 = ");
    expect(html).toContain("(2d8+3)");
    expect(html.indexOf("Espada larga + 5")).toBeLessThan(
      html.indexOf("(2d8+3)"),
    );
  });

  it("BUG-04: reconciles manual initiative rolls into CombatStartBanner without leaking across encounters", () => {
    const events: GameEvent[] = [
      {
        id: "ev-init-kael",
        campaignId: "c1",
        sessionId: "s1",
        seq: 11,
        type: "CHECK_RESOLVED",
        source: "player-declared",
        visibility: "public",
        actor: "pc_kael",
        checkId: "chk-1",
        declaredTotal: 7,
        dieResults: [5],
        payload: { actorId: "pc_kael", skill: "initiative", total: 7 },
        stateDelta: {},
        revertedByEventId: null,
        createdAt: "2026-12-07T20:01:00.000Z",
      },
      {
        id: "ev-init-theron",
        campaignId: "c1",
        sessionId: "s1",
        seq: 12,
        type: "CHECK_RESOLVED",
        source: "player-declared",
        visibility: "public",
        actor: "pc_theron",
        checkId: "chk-2",
        declaredTotal: 4,
        dieResults: [3],
        payload: { actorId: "pc_theron", skill: "initiative", total: 4 },
        stateDelta: {},
        revertedByEventId: null,
        createdAt: "2026-12-07T20:01:05.000Z",
      },
      {
        id: "ev-end",
        campaignId: "c1",
        sessionId: "s1",
        seq: 15,
        type: "COMBAT_ENDED",
        source: "engine",
        visibility: "public",
        actor: "system",
        checkId: null,
        declaredTotal: null,
        dieResults: null,
        payload: {},
        stateDelta: {},
        revertedByEventId: null,
        createdAt: "2026-12-07T20:05:00.000Z",
      },
      {
        id: "ev-later-init",
        campaignId: "c1",
        sessionId: "s1",
        seq: 20,
        type: "CHECK_RESOLVED",
        source: "player-declared",
        visibility: "public",
        actor: "pc_kael",
        checkId: "chk-3",
        declaredTotal: 25,
        dieResults: [20],
        payload: { actorId: "pc_kael", skill: "initiative", total: 25 },
        stateDelta: {},
        revertedByEventId: null,
        createdAt: "2026-12-07T20:10:00.000Z",
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(CombatStartBanner, {
        events,
        output: {
          ok: true,
          messageEs: "Comenzó el combate.",
          round: 1,
          seq: 10,
          activeCombatant: { id: "lobo_3", name: "Lobo #3", kind: "enemy", initiative: 19 },
          initiativeOrder: [
            { id: "lobo_3", name: "Lobo #3", kind: "enemy", initiative: 19, hp: { current: 37, max: 37 }, ac: 14, attacks: [] },
            { id: "pc_kael", name: "Kael", kind: "pc", initiative: 12, hp: { current: 11, max: 11 }, ac: 14, attacks: [] },
            { id: "lobo_1", name: "Lobo #1", kind: "enemy", initiative: 12, hp: { current: 37, max: 37 }, ac: 14, attacks: [] },
            { id: "pc_theron", name: "Theron", kind: "pc", initiative: 9, hp: { current: 8, max: 8 }, ac: 12, attacks: [] },
          ],
        },
      }),
    );

    const lobo1Idx = html.indexOf("Lobo #1");
    const kaelIdx = html.indexOf("Kael");
    const theronIdx = html.indexOf("Theron");
    expect(lobo1Idx).toBeGreaterThan(-1);
    expect(kaelIdx).toBeGreaterThan(lobo1Idx);
    expect(theronIdx).toBeGreaterThan(kaelIdx);
    expect(html).not.toContain(">25<");
  });

  it("BUG-05 & BUG-06: hides internal WRONG_MODE redirects in ChatMessage and prevents title/badge wrap overlap in DmToolPartView", () => {
    const msg: ChatUIMessage = {
      id: "msg-bug05",
      role: "assistant",
      parts: [
        {
          type: "tool-cast_spell",
          toolCallId: "tc-wrong-mode",
          state: "output-available",
          input: {
            sceneId: "escena_01_orilla",
            casterId: "pc_theron",
            spellId: "fire-bolt",
            targetId: "lobo_3",
          },
          output: {
            ok: false,
            code: "WRONG_MODE",
            messageEs: "Redirigiendo a declare_check en modo Manual.",
          },
        },
        { type: "text", text: "Las llamas cruzan la bruma." },
      ],
    };

    const html = wrapSensory(
      React.createElement(ChatMessage, { message: msg }),
    );
    expect(html).not.toContain("WRONG_MODE");
    expect(html).not.toContain("resolución del motor");
    expect(html).toContain("Las llamas cruzan la bruma.");

    const spellPart: DmToolPart = {
      type: "tool-cast_spell",
      toolCallId: "tc-bug06",
      state: "output-available",
      input: {
        sceneId: "escena_01_orilla",
        casterId: "pc_orfeo",
        spellId: "faerie-fire",
        targetId: "lobo_2",
      },
      output: {
        ok: true,
        messageEs:
          "Fuego feérico (Nv.1) · Salvación DEX 8 vs CD 13 (fallida) · slots Nv.1: 1/2",
        spellId: "faerie-fire",
        spellNameEs: "Fuego feérico",
        slotLevelUsed: 1,
        kind: "save",
        concentration: true,
        seq: 22,
      },
    };
    const rowHtml = renderToStaticMarkup(
      React.createElement(DmToolPartView, {
        part: spellPart,
        isStreaming: false,
      }),
    );
    expect(rowHtml).toContain("shrink-0");
    expect(rowHtml).toContain("whitespace-nowrap");
    expect(rowHtml).toContain("min-w-0 flex-1 shrink truncate");
  });

  it("BUG-07: updates continued assistant messages in place instead of inserting duplicates", async () => {
    const store = new InMemoryGameStore();
    const guestId = randomUUID();
    const created = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "hybrid",
    });

    await store.saveMessages(
      created.campaignId,
      created.sessionId,
      [
        { role: "user", parts: [{ type: "text", text: "Ataco al lobo" }] },
        {
          role: "assistant",
          parts: [
            {
              type: "tool-declare_check",
              toolCallId: "chk-dup",
              state: "input-available",
              input: { sceneId: created.state.sceneId, actorId: "pc_kael", promptEs: "Tirá" },
            },
          ],
        },
      ],
      1,
    );

    const before = await store.loadCampaign(created.campaignId, guestId);
    expect(before?.messages).toHaveLength(2);
    const assistantId = before!.messages[1]!.id;

    await store.saveMessages(
      created.campaignId,
      created.sessionId,
      [
        {
          id: assistantId,
          role: "assistant",
          parts: [
            {
              type: "tool-declare_check",
              toolCallId: "chk-dup",
              state: "output-available",
              output: { ok: true, success: true },
            },
            { type: "text", text: "Tu flecha atraviesa la niebla." },
          ],
        },
      ],
      2,
    );

    const after = await store.loadCampaign(created.campaignId, guestId);
    expect(after?.messages).toHaveLength(2);
    expect(after?.messages[1]?.id).toBe(assistantId);
    expect(
      after?.messages[1]?.parts.some(
        (p) => (p as { type?: string }).type === "text",
      ),
    ).toBe(true);
  });

  it("BUG-02 & BUG-13: closes stale pending ask_user on new user turns and permits continuing un-narrated completed engine tools", () => {
    const storedWithPendingAsk = [
      {
        id: "m-u1",
        role: "user" as const,
        parts: [{ type: "text", text: "Entro al claro." }],
        createdAt: "2026-12-07T20:00:00.000Z",
      },
      {
        id: "m-a1",
        role: "assistant" as const,
        parts: [
          {
            type: "tool-ask_user",
            toolCallId: "ask-1",
            state: "input-available",
            input: {
              questions: [
                { question: "¿Qué hacés?", choices: ["Atacar", "Hablar"] },
              ],
            },
          },
        ],
        createdAt: "2026-12-07T20:00:01.000Z",
      },
    ];

    const nextUser = resolveCanonicalConversationMessages({
      storedMessages: storedWithPendingAsk,
      incomingMessages: [
        {
          id: "m-u2",
          role: "user",
          parts: [{ type: "text", text: "Orfeo lanza Fuego feérico." }],
        },
      ] as DmChatUIMessage[],
      flushRoomQueue: false,
    });
    expect(nextUser.ok).toBe(true);
    if (!nextUser.ok) return;
    expect(nextUser.askUserPatches).toHaveLength(1);
    expect(nextUser.askUserPatches[0]?.toolCallId).toBe("ask-1");

    const storedToolOnly = [
      {
        id: "m-u1",
        role: "user" as const,
        parts: [{ type: "text", text: "Lanzo Fuego feérico." }],
        createdAt: "2026-12-07T20:00:00.000Z",
      },
      {
        id: "m-a1",
        role: "assistant" as const,
        parts: [
          {
            type: "tool-cast_spell",
            toolCallId: "sp-1",
            state: "output-available",
            input: { sceneId: "s", casterId: "pc_orfeo", spellId: "faerie-fire" },
            output: { ok: true, messageEs: "Fuego feérico lanzado." },
          },
        ],
        createdAt: "2026-12-07T20:00:01.000Z",
      },
    ];

    const continued = resolveCanonicalConversationMessages({
      storedMessages: storedToolOnly,
      incomingMessages: [
        {
          id: "m-a1",
          role: "assistant",
          parts: [],
        },
      ] as DmChatUIMessage[],
      flushRoomQueue: false,
    });
    expect(continued.ok).toBe(true);
  });

  it("BUG-08, BUG-10, BUG-15, BUG-16: rejects dc < 5 in declare_check, enforces active turn & spell action cost, and prunes without [tool → ...] brackets", async () => {
    const badCheck = (
      declareCheckTool.inputSchema as unknown as {
        safeParse: (v: unknown) => { success: boolean };
      }
    ).safeParse({
      sceneId: "escena_01_orilla",
      actorId: "pc_theron",
      skill: "arcana",
      dc: 1,
      promptEs: "¿Qué hacés?",
    });
    expect(badCheck.success).toBe(false);

    const base = createAguasQuietasInitialState({
      campaignId: "camp-combat",
      sessionId: "sess-combat",
      ruleset: "5e-full",
    });
    const orfeo = {
      ...base.characters.pc_kael!,
      id: "pc_orfeo",
      name: "Orfeo de Valen",
      className: "Bardo",
      spellcastingAbility: "cha" as const,
      abilities: { str: 10, dex: 16, con: 12, int: 12, wis: 10, cha: 16 },
      spellSlots: { "1": { current: 2, max: 2 } },
      knownSpells: ["faerie-fire", "shield"],
    };
    let state: GameState = {
      ...base,
      characters: { pc_orfeo: orfeo },
    };
    const initialState = state;
    const events: GameEvent[] = [];
    const rt: DmToolRuntime = {
      campaignId: "camp-combat",
      sessionId: "sess-combat",
      guestId: "guest-combat",
      getState: () => state,
      getInitialState: () => initialState,
      getEvents: () => events,
      getLogHeadSeq: () => state.lastSeq,
      commitEvent: async (ev, nextState) => {
        events.push(ev);
        state = nextState;
      },
      commitRollback: async () => ({
        ok: false,
        code: "INVALID_TARGET_SEQ",
        messageEs: "unused",
      }),
      rng: createRng("fixed-turn-order-seed"),
      createId: () => randomUUID(),
      now: () => "2026-12-07T20:00:00.000Z",
    };
    const tools = createDmTools(rt);
    const exec = async <TOut>(
      t: { execute?: (...args: never[]) => unknown },
      input: unknown,
    ): Promise<TOut> =>
      (await (t.execute as (i: unknown, ctx: unknown) => Promise<TOut>)(
        input,
        {},
      )) as TOut;

    const started = await exec<{ ok: boolean }>(tools.combat_start, {
      sceneId: state.sceneId,
      enemies: [{ creatureId: "explorador_espesura", count: 1 }],
    });
    expect(started.ok).toBe(true);

    // Advance until it is pc_orfeo's turn
    if (state.combat!.combatants[state.combat!.turnIndex]?.id !== "pc_orfeo") {
      await exec<{ ok: boolean }>(tools.combat_next_turn, { sceneId: state.sceneId });
    }
    expect(state.combat!.combatants[state.combat!.turnIndex]?.id).toBe(
      "pc_orfeo",
    );

    const enemyId = state.combat!.combatants.find((c) => c.kind === "enemy")!.id;

    // BUG-15: casting faerie-fire consumes actionUsed
    const castRes = await exec<{ ok: boolean }>(tools.cast_spell, {
      sceneId: state.sceneId,
      casterId: "pc_orfeo",
      spellId: "faerie-fire",
      targetId: enemyId,
    });
    expect(castRes.ok).toBe(true);
    const orfeoCombatant = state.combat!.combatants.find(
      (c) => c.id === "pc_orfeo",
    );
    expect(orfeoCombatant?.actionUsed).toBe(true);

    // Second action spell in same turn is rejected
    const secondCast = await exec<{ ok: boolean; code?: string }>(
      tools.cast_spell,
      {
        sceneId: state.sceneId,
        casterId: "pc_orfeo",
        spellId: "faerie-fire",
        targetId: enemyId,
      },
    );
    expect(secondCast.ok).toBe(false);
    expect(secondCast.code).toBe("ACTION_ALREADY_USED");

    // BUG-10 / BUG-16: enemy cannot attack during Orfeo's turn without combat_next_turn
    const outOfTurnEnemy = await exec<{ ok: boolean; code?: string }>(
      tools.combat_attack,
      {
        sceneId: state.sceneId,
        attackerId: enemyId,
        targetId: "pc_orfeo",
      },
    );
    expect(outOfTurnEnemy.ok).toBe(false);
    expect(outOfTurnEnemy.code).toBe("NOT_ACTIVE_TURN");

    // After combat_next_turn, enemy can attack and Orfeo can still cast Shield as reaction
    const turnAdv = await exec<{ ok: boolean }>(tools.combat_next_turn, {
      sceneId: state.sceneId,
    });
    expect(turnAdv.ok).toBe(true);
    const reactionShield = await exec<{ ok: boolean }>(tools.cast_spell, {
      sceneId: state.sceneId,
      casterId: "pc_orfeo",
      spellId: "shield",
      targetId: "pc_orfeo",
    });
    expect(reactionShield.ok).toBe(true);

    const enemyAtk = await exec<{ ok: boolean }>(tools.combat_attack, {
      sceneId: state.sceneId,
      attackerId: enemyId,
      targetId: "pc_orfeo",
    });
    expect(enemyAtk.ok).toBe(true);

    // BUG-16: pruneHistoricalToolOutputs never emits `[combat_attack → ...]` brackets
    const pruned = pruneHistoricalToolOutputs([
      { id: "u1", role: "user", parts: [{ type: "text", text: "Ataco" }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-combat_attack",
            toolCallId: "tc-1",
            state: "output-available",
            input: { sceneId: state.sceneId, attackerId: enemyId, targetId: "pc_orfeo" },
            output: { ok: true, messageEs: "Lobo impacta por 12 daño." },
          },
        ],
      },
      { id: "u2", role: "user", parts: [{ type: "text", text: "Siguiente" }] },
    ] as DmChatUIMessage[]);
    const histText =
      pruned[1]?.parts[0]?.type === "text" ? pruned[1].parts[0].text : "";
    expect(histText).not.toContain("[combat_attack");
    expect(histText).not.toContain("→");
  });

  it("BUG-14: cancelling a pending declare-check with timeout adds fallback narration so the turn is never blank", async () => {
    const guestId = randomUUID();
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "hybrid",
    });

    await store.saveMessages(
      loaded.campaignId,
      loaded.sessionId,
      [
        {
          role: "assistant",
          parts: [
            {
              type: "tool-declare_check",
              toolCallId: "chk-timeout-1",
              state: "input-available",
              input: {
                sceneId: loaded.state.sceneId,
                actorId: "pc_kael",
                skill: "perception",
                dc: 10,
                promptEs: "Tirá Percepción",
              },
            },
          ],
        },
      ],
      loaded.state.lastSeq,
    );

    const cancelRes = await declareCheckRoute(
      makeAuthedRequest("http://localhost/api/game/declare-check", guestId, {
        body: {
          action: "cancel",
          campaignId: loaded.campaignId,
          checkId: "chk-timeout-1",
          actorId: "pc_kael",
          reason: "timeout",
        },
      }),
    );
    expect(cancelRes.status).toBe(200);

    const after = await store.loadCampaign(loaded.campaignId, guestId);
    const assistantMsg = after?.messages.at(-1);
    const textPart = assistantMsg?.parts.find(
      (p) => (p as { type?: string }).type === "text",
    ) as { text?: string } | undefined;
    expect(textPart?.text).toContain("sin resolver");
  });

  it("BUG-18 & FEAT-01: supports offline seat reclaim (removing same-name ghost), blocks host hijack, disambiguates names, and gates shareHostModel", async () => {
    const hostId = randomUUID();
    const ghostGuestId = randomUUID();
    const recoveredGuestId = randomUUID();
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId: hostId,
      party: [{ presetId: "pc_kael" }, { presetId: "pc_malakor" }],
      mode: "hybrid",
    });

    // Open room
    const openRes = await roomAdminRoute(
      makeAuthedRequest("http://localhost/api/game/rooms", hostId, {
        body: { action: "open", campaignId: loaded.campaignId },
      }),
    );
    expect(openRes.status).toBe(200);
    const { room } = (await openRes.json()) as {
      room: { roomCode: string };
    };

    // Host claims pc_kael
    await claimPostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/claim", hostId, {
        body: { campaignId: loaded.campaignId, actorId: "pc_kael" },
      }),
    );

    // FEAT-01: non-whitelisted host cannot enable shareHostModel
    const shareDenied = await roomAdminRoute(
      makeAuthedRequest("http://localhost/api/game/rooms", hostId, {
        body: {
          action: "set_settings",
          campaignId: loaded.campaignId,
          shareHostModel: true,
        },
      }),
    );
    expect(shareDenied.status).toBe(403);

    // Guest 1 joins as "Hermes" and claims pc_malakor
    await joinRoomRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/join", ghostGuestId, {
        body: { roomCode: room.roomCode, displayName: "Hermes" },
      }),
    );
    const claim1 = await claimPostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/claim", ghostGuestId, {
        body: { campaignId: loaded.campaignId, actorId: "pc_malakor" },
      }),
    );
    expect(claim1.status).toBe(200);

    // Guest loses cookie -> new guest session joins with same displayName "Hermes"
    await joinRoomRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/join", recoveredGuestId, {
        body: { roomCode: room.roomCode, displayName: "Hermes" },
      }),
    );

    // Without reclaim: still 409
    const blocked = await claimPostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/claim", recoveredGuestId, {
        body: { campaignId: loaded.campaignId, actorId: "pc_malakor" },
      }),
    );
    expect(blocked.status).toBe(409);

    // Wait: unauthenticated non-host reclaim: true is rejected with 403 FORBIDDEN (AUD-03)
    const selfReclaimDenied = await claimPostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/claim", recoveredGuestId, {
        body: {
          campaignId: loaded.campaignId,
          actorId: "pc_malakor",
          reclaim: true,
        },
      }),
    );
    expect(selfReclaimDenied.status).toBe(403);

    // Host cannot be hijacked either (403 on non-host reclaim)
    const hijackHost = await claimPostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/claim", recoveredGuestId, {
        body: {
          campaignId: loaded.campaignId,
          actorId: "pc_kael",
          reclaim: true,
        },
      }),
    );
    expect(hijackHost.status).toBe(403);

    // Host reassigns pc_malakor to the reconnected member and drops duplicate same-name ghost
    const afterJoin = await store.loadCampaign(loaded.campaignId, recoveredGuestId);
    const reconnectedMemberId = afterJoin?.room.myMemberId;
    expect(reconnectedMemberId).toBeTruthy();

    const reclaimedByHost = await claimPostRoute(
      makeAuthedRequest("http://localhost/api/game/rooms/claim", hostId, {
        body: {
          campaignId: loaded.campaignId,
          actorId: "pc_malakor",
          memberId: reconnectedMemberId,
          reclaim: true,
        },
      }),
    );
    expect(reclaimedByHost.status).toBe(200);
    const reclaimedJson = (await reclaimedByHost.json()) as {
      ok: boolean;
      room: { members: Array<{ memberId: string; actorId: string | null; displayName: string | null }> };
    };
    const activeHermes = reclaimedJson.room.members.filter(
      (m) => m.displayName === "Hermes",
    );
    expect(activeHermes).toHaveLength(1);
    expect(activeHermes[0]?.memberId).toBe(reconnectedMemberId);
    expect(activeHermes[0]?.actorId).toBe("pc_malakor");
  });

  it("BUG-19 & BUG-20: removes duplicate typing live region from GameSidebar and renders clear spell header in HybridCheckCard", () => {
    const base = createAguasQuietasInitialState({
      campaignId: "camp-ui",
      sessionId: "sess-ui",
      ruleset: "5e-full",
    });

    const sidebarHtml = wrapSensory(
      React.createElement(GameSidebar, {
        open: true,
        onClose: () => {},
        campaignId: "camp-ui",
        state: base,
        events: [],
        presets: [],
        activeActorId: "pc_kael",
        isRemoteRoom: true,
        typingActorIds: new Set(["pc_kael"]),
        onStartNewSession: async () => {},
        onToggleMode: async () => {},
        onRollback: async () => {},
      }),
    );
    expect(sidebarHtml).not.toContain("está escribiendo…");
    expect(sidebarHtml).not.toContain('role="status"');

    const hybridHtml = wrapSensory(
      React.createElement(HybridCheckCard, {
        campaignId: "camp-ui",
        sceneId: base.sceneId,
        actorId: "pc_kael",
        actorName: "Orfeo de Valen",
        purpose: "spell",
        spellId: "fire-bolt",
        targetId: "lobo_terrible_3",
        targetName: "Lobo Terrible #3",
        targetAc: 14,
        mode: "advantage",
        promptEs: "Tirá 2d20 con ventaja por Fuego feérico.",
        onCancel: () => {},
        onVerified: () => {},
      }),
    );
    expect(hybridHtml).toContain("Descarga de fuego contra Lobo Terrible #3");
    expect(hybridHtml).toContain("CA 14");
    expect(hybridHtml).toContain("Vence en 2:00");
    expect(hybridHtml).toContain("Paso 1 de 3:");
    expect(hybridHtml).not.toContain("CD de escena");

    // Also smoke-render RoomManageDialog closed/non-portal structure check via props typing
    expect(typeof RoomManageDialog).toBe("function");
  });

  it("FEAT-01 & BUG-13: /api/chat honors host shareHostModel for guests (only configured model) and tolerates malformed historical tool parts from other members", async () => {
    const hostId = randomUUID();
    const guestId = randomUUID();
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId: hostId,
      party: [{ presetId: "pc_kael" }, { presetId: "pc_malakor" }],
      mode: "hybrid",
    });

    const opened = await store.openRoom(loaded.campaignId, hostId);
    expect(opened?.roomCode).toBeTruthy();

    await store.joinRoomByCode(opened!.roomCode!, guestId, "Hermes");
    await store.claimActor(loaded.campaignId, guestId, "pc_malakor");

    // Host configures a paid model and enables shareHostModel in room settings
    const sharedModel = DEFAULT_MODEL;
    await store.setRoomSettings(loaded.campaignId, hostId, {
      modelId: sharedModel,
      shareHostModel: true,
    });

    // Another paid model NOT configured by the host is still rejected with 403
    const otherPaidRes = await chatPostRoute(
      makeAuthedRequest("http://localhost/api/chat", guestId, {
        body: {
          campaignId: loaded.campaignId,
          model: DICE_ENGINE_MODEL_ID,
          activeActorId: "pc_malakor",
          messages: [
            { id: "u1", role: "user", parts: [{ type: "text", text: "Exploro." }] },
          ],
        },
      }),
    );
    expect(otherPaidRes.status).toBe(403);

    // The host's shared model passes the tier check AND an earlier client message
    // with a malformed pending ask_user part does NOT fail with 400 INVALID_MESSAGES.
    // We pass clientStateVersion: 0 with a dummy API key so the route passes
    // model resolution + validateUIMessages and deterministically exits at 409 STALE_ROOM_STATE
    // without ever contacting an external provider.
    const prevOpenRouterKey = process.env.OPENROUTER_API_KEY;
    const prevAiGatewayKey = process.env.AI_GATEWAY_API_KEY;
    process.env.OPENROUTER_API_KEY = "sk-or-test-deterministic";
    delete process.env.AI_GATEWAY_API_KEY;
    try {
      const sharedModelRes = await chatPostRoute(
        makeAuthedRequest("http://localhost/api/chat", guestId, {
          body: {
            campaignId: loaded.campaignId,
            model: sharedModel,
            activeActorId: "pc_malakor",
            clientStateVersion: 0,
            messages: [
              {
                id: "stale-other-member",
                role: "assistant",
                parts: [
                  {
                    type: "tool-ask_user",
                    toolCallId: "ask-other",
                    state: "input-available",
                    input: { broken: true },
                  },
                ],
              },
              {
                id: "u2",
                role: "user",
                parts: [{ type: "text", text: "Observo el sendero." }],
              },
            ],
          },
        }),
      );
      expect(sharedModelRes.status).toBe(409);
      const body = (await sharedModelRes.json()) as { code?: string };
      expect(body.code).toBe("STALE_ROOM_STATE");
    } finally {
      if (prevOpenRouterKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = prevOpenRouterKey;
      }
      if (prevAiGatewayKey !== undefined) {
        process.env.AI_GATEWAY_API_KEY = prevAiGatewayKey;
      }
    }
  });
});

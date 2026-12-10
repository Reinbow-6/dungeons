import { randomUUID } from "node:crypto";
import {
  createRng,
  startCombat,
  type GameEvent,
  type GameState,
} from "@dungeons/rules";
import { ThemeProvider } from "next-themes";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  buildDmDynamicTurnContext,
  createDmTools,
  selectActiveDmTools,
} from "@/agent/agent";
import { POST as boardPost } from "@/app/api/game/board/route";
import { AppSidebar } from "@/components/game/app-sidebar";
import { TacticalBoard } from "@/components/game/tactical-board";
import { SettingsPanel } from "@/components/settings-panel";
import { SensoryUIProvider } from "@/components/ui/sensory-ui/config/provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import {
  describeGameEvent,
  groupPublicEventsByRound,
} from "@/lib/game/event-description";
import { getDefaultGameStore } from "@/lib/game/store";

const SensoryProviderForTest = SensoryUIProvider as React.ComponentType<{
  config?: { enabled?: boolean };
  children?: React.ReactNode;
}>;

function renderWithProviders(node: React.ReactNode): string {
  return renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { attribute: "class", defaultTheme: "dark" },
      React.createElement(
        SensoryProviderForTest,
        { config: { enabled: false } },
        React.createElement(TooltipProvider, null, node),
      ),
    ),
  );
}

async function setupActiveCombatCampaign() {
  const hostGuestId = randomUUID();
  const hostCookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(hostGuestId)}`;
  const store = getDefaultGameStore();
  const loaded = await store.createCampaign({
    guestId: hostGuestId,
    party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
    mode: "digital",
    ruleset: "5e-full",
  });

  const started = startCombat(
    loaded.state,
    {
      sceneId: loaded.state.sceneId,
      enemies: [
        {
          id: "lobo_1",
          name: "Lobo",
          hp: 11,
          ac: 13,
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
        {
          id: "goblin_1",
          name: "Goblin arquero",
          hp: 7,
          ac: 13,
          dexMod: 2,
          attacks: [
            {
              id: "shortbow",
              nameEs: "Arco corto",
              attackBonus: 4,
              damageDice: "1d6+2",
              damageType: "piercing",
            },
          ],
        },
      ],
    },
    {
      rng: createRng("board-api-test"),
      createId: () => randomUUID(),
      now: () => "2026-12-10T01:00:00.000Z",
    },
  );
  if (!started.ok) throw new Error(started.messageEs);

  await store.appendEvent(
    loaded.campaignId,
    loaded.sessionId,
    started.event,
    started.nextState,
    loaded.logHeadSeq,
  );

  return {
    store,
    hostGuestId,
    hostCookie,
    campaignId: loaded.campaignId,
    state: started.nextState,
    events: [started.event],
  };
}

describe("HUD-03: API /api/game/board y permisos", () => {
  it("moves tokens, rejects occupied cells with 409, and enforces remote player vs host permissions", async () => {
    const { store, hostGuestId, hostCookie, campaignId, state } =
      await setupActiveCombatCampaign();
    const enemy = state.combat!.combatants.find((c) => c.kind === "enemy")!;
    const pc = state.combat!.combatants.find((c) => c.kind === "pc")!;

    // Host moves PC to D4
    const resOk = await boardPost(
      new Request("http://localhost:3000/api/game/board", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: hostCookie },
        body: JSON.stringify({
          campaignId,
          action: "move_token",
          combatantId: pc.id,
          to: { x: 3, y: 3 },
        }),
      }),
    );
    expect(resOk.status).toBe(200);
    const okJson = (await resOk.json()) as {
      ok: boolean;
      state: GameState;
      event: GameEvent;
    };
    expect(okJson.ok).toBe(true);
    expect(okJson.event.type).toBe("BOARD_TOKEN_MOVED");
    expect(
      okJson.state.combat?.combatants.find((c) => c.id === pc.id)?.position,
    ).toEqual({ x: 3, y: 3 });

    // Moving enemy onto D4 returns 409 CELL_OCCUPIED
    const resOccupied = await boardPost(
      new Request("http://localhost:3000/api/game/board", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: hostCookie },
        body: JSON.stringify({
          campaignId,
          action: "move_token",
          combatantId: enemy.id,
          to: { x: 3, y: 3 },
        }),
      }),
    );
    expect(resOccupied.status).toBe(409);

    // Remote room: join as player claiming pc_brenna while host owns pc_kael
    const opened = await store.openRoom(campaignId, hostGuestId);
    expect(opened?.roomCode).toBeTruthy();
    if (!opened?.roomCode) return;

    const playerGuestId = randomUUID();
    const playerCookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(playerGuestId)}`;
    const joined = await store.joinRoomByCode(
      opened.roomCode,
      playerGuestId,
      "Jugador 2",
    );
    expect(joined.ok).toBe(true);
    const claimed = await store.claimActor(
      campaignId,
      playerGuestId,
      "pc_brenna",
    );
    expect(claimed.ok).toBe(true);

    // Player cannot move enemy
    const playerMoveEnemy = await boardPost(
      new Request("http://localhost:3000/api/game/board", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: playerCookie },
        body: JSON.stringify({
          campaignId,
          action: "move_token",
          combatantId: enemy.id,
          to: { x: 5, y: 5 },
        }),
      }),
    );
    expect(playerMoveEnemy.status).toBe(403);

    // Player cannot paint visual tiles
    const playerTile = await boardPost(
      new Request("http://localhost:3000/api/game/board", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: playerCookie },
        body: JSON.stringify({
          campaignId,
          action: "set_tile",
          x: 0,
          y: 0,
          kind: "water",
        }),
      }),
    );
    expect(playerTile.status).toBe(403);

    // Player cannot move host's PC either
    const playerMoveHostPc = await boardPost(
      new Request("http://localhost:3000/api/game/board", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: playerCookie },
        body: JSON.stringify({
          campaignId,
          action: "move_token",
          combatantId: pc.id,
          to: { x: 4, y: 3 },
        }),
      }),
    );
    expect(playerMoveHostPc.status).toBe(403);

    // Player CAN move own claimed PC (pc_brenna)
    const playerMoveOwn = await boardPost(
      new Request("http://localhost:3000/api/game/board", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: playerCookie },
        body: JSON.stringify({
          campaignId,
          action: "move_token",
          combatantId: "pc_brenna",
          to: { x: 4, y: 3 },
        }),
      }),
    );
    expect(playerMoveOwn.status).toBe(200);
  });
});

describe("HUD-03: Agente DM y eventos silenciosos", () => {
  it("injects tactical board summary into DM prompt and gates move_combatant by combat.active", async () => {
    const { state, events } = await setupActiveCombatCampaign();
    const { dynamicTurnContext } = buildDmDynamicTurnContext(state, events);
    expect(dynamicTurnContext).toContain("Tablero táctico (10×8 · 1 casilla = 1,5 m)");
    expect(dynamicTurnContext).toContain("Distancias clave (Chebyshev 5e)");

    const allTools = createDmTools({
      campaignId: state.campaignId,
      sessionId: state.sessionId,
      guestId: "g1",
      getState: () => state,
      getInitialState: () => state,
      getEvents: () => events,
      commitEvent: async () => {},
      commitRollback: async () => ({
        ok: false,
        code: "INVALID_TARGET_SEQ",
        messageEs: "noop",
      }),
      rng: createRng("t1"),
      createId: () => "id-1",
      now: () => "2026-12-10T01:00:00.000Z",
    });

    const activeTools = selectActiveDmTools(allTools, state);
    expect("move_combatant" in activeTools).toBe(true);

    const idleState: GameState = { ...state, combat: null };
    const idleTools = selectActiveDmTools(allTools, idleState);
    expect("move_combatant" in idleTools).toBe(false);
  });

  it("marks BOARD_TOKEN_MOVED and BOARD_UPDATED as quiet and excludes them from Registro", () => {
    const evMove: GameEvent = {
      id: "ev-m",
      campaignId: "c1",
      sessionId: "s1",
      seq: 5,
      type: "BOARD_TOKEN_MOVED",
      source: "engine",
      visibility: "public",
      actor: "pc_kael",
      checkId: null,
      declaredTotal: null,
      dieResults: null,
      payload: {
        combatantName: "Kael",
        fromCoord: "B4",
        toCoord: "D4",
        metersLabelEs: "3 m",
      },
      stateDelta: {},
      revertedByEventId: null,
      createdAt: "2026-12-10T01:00:00.000Z",
    };

    const described = describeGameEvent(evMove);
    expect(described.quiet).toBe(true);
    expect(described.text).toContain("Kael se movió a D4");
    expect(groupPublicEventsByRound([evMove])).toEqual([]);
  });
});

describe("Workbench UI (Recto 0px): AppSidebar, TacticalBoard y SettingsPanel", () => {
  it("renders AppSidebar in expanded and collapsed states with Nueva campaña, Cargar partida, Mesa surfaces and bottom footer", () => {
    const expandedHtml = renderWithProviders(
      React.createElement(AppSidebar, {
        collapsed: false,
        onToggleCollapsed: () => {},
        mobileOpen: false,
        onMobileOpenChange: () => {},
        hasActiveConversation: true,
        activeCampaignId: "c1",
        campaigns: [
          {
            campaignId: "c1",
            title: "Aguas Quietas",
            adventureId: "aguas-quietas",
            ruleset: "5e-full",
            sceneId: "escena_1_muelle",
            sceneTitleEs: "Muelle",
            lastSeq: 3,
            role: "owner",
            updatedAt: new Date().toISOString(),
          },
        ],
        onNewCampaign: () => {},
        panelOpen: true,
        activeSurface: "ficha",
        onSelectSurface: () => {},
        combatActive: true,
      }),
    );

    expect(expandedHtml).toContain("Nueva campaña");
    expect(expandedHtml).toContain("Cargar partida");
    expect(expandedHtml).toContain("Aguas Quietas");
    expect(expandedHtml).toContain("Ficha");
    expect(expandedHtml).toContain("Diario");
    expect(expandedHtml).toContain("Tablero");
    expect(expandedHtml).toContain("Abrir ajustes (P)");

    const collapsedHtml = renderWithProviders(
      React.createElement(AppSidebar, {
        collapsed: true,
        onToggleCollapsed: () => {},
        mobileOpen: false,
        onMobileOpenChange: () => {},
        hasActiveConversation: true,
        activeCampaignId: "c1",
        campaigns: [],
        onNewCampaign: () => {},
        panelOpen: false,
        activeSurface: "ficha",
        onSelectSurface: () => {},
      }),
    );
    expect(collapsedHtml).toContain("lg:w-[52px]");
  });

  it("renders TacticalBoard with grid and disambiguated tokens during active combat, and waiting message outside combat", async () => {
    const emptyHtml = renderWithProviders(
      React.createElement(TacticalBoard, { combat: null }),
    );
    expect(emptyHtml).toContain("Tablero en espera");

    const { state } = await setupActiveCombatCampaign();
    const boardHtml = renderWithProviders(
      React.createElement(TacticalBoard, {
        combat: state.combat,
        onNextTurn: () => {},
      }),
    );
    expect(boardHtml).toContain("Mover");
    expect(boardHtml).toContain("Medir");
    expect(boardHtml).toContain("Tiza");
    expect(boardHtml).toContain("Grilla táctica por coordenadas");
    expect(boardHtml).toContain("Pasar turno");
  });

  it("renders SettingsPanel cleanly in SSR", () => {
    const html = renderWithProviders(React.createElement(SettingsPanel));
    expect(typeof html).toBe("string");
  });
});

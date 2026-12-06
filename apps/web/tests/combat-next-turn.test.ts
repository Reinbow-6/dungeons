import { randomUUID } from "node:crypto";
import { startCombat } from "@dungeons/rules";
import { describe, expect, it } from "vitest";

import { POST as nextTurnPost } from "@/app/api/game/combat/next-turn/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { getDefaultGameStore } from "@/lib/game/store";

describe("POST /api/game/combat/next-turn (BUG-04)", () => {
  it("deterministically advances NPC/PC combat turn and persists COMBAT_TURN_ADVANCED without LLM", async () => {
    const guestId = randomUUID();
    const cookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "digital",
      ruleset: "5e-full",
    });

    // Give enemy high dexMod and fixed d20=18 vs PC low roll so NPC acts first
    const started = startCombat(
      loaded.state,
      {
        sceneId: loaded.state.sceneId,
        enemies: [
          {
            id: "bandit_leader",
            name: "Jefe Bandido",
            hp: 30,
            ac: 13,
            dexMod: 10,
            attacks: [
              {
                id: "scimitar",
                nameEs: "Cimitarra",
                attackBonus: 4,
                damageDice: "1d6+2",
                damageType: "slashing",
              },
            ],
          },
        ],
      },
      {
        rng: {
          next: () => 0.5,
          nextInt: (min, max) => (max === 20 ? 10 : min),
        },
        createId: () => randomUUID(),
        now: () => "2026-12-06T12:00:00.000Z",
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

    const activeBefore =
      started.nextState.combat?.combatants[
        started.nextState.combat.turnIndex
      ];
    expect(activeBefore?.id).toBe("bandit_leader");

    const res = await nextTurnPost(
      new Request("http://localhost:3000/api/game/combat/next-turn", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie,
        },
        body: JSON.stringify({ campaignId: loaded.campaignId }),
      }),
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      event: { type: string; payload: Record<string, unknown> };
      state: typeof started.nextState;
      activeCombatant: { id: string; name: string };
    };
    expect(json.ok).toBe(true);
    expect(json.event.type).toBe("COMBAT_TURN_ADVANCED");
    expect(json.activeCombatant.id).toBe("pc_kael");
    expect(json.state.combat?.turnIndex).toBe(1);

    const reloaded = await store.loadCampaign(loaded.campaignId, guestId);
    expect(reloaded?.events.some((e) => e.type === "COMBAT_TURN_ADVANCED")).toBe(
      true,
    );
  });

  it("enforces host permission on NPC turns in remote rooms", async () => {
    const hostId = randomUUID();
    const playerId = randomUUID();
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId: hostId,
      presetId: "pc_kael",
      mode: "digital",
      ruleset: "5e-full",
    });

    const room = await store.openRoom(loaded.campaignId, hostId);
    expect(room?.roomCode).toBeTruthy();
    await store.joinRoomByCode(room!.roomCode!, playerId, "Jugador");

    const started = startCombat(
      loaded.state,
      {
        sceneId: loaded.state.sceneId,
        enemies: [
          {
            id: "bandit_1",
            name: "Bandido",
            hp: 20,
            ac: 12,
            dexMod: 10,
            attacks: [
              {
                id: "club",
                nameEs: "Garrote",
                attackBonus: 3,
                damageDice: "1d4+1",
                damageType: "bludgeoning",
              },
            ],
          },
        ],
      },
      {
        rng: { next: () => 0.5, nextInt: (min) => min },
        createId: () => randomUUID(),
        now: () => "2026-12-06T12:00:00.000Z",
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

    // Non-host player cannot pass an NPC's turn
    const playerRes = await nextTurnPost(
      new Request("http://localhost:3000/api/game/combat/next-turn", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `${GUEST_COOKIE_NAME}=${createGuestSessionToken(playerId)}`,
        },
        body: JSON.stringify({ campaignId: loaded.campaignId }),
      }),
    );
    expect(playerRes.status).toBe(403);

    // Host can pass NPC's turn
    const hostRes = await nextTurnPost(
      new Request("http://localhost:3000/api/game/combat/next-turn", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `${GUEST_COOKIE_NAME}=${createGuestSessionToken(hostId)}`,
        },
        body: JSON.stringify({ campaignId: loaded.campaignId }),
      }),
    );
    expect(hostRes.status).toBe(200);
  });
});

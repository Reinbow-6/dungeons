import { randomUUID } from "node:crypto";
import { startCombat } from "@dungeons/rules";
import { describe, expect, it } from "vitest";

import { POST as declareCheckPost } from "@/app/api/game/declare-check/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { getDefaultGameStore } from "@/lib/game/store";

describe("POST /api/game/declare-check action economy", () => {
  it("supports actionCost bonus_action and reaction on hybrid attacks without auto-advancing turn", async () => {
    const guestId = randomUUID();
    const cookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "hybrid",
      ruleset: "5e-full",
    });

    const started = startCombat(
      loaded.state,
      {
        sceneId: loaded.state.sceneId,
        enemies: [
          {
            id: "bandit_1",
            name: "Bandido",
            hp: 40,
            ac: 12,
            dexMod: -5,
            attacks: [
              {
                id: "scimitar",
                nameEs: "Cimitarra",
                attackBonus: 3,
                damageDice: "1d6+1",
                damageType: "slashing",
              },
            ],
          },
        ],
      },
      {
        rng: {
          next: () => 0.5,
          nextInt: (min, max) => (max === 20 ? 15 : min),
        },
        createId: () => randomUUID(),
        now: () => "2026-12-02T02:10:00.000Z",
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

    const postAttack = async (actionCost?: "action" | "bonus_action" | "reaction") => {
      const req = new Request("http://localhost:3000/api/game/declare-check", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie,
        },
        body: JSON.stringify({
          campaignId: loaded.campaignId,
          sceneId: loaded.state.sceneId,
          actorId: "pc_kael",
          purpose: "attack",
          targetId: "bandit_1",
          attackId: "shortsword",
          ...(actionCost ? { actionCost } : {}),
          mode: "normal",
          dieResults: [15],
          damageDieResults: [4],
        }),
      });
      return declareCheckPost(req);
    };

    // 1. Bonus action attack: succeeds, keeps turn on pc_kael
    const bonusRes = await postAttack("bonus_action");
    expect(bonusRes.status).toBe(200);
    const bonusJson = (await bonusRes.json()) as {
      ok: boolean;
      result: { nextActiveCombatantName?: string };
      state: typeof started.nextState;
    };
    expect(bonusJson.ok).toBe(true);
    expect(bonusJson.result.nextActiveCombatantName).toBeUndefined();
    const kaelAfterBonus = bonusJson.state.combat?.combatants.find(
      (c) => c.id === "pc_kael",
    );
    expect(kaelAfterBonus?.bonusActionUsed).toBe(true);
    expect(kaelAfterBonus?.actionUsed).toBe(false);

    // 2. Duplicate bonus action in same turn: rejected 422 BONUS_ACTION_ALREADY_USED
    const dupBonusRes = await postAttack("bonus_action");
    expect(dupBonusRes.status).toBe(422);
    const dupBonusJson = (await dupBonusRes.json()) as { code?: string };
    expect(dupBonusJson.code).toBe("BONUS_ACTION_ALREADY_USED");

    // 3. Reaction attack: succeeds, keeps turn on pc_kael
    const reactRes = await postAttack("reaction");
    expect(reactRes.status).toBe(200);
    const reactJson = (await reactRes.json()) as {
      ok: boolean;
      result: { nextActiveCombatantName?: string };
      state: typeof started.nextState;
    };
    expect(reactJson.result.nextActiveCombatantName).toBeUndefined();
    expect(
      reactJson.state.combat?.combatants.find((c) => c.id === "pc_kael")
        ?.reactionUsed,
    ).toBe(true);

    // 4. Default Action attack: succeeds and auto-advances turn to Bandido
    const actionRes = await postAttack();
    expect(actionRes.status).toBe(200);
    const actionJson = (await actionRes.json()) as {
      ok: boolean;
      result: { nextActiveCombatantName?: string };
    };
    expect(actionJson.result.nextActiveCombatantName).toBe("Bandido");
  });
});

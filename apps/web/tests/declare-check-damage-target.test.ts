import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { POST as declareCheckPost } from "@/app/api/game/declare-check/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { getDefaultGameStore } from "@/lib/game/store";

describe("declare-check purpose damage exige objetivo", () => {
  it("rechaza una tirada de daño sin targetId en vez de lastimar al propio actor", async () => {
    const guestId = randomUUID();
    const cookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "hybrid",
      ruleset: "5e-full",
    });
    const hpBefore = loaded.state.characters.pc_kael?.hp.current;

    await store.saveMessages(
      loaded.campaignId,
      loaded.sessionId,
      [
        {
          role: "assistant",
          parts: [
            {
              type: "tool-declare_check",
              toolCallId: "tc-dmg-1",
              state: "input-available",
              input: {
                sceneId: loaded.state.sceneId,
                actorId: "pc_kael",
                purpose: "damage",
                diceExpression: "1d10+3",
                skill: "con",
                mode: "normal",
                promptEs: "Tirad 1d10 y sumad 3.",
              },
            },
          ],
        },
      ],
      loaded.logHeadSeq,
    );

    const res = await declareCheckPost(
      new Request("http://localhost:3000/api/game/declare-check", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          campaignId: loaded.campaignId,
          sceneId: loaded.state.sceneId,
          actorId: "pc_kael",
          skill: "con",
          purpose: "damage",
          diceExpression: "1d10+3",
          mode: "normal",
          dieResults: [7],
          checkId: "tc-dmg-1",
        }),
      }),
    );

    expect(res.status).toBe(400);
    const json = (await res.json()) as {
      ok: boolean;
      code?: string;
      messageEs?: string;
    };
    expect(json.ok).toBe(false);
    expect(json.code).toBe("INVALID_INPUT");
    expect(json.messageEs).toContain("targetId");

    const after = await store.loadCampaign(loaded.campaignId, guestId);
    expect(after?.state.characters.pc_kael?.hp.current).toBe(hpBefore);
  });
});

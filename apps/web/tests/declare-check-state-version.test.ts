import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { POST as declareCheckPost } from "@/app/api/game/declare-check/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { getDefaultGameStore } from "@/lib/game/store";

describe("declare-check devuelve stateVersion para la continuación del cliente", () => {
  it("incluye el stateVersion actualizado de la sala tras validar la tirada física", async () => {
    const guestId = randomUUID();
    const cookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "hybrid",
      ruleset: "5e-full",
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
              toolCallId: "tc-sv-1",
              state: "input-available",
              input: {
                sceneId: loaded.state.sceneId,
                actorId: "pc_kael",
                skill: "perception",
                dc: 12,
                promptEs: "Tirá percepción",
              },
            },
          ],
        },
      ],
      loaded.logHeadSeq,
    );

    const before = await store.getRoomSyncState(loaded.campaignId, guestId);

    const res = await declareCheckPost(
      new Request("http://localhost:3000/api/game/declare-check", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          campaignId: loaded.campaignId,
          sceneId: loaded.state.sceneId,
          actorId: "pc_kael",
          skill: "perception",
          purpose: "check",
          dc: 12,
          mode: "normal",
          dieResults: [15],
          checkId: "tc-sv-1",
        }),
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      stateVersion?: number;
      result?: { ok?: boolean; success?: boolean };
    };
    expect(json.ok).toBe(true);
    expect(json.result?.success).toBe(true);

    // La validación appendea evento(s) y sube stateVersion: el cliente lo adopta
    // antes de auto-continuar para no pegarle a /api/chat con una versión vieja.
    const after = await store.getRoomSyncState(loaded.campaignId, guestId);
    expect(json.stateVersion).toBeTypeOf("number");
    expect(json.stateVersion).toBe(after?.stateVersion);
    if (before && after) {
      expect(after.stateVersion).toBeGreaterThan(before.stateVersion);
    }
  });
});

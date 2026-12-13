import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { POST as declareCheckPost } from "@/app/api/game/declare-check/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import {
  hasFailedResolutionInParts,
  shouldAutoSendInteractiveTurn,
} from "@/lib/game/chat-helpers";
import type { ChatUIMessage } from "@/tools";
import { resolveCanonicalConversationMessages } from "@/lib/game/conversation";
import { getDefaultGameStore } from "@/lib/game/store";

describe("BUG-06: declare_check deadlock prevention, cancel, timeout & stale discard", () => {
  it("cancels and times out pending checks without emitting GameEvents and discards stale roll submissions", async () => {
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
              toolCallId: "tc-cancel-1",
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

    const eventsBefore = (await store.loadCampaign(loaded.campaignId, guestId))
      ?.events.length;

    // 1. Cancel pending check
    const cancelRes = await declareCheckPost(
      new Request("http://localhost:3000/api/game/declare-check", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          action: "cancel",
          campaignId: loaded.campaignId,
          checkId: "tc-cancel-1",
          actorId: "pc_kael",
          reason: "cancelled",
        }),
      }),
    );
    expect(cancelRes.status).toBe(200);
    const cancelJson = (await cancelRes.json()) as {
      ok: boolean;
      result: { ok: boolean; cancelled: boolean; code: string };
    };
    expect(cancelJson.ok).toBe(true);
    expect(cancelJson.result.ok).toBe(false);
    expect(cancelJson.result.cancelled).toBe(true);
    expect(cancelJson.result.code).toBe("CANCELLED");

    const afterCancel = await store.loadCampaign(loaded.campaignId, guestId);
    expect(afterCancel?.events.length).toBe(eventsBefore);

    // 2. Submitting a roll for the already-cancelled checkId returns 409 CHECK_EXPIRED and mutates nothing
    const staleSubmit = await declareCheckPost(
      new Request("http://localhost:3000/api/game/declare-check", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          campaignId: loaded.campaignId,
          sceneId: loaded.state.sceneId,
          actorId: "pc_kael",
          skill: "perception",
          dc: 12,
          mode: "normal",
          dieResults: [15],
          checkId: "tc-cancel-1",
        }),
      }),
    );
    expect(staleSubmit.status).toBe(409);
    const staleJson = (await staleSubmit.json()) as { code?: string };
    expect(staleJson.code).toBe("CHECK_EXPIRED");
    const afterStale = await store.loadCampaign(loaded.campaignId, guestId);
    expect(afterStale?.events.length).toBe(eventsBefore);

    // 3. Re-cancelling an already closed check returns 409 CHECK_EXPIRED
    const doubleCancel = await declareCheckPost(
      new Request("http://localhost:3000/api/game/declare-check", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          action: "cancel",
          campaignId: loaded.campaignId,
          checkId: "tc-cancel-1",
          actorId: "pc_kael",
          reason: "timeout",
        }),
      }),
    );
    expect(doubleCancel.status).toBe(409);
  });

  it("auto-closes orphaned pending declare_check when the next user message arrives and detects failed resolutions", () => {
    const stored = [
      {
        id: "a-orphan",
        role: "assistant" as const,
        parts: [
          {
            type: "tool-declare_check",
            toolCallId: "tc-orphan-1",
            state: "input-available",
            input: {
              sceneId: "escena_01_orilla",
              actorId: "pc_kael",
              skill: "stealth",
              dc: 14,
              promptEs: "Tirá sigilo",
            },
          },
        ],
        createdAt: "2026-12-06T00:00:00.000Z",
      },
    ];

    const res = resolveCanonicalConversationMessages({
      storedMessages: stored,
      incomingMessages: [
        {
          id: "u-next",
          role: "user",
          parts: [{ type: "text", text: "Avanzo hacia el puente." }],
        },
      ],
      flushRoomQueue: false,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.staleDeclareCheckPatches).toHaveLength(1);
      expect(res.staleDeclareCheckPatches[0]?.toolCallId).toBe("tc-orphan-1");
      expect(res.staleDeclareCheckPatches[0]?.output.code).toBe("TIMEOUT");
      const firstPart = res.messages[0]?.parts[0] as {
        state?: string;
        output?: { cancelled?: boolean; code?: string };
      };
      expect(firstPart.state).toBe("output-available");
      expect(firstPart.output?.cancelled).toBe(true);
      expect(firstPart.output?.code).toBe("TIMEOUT");
    }

    expect(
      hasFailedResolutionInParts([
        {
          type: "tool-cast_spell",
          state: "output-available",
          output: { ok: false, code: "SPELL_NOT_KNOWN" },
        },
      ]),
    ).toBe(true);
    expect(
      hasFailedResolutionInParts([
        {
          type: "tool-declare_check",
          state: "output-available",
          output: { ok: false, cancelled: true },
        },
      ]),
    ).toBe(false);
  });

  it("shouldAutoSendInteractiveTurn only triggers on resolved interactive tool in the last step without suggest_actions", () => {
    const makeMsg = (parts: ChatUIMessage["parts"]): ChatUIMessage[] => [
      { id: "a-1", role: "assistant", parts },
    ];

    // Step 1 with prose + resolved declare_check -> true
    expect(
      shouldAutoSendInteractiveTurn(
        makeMsg([
          { type: "step-start" },
          { type: "text", text: "Salvación contra la muerte: tirá tu d20." },
          {
            type: "tool-declare_check",
            toolCallId: "tc-1",
            state: "output-available",
            input: {
              sceneId: "s1",
              actorId: "pc_kael",
              purpose: "death_save",
              mode: "normal",
              promptEs: "Tirá",
            },
            output: {
              ok: true,
              code: "OK",
              checkId: "tc-1",
              skill: "death_save",
              dc: 10,
              declaredTotal: 16,
              dieResults: [16],
              naturalRoll: 16,
              expectedModifier: 0,
              success: true,
              margin: 6,
            },
          },
        ]),
      ),
    ).toBe(true);

    // Step 2 completed with narration + suggest_actions -> false (must not re-trigger!)
    expect(
      shouldAutoSendInteractiveTurn(
        makeMsg([
          { type: "step-start" },
          {
            type: "tool-declare_check",
            toolCallId: "tc-1",
            state: "output-available",
            input: {
              sceneId: "s1",
              actorId: "pc_kael",
              purpose: "death_save",
              mode: "normal",
              promptEs: "Tirá",
            },
            output: {
              ok: true,
              code: "OK",
              checkId: "tc-1",
              skill: "death_save",
              dc: 10,
              declaredTotal: 16,
              dieResults: [16],
              naturalRoll: 16,
              expectedModifier: 0,
              success: true,
              margin: 6,
            },
          },
          { type: "step-start" },
          { type: "text", text: "Sigues respirando." },
          {
            type: "tool-suggest_actions",
            toolCallId: "sa-1",
            state: "output-available",
            input: { actions: [] },
            output: { ok: true, actions: [] },
          },
        ]),
      ),
    ).toBe(false);

    // Pending declare_check -> false
    expect(
      shouldAutoSendInteractiveTurn(
        makeMsg([
          { type: "step-start" },
          {
            type: "tool-declare_check",
            toolCallId: "tc-pending",
            state: "input-available",
            input: {
              sceneId: "s1",
              actorId: "pc_kael",
              mode: "normal",
              promptEs: "Tirá",
            },
          },
        ]),
      ),
    ).toBe(false);

    // Cancelled declare_check -> false
    expect(
      shouldAutoSendInteractiveTurn(
        makeMsg([
          { type: "step-start" },
          {
            type: "tool-declare_check",
            toolCallId: "tc-cancel",
            state: "output-available",
            input: {
              sceneId: "s1",
              actorId: "pc_kael",
              mode: "normal",
              promptEs: "Tirá",
            },
            output: {
              ok: false,
              code: "CANCELLED",
              cancelled: true,
              checkId: "tc-cancel",
              skill: "check",
              dc: 10,
              declaredTotal: 0,
              dieResults: [],
              naturalRoll: 0,
              expectedModifier: 0,
              success: false,
              margin: 0,
            },
          },
        ]),
      ),
    ).toBe(false);

    // Resolved ask_user in last step -> true
    expect(
      shouldAutoSendInteractiveTurn(
        makeMsg([
          { type: "step-start" },
          {
            type: "tool-ask_user",
            toolCallId: "q-1",
            state: "output-available",
            input: { questions: [] },
            output: [{ question: "¿Qué hacés?", answer: "Entro." }],
          },
        ]),
      ),
    ).toBe(true);
  });
});

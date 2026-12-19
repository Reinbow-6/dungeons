import { randomUUID } from "node:crypto";
import React from "react";
import { AGUAS_QUIETAS_PACK, createRng } from "@dungeons/rules";
import type { ToolExecutionOptions } from "ai";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  createDmTools,
  selectActiveDmTools,
  type DmToolRuntime,
} from "@/agent/agent";
import { POST as levelUpPost } from "@/app/api/game/level-up/route";
import { LevelUpDialog } from "@/components/game/level-up-dialog";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { getDefaultGameStore } from "@/lib/game/store";

const EXEC_OPTS: ToolExecutionOptions<never> = {
  toolCallId: "t10-call",
  messages: [],
  context: undefined as never,
};

describe("Tanda 10E · /api/game/level-up, use_feature y LevelUpDialog Nv. 3", () => {
  it("sube un personaje a Nv. 2 y Nv. 3 eligiendo subclassId vía /api/game/level-up y expone use_feature", async () => {
    const guestId = randomUUID();
    const cookieHeader = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "digital",
      ruleset: "5e-full",
    });

    // Nv. 1 -> 2 (Explorador: Estilo de combate + Pericia)
    const lv2Res = await levelUpPost(
      new Request("http://localhost/api/game/level-up", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieHeader },
        body: JSON.stringify({
          campaignId: loaded.campaignId,
          actorId: "pc_kael",
          hpMethod: "average",
          milestone: true,
          fightingStyleId: "archery",
          expertiseSkills: ["perception"],
        }),
      }),
    );
    expect(lv2Res.status).toBe(200);
    const lv2Body = (await lv2Res.json()) as {
      ok: boolean;
      levelAfter: number;
      state: typeof loaded.state;
    };
    expect(lv2Body.ok).toBe(true);
    expect(lv2Body.levelAfter).toBe(2);
    expect(
      lv2Body.state.characters.pc_kael?.features?.some(
        (f) => f.id === "fighting_style:archery",
      ),
    ).toBe(true);
    expect(
      lv2Body.state.characters.pc_kael?.skillProficiencies.perception,
    ).toBe("expertise");

    // Rechaza subclase de otra clase con 422
    const badSubRes = await levelUpPost(
      new Request("http://localhost/api/game/level-up", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieHeader },
        body: JSON.stringify({
          campaignId: loaded.campaignId,
          actorId: "pc_kael",
          hpMethod: "average",
          milestone: true,
          subclassId: "champion",
        }),
      }),
    );
    expect(badSubRes.status).toBe(422);

    // Nv. 2 -> 3 con subclassId "hunter" (Explorador)
    const lv3Res = await levelUpPost(
      new Request("http://localhost/api/game/level-up", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieHeader },
        body: JSON.stringify({
          campaignId: loaded.campaignId,
          actorId: "pc_kael",
          hpMethod: "average",
          milestone: true,
          subclassId: "hunter",
        }),
      }),
    );
    expect(lv3Res.status).toBe(200);
    const lv3Body = (await lv3Res.json()) as {
      ok: boolean;
      levelAfter: number;
      subclassApplied: { id: string; nameEs: string } | null;
      state: typeof loaded.state;
      logHeadSeq: number;
    };
    expect(lv3Body.ok).toBe(true);
    expect(lv3Body.subclassApplied?.id).toBe("hunter");
    expect(lv3Body.state.characters.pc_kael?.subclassId).toBe("hunter");

    // Preparamos pool second_wind + tactical_mind en estado de prueba para verificar use_feature web
    let state = structuredClone(lv3Body.state);
    state.characters.pc_kael!.featureUses = {
      ...(state.characters.pc_kael!.featureUses ?? {}),
      second_wind: { current: 2, max: 2, recharge: "short" },
    };
    state.characters.pc_kael!.features = [
      ...(state.characters.pc_kael!.features ?? []),
      {
        id: "tactical_mind",
        nameEs: "Mente táctica",
        source: "class",
        level: 2,
        descriptionEs: "+1d10 a una prueba fallida",
      },
    ];
    let events = loaded.events;
    let logHeadSeq = lv3Body.logHeadSeq;
    const rt: DmToolRuntime = {
      campaignId: loaded.campaignId,
      sessionId: loaded.sessionId,
      guestId,
      adventurePack: AGUAS_QUIETAS_PACK,
      getState: () => state,
      getInitialState: () => loaded.initialState,
      getEvents: () => events,
      getLogHeadSeq: () => logHeadSeq,
      commitEvent: async (event, nextState, expectedSeq) => {
        await store.appendEvent(
          loaded.campaignId,
          loaded.sessionId,
          event,
          nextState,
          expectedSeq,
        );
        state = nextState;
        events = [...events, event];
        logHeadSeq = event.seq;
      },
      commitRollback: async () => ({
        ok: false,
        code: "FORBIDDEN",
        messageEs: "n/a",
      }),
      rng: createRng("t10-web-seed"),
      createId: () => randomUUID(),
      now: () => "2026-12-19T14:30:00.000Z",
    };

    const tools = createDmTools(rt);
    const active = selectActiveDmTools(tools, state);
    expect(active.use_feature).toBeDefined();

    const useFeatureTool = active.use_feature as {
      execute?: (
        input: unknown,
        opts: ToolExecutionOptions<never>,
      ) => Promise<unknown>;
    };
    const tmOut = (await useFeatureTool.execute!(
      {
        sceneId: state.sceneId,
        actorId: "pc_kael",
        featureId: "tactical_mind",
      },
      EXEC_OPTS,
    )) as { ok: boolean; featureId?: string };
    expect(tmOut.ok).toBe(true);
    expect(tmOut.featureId).toBe("tactical_mind");
  });

  it("renderiza el selector de subclase en LevelUpDialog al subir a Nivel 3", async () => {
    const guestId = randomUUID();
    const store = getDefaultGameStore();
    const loaded = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "digital",
      ruleset: "5e-full",
    });
    const lv2Char = {
      ...loaded.state.characters.pc_kael!,
      level: 2,
      xp: 900,
    };
    const html = renderToStaticMarkup(
      React.createElement(LevelUpDialog, {
        open: true,
        inline: true,
        onOpenChange: () => {},
        character: lv2Char,
        onConfirm: async () => {},
      }),
    );
    expect(html).toContain("Elegir Subclase");
    expect(html).toContain("Cazador");
  });
});

import { randomUUID } from "node:crypto";
import { createAguasQuietasInitialState, createRng } from "@dungeons/rules";
import { describe, expect, it } from "vitest";

import { createCastSpellTool } from "@/agent/tools/cast-spell";
import type { DmToolRuntime } from "@/agent/tools/runtime";
import {
  DIRECT_COMMANDS,
  getMentionCandidates,
  parseDirectCommand,
  resolveDirectSpellCommand,
  resolveMentionToTargetId,
} from "@/lib/game/direct-commands";
import { InMemoryGameStore } from "@/lib/game/store";

describe("Direct mechanics: /commands as LLM tool guides & @mentions", () => {
  it("excludes /tirar and maps each /command to its target DM tool", () => {
    const names = DIRECT_COMMANDS.map((c) => c.command);
    expect(names).not.toContain("/tirar");
    expect(DIRECT_COMMANDS.find((c) => c.command === "/investigar")?.toolHint).toBe(
      "investigate",
    );
    expect(DIRECT_COMMANDS.find((c) => c.command === "/hechizo")?.toolHint).toBe(
      "cast_spell",
    );
    expect(DIRECT_COMMANDS.find((c) => c.command === "/descanso")?.toolHint).toBe(
      "take_rest",
    );
  });

  it("parses /commands and @mentions cleanly without intercepting /tirar", () => {
    expect(parseDirectCommand("Hablo con @Mireia")).toBeNull();
    expect(parseDirectCommand("/tirar sigilo 15")).toEqual({
      kind: "unknown",
      commandName: "/tirar",
    });
    expect(parseDirectCommand("/investigar percepcion")).toEqual({
      kind: "investigate",
      skill: "perception",
    });
    expect(parseDirectCommand("/hechizo cure-wounds @Seraphina")).toEqual({
      kind: "spell",
      spellQuery: "cure-wounds",
      targetMention: "Seraphina",
    });
    expect(parseDirectCommand("/descanso largo")).toEqual({
      kind: "rest",
      restType: "long",
    });
    expect(parseDirectCommand("/atacar @Explorador_1")).toEqual({
      kind: "attack",
      targetMention: "Explorador_1",
    });
    expect(parseDirectCommand("/ir escena_03_parlamento")).toEqual({
      kind: "transition",
      sceneQuery: "escena_03_parlamento",
    });
    expect(parseDirectCommand("/mision")).toEqual({ kind: "quest" });
  });

  it("lists mention candidates (PCs + scene NPCs) and resolves @mentions to actor IDs", () => {
    const state = createAguasQuietasInitialState();
    const candidates = getMentionCandidates(state);
    expect(candidates.some((c) => c.id === "pc_kael" && c.handle === "Kael")).toBe(
      true,
    );
    expect(candidates.some((c) => c.handle === "Exploradores")).toBe(true);
    expect(resolveMentionToTargetId("Kael", state)).toBe("pc_kael");
  });

  it("resolves 10+ multilingual, accent-insensitive, article-stripped, prefix, and fuzzy /hechizo variants (BUG-02)", async () => {
    const cases: Array<{
      raw: string;
      expectedSpellId: string;
      expectedMention?: string;
    }> = [
      { raw: "/hechizo faerie-fire", expectedSpellId: "faerie-fire" },
      { raw: "/hechizo fuego feerico", expectedSpellId: "faerie-fire" },
      {
        raw: "/hechizo Fuego Feérico @Miro",
        expectedSpellId: "faerie-fire",
        expectedMention: "Miro",
      },
      { raw: "/hechizo fuego", expectedSpellId: "faerie-fire" },
      { raw: "/hechizo Faerie Fire", expectedSpellId: "faerie-fire" },
      { raw: "/hechizo fuego ferico", expectedSpellId: "faerie-fire" },
      { raw: "/hechizo escudo de fe", expectedSpellId: "shield-of-faith" },
      { raw: "/hechizo misil magico", expectedSpellId: "magic-missile" },
      { raw: "/hechizo bola de fuego", expectedSpellId: "fireball" },
      {
        raw: "/hechizo curar heridas @Seraphina",
        expectedSpellId: "cure-wounds",
        expectedMention: "Seraphina",
      },
    ];

    for (const c of cases) {
      const parsed = parseDirectCommand(c.raw);
      expect(parsed?.kind).toBe("spell");
      if (!parsed || parsed.kind !== "spell") continue;
      if (c.expectedMention) {
        expect(parsed.targetMention).toBe(c.expectedMention);
      }
      const res = resolveDirectSpellCommand(parsed.spellQuery);
      expect(res.ok, `Expected "${c.raw}" to resolve`).toBe(true);
      if (res.ok) {
        expect(res.spell.index).toBe(c.expectedSpellId);
      }
    }

    const nearMiss = resolveDirectSpellCommand("fueguito fericooo");
    expect(nearMiss.ok).toBe(false);
    if (!nearMiss.ok) {
      expect(nearMiss.suggestions[0]?.nameEs).toBe("Fuego feérico");
    }

    // cast_spell tool resolves "faerie-fire" / Spanish name and returns helpful error when caster lacks it
    const store = new InMemoryGameStore();
    const loaded = await store.createCampaign({
      guestId: "guest-test",
      presetId: "pc_seraphina",
      mode: "digital",
      ruleset: "5e-full",
    });
    const rt: DmToolRuntime = {
      campaignId: loaded.campaignId,
      sessionId: loaded.sessionId,
      guestId: "guest-test",
      getState: () => loaded.state,
      getInitialState: () => loaded.initialState,
      getEvents: () => loaded.events,
      commitEvent: async () => {},
      commitRollback: async () => ({
        ok: false,
        code: "INVALID_TARGET_SEQ",
        messageEs: "No",
      }),
      saveMemoryFact: async () => {},
      rng: createRng("spell-test"),
      createId: () => randomUUID(),
      now: () => "2026-12-06T00:00:00.000Z",
    };

    const castSpell = createCastSpellTool(rt);
    const exec = castSpell.execute as unknown as (input: unknown) => Promise<{
      ok: boolean;
      code?: string;
      messageEs: string;
    }>;
    const notKnown = await exec({
      sceneId: loaded.state.sceneId,
      casterId: "pc_seraphina",
      spellId: "faerie-fire",
      targetId: "pc_seraphina",
    });
    expect(notKnown.ok).toBe(false);
    expect(notKnown.code).toBe("SPELL_NOT_KNOWN");
    expect(notKnown.messageEs).toContain("Fuego feérico");
    expect(notKnown.messageEs).toContain("Curar heridas");
  });

  it("builds clean handles and resolves parenthesized/numbered enemies and shared PC prefixes", () => {
    const base = createAguasQuietasInitialState();
    const firstPc = Object.values(base.characters)[0]!;
    const state = {
      ...base,
      characters: {
        pc_sir_a: { ...firstPc, id: "pc_sir_a", name: "Sir Kael" },
        pc_sir_b: { ...firstPc, id: "pc_sir_b", name: "Sir Brenna" },
      },
      combat: {
        active: true,
        round: 1,
        turnIndex: 0,
        combatants: [
          {
            id: "necrofago_cultista_2",
            name: "Necrófago (antiguo cultista) #2",
            kind: "enemy" as const,
            initiative: 15,
            hp: { current: 22, max: 22, temp: 0 },
            ac: 12,
            attacks: [],
            vulnerabilities: [],
            immunities: [],
            defeated: false,
            actionUsed: false,
            bonusActionUsed: false,
            reactionUsed: false,
          },
        ],
      },
    };

    const candidates = getMentionCandidates(state);
    const pcHandles = candidates
      .filter((c) => c.kind === "pc")
      .map((c) => c.handle);
    expect(pcHandles).toEqual(["Sir", "Sir_2"]);

    const ghoulCandidate = candidates.find(
      (c) => c.id === "necrofago_cultista_2",
    );
    expect(ghoulCandidate?.handle).toBe("Necrófago_antiguo_cultista_2");
    expect(resolveMentionToTargetId(ghoulCandidate?.handle, state)).toBe(
      "necrofago_cultista_2",
    );
    expect(
      resolveMentionToTargetId("Necrófago_(antiguo_cultista)_#2", state),
    ).toBe("necrofago_cultista_2");
  });
});

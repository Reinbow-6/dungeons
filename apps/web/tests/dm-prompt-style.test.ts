import { describe, expect, it } from "vitest";
import { createAguasQuietasInitialState } from "@dungeons/rules";

import {
  buildDmDynamicTurnContext,
  buildDmStaticSystemPrompt,
} from "@/agent/agent";
import {
  buildDicePass1SystemPrompt,
  buildDicePass2SystemPrompt,
} from "@/agent/dice-engine";

describe("DM style/ingenuity prompts + passive perception", () => {
  it("renders passive perception per character in the dynamic state (including +/-5 adv/disadv and sight fail)", () => {
    const state = createAguasQuietasInitialState({
      campaignId: "camp_pp",
      sessionId: "sess_pp",
    });
    const { dynamicTurnContext } = buildDmDynamicTurnContext(state, [], {
      latestUserText: "Miro la orilla",
    });
    // Kael: SAB 14 (+2) + competencia Percepción (+2) = +4 => 10 + 4 = 14
    expect(dynamicTurnContext).toContain("Percepción pasiva: 14");

    const poisonedState = {
      ...state,
      characters: {
        ...state.characters,
        pc_kael: {
          ...state.characters.pc_kael!,
          conditions: ["poisoned" as const],
        },
      },
    };
    const { dynamicTurnContext: poisonedCtx } = buildDmDynamicTurnContext(
      poisonedState,
      [],
      { latestUserText: "Miro la orilla" },
    );
    // Desventaja en checks => -5 (14 - 5 = 9)
    expect(poisonedCtx).toContain("Percepción pasiva: 9");

    const blindedState = {
      ...state,
      characters: {
        ...state.characters,
        pc_kael: {
          ...state.characters.pc_kael!,
          conditions: ["blinded" as const],
        },
      },
    };
    const { dynamicTurnContext: blindedCtx } = buildDmDynamicTurnContext(
      blindedState,
      [],
      { latestUserText: "Miro la orilla" },
    );
    expect(blindedCtx).toContain("Percepción pasiva: 14 (sin vista)");
  });

  it("adds the style/ingenuity rules to v1 instructions and Dice v2 Pass 2, not Pass 1", () => {
    const state = createAguasQuietasInitialState({
      campaignId: "camp_style",
      sessionId: "sess_style",
    });
    const v1 = buildDmStaticSystemPrompt(state);
    const pass1 = buildDicePass1SystemPrompt(state);
    const pass2 = buildDicePass2SystemPrompt(state);

    for (const prompt of [v1, pass2]) {
      expect(prompt).toContain("Sí, y");
      expect(prompt).toContain("Reskinning estético");
      expect(prompt).toContain("Percepción pasiva");
      expect(prompt).toContain("frases cortas");
    }

    expect(pass1).not.toContain("Sí, y");
    expect(pass1).toContain('outcome: "fled"');
    expect(pass1).toContain("importance: 8");
  });
});

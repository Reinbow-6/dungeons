import { describe, expect, it } from "vitest";

import { buildPass15Validation } from "@/agent/dice-engine";
import { parseSpeedFeet } from "@/agent/tools/combat-start";

describe("Casa de la Muerte playtest bug fixes", () => {
  it("parseSpeedFeet picks highest speed for hovering creatures (no 0 m trap)", () => {
    expect(parseSpeedFeet("0 m, vuelo 18 m (flota)")).toBe(60);
    expect(parseSpeedFeet("0 ft., fly 60 ft. (hover)")).toBe(60);
    expect(parseSpeedFeet("9 m")).toBe(30);
    expect(parseSpeedFeet("7,5 m, nado 12 m")).toBe(40);
  });

  it("buildPass15Validation drops malformed declare_check calls and deduplicates identical pending checks", () => {
    const res = buildPass15Validation([
      {
        toolCalls: [
          // Malformed: missing skill on check
          {
            toolCallId: "tc-bad-skill",
            toolName: "declare_check",
            input: { sceneId: "s1", actorId: "pc_brenna", purpose: "check", dc: 12 },
          },
          // Malformed: attack spell missing targetId
          {
            toolCallId: "tc-bad-spell",
            toolName: "declare_check",
            input: {
              sceneId: "s1",
              actorId: "pc_theron",
              purpose: "spell",
              spellId: "fire-bolt",
            },
          },
          // Valid stealth check
          {
            toolCallId: "tc-stealth-1",
            toolName: "declare_check",
            input: {
              sceneId: "s1",
              actorId: "pc_brenna",
              purpose: "check",
              skill: "stealth",
              dc: 12,
            },
          },
          // Duplicate identical stealth check
          {
            toolCallId: "tc-stealth-2",
            toolName: "declare_check",
            input: {
              sceneId: "s1",
              actorId: "pc_brenna",
              purpose: "check",
              skill: "stealth",
              dc: 12,
            },
          },
        ],
        toolResults: [],
      },
    ]);

    const pendingChecks = res.executedTools.filter(
      (t) => t.toolName === "declare_check" && t.pending,
    );
    const rejectedChecks = res.executedTools.filter(
      (t) => t.toolName === "declare_check" && !t.ok,
    );

    expect(pendingChecks).toHaveLength(1);
    expect(pendingChecks[0]?.toolCallId).toBe("tc-stealth-1");
    expect(rejectedChecks).toHaveLength(2);
    expect(res.hasPendingDeclareCheck).toBe(true);
    expect(res.turnResolutionBlock).toContain("[RECHAZADO]");
  });
});

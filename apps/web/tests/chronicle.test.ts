import {
  AGUAS_QUIETAS_PACK,
  createAguasQuietasInitialState,
  type GameEvent,
  type GameState,
} from "@dungeons/rules";
import { describe, expect, it } from "vitest";

import {
  buildCampaignEpilogueSummary,
  buildChronicleFilename,
  buildChronicleMarkdown,
} from "@/lib/game/chronicle";
import type { SessionSummaryItem, StoredMemoryFact } from "@/lib/game/store";
import type { ChatUIMessage } from "@/tools";

function makeEvent(
  overrides: Partial<GameEvent> & Pick<GameEvent, "id" | "seq" | "type">,
): GameEvent {
  return {
    campaignId: "camp_test",
    sessionId: "sess_01",
    source: "engine",
    visibility: "public",
    actor: "pc_kael",
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {},
    stateDelta: {},
    revertedByEventId: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function makeFact(
  overrides: Partial<StoredMemoryFact> & Pick<StoredMemoryFact, "id" | "content">,
): StoredMemoryFact {
  return {
    campaignId: "camp_test",
    sessionId: "sess_01",
    category: "milestone",
    importance: 4,
    eventSeq: 1,
    revertedBySeq: null,
    source: "dm",
    createdAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function buildPartyTestState(): GameState {
  const base = createAguasQuietasInitialState({ campaignId: "camp_test" });
  const kael = base.characters.pc_kael!;
  return {
    ...base,
    sceneId: "escena_11_epilogo_vado",
    lastSeq: 10,
    unlockedClues: {
      escena_01_orilla: ["pista_orilla_14"],
      escena_06_comandante: ["pista_mireia_14"],
    },
    characters: {
      pc_kael: { ...kael, playerName: "Eze" },
      pc_stable: {
        ...kael,
        id: "pc_stable",
        name: "Brenna",
        className: "Guerrera",
        hp: { current: 0, max: 14, temp: 0 },
        deathSaves: { successes: 3, failures: 1, stable: true },
      },
      pc_dying: {
        ...kael,
        id: "pc_dying",
        name: "Lyra",
        className: "Maga",
        hp: { current: 0, max: 8, temp: 0 },
        deathSaves: { successes: 1, failures: 2, stable: false },
      },
      pc_dead: {
        ...kael,
        id: "pc_dead",
        name: "Orfeo",
        className: "Bardo",
        hp: { current: 0, max: 10, temp: 0 },
        deathSaves: { successes: 0, failures: 3, stable: false },
      },
    },
  };
}

describe("chronicle helpers", () => {
  it("builds epilogue summary ignoring reverted events/facts and tracking vital status", () => {
    const state = buildPartyTestState();
    const events: GameEvent[] = [
      makeEvent({
        id: "ev-1",
        seq: 1,
        type: "CLUES_UNLOCKED",
        payload: { newlyUnlockedIds: ["pista_orilla_14"] },
      }),
      makeEvent({
        id: "ev-2",
        seq: 2,
        type: "SCENE_TRANSITION",
        payload: {
          fromSceneId: "escena_01_orilla",
          toSceneId: "escena_03_parlamento",
          reason: "Acuerdo inicial con los vigías",
        },
        stateDelta: { sceneId: "escena_03_parlamento" },
      }),
      makeEvent({
        id: "ev-reverted",
        seq: 3,
        type: "SCENE_TRANSITION",
        payload: {
          fromSceneId: "escena_03_parlamento",
          toSceneId: "escena_02_batalla_orilla",
          reason: "Escaramuza revertida",
        },
        revertedByEventId: "ev-rb",
      }),
      makeEvent({
        id: "ev-rb",
        seq: 4,
        type: "ROLLBACK",
        payload: { targetSeq: 2 },
      }),
      makeEvent({
        id: "ev-5",
        seq: 5,
        type: "COMBAT_STARTED",
      }),
      makeEvent({
        id: "ev-6",
        seq: 6,
        type: "COMBAT_DISPOSITION_CHANGED",
        payload: {
          combatantName: "Explorador del río",
          disposition: "ally",
          reasonEs: "Aceptó escoltar la barcaza",
        },
      }),
      makeEvent({
        id: "ev-7",
        seq: 7,
        type: "COMBAT_ENDED",
        payload: {
          sceneId: "escena_07_travesia_barcaza",
          outcome: "truce",
          roundsElapsed: 3,
        },
      }),
      makeEvent({
        id: "ev-8",
        seq: 8,
        type: "CHECK_RESOLVED",
        payload: { success: true },
      }),
      makeEvent({
        id: "ev-9",
        seq: 9,
        type: "SPELL_CAST",
      }),
      makeEvent({
        id: "ev-10",
        seq: 10,
        type: "SCENE_TRANSITION",
        payload: {
          fromSceneId: "escena_07_travesia_barcaza",
          toSceneId: "escena_08_otra_orilla",
          reason: "Cruce completado hacia el norte",
        },
      }),
    ];

    const facts: StoredMemoryFact[] = [
      makeFact({
        id: "fact-ok",
        category: "promise",
        content: "Mireia prometió cubrir la retirada de la aldea",
      }),
      makeFact({
        id: "fact-reverted",
        category: "milestone",
        content: "Hecho que fue revertido por rollback",
        revertedBySeq: 4,
      }),
    ];

    const summary = buildCampaignEpilogueSummary({
      state,
      adventurePack: AGUAS_QUIETAS_PACK,
      events,
      memoryFacts: facts,
    });

    expect(summary.progress.completed).toBe(true);
    expect(summary.progress.unlockedAlternativeEndings.map((e) => e.id)).toContain(
      "final_pacto_guardia_rota",
    );

    expect(summary.route.map((s) => s.sceneId)).toEqual([
      "escena_01_orilla",
      "escena_03_parlamento",
      "escena_08_otra_orilla",
      "escena_11_epilogo_vado",
    ]);
    expect(summary.keyDecisions.some((d) => d.detail?.includes("revertida"))).toBe(false);
    expect(summary.keyDecisions.some((d) => d.label.includes("Explorador del río → Aliado"))).toBe(
      true,
    );
    expect(summary.keyDecisions.some((d) => d.label.includes("Tregua"))).toBe(true);
    expect(summary.keyDecisions.some((d) => d.label.includes("Mireia prometió"))).toBe(true);
    expect(summary.keyDecisions.some((d) => d.label.includes("revertido por rollback"))).toBe(
      false,
    );

    expect(summary.stats).toEqual({
      scenesVisited: 4,
      combatsCount: 1,
      checksResolved: 2,
      checksSucceeded: 2,
      spellsCast: 1,
      restsTaken: 0,
    });

    expect(summary.partyStatus.map((m) => [m.id, m.status])).toEqual([
      ["pc_kael", "vivo"],
      ["pc_stable", "estable"],
      ["pc_dying", "moribundo"],
      ["pc_dead", "muerto"],
    ]);
    expect(summary.discoveredClues).toHaveLength(2);
  });

  it("renders clean Markdown chronicle with chapter headings, party messages and no reasoning/tool JSON", () => {
    const state = buildPartyTestState();
    const sessionSummaries: SessionSummaryItem[] = [
      {
        id: "sum-1",
        sessionNumber: 1,
        summary: "El grupo negoció el paso en la orilla brumosa.",
        startedAt: "2026-12-01T10:00:00.000Z",
        endedAt: "2026-12-01T12:00:00.000Z",
      },
      {
        id: "sum-2",
        sessionNumber: 2,
        summary: "   ",
        startedAt: "2026-12-01T13:00:00.000Z",
        endedAt: null,
      },
    ];

    const messages: ChatUIMessage[] = [
      {
        id: "m-sys",
        role: "system",
        parts: [{ type: "text", text: "Sistema interno oculto" }],
      },
      {
        id: "m-user-single",
        role: "user",
        parts: [{ type: "text", text: "[[actor:pc_kael]] Observo las señales de humo." }],
      },
      {
        id: "m-user-round",
        role: "user",
        parts: [
          {
            type: "text",
            text: "[[round]]\n[[actor:pc_kael]] Cubro el flanco.\n[[actor:pc_stable]] Aseguro la soga.",
          },
        ],
      },
      {
        id: "m-assistant",
        role: "assistant",
        parts: [
          { type: "reasoning", text: "Razonamiento interno del modelo" },
          {
            type: "tool-transition_scene",
            toolCallId: "tc-1",
            state: "output-available",
            input: { targetSceneId: "escena_08_otra_orilla", reason: "Cruce completado" },
            output: {
              ok: true,
              messageEs: "Transición completada",
              fromSceneId: "escena_07_travesia_barcaza",
              toSceneId: "escena_08_otra_orilla",
              titleEs: "La Otra Orilla",
              seq: 10,
            },
          },
          {
            type: "text",
            text: "La barcaza toca la ribera norte entre la niebla.",
          },
          {
            type: "tool-suggest_actions",
            toolCallId: "tc-2",
            state: "output-available",
            input: { actions: [] },
            output: { ok: true, actions: [] },
          },
        ],
      },
    ];

    const md = buildChronicleMarkdown({
      title: "Crónica del Norte",
      state,
      adventurePack: AGUAS_QUIETAS_PACK,
      messages,
      sessionSummaries,
      sessionNumber: 2,
      exportedAt: new Date("2026-12-02T04:00:00.000Z"),
    });

    expect(md).toContain("# Crónica: Crónica del Norte");
    expect(md).toContain("> *Aguas Quietas*");
    expect(md).toContain("- **Estado:** Completada");
    expect(md).toContain("## Desenlace");
    expect(md).toContain("### Final secreto: Pacto de la Guardia Rota");
    expect(md).toContain("## Pistas descubiertas");
    expect(md).toContain("## Resúmenes de sesiones");
    expect(md).toContain("Sesión #1:");
    expect(md).not.toContain("Sesión #2:");
    expect(md).toContain("**Kael de Oakhaven:** Observo las señales de humo.");
    expect(md).toContain("**Brenna:** Aseguro la soga.");
    expect(md).toContain("### La Otra Orilla");
    expect(md).toContain("La barcaza toca la ribera norte entre la niebla.");
    expect(md).not.toContain("Razonamiento interno del modelo");
    expect(md).not.toContain("Sistema interno oculto");
    expect(md).not.toContain("tool-suggest_actions");
  });

  it("omits Desenlace section when campaign is still in progress", () => {
    const inProgress = createAguasQuietasInitialState({ campaignId: "camp_mid" });
    const md = buildChronicleMarkdown({
      state: inProgress,
      adventurePack: AGUAS_QUIETAS_PACK,
      exportedAt: new Date("2026-12-02T04:00:00.000Z"),
    });

    expect(md).toContain("- **Estado:** En curso — Orilla del Río Brumoso");
    expect(md).not.toContain("## Desenlace");
  });

  it("sanitizes Spanish accents and symbols in chronicle filenames", () => {
    const filename = buildChronicleFilename(
      "¡Crónica de Aguas Quietas — Sesión #3!",
      new Date("2026-12-02T12:00:00.000Z"),
    );
    expect(filename).toBe(
      "cronica-cronica-de-aguas-quietas-sesion-3-2026-12-02.md",
    );
  });
});

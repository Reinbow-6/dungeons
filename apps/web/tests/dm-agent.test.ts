import { randomUUID } from "node:crypto";
import { createRng, declareCheck, reduceEvents } from "@dungeons/rules";
import type { ToolExecutionOptions } from "ai";
import { describe, expect, it } from "vitest";
import type { z } from "zod";

import {
  buildDmSystemPrompt,
  createDmTools,
  selectActiveDmToolNames,
  selectActiveDmTools,
  type DmToolRuntime,
} from "@/agent/agent";
import { InMemoryGameStore } from "@/lib/game/store";

const EXEC_OPTS: ToolExecutionOptions<never> = {
  toolCallId: "test-call",
  messages: [],
  context: undefined as never,
};

async function execTool<I, O>(
  t: {
    execute?: (
      input: I,
      opts: ToolExecutionOptions<never>,
    ) => O | PromiseLike<O> | AsyncIterable<O>;
  },
  input: I,
): Promise<O> {
  return (await t.execute!(input, EXEC_OPTS)) as O;
}

async function setupRuntime(options: {
  mode?: "digital" | "hybrid";
  presetId?:
    | "pc_kael"
    | "pc_brenna"
    | "pc_lilly"
    | "pc_seraphina"
    | "pc_theron";
  ruleset?: "5e-lite" | "5e-full";
  seed?: string;
} = {}) {
  const store = new InMemoryGameStore();
  const guestId = "11111111-1111-4111-8111-111111111111";
  const loaded = await store.createCampaign({
    guestId,
    presetId: options.presetId ?? "pc_kael",
    mode: options.mode ?? "digital",
    ruleset: options.ruleset ?? "5e-lite",
  });

  let state = loaded.state;
  let events = loaded.events;
  let idCounter = 0;

  const rt: DmToolRuntime = {
    campaignId: loaded.campaignId,
    sessionId: loaded.sessionId,
    guestId,
    getState: () => state,
    getInitialState: () => loaded.initialState,
    getEvents: () => events,
    commitEvent: async (event, nextState) => {
      await store.appendEvent(loaded.campaignId, loaded.sessionId, event, nextState);
      state = nextState;
      events = [...events, event];
    },
    commitRollback: async (targetSeq) => {
      const rb = await store.rollbackCampaign(loaded.campaignId, guestId, targetSeq);
      if (rb.ok) {
        state = rb.state;
        events = rb.events;
      }
      return rb;
    },
    rng: createRng(options.seed ?? "dm-agent-test-seed"),
    createId: () => randomUUID(),
    now: () => `2026-11-18T23:${String(++idCounter).padStart(2, "0")}:00.000Z`,
  };

  return { store, guestId, loaded, rt };
}

describe("DM agent (Eve architecture) & Aguas Quietas E2E", () => {
  it("injects scene context, allowed transitions, modifiers, and hybrid instruction into system prompt", async () => {
    const digital = await setupRuntime({ mode: "digital", presetId: "pc_kael" });
    const promptDigital = buildDmSystemPrompt(
      digital.rt.getState(),
      digital.rt.getEvents(),
    );
    expect(promptDigital).toContain("escena_01_orilla");
    expect(promptDigital).toContain("escena_03_parlamento");
    expect(promptDigital).toContain("investigation: +4");
    expect(promptDigital).toContain("MODO AUTO");

    const hybrid = await setupRuntime({ mode: "hybrid", presetId: "pc_lilly" });
    const promptHybrid = buildDmSystemPrompt(
      hybrid.rt.getState(),
      hybrid.rt.getEvents(),
    );
    expect(promptHybrid).toContain("player-declared");
    expect(promptHybrid).toContain("MODO MANUAL");
    expect(promptHybrid).toContain("Lilly Dedos-Rápidos");
  });

  it("incluye el texto de lectura al entrar a una escena y lo retira al cambiar", async () => {
    const { rt } = await setupRuntime({ mode: "digital", presetId: "pc_kael" });

    const startPrompt = buildDmSystemPrompt(rt.getState(), rt.getEvents());
    expect(startPrompt).toContain("Texto de lectura");
    expect(startPrompt).toContain("lámina de estaño");

    const tools = createDmTools(rt);
    const moved = await execTool(tools.transition_scene, {
      targetSceneId: "escena_03_parlamento",
      actorId: "pc_kael",
      reason: "Hablar con los exploradores",
    });
    expect(moved.ok).toBe(true);

    const afterPrompt = buildDmSystemPrompt(rt.getState(), rt.getEvents());
    expect(afterPrompt).toContain("barba trenzada");
    expect(afterPrompt).not.toContain("lámina de estaño");
  });

  it("rejects LLM-injected numeric roll/total/modifier fields across all DM tool input schemas", async () => {
    const { rt } = await setupRuntime();
    const tools = createDmTools(rt);

    const parse = (schema: unknown, data: unknown) =>
      (schema as z.ZodTypeAny).safeParse(data).success;

    expect(
      parse(tools.resolve_check.inputSchema, {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        skill: "perception",
        dc: 12,
        total: 18,
      }),
    ).toBe(false);

    expect(
      parse(tools.resolve_save.inputSchema, {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        ability: "dex",
        dc: 13,
        modifier: 5,
      }),
    ).toBe(false);

    expect(
      parse(tools.declare_check.inputSchema, {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        skill: "perception",
        dc: 12,
        promptEs: "Tirá percepción",
        declaredTotal: 15,
        dieResults: [11],
      }),
    ).toBe(false);

    // P1.9: declare_check acepta dcRef sin dc numérico explícito, o purpose: "investigate", pero exige al menos uno de los tres
    expect(
      parse(tools.declare_check.inputSchema, {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        skill: "perception",
        dcRef: "detectar_emboscada",
        promptEs: "Tirá percepción física",
      }),
    ).toBe(true);

    expect(
      parse(tools.declare_check.inputSchema, {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        skill: "perception",
        purpose: "investigate",
        promptEs: "Escudriñá los juncos y la niebla",
      }),
    ).toBe(true);

    expect(
      parse(tools.declare_check.inputSchema, {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        skill: "perception",
        promptEs: "Tirá sin CD, dcRef ni purpose investigate",
      }),
    ).toBe(false);

    expect(
      parse(tools.investigate.inputSchema, {
        sceneId: "escena_04_campamento",
        actorId: "pc_kael",
        total: 18,
      }),
    ).toBe(false);

    expect(
      parse(tools.transition_scene.inputSchema, {
        targetSceneId: "escena_03_parlamento",
        reason: "Diálogo",
        seq: 99,
      }),
    ).toBe(false);

    expect(
      parse(tools.inventory.inputSchema, {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        itemId: "rations",
        qtyDelta: -1,
        reason: "Consumo",
        total: 1,
      }),
    ).toBe(false);

    expect(
      parse(tools.rollback_to_event.inputSchema, {
        targetSeq: 0,
        reason: "Reiniciar",
        dieResults: [1],
      }),
    ).toBe(false);

    expect(
      parse(tools.lookup_rules.inputSchema, {
        query: "agotamiento",
        modifier: -2,
      }),
    ).toBe(false);

    // Combat tools must reject LLM-invented stats, rolls, totals, and damage numbers
    expect(
      parse(tools.combat_start.inputSchema, {
        sceneId: "escena_01_orilla",
        enemies: [{ creatureId: "explorador_espesura", count: 1, hp: 99, ac: 20 }],
      }),
    ).toBe(false);

    expect(
      parse(tools.combat_start.inputSchema, {
        sceneId: "escena_01_orilla",
        enemies: [{ creatureId: "dragon_inventado", count: 1 }],
      }),
    ).toBe(false);

    expect(
      parse(tools.combat_attack.inputSchema, {
        sceneId: "escena_01_orilla",
        attackerId: "pc_kael",
        targetId: "explorador_espesura",
        damage: 25,
      }),
    ).toBe(false);

    expect(
      parse(tools.combat_attack.inputSchema, {
        sceneId: "escena_01_orilla",
        attackerId: "pc_kael",
        targetId: "explorador_espesura",
        attackBonus: 10,
        damageDice: "10d10",
      }),
    ).toBe(false);

    expect(
      parse(tools.combat_next_turn.inputSchema, {
        sceneId: "escena_01_orilla",
        round: 5,
      }),
    ).toBe(false);

    expect(
      parse(tools.combat_end.inputSchema, {
        sceneId: "escena_01_orilla",
        outcome: "victory",
        reason: "Fin",
        xp: 500,
      }),
    ).toBe(false);
  });

  it("plays Aguas Quietas end-to-end through DM tools with deterministic replay parity", async () => {
    // Seed chosen so investigate produces >= 14 or verify dynamic clues + full route
    const { rt, loaded } = await setupRuntime({
      mode: "digital",
      presetId: "pc_kael",
      seed: "walkthrough-aguas-quietas",
    });
    const tools = createDmTools(rt);

    const checkRes = await execTool(tools.resolve_check, {
      sceneId: "escena_01_orilla",
      actorId: "pc_kael",
      skill: "perception",
      dc: 12,
    });
    expect(checkRes.ok).toBe(true);

    const toParlamento = await execTool(tools.transition_scene, {
      targetSceneId: "escena_03_parlamento",
      actorId: "pc_kael",
      reason: "El jugador inicia diálogo pacífico",
    });
    expect(toParlamento.ok).toBe(true);

    const invSpend = await execTool(tools.inventory, {
      sceneId: "escena_03_parlamento",
      actorId: "pc_kael",
      itemId: "gold-coins",
      itemName: "Monedas de oro",
      qtyDelta: 15,
      reason: "Bolsa recuperada antes del campamento",
    });
    expect(invSpend.ok).toBe(true);

    const toCamp = await execTool(tools.transition_scene, {
      targetSceneId: "escena_04_campamento",
      actorId: "pc_kael",
      reason: "Acuerdo alcanzado con los exploradores",
    });
    expect(toCamp.ok).toBe(true);

    const invRes = await execTool(tools.investigate, {
      sceneId: "escena_04_campamento",
      actorId: "pc_kael",
      skill: "investigation",
    });
    expect(invRes.ok).toBe(true);

    const rulesRes = await execTool(tools.lookup_rules, {
      query: "necrofago",
      category: "monster",
    });
    expect(rulesRes.ok).toBe(true);
    expect(rulesRes.results.some((r) => r.index === "necrofago_de_rio")).toBe(
      true,
    );

    for (const nextId of [
      "escena_06_comandante",
      "escena_07_travesia_barcaza",
      "escena_08_otra_orilla",
    ]) {
      const tr = await execTool(tools.transition_scene, {
        targetSceneId: nextId,
        actorId: "pc_kael",
        reason: `Avance hacia ${nextId}`,
      });
      expect(tr.ok).toBe(true);
    }

    const finalState = rt.getState();
    const events = rt.getEvents();
    expect(finalState.sceneId).toBe("escena_08_otra_orilla");
    expect(events.every((e) => e.source === "engine")).toBe(true);
    expect(reduceEvents(loaded.initialState, events)).toEqual(finalState);
  });

  it("enforces Hybrid Mode declareCheck boundary and rollback_to_event restoration", async () => {
    const { store, guestId, rt } = await setupRuntime({
      mode: "hybrid",
      presetId: "pc_kael",
    });
    const tools = createDmTools(rt);

    // Invalid human roll (die 10 + mod +4 = 14, not 20) must NOT mutate state
    const badDecl = declareCheck(
      rt.getState(),
      {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        skill: "perception",
        dc: 12,
        dieResults: [10],
        declaredTotal: 20,
      },
      { rng: rt.rng, createId: rt.createId, now: rt.now },
    );
    expect(badDecl.ok).toBe(false);
    expect(rt.getEvents()).toHaveLength(0);

    // Valid human roll persists with provenance source: 'player-declared'
    const goodDecl = declareCheck(
      rt.getState(),
      {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        skill: "perception",
        dc: 12,
        dieResults: [11],
        declaredTotal: 15,
      },
      { rng: rt.rng, createId: rt.createId, now: rt.now },
    );
    expect(goodDecl.ok).toBe(true);
    if (!goodDecl.ok) return;

    await rt.commitEvent(goodDecl.event, goodDecl.nextState);
    expect(rt.getEvents()[0]?.source).toBe("player-declared");

    // Advance scene
    const tr = await execTool(tools.transition_scene, {
      targetSceneId: "escena_03_parlamento",
      actorId: "pc_kael",
      reason: "Negociación tras detectar emboscada",
    });
    expect(tr.ok).toBe(true);
    expect(rt.getState().sceneId).toBe("escena_03_parlamento");
    expect(rt.getState().lastSeq).toBe(2);

    // Rollback to seq 1 via DM tool
    const rbOut = await execTool(tools.rollback_to_event, {
      targetSeq: 1,
      reason: "El jugador pidió deshacer la transición",
    });
    expect(rbOut.ok).toBe(true);
    expect(rt.getState().sceneId).toBe("escena_01_orilla");
    expect(rt.getState().lastSeq).toBe(1);

    const reloaded = await store.loadCampaign(rt.campaignId, guestId);
    expect(reloaded?.state).toEqual(rt.getState());

    // Rollback all the way to seq 0, then append a new check: seq must stay monotonic (no duplicate seq 1)
    const rbZero = await execTool(tools.rollback_to_event, {
      targetSeq: 0,
      reason: "Reiniciar event log a seq 0",
    });
    expect(rbZero.ok).toBe(true);
    expect(rt.getState().lastSeq).toBe(0);

    const afterReset = declareCheck(
      rt.getState(),
      {
        sceneId: "escena_01_orilla",
        actorId: "pc_kael",
        skill: "deception",
        dc: 13,
        dieResults: [20],
      },
      { rng: rt.rng, createId: rt.createId, now: rt.now },
    );
    expect(afterReset.ok).toBe(true);
    if (!afterReset.ok) return;

    await rt.commitEvent(afterReset.event, afterReset.nextState);
    expect(afterReset.event.seq).toBeGreaterThan(2);
    const seqs = rt.getEvents().map((e) => e.seq);
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it("runs a 5e-lite combat encounter via DM tools with SRD stats, prompt injection, replay parity, and rollback", async () => {
    const { store, guestId, loaded, rt } = await setupRuntime({
      mode: "digital",
      presetId: "pc_kael",
      seed: "combat-e2e-seed",
    });
    const tools = createDmTools(rt);

    // Transition to the shoreline skirmish scene first (seq 1)
    const tr = await execTool(tools.transition_scene, {
      targetSceneId: "escena_02_batalla_orilla",
      actorId: "pc_kael",
      reason: "Estalla la escaramuza en la orilla",
    });
    expect(tr.ok).toBe(true);

    // Start combat with official SRD creatures (seq 2)
    const startOut = await execTool(tools.combat_start, {
      sceneId: "escena_02_batalla_orilla",
      enemies: [
        { creatureId: "explorador_espesura", count: 1 },
        { creatureId: "necrofago_de_rio", count: 1 },
      ],
    });
    expect(startOut.ok).toBe(true);
    expect(startOut.round).toBe(1);
    expect(startOut.initiativeOrder).toHaveLength(3);

    const stateAfterStart = rt.getState();
    expect(stateAfterStart.combat?.active).toBe(true);

    const scout = stateAfterStart.combat?.combatants.find(
      (c) => c.id === "explorador_espesura",
    );
    const necrofago = stateAfterStart.combat?.combatants.find(
      (c) => c.id === "necrofago_de_rio",
    );
    const kael = stateAfterStart.combat?.combatants.find(
      (c) => c.id === "pc_kael",
    );
    expect(scout?.hp).toEqual({ current: 16, max: 16 });
    expect(scout?.ac).toBe(13);
    expect(necrofago?.hp).toEqual({ current: 18, max: 18 });
    expect(necrofago?.ac).toBe(12);
    expect(necrofago?.vulnerabilities).toEqual(["fire"]);
    expect(necrofago?.immunities).toEqual(["poison"]);
    expect(kael?.attacks.map((a) => a.id)).toEqual(["shortbow", "shortsword"]);

    // Verify system prompt includes live combat state, turn, HP, and attack IDs
    const combatPrompt = buildDmSystemPrompt(
      stateAfterStart,
      rt.getEvents(),
    );
    expect(combatPrompt).toContain("Combate activo (Ronda 1)");
    expect(combatPrompt).toContain("Explorador de la Espesura");
    expect(combatPrompt).toContain("Necrófago de río");
    expect(combatPrompt).toContain("`shortbow`");
    expect(combatPrompt).toContain("`garras_fangosas`");

    // PC attacks scout: agota su Acción pero conserva la Acción Adicional → turno retenido en index 0
    const pcAtk = await execTool(tools.combat_attack, {
      sceneId: "escena_02_batalla_orilla",
      attackerId: "pc_kael",
      targetId: "explorador_espesura",
      attackId: "shortbow",
    });
    expect(pcAtk.ok).toBe(true);
    expect(pcAtk.attackBonus).toBe(5);
    expect(pcAtk.targetAc).toBe(13);
    expect(pcAtk.turnAutoAdvanced).toBeUndefined();
    expect(rt.getState().combat?.turnIndex).toBe(0);

    // Pasar turno del PJ (index 0 → 1) y luego del explorador (index 1 → 2)
    const nextTurnPc = await execTool(tools.combat_next_turn, {
      sceneId: "escena_02_batalla_orilla",
    });
    expect(nextTurnPc.ok).toBe(true);
    expect(nextTurnPc.turnIndex).toBe(1);
    const nextTurn = await execTool(tools.combat_next_turn, {
      sceneId: "escena_02_batalla_orilla",
    });
    expect(nextTurn.ok).toBe(true);
    expect(nextTurn.turnIndex).toBe(2);

    // Enemy attacks PC (seq 5)
    const enemyAtk = await execTool(tools.combat_attack, {
      sceneId: "escena_02_batalla_orilla",
      attackerId: "necrofago_de_rio",
      targetId: "pc_kael",
      attackId: "garras_fangosas",
    });
    expect(enemyAtk.ok).toBe(true);
    if (enemyAtk.hit) {
      expect(rt.getState().characters.pc_kael?.hp.current).toBe(
        enemyAtk.targetHpAfter,
      );
    }

    // End combat (seq 6)
    const endOut = await execTool(tools.combat_end, {
      sceneId: "escena_02_batalla_orilla",
      outcome: "fled",
      reason: "Los exploradores se repliegan entre la niebla",
    });
    expect(endOut.ok).toBe(true);
    expect(endOut.outcome).toBe("fled");
    expect(rt.getState().combat).toBeNull();
    expect(rt.getState().flags["combat:lastOutcome"]).toBe("fled");

    // Full event-sourced replay parity
    expect(reduceEvents(loaded.initialState, rt.getEvents())).toEqual(
      rt.getState(),
    );

    // Rollback to seq 2 (just after combat_start): combat active again, all at full HP
    const rbMid = await execTool(tools.rollback_to_event, {
      targetSeq: 2,
      reason: "Volver al inicio del combate",
    });
    expect(rbMid.ok).toBe(true);
    expect(rt.getState().combat?.active).toBe(true);
    expect(rt.getState().combat?.round).toBe(1);
    expect(rt.getState().combat?.turnIndex).toBe(0);
    expect(rt.getState().characters.pc_kael?.hp.current).toBe(11);
    expect(
      rt.getState().combat?.combatants.find(
        (c) => c.id === "explorador_espesura",
      )?.hp.current,
    ).toBe(16);

    const reloadedMid = await store.loadCampaign(rt.campaignId, guestId);
    expect(reloadedMid?.state).toEqual(rt.getState());

    // Rollback to seq 1 (before combat started): no active combat
    const rbBefore = await execTool(tools.rollback_to_event, {
      targetSeq: 1,
      reason: "Deshacer inicio del combate",
    });
    expect(rbBefore.ok).toBe(true);
    expect(rt.getState().combat).toBeUndefined();
  });

  it("supports 5e-full spellcasters (Seraphina & Theron), cast_spell, take_rest, heal, suggest_actions, and exact rollback", async () => {
    const seraphinaRun = await setupRuntime({
      presetId: "pc_seraphina",
      ruleset: "5e-full",
      seed: "seraphina-5e-full",
    });
    const theronRun = await setupRuntime({
      presetId: "pc_theron",
      ruleset: "5e-full",
      seed: "theron-5e-full",
    });

    const seraphinaPrompt = buildDmSystemPrompt(
      seraphinaRun.rt.getState(),
      seraphinaRun.rt.getEvents(),
    );
    expect(seraphinaPrompt).toContain("Seraphina Voss");
    expect(seraphinaPrompt).toContain("Magia (WIS): CD 13 | Ataque +5");
    expect(seraphinaPrompt).toContain("Nv.1: 2/2");

    const theronPrompt = buildDmSystemPrompt(
      theronRun.rt.getState(),
      theronRun.rt.getEvents(),
    );
    expect(theronPrompt).toContain("Theron Ashveil");
    expect(theronPrompt).toContain("Magia (CHA): CD 13 | Ataque +5");
    expect(theronPrompt).toContain("magic-missile");

    const tools = createDmTools(seraphinaRun.rt);

    // 1. Cast Bless (concentration, consumes level-1 slot 2 -> 1)
    const castBless = await execTool(tools.cast_spell, {
      sceneId: "escena_01_orilla",
      casterId: "pc_seraphina",
      spellId: "bless",
    });
    expect(castBless.ok).toBe(true);
    expect(castBless.slotPoolAfter).toEqual({ current: 1, max: 2 });
    expect(
      seraphinaRun.rt.getState().characters.pc_seraphina?.concentratingOn,
    ).toBe("Bendición");

    // 2. Suggest actions does NOT write to event_log or increment lastSeq
    const seqBeforeSuggest = seraphinaRun.rt.getState().lastSeq;
    const suggested = await execTool(tools.suggest_actions, {
      sceneLabel: "AGUAS QUIETAS · ORILLA",
      actions: [
        {
          skill: "Investigación",
          tone: "blue",
          label: "Inspeccionar las huellas frescas junto a los juncos.",
        },
        {
          skill: "Sigilo",
          tone: "violet",
          label: "Ocultarse entre la maleza antes de cruzar.",
        },
        {
          skill: "Persuasión",
          tone: "amber",
          label: "Llamar con calma a los vigías del embarcadero.",
        },
      ],
    });
    expect(suggested.ok).toBe(true);
    expect(suggested.actions).toHaveLength(3);
    expect(seraphinaRun.rt.getState().lastSeq).toBe(seqBeforeSuggest);

    // 3. Long rest restores spell slots 1/2 -> 2/2 and clears concentration
    const restOut = await execTool(tools.take_rest, {
      sceneId: "escena_01_orilla",
      actorId: "pc_seraphina",
      restType: "long",
    });
    expect(restOut.ok).toBe(true);
    expect(restOut.slotsRestored).toBe(true);
    expect(
      seraphinaRun.rt.getState().characters.pc_seraphina?.spellSlots["1"],
    ).toEqual({ current: 2, max: 2 });
    expect(
      seraphinaRun.rt.getState().characters.pc_seraphina?.concentratingOn,
    ).toBeNull();

    // 4. Heal with potion consumes inventory item deterministically
    const healOut = await execTool(tools.heal, {
      sceneId: "escena_01_orilla",
      actorId: "pc_seraphina",
      targetId: "pc_seraphina",
      source: "potion",
      reason: "Prueba de poción",
    });
    expect(healOut.ok).toBe(true);
    expect(
      seraphinaRun.rt
        .getState()
        .characters.pc_seraphina?.inventory.find(
          (i) => i.itemId === "potion-of-healing",
        ),
    ).toBeUndefined();

    // 5. Rollback to seq 1 restores 1/2 slot, concentration, and potion in inventory
    const rb = await execTool(tools.rollback_to_event, {
      targetSeq: 1,
      reason: "Volver justo después de lanzar Bendición",
    });
    expect(rb.ok).toBe(true);
    expect(
      seraphinaRun.rt.getState().characters.pc_seraphina?.spellSlots["1"],
    ).toEqual({ current: 1, max: 2 });
    expect(
      seraphinaRun.rt.getState().characters.pc_seraphina?.concentratingOn,
    ).toBe("Bendición");
    expect(
      seraphinaRun.rt
        .getState()
        .characters.pc_seraphina?.inventory.find(
          (i) => i.itemId === "potion-of-healing",
        )?.quantity,
    ).toBe(1);

    // 6. Rollback to seq 0 restores pristine 2/2 slots
    const rbZero = await execTool(tools.rollback_to_event, {
      targetSeq: 0,
      reason: "Reiniciar inicio",
    });
    expect(rbZero.ok).toBe(true);
    expect(
      seraphinaRun.rt.getState().characters.pc_seraphina?.spellSlots["1"],
    ).toEqual({ current: 2, max: 2 });
  });

  it("blocks server-rolled investigate in hybrid mode and excludes it via selectActiveDmTools", async () => {
    const hybridRun = await setupRuntime({
      mode: "hybrid",
      presetId: "pc_kael",
      seed: "hybrid-investigate-guard",
    });
    const tools = createDmTools(hybridRun.rt);
    const activeHybrid = selectActiveDmTools(tools, hybridRun.rt.getState());

    expect(activeHybrid.investigate).toBeUndefined();
    expect(activeHybrid.resolve_check).toBeUndefined();
    expect(activeHybrid.resolve_save).toBeUndefined();
    expect(activeHybrid.declare_check).toBeDefined();

    const blockedRes = (await execTool(tools.investigate, {
      sceneId: "escena_01_orilla",
      actorId: "pc_kael",
      skill: "perception",
    })) as { ok: boolean; code?: string };

    expect(blockedRes.ok).toBe(false);
    expect(blockedRes.code).toBe("WRONG_MODE");
    expect(hybridRun.rt.getState().lastSeq).toBe(0);
  });

  it("selectActiveDmToolNames updates active combat tools dynamically after combat_start", async () => {
    const digital = await setupRuntime({ mode: "digital", presetId: "pc_kael" });
    const tools = createDmTools(digital.rt);

    const beforeCombat = selectActiveDmToolNames(tools, digital.rt.getState());
    expect(beforeCombat).toContain("combat_start");
    expect(beforeCombat).toContain("transition_scene");
    expect(beforeCombat).not.toContain("combat_attack");

    const started = (await execTool(tools.combat_start, {
      sceneId: "escena_01_orilla",
      enemies: [{ creatureId: "explorador_espesura", count: 1 }],
    })) as { ok: boolean };
    expect(started.ok).toBe(true);

    const duringCombat = selectActiveDmToolNames(tools, digital.rt.getState());
    expect(duringCombat).toContain("combat_attack");
    expect(duringCombat).toContain("combat_end");
    expect(duringCombat).not.toContain("combat_start");
    expect(duringCombat).not.toContain("transition_scene");
  });
});

import {
  advanceCombatTurn,
  CORE_SPELLS_521,
  createRng,
  type CombatState,
  type GameEvent,
  type GameState,
} from "@dungeons/rules";
import { listSpells } from "@dungeons/srd";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  Avatar,
  getAvatarColorIndex,
  getAvatarInitial,
} from "@/components/game/avatar";
import { ChatHeader } from "@/components/game/chat-header";
import {
  CombatRibbon,
  CombatStartBanner,
  findNextCombatantIndex,
} from "@/components/game/combat-ribbon";
import { CombatTracker } from "@/components/game/combat-tracker";
import { DieIcon, parseDieType } from "@/components/game/die-icon";
import { EventLog } from "@/components/game/event-log";
import {
  resolveSpellIconMeta,
  SPELL_EFFECT_TYPES,
  SPELL_SCHOOLS,
  SpellIcon,
} from "@/components/game/spell-icons";
import { SensoryUIProvider } from "@/components/ui/sensory-ui/config/provider";
import {
  formatInlineSpellMarkdown,
  hasFailedResolutionInParts,
  insertDraftSnippet,
  removeTrailingDraftToken,
} from "@/lib/game/chat-helpers";
import {
  describeGameEvent,
  groupPublicEventsByRound,
} from "@/lib/game/event-description";
import { canActInCombat, type RoomState } from "@/lib/game/permissions";
import {
  formatTypingLabel,
  pruneTypingPeers,
  removeTypingPeer,
  shouldEmitTyping,
  TYPING_THROTTLE_MS,
  TYPING_TTL_MS,
  upsertTypingPeer,
} from "@/lib/game/typing-presence";

const SensoryProviderForTest = SensoryUIProvider as React.ComponentType<{
  config?: { enabled?: boolean };
  children?: React.ReactNode;
}>;

function renderWithSensory(node: React.ReactNode): string {
  return renderToStaticMarkup(
    React.createElement(
      SensoryProviderForTest,
      { config: { enabled: false } },
      node,
    ),
  );
}

function makeEvent(
  overrides: Partial<GameEvent> & Pick<GameEvent, "type" | "seq">,
): GameEvent {
  return {
    id: `ev-${overrides.seq}`,
    campaignId: "camp-1",
    sessionId: "sess-1",
    source: "engine",
    actor: "pc_kael",
    visibility: "public",
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {},
    stateDelta: {},
    revertedByEventId: null,
    createdAt: "2026-12-06T20:00:00.000Z",
    ...overrides,
  };
}

describe("HUD-01: EventLog y describeGameEvent", () => {
  const actorNames = {
    pc_kael: "Kael",
    pc_miro: "Miro",
    enemy_goblin_1: "Goblin explorador",
  };

  const tenRealEvents: GameEvent[] = [
    makeEvent({
      seq: 1,
      type: "CHECK_RESOLVED",
      actor: "pc_kael",
      payload: { skill: "perception", total: 17, dc: 12, success: true },
    }),
    makeEvent({
      seq: 2,
      type: "CLUES_UNLOCKED",
      actor: "pc_kael",
      payload: { unlockedClues: [{ id: "c1", titleEs: "Huellas en el muelle" }] },
    }),
    makeEvent({
      seq: 3,
      type: "CHECK_RESOLVED",
      actor: "pc_miro",
      visibility: "dm-only",
      payload: { skill: "stealth", total: 9, dc: 14, success: false },
    }),
    makeEvent({
      seq: 4,
      type: "COMBAT_STARTED",
      actor: "pc_kael",
      payload: {
        round: 1,
        initiativeOrder: [
          { id: "pc_kael", name: "Kael", initiative: 18 },
          { id: "enemy_goblin_1", name: "Goblin explorador", initiative: 12 },
        ],
      },
    }),
    makeEvent({
      seq: 5,
      type: "COMBAT_ATTACK",
      actor: "pc_kael",
      payload: {
        attackerName: "Kael",
        targetName: "Goblin explorador",
        attackName: "Espada larga",
        attackTotal: 21,
        targetAc: 15,
        hit: true,
        isCritical: true,
        damageApplied: 14,
      },
    }),
    makeEvent({
      seq: 6,
      type: "SPELL_CAST",
      actor: "pc_miro",
      payload: {
        spellId: "fire-bolt",
        spellNameEs: "Descarga de fuego",
        slotLevel: 0,
        damageApplied: 7,
      },
    }),
    makeEvent({
      seq: 7,
      type: "COMBAT_TURN_ADVANCED",
      actor: "enemy_goblin_1",
      payload: {
        round: 2,
        activeCombatantName: "Goblin explorador",
      },
    }),
    makeEvent({
      seq: 8,
      type: "DAMAGE_APPLIED",
      actor: "enemy_goblin_1",
      payload: { amount: 5 },
      stateDelta: {
        hpChanges: [{ actorId: "pc_kael", before: 20, after: 15 }],
      },
    }),
    makeEvent({
      seq: 9,
      type: "CONDITION_CHANGED",
      actor: "enemy_goblin_1",
      stateDelta: {
        conditionsAdded: [{ actorId: "pc_kael", condition: "poisoned" }],
      },
    }),
    makeEvent({
      seq: 10,
      type: "HEALING_APPLIED",
      actor: "pc_miro",
      payload: { hpHealed: 6 },
      stateDelta: {
        hpChanges: [{ actorId: "pc_kael", before: 15, after: 20 }],
      },
    }),
    makeEvent({
      seq: 11,
      type: "COMBAT_ENDED",
      actor: "pc_kael",
      payload: { outcomeEs: "Victoria" },
    }),
    makeEvent({
      seq: 12,
      type: "REST_TAKEN",
      actor: "pc_kael",
      payload: { restType: "short", party: true },
    }),
  ];

  it("filters out non-public and reverted events and groups by combat round", () => {
    const withReverted: GameEvent[] = [
      ...tenRealEvents,
      makeEvent({
        seq: 13,
        type: "DAMAGE_APPLIED",
        actor: "pc_kael",
        payload: { amount: 99 },
        revertedByEventId: "rb-1",
      }),
    ];

    const groups = groupPublicEventsByRound(withReverted, actorNames);
    const allSeqs = groups.flatMap((g) => g.events.map((e) => e.event.seq));

    expect(allSeqs).not.toContain(3); // dm_only excluded
    expect(allSeqs).not.toContain(13); // reverted excluded
    expect(allSeqs).toHaveLength(11);

    expect(groups.map((g) => g.label)).toEqual([
      "Exploración",
      "Combate · Ronda 2",
      "Combate · Ronda 1",
      "Exploración",
    ]);
  });

  it("produces deterministic natural-language snapshot with tones and rolls", () => {
    const described = tenRealEvents
      .filter((e) => e.visibility === "public")
      .map((e) => {
        const d = describeGameEvent(e, { actorNames });
        return {
          seq: d.seq,
          text: d.text,
          rollText: d.rollText ?? null,
          tone: d.tone,
        };
      });

    expect(described).toEqual([
      { seq: 1, text: "Kael superó Percepción", rollText: "17 vs CD 12", tone: "success" },
      { seq: 2, text: "Pista descubierta: Huellas en el muelle", rollText: null, tone: "success" },
      { seq: 4, text: "Comenzó el combate (2 combatientes)", rollText: "Ronda 1", tone: "damage" },
      {
        seq: 5,
        text: "Kael asestó un crítico contra Goblin explorador (Espada larga)",
        rollText: "21 vs CA 15 · -14 PG",
        tone: "damage",
      },
      { seq: 6, text: "Miro lanzó Descarga de fuego", rollText: "-7 PG", tone: "roll" },
      { seq: 7, text: "Turno de Goblin explorador", rollText: "R2", tone: "info" },
      { seq: 8, text: "Kael recibió 5 de daño", rollText: "-5 PG", tone: "damage" },
      { seq: 9, text: "Kael quedó envenenado", rollText: null, tone: "condition" },
      { seq: 10, text: "Kael recuperó 6 PG", rollText: "+6 PG", tone: "success" },
      { seq: 11, text: "Combate finalizado: Victoria", rollText: null, tone: "success" },
      { seq: 12, text: "El grupo completó un descanso corto", rollText: null, tone: "success" },
    ]);

    const html = renderToStaticMarkup(
      React.createElement(EventLog, { events: tenRealEvents }),
    );
    expect(html).toContain("Combate · Ronda 1");
    expect(html).toContain("Combate · Ronda 2");
    expect(html).toContain("17 vs CD 12");
    expect(html).not.toContain("Sigilo"); // dm_only event #3 must never render
  });
});

describe("HUD-02: CombatRibbon y CombatStartBanner", () => {
  const combat: CombatState = {
    active: true,
    round: 2,
    turnIndex: 1,
    combatants: [
      {
        id: "pc_kael",
        actorId: "pc_kael",
        name: "Kael",
        kind: "pc",
        initiative: 19,
        hp: { current: 18, max: 22 },
        ac: 16,
        attacks: [],
        vulnerabilities: [],
        immunities: [],
        defeated: false,
      },
      {
        id: "enemy_goblin_1",
        name: "Goblin explorador",
        kind: "enemy",
        initiative: 14,
        hp: { current: 4, max: 7 },
        ac: 15,
        attacks: [],
        vulnerabilities: [],
        immunities: [],
        defeated: false,
      },
      {
        id: "enemy_goblin_2",
        name: "Goblin caído",
        kind: "enemy",
        initiative: 11,
        hp: { current: 0, max: 7 },
        ac: 15,
        attacks: [],
        vulnerabilities: [],
        immunities: [],
        defeated: true,
      },
      {
        id: "pc_miro",
        actorId: "pc_miro",
        name: "Miro",
        kind: "pc",
        initiative: 8,
        hp: { current: 14, max: 16 },
        ac: 14,
        attacks: [],
        vulnerabilities: [],
        immunities: [],
        defeated: false,
      },
    ],
  };

  it("muestra ronda, turno activo y siguiente viviente, sin duplicar el riel del panel", () => {
    expect(findNextCombatantIndex(combat)).toBe(3); // skips defeated index 2

    const html = renderToStaticMarkup(
      React.createElement(CombatRibbon, {
        combat,
        onNextTurn: () => {},
        typingActorIds: new Set(["pc_miro"]),
      }),
    );

    expect(html).toContain('aria-label="Estado del combate"');
    expect(html).toContain("Ronda 2");
    expect(html).toContain("Turno de");

    // Activo (enemigo) y siguiente (salta al caído) con sus anclas de datos
    expect(html).toContain(
      'data-combatant-id="enemy_goblin_1" data-combatant-state="active"',
    );
    expect(html).toContain(
      'data-combatant-id="pc_miro" data-combatant-state="next"',
    );
    expect(html.indexOf("Goblin explorador")).toBeLessThan(
      html.indexOf("Miro"),
    );

    // La franja ya no duplica el riel del panel: sin HP ni cola de espera
    expect(html).not.toContain("4/7");
    expect(html).not.toContain("Goblin caído");
    expect(html).not.toContain("Kael");

    expect(html).toContain("Pasar turno");
    expect(html).toContain("escribiendo…");
  });

  it("CombatTracker del panel conserva el orden fijo, el HP y Ronda", () => {
    const html = renderToStaticMarkup(
      React.createElement(CombatTracker, {
        combat,
        onNextTurn: () => {},
      }),
    );

    // El orden se compara dentro de la lista: la caja "Turno actual" del
    // tracker muestra al activo antes, así que se usa la última aparición.
    const kaelPos = html.lastIndexOf("Kael");
    const gob1Pos = html.lastIndexOf("Goblin explorador");
    const gob2Pos = html.lastIndexOf("Goblin caído");
    const miroPos = html.lastIndexOf("Miro");
    expect(kaelPos).toBeGreaterThanOrEqual(0);
    expect(kaelPos).toBeLessThan(gob1Pos);
    expect(gob1Pos).toBeLessThan(gob2Pos);
    expect(gob2Pos).toBeLessThan(miroPos);

    expect(html).toContain("4/7 PG");
    expect(html).toContain("Ronda 2");
    expect(html).toContain("Pasar turno");
  });

  it("CombatTracker permite targetear solo enemigos vivos y resalta el objetivo", () => {
    const html = renderToStaticMarkup(
      React.createElement(CombatTracker, {
        combat,
        selectedTargetId: "enemy_goblin_1",
        onSelectTarget: () => {},
      }),
    );

    // Enemigo vivo seleccionado: botón presionado + badge Objetivo
    expect(html).toContain('data-combatant-id="enemy_goblin_1" data-targeted="true"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Objetivo");
    expect(html).toContain("Quitar objetivo (Goblin explorador)");

    // PJ y enemigos derrotados no se vuelven botones de target
    expect(html).not.toContain("Targetear a Kael");
    expect(html).not.toContain("Targetear a Goblin caído");
    expect(html).not.toContain("Targetear a Miro");
  });

  it("encadena conjuros inline en markdown y objetivos en el borrador", () => {
    const spell = formatInlineSpellMarkdown("Bola de fuego");
    expect(spell).toBe("`Bola de fuego`");

    const step1 = insertDraftSnippet("", spell);
    expect(step1.text).toBe("`Bola de fuego` ");

    const step2 = insertDraftSnippet(step1.text, "@Goblin_explorador", {
      start: step1.caret,
      end: step1.caret,
    });
    expect(step2.text).toBe("`Bola de fuego` @Goblin_explorador ");

    const untoggled = removeTrailingDraftToken(step2.text, "@Goblin_explorador");
    expect(untoggled).toBe("`Bola de fuego` ");

    // No borra un handle si hay texto posterior ni coincidencias parciales
    expect(
      removeTrailingDraftToken("`Bola de fuego` @Goblin_explorador y ", "@Goblin_explorador"),
    ).toBe("`Bola de fuego` @Goblin_explorador y ");
    expect(
      removeTrailingDraftToken("@Goblin_explorador_2 ", "@Goblin_explorador"),
    ).toBe("@Goblin_explorador_2 ");
  });

  it("renders inline Comenzó el combate banner", () => {
    const html = renderToStaticMarkup(
      React.createElement(CombatStartBanner, {
        output: {
          ok: true,
          messageEs: "Combate iniciado",
          round: 1,
          activeCombatant: {
            id: "pc_kael",
            name: "Kael",
            kind: "pc",
            initiative: 19,
          },
          initiativeOrder: [
            {
              id: "pc_kael",
              name: "Kael",
              kind: "pc",
              initiative: 19,
              hp: { current: 22, max: 22 },
              ac: 16,
              attacks: [],
            },
            {
              id: "enemy_goblin_1",
              name: "Goblin",
              kind: "enemy",
              initiative: 14,
              hp: { current: 7, max: 7 },
              ac: 15,
              attacks: [],
            },
          ],
        },
      }),
    );
    expect(html).toContain("Comenzó el combate");
    expect(html).toContain("Kael");
    expect(html).toContain("Goblin");
  });
});

describe("UI-03: Navegación minimalista en ChatHeader", () => {
  it("renders title, stage progress, and party avatars in minimalist ChatHeader", () => {
    const html = renderWithSensory(
      React.createElement(ChatHeader, {
        hasActiveConversation: true,
        sceneOrAdventureTitle: "Muelle de Aguas Quietas",
        questStageProgress: { current: 2, total: 5 },
        campaignId: "camp-1",
        roomState: null,
        onlineCount: 1,
        realtimeConnected: false,
        onOpenRoomDialog: () => {},
        hasGameAndActiveChar: true,
        partyChars: [
          {
            id: "pc_alba",
            name: "Alba Corvina",
          } as never,
        ],
        activeCharId: "pc_alba",
        sidebarOpen: true,
        onToggleSidebar: () => {},
      }),
    );

    expect(html).toContain("Muelle de Aguas Quietas");
    expect(html).toContain("2/5");
    expect(html).toContain("Seleccionar a Alba Corvina");
    expect(html).not.toContain("party estilo RPG");
  });
});

describe("UI-04: Presencia de escritura en sala remota", () => {
  it("enforces 2s throttle, 5s expiration, and presence disconnect cleanup", () => {
    expect(shouldEmitTyping(0, 1_000)).toBe(true);
    expect(shouldEmitTyping(1_000, 1_000 + TYPING_THROTTLE_MS - 1)).toBe(false);
    expect(shouldEmitTyping(1_000, 1_000 + TYPING_THROTTLE_MS)).toBe(true);

    let peers = upsertTypingPeer(
      {},
      { memberId: "m-2", actorId: "pc_miro", displayName: "Miro" },
      10_000,
    );
    expect(Object.keys(peers)).toEqual(["m-2"]);

    // Still active just before 5s
    expect(
      Object.keys(pruneTypingPeers(peers, 10_000 + TYPING_TTL_MS - 1)),
    ).toEqual(["m-2"]);

    // Expires at 5s
    expect(
      Object.keys(pruneTypingPeers(peers, 10_000 + TYPING_TTL_MS)),
    ).toEqual([]);

    // Presence disconnect cleans up immediately even before TTL
    expect(
      Object.keys(pruneTypingPeers(peers, 10_500, new Set(["m-1"]))),
    ).toEqual([]);

    // Explicit stop cleans up immediately
    peers = removeTypingPeer(peers, "m-2");
    expect(Object.keys(peers)).toEqual([]);
  });

  it("formats natural Spanish typing labels", () => {
    expect(formatTypingLabel([])).toBeNull();
    expect(formatTypingLabel([{ actorName: "Miro" }])).toBe(
      "Miro está escribiendo…",
    );
    expect(
      formatTypingLabel([{ actorName: "Miro" }, { actorName: "Alba" }]),
    ).toBe("Miro y Alba están escribiendo…");
  });
});

describe("UI-05: Iconos de conjuros, dados y avatares determinísticos", () => {
  it("resolves valid school and effect icons for every SRD and CORE_SPELLS_521 spell without missing assets", () => {
    const validSchools = new Set<string>(SPELL_SCHOOLS);
    const validEffects = new Set<string>(SPELL_EFFECT_TYPES);
    const allSlugs = new Set<string>([
      ...Object.keys(CORE_SPELLS_521),
      ...listSpells().map((s) => s.index),
    ]);

    expect(allSlugs.size).toBeGreaterThan(200);
    for (const slug of allSlugs) {
      const meta = resolveSpellIconMeta(slug);
      expect(validSchools.has(meta.school)).toBe(true);
      expect(validEffects.has(meta.effect)).toBe(true);
      expect(meta.schoolLabelEs.length).toBeGreaterThan(0);
    }

    const svg = renderToStaticMarkup(
      React.createElement(SpellIcon, { slug: "fireball" }),
    );
    expect(svg).toContain("<svg");
    expect(svg).toContain("<path");
  });

  it("parses dice expressions and renders DieIcon cleanly", () => {
    expect(parseDieType("1d4+2")).toBe("d4");
    expect(parseDieType("2d6")).toBe("d6");
    expect(parseDieType("1d8+3")).toBe("d8");
    expect(parseDieType("1d10")).toBe("d10");
    expect(parseDieType("1d12")).toBe("d12");
    expect(parseDieType("1d20+5")).toBe("d20");
    expect(parseDieType(undefined)).toBe("d20");

    const svg = renderToStaticMarkup(
      React.createElement(DieIcon, { die: "d12" }),
    );
    expect(svg).toContain("<svg");
  });

  it("generates stable deterministic avatars by id with initial fallback", () => {
    const idx1 = getAvatarColorIndex("pc_kael");
    const idx2 = getAvatarColorIndex("pc_kael");
    expect(idx1).toBe(idx2);
    expect(idx1).toBeGreaterThanOrEqual(0);
    expect(idx1).toBeLessThan(6);

    expect(getAvatarInitial("Alba Corvina")).toBe("A");
    expect(getAvatarInitial("   ")).toBe("?");

    const html = renderToStaticMarkup(
      React.createElement(Avatar, {
        id: "pc_long_name",
        name: "Bartholomew Aloysius Pendergast",
      }),
    );
    expect(html).toContain(">B<");
    expect(html).toContain("--avatar-");
  });
});

describe("Playtest regressions: WRONG_MODE, combat defeat loop, enemy turn lock", () => {
  it("does not treat WRONG_MODE redirect as a failed resolution that aborts declare_check", () => {
    expect(
      hasFailedResolutionInParts([
        {
          type: "tool-cast_spell",
          state: "output-available",
          output: { ok: false, code: "WRONG_MODE" },
        },
      ]),
    ).toBe(false);
    expect(
      hasFailedResolutionInParts([
        {
          type: "tool-cast_spell",
          state: "output-available",
          output: { ok: false, code: "SPELL_NOT_KNOWN" },
        },
      ]),
    ).toBe(true);
  });

  it("stops advanceCombatTurn with ALL_PCS_DEFEATED instead of looping enemy turns", () => {
    const state = {
      campaignId: "c1",
      sessionId: "s1",
      ruleset: "5e-full",
      sceneId: "sc1",
      lastSeq: 10,
      characters: {},
      flags: {},
      unlockedClues: {},
      scenes: {
        sc1: {
          id: "sc1",
          titleEs: "Ciénaga",
          summaryEs: "",
          allowedTransitions: [],
          clues: [],
        },
      },
      combat: {
        active: true,
        round: 3,
        turnIndex: 1,
        combatants: [
          {
            id: "pc_orfeo",
            actorId: "pc_orfeo",
            name: "Orfeo",
            kind: "pc",
            initiative: 12,
            hp: { current: 0, max: 9 },
            ac: 13,
            attacks: [],
            vulnerabilities: [],
            immunities: [],
            defeated: true,
          },
          {
            id: "enemy_1",
            name: "Hombre Lobo #1",
            kind: "enemy",
            initiative: 19,
            hp: { current: 58, max: 58 },
            ac: 11,
            attacks: [],
            vulnerabilities: [],
            immunities: [],
            defeated: false,
          },
          {
            id: "enemy_2",
            name: "Hombre Lobo #2",
            kind: "enemy",
            initiative: 15,
            hp: { current: 58, max: 58 },
            ac: 11,
            attacks: [],
            vulnerabilities: [],
            immunities: [],
            defeated: false,
          },
        ],
      },
    } as unknown as GameState;

    const res = advanceCombatTurn(
      state,
      { sceneId: "sc1" },
      {
        rng: createRng("seed"),
        createId: () => "ev-1",
        now: () => "2026-12-07T00:00:00.000Z",
      },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("ALL_PCS_DEFEATED");
    }
  });

  it("blocks non-host players from acting during an enemy combat turn", () => {
    const state = {
      combat: {
        active: true,
        round: 1,
        turnIndex: 0,
        combatants: [
          { id: "enemy_1", name: "Hombre Lobo #1", kind: "enemy", defeated: false },
          { id: "pc_theron", actorId: "pc_theron", name: "Theron", kind: "pc", defeated: false },
        ],
      },
      characters: {
        pc_theron: { id: "pc_theron", name: "Theron" },
      },
    } as unknown as GameState;

    const room: RoomState = {
      roomCode: "ABCD-1234",
      roomChannelSecret: "sec",
      paused: false,
      stateVersion: 1,
      dmBusy: false,
      dmBusyActorId: null,
      myRole: "player",
      myMemberId: "m-2",
      myActorId: "pc_theron",
      members: [
        { memberId: "m-1", role: "owner", actorId: "pc_kael", displayName: "User", joinedAt: "", isSelf: false },
        { memberId: "m-2", role: "player", actorId: "pc_theron", displayName: "Antigravity", joinedAt: "", isSelf: true },
      ],
      queue: [],
    };

    const perm = canActInCombat(state, room, "pc_theron");
    expect(perm.allowed).toBe(false);
    expect(perm.code).toBe("NOT_YOUR_TURN");
  });
});

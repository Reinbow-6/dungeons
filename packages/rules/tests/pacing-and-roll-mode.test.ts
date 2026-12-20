import { describe, expect, it } from 'vitest';

import {
  computeEffectiveRollModeForActor,
  computePacingMetrics,
  createAguasQuietasInitialState,
  createRng,
  declareCheck,
  deriveCharacterAttacks,
  type Character,
  type GameEvent,
} from '../src/index.js';

function makeBaseState() {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp-1',
    sessionId: 'sess-1',
    ruleset: '5e-full',
  });
  const baseChar = base.characters.pc_kael!;
  const voyage: Character = {
    ...baseChar,
    id: 'pc_voyage',
    name: 'Voyage',
    rollAuthority: 'player-declared',
    equippedArmorId: 'chain-mail',
    skillProficiencies: { stealth: 'none', athletics: 'proficient' },
    conditions: [],
    activeEffects: [],
  };
  return {
    ...base,
    characters: { pc_voyage: voyage },
  };
}

function makeEvent(
  seq: number,
  type: GameEvent['type'],
  payload: Record<string, unknown> = {},
): GameEvent {
  return {
    id: `ev-${seq}`,
    campaignId: 'camp-1',
    sessionId: 'sess-1',
    seq,
    type,
    source: 'player-declared',
    visibility: 'public',
    actor: 'pc_voyage',
    checkId: null,
    declaredTotal: null,
    dieResults: [],
    payload,
    stateDelta: {},
    revertedByEventId: null,
    createdAt: '2026-12-20T00:00:00.000Z',
  };
}

describe('computeEffectiveRollModeForActor', () => {
  it('detects armor stealth disadvantage even when requested mode is normal', () => {
    const voyage = makeBaseState().characters.pc_voyage!;
    const preview = computeEffectiveRollModeForActor({
      actor: voyage,
      ruleset: '5e-full',
      purpose: 'check',
      skill: 'stealth',
      requestedMode: 'normal',
    });
    expect(preview.mode).toBe('disadvantage');
    expect(preview.hasDisadvantage).toBe(true);
    expect(preview.reasonsEs.some((r) => /armadura/i.test(r))).toBe(true);
  });

  it('cancels armor stealth disadvantage when advantage is requested', () => {
    const voyage = makeBaseState().characters.pc_voyage!;
    const preview = computeEffectiveRollModeForActor({
      actor: voyage,
      ruleset: '5e-full',
      purpose: 'check',
      skill: 'stealth',
      requestedMode: 'advantage',
    });
    expect(preview.mode).toBe('normal');
    expect(preview.hasAdvantage).toBe(true);
    expect(preview.hasDisadvantage).toBe(true);
    expect(preview.reasonsEs.some((r) => /anulan/i.test(r))).toBe(true);
  });

  it('detects poisoned check disadvantage and restrained DEX save disadvantage', () => {
    const baseChar = makeBaseState().characters.pc_voyage!;
    const poisoned: Character = {
      ...baseChar,
      equippedArmorId: null,
      conditions: ['poisoned'],
    };
    expect(
      computeEffectiveRollModeForActor({
        actor: poisoned,
        ruleset: '5e-full',
        purpose: 'check',
        skill: 'athletics',
      }).mode,
    ).toBe('disadvantage');

    const restrained: Character = {
      ...baseChar,
      equippedArmorId: null,
      conditions: ['restrained'],
    };
    expect(
      computeEffectiveRollModeForActor({
        actor: restrained,
        ruleset: '5e-full',
        purpose: 'save',
        skill: 'dex',
      }).mode,
    ).toBe('disadvantage');
  });
});

describe('declareCheck expectedMode metadata', () => {
  it('returns expectedMode and expectedDieCount when armor disadvantage expects 2 dice', () => {
    const state = makeBaseState();
    const res = declareCheck(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_voyage',
        skill: 'stealth',
        dc: 12,
        dieResults: [14],
        mode: 'normal',
      },
      {
        rng: createRng(42),
        createId: () => 'id-1',
        now: () => '2026-12-20T00:00:00.000Z',
      },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('IMPOSSIBLE_DIE');
      expect(res.expectedMode).toBe('disadvantage');
      expect(res.expectedDieCount).toBe(2);
    }
  });
});

describe('deriveCharacterAttacks monk unarmed', () => {
  it('appends unarmed strike for a monk carrying a weapon', () => {
    const baseChar = makeBaseState().characters.pc_voyage!;
    const monk: Character = {
      ...baseChar,
      id: 'pc_kul_kan',
      name: "Kul' Kan",
      classId: 'monk',
      className: 'Monje',
      equippedArmorId: null,
      features: [
        {
          id: 'martial_arts',
          nameEs: 'Artes marciales',
          source: 'class',
          level: 1,
          descriptionEs: 'Golpes desarmados con DES.',
        },
      ],
      inventory: [
        { itemId: 'spear', name: 'Lanza', quantity: 1, equipped: true },
      ],
    };
    const attacks = deriveCharacterAttacks(monk);
    expect(attacks[0]?.id).toBe('spear');
    expect(attacks.some((a) => a.id === 'unarmed')).toBe(true);
  });
});

describe('computePacingMetrics micro-director', () => {
  it('flags exhausted scene clues and repeated consecutive skills', () => {
    const state = makeBaseState();
    const currentScene = state.scenes[state.sceneId]!;
    state.unlockedClues[state.sceneId] = currentScene.clues.map((c) => c.id);

    const events: GameEvent[] = [
      makeEvent(1, 'CHECK_RESOLVED', { skill: 'investigation' }),
      makeEvent(2, 'CHECK_RESOLVED', { skill: 'investigation' }),
    ];

    const metrics = computePacingMetrics(state, events);
    expect(metrics.allSceneCluesDiscovered).toBe(true);
    expect(metrics.repeatedSkill).toBe('investigation');
    expect(metrics.checksInCurrentScene).toBe(2);
    expect(metrics.directiveEs).toMatch(/PISTAS COMPLETAS/);

    state.unlockedClues[state.sceneId] = [];
    const repeatMetrics = computePacingMetrics(state, events);
    expect(repeatMetrics.allSceneCluesDiscovered).toBe(false);
    expect(repeatMetrics.directiveEs).toMatch(/FAIL FORWARD/);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildCustomCharacter,
  createAguasQuietasInitialState,
  createRng,
  resolvePartyRest,
  resolveUseFeature,
  type Character,
  type GameState,
} from '../src/index.js';

function makeCtx(seed = 'party-rest-features') {
  let idx = 0;
  return {
    rng: createRng(seed),
    createId: () => `ev_party_rest_${++idx}`,
    now: () => '2026-12-12T12:00:00.000Z',
  };
}

function buildParty(): GameState {
  const fighter = buildCustomCharacter({
    id: 'pc_fighter',
    name: 'Brenna',
    speciesId: 'dragonborn',
    classId: 'fighter',
    abilityMethod: 'standard-array',
    baseAbilities: { str: 15, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    backgroundBonuses: { str: 2, con: 1 },
    chosenSkills: ['athletics', 'perception'],
    fightingStyleId: 'dueling',
    weaponMasteries: ['longsword', 'handaxe', 'shortbow'],
  });
  const bard = buildCustomCharacter({
    id: 'pc_bard',
    name: 'Orfeo',
    speciesId: 'half_elf',
    classId: 'bard',
    abilityMethod: 'standard-array',
    baseAbilities: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 },
    backgroundBonuses: { cha: 2, con: 1 },
    chosenSkills: ['persuasion', 'performance', 'insight'],
  });
  const wizard = buildCustomCharacter({
    id: 'pc_wizard',
    name: 'Theron',
    speciesId: 'high_elf',
    classId: 'wizard',
    abilityMethod: 'standard-array',
    baseAbilities: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    backgroundBonuses: { int: 2, con: 1 },
    chosenSkills: ['arcana', 'investigation'],
    knownSpells: ['fire-bolt', 'magic-missile', 'detect-magic', 'shield'],
  });
  if (!fighter.ok || !bard.ok || !wizard.ok) {
    throw new Error('Failed to build test party');
  }
  const base = createAguasQuietasInitialState();
  return {
    ...base,
    characters: {
      pc_fighter: fighter.character,
      pc_bard: bard.character,
      pc_wizard: wizard.character,
    },
  };
}

function withFeatureUses(
  character: Character,
  consumed: Record<string, number>,
): Character {
  const featureUses = { ...(character.featureUses ?? {}) };
  for (const [featureId, current] of Object.entries(consumed)) {
    const pool = featureUses[featureId];
    if (!pool) throw new Error(`${character.id} no tiene el rasgo ${featureId}`);
    featureUses[featureId] = { ...pool, current };
  }
  return { ...character, featureUses };
}

describe('BLOQUE-4 resolvePartyRest restores featureUses', () => {
  it('descanso corto grupal restaura los usos de recarga corta via delta.featureUseChanges', () => {
    const ctx = makeCtx('party-short-rest');
    const party = buildParty();
    const fighter = party.characters.pc_fighter!;
    // Herido para poder gastar Segundo Aliento (segundo_wind) y consumir un uso real.
    const injured: Character = {
      ...fighter,
      hp: { current: 1, max: fighter.hp.max, temp: 0 },
    };
    const stateBeforeUse: GameState = {
      ...party,
      characters: { ...party.characters, pc_fighter: injured },
    };

    const use = resolveUseFeature(
      stateBeforeUse,
      { sceneId: stateBeforeUse.sceneId, actorId: 'pc_fighter', featureId: 'second_wind', declaredRoll: 4 },
      ctx,
    );
    expect(use.ok).toBe(true);
    if (!use.ok) return;
    expect(use.nextState.characters.pc_fighter?.featureUses?.second_wind?.current).toBe(1);

    // La inspiración bárdica es de recarga larga: un descanso corto no debe tocarla.
    const bard = use.nextState.characters.pc_bard!;
    const bardPool = bard.featureUses?.bardic_inspiration;
    expect(bardPool).toBeDefined();
    const state: GameState = {
      ...use.nextState,
      characters: {
        ...use.nextState.characters,
        pc_bard: withFeatureUses(bard, { bardic_inspiration: 0 }),
      },
    };

    const res = resolvePartyRest(
      state,
      { sceneId: state.sceneId, restType: 'short', hitDiceToSpendPerPc: 0 },
      ctx,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const changes = res.event.stateDelta.featureUseChanges ?? [];
    const fighterChange = changes.find(
      (c) => c.actorId === 'pc_fighter' && c.featureId === 'second_wind',
    );
    expect(fighterChange).toMatchObject({
      before: 1,
      after: 2,
      max: 2,
      recharge: 'short',
    });
    expect(changes.some((c) => c.featureId === 'bardic_inspiration')).toBe(false);

    // El delta se aplicó al estado siguiente...
    expect(res.nextState.characters.pc_fighter?.featureUses?.second_wind?.current).toBe(2);
    expect(res.nextState.characters.pc_bard?.featureUses?.bardic_inspiration?.current).toBe(0);
    // ...y el estado de entrada no se mutó in place.
    expect(state.characters.pc_fighter?.featureUses?.second_wind?.current).toBe(1);
    expect(state.characters.pc_bard?.featureUses?.bardic_inspiration?.current).toBe(0);
  });

  it('descanso largo grupal restaura todos los usos de rasgos de todos los PJs', () => {
    const ctx = makeCtx('party-long-rest');
    const party = buildParty();
    const state: GameState = {
      ...party,
      characters: {
        pc_fighter: withFeatureUses(party.characters.pc_fighter!, { second_wind: 1 }),
        pc_bard: withFeatureUses(party.characters.pc_bard!, { bardic_inspiration: 0 }),
        pc_wizard: withFeatureUses(party.characters.pc_wizard!, { arcane_recovery: 0 }),
      },
    };

    const res = resolvePartyRest(state, { sceneId: state.sceneId, restType: 'long' }, ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const changes = res.event.stateDelta.featureUseChanges ?? [];
    // Orden estable: personajes iterados por id ascendente.
    expect(changes.map((c) => `${c.actorId}:${c.featureId}`)).toEqual([
      'pc_bard:bardic_inspiration',
      'pc_fighter:second_wind',
      'pc_wizard:arcane_recovery',
    ]);
    for (const change of changes) {
      const max = change.max;
      expect(max).toBeDefined();
      expect(change.after).toBe(max!);
      expect(change.before).toBeLessThan(max!);
    }

    expect(res.nextState.characters.pc_fighter?.featureUses?.second_wind?.current).toBe(
      state.characters.pc_fighter?.featureUses?.second_wind?.max,
    );
    expect(res.nextState.characters.pc_bard?.featureUses?.bardic_inspiration?.current).toBe(
      state.characters.pc_bard?.featureUses?.bardic_inspiration?.max,
    );
    expect(res.nextState.characters.pc_wizard?.featureUses?.arcane_recovery?.current).toBe(
      state.characters.pc_wizard?.featureUses?.arcane_recovery?.max,
    );
  });

  it('mantiene el guard WRONG_MODE del descanso corto en modo Manual (no regresión)', () => {
    const ctx = makeCtx('party-manual');
    const party = buildParty();
    const fighter = party.characters.pc_fighter!;
    const state: GameState = {
      ...party,
      characters: {
        ...party.characters,
        pc_fighter: {
          ...withFeatureUses(fighter, { second_wind: 1 }),
          hp: { current: 1, max: fighter.hp.max, temp: 0 },
          rollAuthority: 'player-declared',
        },
      },
    };

    const shortRes = resolvePartyRest(state, { sceneId: state.sceneId, restType: 'short' }, ctx);
    expect(shortRes.ok).toBe(false);
    if (!shortRes.ok) {
      expect(shortRes.code).toBe('WRONG_MODE');
      expect(shortRes.messageEs).toContain('pc_fighter');
    }

    // El descanso largo no tiene guard Manual y sí restaura los usos.
    const longRes = resolvePartyRest(state, { sceneId: state.sceneId, restType: 'long' }, ctx);
    expect(longRes.ok).toBe(true);
    if (!longRes.ok) return;
    expect(
      (longRes.event.stateDelta.featureUseChanges ?? []).some(
        (c) => c.actorId === 'pc_fighter' && c.featureId === 'second_wind',
      ),
    ).toBe(true);
    expect(longRes.nextState.characters.pc_fighter?.featureUses?.second_wind?.current).toBe(2);
  });
});

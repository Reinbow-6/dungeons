import { describe, expect, it } from 'vitest';
import {
  buildCustomCharacter,
  createAguasQuietasInitialState,
  reduceEvents,
  resolveDamageRoll,
  resolveInitiativeRoll,
  resolveInvestigate,
  resolveSave,
  startCombat,
  type ActiveEffect,
  type Character,
  type GameState,
  type Rng,
} from '../src/index.js';

/** RNG determinista: `nextInt` consume la secuencia provista. */
function makeFixedContext(sequence: number[]) {
  let cursor = 0;
  let idCounter = 0;
  const rng: Rng = {
    next: () => 0.5,
    nextInt: (min, max) => {
      const value = sequence[cursor] ?? min;
      cursor += 1;
      if (value < min || value > max) {
        throw new Error(`Fixed RNG value ${value} out of bounds [${min}, ${max}]`);
      }
      return value;
    },
  };
  return {
    rng,
    createId: () => `dmg_${++idCounter}`,
    now: () => '2026-12-13T00:00:00.000Z',
  };
}

function makeFiveEFullState(): GameState {
  return createAguasQuietasInitialState({ ruleset: '5e-full' });
}

function hexEffect(targetId: string): ActiveEffect {
  return {
    id: 'eff_hex_1',
    slug: 'hex',
    labelEs: 'Maleficio (Marca del cazador)',
    sourceActorId: 'pc_kael',
    concentrationSpell: 'Marca del cazador',
    durationRounds: 10,
    remainingRounds: 10,
    modifiers: [],
  };
}

describe('resolveDamageRoll: concentración, 0 PG y salvaciones contra la muerte (5e-full)', () => {
  it('al romperse la concentración purga los efectos del conjuro y sus condiciones ligadas', () => {
    const base = makeFiveEFullState();
    const kael = base.characters.pc_kael!;
    const ally: Character = {
      ...kael,
      id: 'pc_ally',
      name: 'Sera de Oakhaven',
      conditions: ['restrained'],
      activeEffects: [
        {
          ...hexEffect('pc_ally'),
          id: 'eff_hex_ally',
          linkedCondition: 'restrained',
        },
      ],
    };
    const state: GameState = {
      ...base,
      characters: {
        pc_kael: {
          ...kael,
          concentratingOn: 'Marca del cazador',
          activeEffects: [hexEffect('pc_kael')],
        },
        pc_ally: ally,
      },
    };

    // 1d8+2 declarado 8 => 10 de daño (11 -> 1 PG). Save CON: d20=3 (+1) = 4 < CD 10.
    const res = resolveDamageRoll(
      state,
      {
        sceneId: 'escena_01_orilla',
        sourceActorId: 'trap',
        targetActorId: 'pc_kael',
        diceExpression: '1d8+2',
        declared: { dieResults: [8] },
      },
      makeFixedContext([3]),
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.hpBefore).toBe(11);
    expect(res.hpAfter).toBe(1);
    expect(res.concentrationCheck?.maintained).toBe(false);

    const removed = res.event.stateDelta.effectsRemoved ?? [];
    expect(removed.map((r) => r.effectId).sort()).toEqual([
      'eff_hex_1',
      'eff_hex_ally',
    ]);
    expect(res.event.stateDelta.conditionsRemoved).toEqual([
      { actorId: 'pc_ally', condition: 'restrained' },
    ]);
    expect(res.event.stateDelta.concentrationChanges).toEqual([
      { actorId: 'pc_kael', before: 'Marca del cazador', after: null },
    ]);
    // A 1 PG no cae: sin inconsciencia ni salvaciones de muerte.
    expect(res.event.stateDelta.conditionsAdded).toBeUndefined();
    expect(res.event.stateDelta.deathSaveChanges).toBeUndefined();

    expect(res.nextState.characters.pc_kael!.concentratingOn).toBeNull();
    expect(res.nextState.characters.pc_kael!.activeEffects ?? []).toEqual([]);
    expect(res.nextState.characters.pc_ally!.activeEffects ?? []).toEqual([]);
    expect(res.nextState.characters.pc_ally!.conditions).toEqual([]);

    // El replay del evento reconstruye exactamente el nextState.
    expect(reduceEvents(state, [res.event])).toEqual(res.nextState);
  });

  it('al caer a 0 PG agrega inconsciente y resetea los contadores de muerte', () => {
    const base = makeFiveEFullState();
    const state: GameState = {
      ...base,
      characters: {
        pc_kael: {
          ...base.characters.pc_kael!,
          deathSaves: { successes: 1, failures: 1, stable: false },
        },
      },
    };

    const res = resolveDamageRoll(
      state,
      {
        sceneId: 'escena_01_orilla',
        sourceActorId: 'trap',
        targetActorId: 'pc_kael',
        diceExpression: '1d12',
        declared: { dieResults: [12] },
      },
      makeFixedContext([]),
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.hpAfter).toBe(0);
    expect(res.event.stateDelta.conditionsAdded).toEqual([
      { actorId: 'pc_kael', condition: 'unconscious' },
    ]);
    expect(res.event.stateDelta.deathSaveChanges).toEqual([
      {
        actorId: 'pc_kael',
        before: { successes: 1, failures: 1, stable: false },
        after: { successes: 0, failures: 0, stable: false },
      },
    ]);

    expect(res.nextState.characters.pc_kael!.hp.current).toBe(0);
    expect(res.nextState.characters.pc_kael!.conditions).toEqual(['unconscious']);
    expect(res.nextState.characters.pc_kael!.deathSaves).toEqual({
      successes: 0,
      failures: 0,
      stable: false,
    });

    expect(reduceEvents(state, [res.event])).toEqual(res.nextState);
  });

  it('recibir daño estando a 0 PG suma un fallo de muerte (tope 3) sin duplicar inconsciente', () => {
    const base = makeFiveEFullState();
    const state: GameState = {
      ...base,
      characters: {
        pc_kael: {
          ...base.characters.pc_kael!,
          hp: { current: 0, max: 11, temp: 0 },
          conditions: ['unconscious'],
          deathSaves: { successes: 1, failures: 1, stable: false },
        },
      },
    };

    const res = resolveDamageRoll(
      state,
      {
        sceneId: 'escena_01_orilla',
        sourceActorId: 'trap',
        targetActorId: 'pc_kael',
        diceExpression: '1d4',
        declared: { dieResults: [4] },
      },
      makeFixedContext([]),
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.hpBefore).toBe(0);
    expect(res.hpAfter).toBe(0);
    expect(res.event.stateDelta.conditionsAdded).toBeUndefined();
    expect(res.event.stateDelta.deathSaveChanges).toEqual([
      {
        actorId: 'pc_kael',
        before: { successes: 1, failures: 1, stable: false },
        after: { successes: 1, failures: 2, stable: false },
      },
    ]);
    expect(res.nextState.characters.pc_kael!.conditions).toEqual(['unconscious']);

    // Tercer golpe sobre el mismo PJ moribundo: el contador queda topeado en 3.
    const third = resolveDamageRoll(
      res.nextState,
      {
        sceneId: 'escena_01_orilla',
        sourceActorId: 'trap',
        targetActorId: 'pc_kael',
        diceExpression: '1d4',
        declared: { dieResults: [4] },
      },
      makeFixedContext([]),
    );
    expect(third.ok).toBe(true);
    if (!third.ok) return;
    expect(third.nextState.characters.pc_kael!.deathSaves?.failures).toBe(3);
  });

  it('en 5e-lite no aplica inconsciencia ni salvaciones de muerte a 0 PG', () => {
    const base = createAguasQuietasInitialState(); // 5e-lite por defecto
    const res = resolveDamageRoll(
      base,
      {
        sceneId: 'escena_01_orilla',
        sourceActorId: 'trap',
        targetActorId: 'pc_kael',
        diceExpression: '1d12',
        declared: { dieResults: [12] },
      },
      makeFixedContext([]),
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.hpAfter).toBe(0);
    expect(res.event.stateDelta.conditionsAdded).toBeUndefined();
    expect(res.event.stateDelta.deathSaveChanges).toBeUndefined();
    expect(res.nextState.characters.pc_kael!.conditions).toEqual([]);
  });
});

describe('resolveSave: autoridad por campo (authority.savingThrows)', () => {
  function stateWithPaperSaves(rollAuthority: 'engine-rolled' | 'player-declared'): GameState {
    const base = makeFiveEFullState();
    const kael = base.characters.pc_kael!;
    return {
      ...base,
      characters: {
        pc_kael: {
          ...kael,
          authority: { ...kael.authority, savingThrows: 'player' },
          rollAuthority,
        },
      },
    };
  }

  it('rechaza con WRONG_MODE una salvación del motor si la hoja física manda en savingThrows', () => {
    const state = stateWithPaperSaves('engine-rolled');
    const res = resolveSave(
      state,
      { sceneId: 'escena_01_orilla', actorId: 'pc_kael', ability: 'dex', dc: 12 },
      makeFixedContext([12]),
    );

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('WRONG_MODE');
      expect(res.messageEs).toContain('jugador');
      expect(res.messageEs).toContain('declare_check');
    }
  });

  it('acepta la salvación declarada cuando el jugador declara la tirada', () => {
    const state = stateWithPaperSaves('player-declared');
    const res = resolveSave(
      state,
      {
        sceneId: 'escena_01_orilla',
        actorId: 'pc_kael',
        ability: 'dex',
        dc: 12,
        declared: { dieResults: [10] },
      },
      makeFixedContext([]),
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.naturalRoll).toBe(10);
    // DEX 16 (+3) + competencia (+2) = +5 => 15 contra CD 12.
    expect(res.modifier).toBe(5);
    expect(res.total).toBe(15);
    expect(res.success).toBe(true);
    expect(res.event.source).toBe('player-declared');
  });

  it('con savingThrows="player" el total declarado se valida por plausibilidad física, no por igualdad exacta', () => {
    const state = stateWithPaperSaves('player-declared');
    const res = resolveSave(
      state,
      {
        sceneId: 'escena_01_orilla',
        actorId: 'pc_kael',
        ability: 'dex',
        dc: 12,
        declared: { dieResults: [10], declaredTotal: 17 },
      },
      makeFixedContext([]),
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // La hoja física manda: 17 se acepta aunque el motor calculase 15.
    expect(res.total).toBe(17);
    expect(res.success).toBe(true);

    const impossible = resolveSave(
      state,
      {
        sceneId: 'escena_01_orilla',
        actorId: 'pc_kael',
        ability: 'dex',
        dc: 12,
        declared: { dieResults: [10], declaredTotal: 50 },
      },
      makeFixedContext([]),
    );
    expect(impossible.ok).toBe(false);
    if (!impossible.ok) {
      expect(impossible.code).toBe('INCOHERENT_TOTAL');
      expect(impossible.expectedRange).toEqual({ min: 5, max: 24 });
    }
  });

  it('sin la autoridad de campo en "player" el PJ engine-rolled sigue tirando con el motor', () => {
    const state = makeFiveEFullState();
    const res = resolveSave(
      state,
      { sceneId: 'escena_01_orilla', actorId: 'pc_kael', ability: 'dex', dc: 12 },
      makeFixedContext([12]),
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.naturalRoll).toBe(12);
    expect(res.event.source).toBe('engine');
  });
});

describe('resolveInvestigate (autoFailSightChecks) & resolveInitiativeRoll (tie-breakers + round 1 turnIndex)', () => {
  it('auto-fails perception investigate checks when blinded/unconscious in both digital and declared modes', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const blindedDigital: GameState = {
      ...base,
      characters: {
        pc_kael: {
          ...base.characters.pc_kael!,
          conditions: ['blinded'],
        },
      },
    };
    const resDigital = resolveInvestigate(
      blindedDigital,
      { sceneId: 'escena_01_orilla', actorId: 'pc_kael', skill: 'perception' },
      makeFixedContext([20]),
    );
    expect(resDigital.ok).toBe(true);
    if (resDigital.ok) {
      expect(resDigital.autoFailed).toBe(true);
      expect(resDigital.total).toBe(0);
      expect(resDigital.unlockedClues).toEqual([]);
      expect(resDigital.event.dieResults).toEqual([]);
    }

    const blindedHybrid: GameState = {
      ...base,
      characters: {
        pc_kael: {
          ...base.characters.pc_kael!,
          rollAuthority: 'player-declared',
          conditions: ['unconscious'],
        },
      },
    };
    const resHybrid = resolveInvestigate(
      blindedHybrid,
      {
        sceneId: 'escena_01_orilla',
        actorId: 'pc_kael',
        skill: 'perception',
        declared: { dieResults: [20], declaredTotal: 25 },
      },
      makeFixedContext([]),
    );
    expect(resHybrid.ok).toBe(true);
    if (resHybrid.ok) {
      expect(resHybrid.autoFailed).toBe(true);
      expect(resHybrid.total).toBe(0);
      expect(resHybrid.unlockedClues).toEqual([]);
    }

    // Investigation (non-perception) while blinded still resolves normally
    const resInvestigation = resolveInvestigate(
      blindedDigital,
      {
        sceneId: 'escena_01_orilla',
        actorId: 'pc_kael',
        skill: 'investigation',
      },
      makeFixedContext([20]),
    );
    expect(resInvestigation.ok).toBe(true);
    if (resInvestigation.ok) {
      expect(resInvestigation.autoFailed).toBeUndefined();
      expect(resInvestigation.total).toBeGreaterThan(0);
    }
  });

  it('sorts resolveInitiativeRoll with PC-before-enemy tie-breaker and sets round-1 turnIndex to first eligible combatant', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const ally = buildCustomCharacter({
      id: 'pc_lyra',
      name: 'Lyra',
      speciesId: 'human',
      classId: 'rogue',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 8, dex: 10, con: 14, int: 12, wis: 13, cha: 15 },
      backgroundBonuses: { cha: 2, con: 1 },
      chosenSkills: ['stealth', 'acrobatics', 'perception', 'deception'],
    });
    if (!ally.ok) throw new Error(ally.messageEs);

    const stateWithTwoPcs: GameState = {
      ...base,
      characters: {
        pc_kael: { ...base.characters.pc_kael!, rollAuthority: 'player-declared' },
        pc_lyra: { ...ally.character, rollAuthority: 'player-declared' },
      },
    };

    // Start combat: kael placeholder=1, lyra placeholder=1, goblin rolls 12 -> goblin starts at turnIndex 0
    const started = startCombat(
      stateWithTwoPcs,
      {
        sceneId: 'escena_01_orilla',
        enemies: [
          {
            id: 'goblin_1',
            name: 'Trasgo',
            hp: 7,
            ac: 13,
            dexMod: 2,
            attacks: [
              {
                id: 'scimitar',
                nameEs: 'Cimitarra',
                attackBonus: 4,
                damageDice: '1d6+2',
                damageType: 'slashing',
              },
            ],
          },
        ],
      },
      makeFixedContext([10]), // goblin: 10 + 2 = 12
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    // Kael declares nat 10 + dexMod(+2) = 12 (ties goblin's 12): PC must sort before enemy, and turnIndex becomes 0
    const kaelInit = resolveInitiativeRoll(
      started.nextState,
      {
        sceneId: 'escena_01_orilla',
        actorId: 'pc_kael',
        declared: { dieResults: [10] },
      },
      makeFixedContext([]),
    );
    expect(kaelInit.ok).toBe(true);
    if (!kaelInit.ok) return;
    const combatAfterKael = kaelInit.nextState.combat!;
    expect(combatAfterKael.combatants[0]!.id).toBe('pc_kael');
    expect(combatAfterKael.turnIndex).toBe(0);

    // Lyra declares nat 18 + dexMod(0) = 18: Lyra becomes first and round-1 turnIndex stays 0 (Lyra's turn)
    const lyraInit = resolveInitiativeRoll(
      kaelInit.nextState,
      {
        sceneId: 'escena_01_orilla',
        actorId: 'pc_lyra',
        declared: { dieResults: [18] },
      },
      makeFixedContext([]),
    );
    expect(lyraInit.ok).toBe(true);
    if (!lyraInit.ok) return;
    const combatAfterLyra = lyraInit.nextState.combat!;
    expect(combatAfterLyra.combatants[0]!.id).toBe('pc_lyra');
    expect(combatAfterLyra.turnIndex).toBe(0);
  });
});

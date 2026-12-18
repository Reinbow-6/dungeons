import { describe, expect, it } from 'vitest';
import {
  advanceCombatTurn,
  createAguasQuietasInitialState,
  createDefaultAuthority,
  resolveCastSpell,
  resolveCombatAttack,
  resolveHeal,
  type Character,
  type GameState,
  type Rng,
} from '../src/index.js';

function makeFixedRng(sequence: number[]): Rng {
  let cursor = 0;
  return {
    next: () => 0.5,
    nextInt: (min: number, max: number) => {
      const value = sequence[cursor] ?? min;
      cursor += 1;
      if (value < min || value > max) {
        throw new Error(`Fixed RNG value ${value} out of bounds [${min}, ${max}]`);
      }
      return value;
    },
  };
}

function makeFixedCtx(sequence: number[]) {
  let counter = 0;
  return {
    rng: makeFixedRng(sequence),
    createId: () => `evt_${++counter}`,
    now: () => '2026-12-18T12:00:00.000Z',
  };
}

const CASTER_SPELLS = [
  'eldritch-blast',
  'chill-touch',
  'sleep',
  'aid',
  'divine-smite',
  'cure-wounds',
  'fire-bolt',
];

function makeCaster(
  id: string,
  name: string,
  opts: {
    level?: number;
    species?: string;
    speciesId?: Character['speciesId'];
    inventory?: Character['inventory'];
  } = {},
): Character {
  const level = opts.level ?? 1;
  return {
    id,
    name,
    species: opts.species ?? 'Humana',
    ...(opts.speciesId ? { speciesId: opts.speciesId } : {}),
    className: 'Clériga',
    level,
    abilities: { str: 12, dex: 12, con: 14, int: 10, wis: 16, cha: 14 },
    skillProficiencies: {},
    savingThrowProficiencies: ['wis', 'cha'],
    hp: { current: 24, max: 24, temp: 0 },
    ac: 16,
    speed: 30,
    conditions: [],
    exhaustionLevel: 0,
    inventory: opts.inventory ?? [],
    spellSlots: {
      '1': { current: 6, max: 6 },
      '2': { current: 3, max: 3 },
      '3': { current: 2, max: 2 },
      '9': { current: 1, max: 1 },
    },
    spellcastingAbility: 'wis',
    knownSpells: [...CASTER_SPELLS],
    hitDice: { die: 'd8', current: level, max: level },
    concentratingOn: null,
    authority: createDefaultAuthority('digital'),
    rollAuthority: 'engine-rolled',
  };
}

function makeTarget(
  id: string,
  name: string,
  overrides: Partial<Character> = {},
): Character {
  return {
    id,
    name,
    species: 'Humano',
    className: 'Guerrero',
    level: 1,
    // Habilidades 10 y sin competencias: salvaciones con modificador +0 deterministas.
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    skillProficiencies: {},
    savingThrowProficiencies: [],
    hp: { current: 40, max: 40, temp: 0 },
    ac: 15,
    speed: 30,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [],
    spellSlots: {},
    concentratingOn: null,
    authority: createDefaultAuthority('digital'),
    rollAuthority: 'engine-rolled',
    ...overrides,
  };
}

function makeState(options: {
  casterLevel?: number;
  casterInventory?: Character['inventory'];
  kaelOverrides?: Partial<Character>;
  miraOverrides?: Partial<Character>;
} = {}): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp_rul03',
    sessionId: 'sess_rul03',
    ruleset: '5e-full',
  });
  return {
    ...base,
    characters: {
      pc_seraphina: makeCaster('pc_seraphina', 'Seraphina Voss', {
        level: options.casterLevel ?? 1,
        inventory: options.casterInventory,
      }),
      pc_kael: makeTarget('pc_kael', 'Kael', options.kaelOverrides),
      pc_mira: makeTarget('pc_mira', 'Mira Salcedo', {
        hp: { current: 25, max: 30, temp: 0 },
        ...(options.miraOverrides ?? {}),
      }),
    },
  };
}

/** Estado con combate activo (turno de Seraphina salvo `turnIndex`). */
function makeCombatState(
  state: GameState,
  options: { turnIndex?: number; combatantIds?: string[] } = {},
): GameState {
  const ids = options.combatantIds ?? ['pc_seraphina', 'pc_kael'];
  const combatants = ids.map((id, index) => {
    const ch = state.characters[id]!;
    return {
      id,
      actorId: id,
      kind: 'pc' as const,
      name: ch.name,
      initiative: 20 - index * 5,
      hp: { current: ch.hp.current, max: ch.hp.max },
      ac: ch.ac,
      attacks: [],
      vulnerabilities: [],
      immunities: [],
      defeated: false,
    };
  });
  return {
    ...state,
    combat: {
      active: true,
      round: 1,
      turnIndex: options.turnIndex ?? 0,
      combatants,
    },
  };
}

function withoutKnownSpells(state: GameState): GameState {
  const { knownSpells: _knownSpells, ...caster } = state.characters.pc_seraphina!;
  return {
    ...state,
    characters: { ...state.characters, pc_seraphina: caster as Character },
  };
}

describe('RUL-03 · conjuros fuera de CORE_SPELLS_521 sin metadatos inventados', () => {
  it('rechaza un conjuro con daño pero sin ataque ni salvación declarados (no asume DES)', () => {
    const state = makeState();
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'acid-arrow',
        targetId: 'pc_kael',
        spellMetaFallback: {
          id: 'acid-arrow',
          nameEs: 'Flecha ácida',
          level: 2,
          concentration: false,
          damageDice: '4d4',
          damageType: 'acid',
        },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe('UNSUPPORTED_SPELL_METADATA');
    expect(res.messageEs).toMatch(/no adivina/i);
  });

  it('rechaza salvación + daño si no se declara halfOnSave (ya no lo deriva del nivel)', () => {
    const state = makeState();
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'guiding-flame',
        targetId: 'pc_kael',
        spellMetaFallback: {
          id: 'guiding-flame',
          nameEs: 'Llama guiadora',
          level: 1,
          concentration: false,
          saveAbility: 'dex',
          damageDice: '2d6',
          damageType: 'fire',
        },
      },
      makeFixedCtx([5]),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe('UNSUPPORTED_SPELL_METADATA');
    expect(res.messageEs).toMatch(/halfOnSave/);
  });

  it('acepta salvación + daño con metadatos explícitos y aplica mitad en éxito y completo en fallo', () => {
    const fallback = {
      id: 'embers',
      nameEs: 'Brasas',
      level: 2,
      concentration: false,
      saveAbility: 'dex' as const,
      damageDice: '4d4',
      damageType: 'fire',
      halfOnSave: true,
    };
    // Salvación superada (d20=20 + 0 vs CD 13) => mitad de 16 = 8.
    const savedState = withoutKnownSpells(makeState());
    const saved = resolveCastSpell(
      savedState,
      {
        sceneId: savedState.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'embers',
        targetId: 'pc_kael',
        slotLevel: 2,
        declared: { effectDieResults: [4, 4, 4, 4] },
        spellMetaFallback: fallback,
      },
      makeFixedCtx([20]),
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.savingThrow?.ability).toBe('dex');
    expect(saved.savingThrow?.saved).toBe(true);
    expect(saved.damageApplied).toBe(8);

    // Salvación fallida (d20=2) => daño completo 16.
    const state2 = withoutKnownSpells(makeState());
    const failed = resolveCastSpell(
      state2,
      {
        sceneId: state2.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'embers',
        targetId: 'pc_kael',
        slotLevel: 2,
        declared: { effectDieResults: [4, 4, 4, 4] },
        spellMetaFallback: fallback,
      },
      makeFixedCtx([2]),
    );
    expect(failed.ok).toBe(true);
    if (!failed.ok) return;
    expect(failed.savingThrow?.saved).toBe(false);
    expect(failed.damageApplied).toBe(16);
  });

  it('sigue resolviendo conjuros de ataque fuera del catálogo con attackType explícito', () => {
    const state = withoutKnownSpells(makeState());
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'chaos-bolt',
        targetId: 'pc_kael',
        declared: { attackDieResults: [15], effectDieResults: [3, 3] },
        spellMetaFallback: {
          id: 'chaos-bolt',
          nameEs: 'Rayo caótico',
          level: 1,
          concentration: false,
          attackType: 'ranged',
          damageDice: '2d8',
          damageType: 'force',
        },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.attackRoll?.hit).toBe(true);
    expect(res.damageApplied).toBe(6);
  });
});

describe('RUL-03 · aid (SRD 5.2.1)', () => {
  it('suma +5 (+5 por espacio extra) a PG máximos y actuales de hasta 3 objetivos elegidos', () => {
    const state = makeState({
      casterLevel: 3,
      kaelOverrides: { hp: { current: 30, max: 40, temp: 0 } },
    });
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'aid',
        targetIds: ['pc_kael', 'pc_mira'],
        slotLevel: 3,
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.aidApplied).toEqual([
      {
        targetId: 'pc_kael',
        targetName: 'Kael',
        hpMaxBefore: 40,
        hpMaxAfter: 50,
        hpBefore: 30,
        hpAfter: 40,
      },
      {
        targetId: 'pc_mira',
        targetName: 'Mira Salcedo',
        hpMaxBefore: 30,
        hpMaxAfter: 40,
        hpBefore: 25,
        hpAfter: 35,
      },
    ]);
    const kael = res.nextState.characters.pc_kael!;
    expect(kael.hp).toEqual({ current: 40, max: 50, temp: 0 });
    expect(kael.activeEffects?.some((e) => e.slug === 'spell:aid')).toBe(true);
    const mira = res.nextState.characters.pc_mira!;
    expect(mira.hp).toEqual({ current: 35, max: 40, temp: 0 });
    // Espacio de nivel 3 consumido.
    expect(res.nextState.characters.pc_seraphina!.spellSlots['3']?.current).toBe(1);
    expect(res.slotLevelUsed).toBe(3);
  });

  it('sin objetivo usa al lanzador; +5 a PG máx. y actuales en espacio de nivel 2', () => {
    const state = makeState();
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'aid',
        slotLevel: 2,
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.aidApplied).toHaveLength(1);
    const caster = res.nextState.characters.pc_seraphina!;
    expect(caster.hp).toEqual({ current: 29, max: 29, temp: 0 });
  });

  it('rechaza objetivos repetidos y más de 3 objetivos', () => {
    const state = makeState();
    const dup = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'aid',
        targetIds: ['pc_kael', 'pc_kael'],
        slotLevel: 2,
      },
      makeFixedCtx([]),
    );
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.code).toBe('INVALID_INPUT');

    const tooMany = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'aid',
        targetIds: ['pc_kael', 'pc_mira', 'pc_kael', 'pc_mira'],
        slotLevel: 2,
      },
      makeFixedCtx([]),
    );
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.code).toBe('INVALID_INPUT');
  });

  it('en combate sincroniza el combatiente con el nuevo PG máximo y actual', () => {
    const state = makeCombatState(
      makeState({ kaelOverrides: { hp: { current: 30, max: 40, temp: 0 } } }),
    );
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'aid',
        targetId: 'pc_kael',
        slotLevel: 2,
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const kaelCombatant = res.nextState.combat?.combatants.find(
      (c) => c.id === 'pc_kael',
    );
    expect(kaelCombatant?.hp).toEqual({ current: 35, max: 45 });
    expect(res.nextState.characters.pc_kael?.hp).toEqual({
      current: 35,
      max: 45,
      temp: 0,
    });
  });
});

describe('RUL-03 · eldritch-blast (SRD 5.2.1)', () => {
  it('Nv. 1: un solo rayo de 1d10 con un ataque', () => {
    const state = makeState({ casterLevel: 1 });
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'eldritch-blast',
        targetId: 'pc_kael',
        declared: { attackDieResults: [15], effectDieResults: [6] },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.beamAttacks).toBeUndefined();
    expect(res.attackRoll?.hit).toBe(true);
    expect(res.damageDiceUsed).toBe('1d10');
    expect(res.damageApplied).toBe(6);
  });

  it('Nv. 5: dos rayos con tiradas de ataque separadas; sólo impactan los que aciertan', () => {
    const state = makeState({ casterLevel: 5 });
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'eldritch-blast',
        targetId: 'pc_kael',
        // Ataque de conjuro +6 vs CA 15: 10+6 impacta; 2+6 falla.
        declared: { attackDieResults: [10, 2], effectDieResults: [7] },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.beamAttacks).toHaveLength(2);
    expect(res.beamAttacks?.map((b) => b.hit)).toEqual([true, false]);
    expect(res.beamAttacks?.[0]?.total).toBe(16);
    expect(res.damageDiceUsed).toBe('1d10');
    expect(res.damageApplied).toBe(7);
  });

  it('Nv. 5: dos impactos suman 2d10 y un crítico duplica sólo los dados de ese rayo', () => {
    const bothState = makeState({ casterLevel: 5 });
    const both = resolveCastSpell(
      bothState,
      {
        sceneId: bothState.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'eldritch-blast',
        targetId: 'pc_kael',
        declared: { attackDieResults: [10, 9], effectDieResults: [3, 4] },
      },
      makeFixedCtx([]),
    );
    expect(both.ok).toBe(true);
    if (!both.ok) return;
    expect(both.beamAttacks?.map((b) => b.hit)).toEqual([true, true]);
    expect(both.damageDiceUsed).toBe('1d10 + 1d10');
    expect(both.damageApplied).toBe(7);

    const critState = makeState({ casterLevel: 5 });
    const crit = resolveCastSpell(
      critState,
      {
        sceneId: critState.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'eldritch-blast',
        targetId: 'pc_kael',
        declared: { attackDieResults: [20, 2], effectDieResults: [5, 5] },
      },
      makeFixedCtx([]),
    );
    expect(crit.ok).toBe(true);
    if (!crit.ok) return;
    expect(crit.beamAttacks?.[0]?.isCritical).toBe(true);
    expect(crit.beamAttacks?.[1]?.hit).toBe(false);
    expect(crit.damageDiceUsed).toBe('2d10');
    expect(crit.damageApplied).toBe(10);
  });

  it('Nv. 11 y Nv. 17: tres y cuatro rayos', () => {
    const state11 = makeState({ casterLevel: 11 });
    const lvl11 = resolveCastSpell(
      state11,
      {
        sceneId: state11.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'eldritch-blast',
        targetId: 'pc_kael',
        declared: {
          attackDieResults: [10, 10, 10],
          effectDieResults: [1, 2, 3],
        },
      },
      makeFixedCtx([]),
    );
    expect(lvl11.ok).toBe(true);
    if (!lvl11.ok) return;
    expect(lvl11.beamAttacks).toHaveLength(3);
    expect(lvl11.damageApplied).toBe(6);

    const state17 = makeState({ casterLevel: 17 });
    const lvl17 = resolveCastSpell(
      state17,
      {
        sceneId: state17.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'eldritch-blast',
        targetId: 'pc_kael',
        declared: {
          attackDieResults: [10, 10, 10, 10],
          effectDieResults: [1, 1, 1, 1],
        },
      },
      makeFixedCtx([]),
    );
    expect(lvl17.ok).toBe(true);
    if (!lvl17.ok) return;
    expect(lvl17.beamAttacks).toHaveLength(4);
    expect(lvl17.damageApplied).toBe(4);
  });

  it('valida la cantidad de dados de ataque declarados según la cantidad de rayos', () => {
    const state = makeState({ casterLevel: 5 });
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'eldritch-blast',
        targetId: 'pc_kael',
        declared: { attackDieResults: [10], effectDieResults: [7] },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('DIE_OUT_OF_RANGE');
  });
});

describe('RUL-03 · chill-touch (SRD 5.2.1)', () => {
  it('al impactar aplica bloqueo de curación hasta el final del próximo turno del lanzador', () => {
    const state = makeState();
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'chill-touch',
        targetId: 'pc_kael',
        declared: { attackDieResults: [15], effectDieResults: [5] },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.attackRoll?.hit).toBe(true);
    expect(res.damageApplied).toBe(5);
    const effect = res.nextState.characters.pc_kael?.activeEffects?.find(
      (e) => e.slug === 'spell:chill-touch',
    );
    expect(effect?.blocksHealing).toBe(true);
    expect(effect?.durationRounds).toBe(2);
    expect(effect?.remainingRounds).toBe(2);
    expect(effect?.expiryTiming).toBe('end_of_source_turn');
  });

  it('con Toque helado activo, curar heridas consume el espacio pero no recupera PG', () => {
    const state = makeState();
    const chilled = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'chill-touch',
        targetId: 'pc_kael',
        declared: { attackDieResults: [15], effectDieResults: [5] },
      },
      makeFixedCtx([]),
    );
    expect(chilled.ok).toBe(true);
    if (!chilled.ok) return;
    const hpBefore = chilled.nextState.characters.pc_kael!.hp.current;
    const heal = resolveCastSpell(
      chilled.nextState,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'cure-wounds',
        targetId: 'pc_kael',
        declared: { effectDieResults: [4, 4] },
      },
      makeFixedCtx([]),
    );
    expect(heal.ok).toBe(true);
    if (!heal.ok) return;
    expect(heal.healingBlocked).toBe(true);
    expect(heal.healingApplied).toBe(0);
    expect(heal.nextState.characters.pc_kael!.hp.current).toBe(hpBefore);
    // El espacio de conjuro se gastó igual.
    expect(heal.nextState.characters.pc_seraphina!.spellSlots['1']?.current).toBe(5);
  });

  it('con Toque helado activo, una poción de curación se rechaza con HEALING_BLOCKED', () => {
    const state = makeState({
      casterInventory: [
        { itemId: 'potion-of-healing', name: 'Poción de curación', quantity: 1 },
      ],
    });
    const chilled = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'chill-touch',
        targetId: 'pc_kael',
        declared: { attackDieResults: [15], effectDieResults: [5] },
      },
      makeFixedCtx([]),
    );
    expect(chilled.ok).toBe(true);
    if (!chilled.ok) return;
    const heal = resolveHeal(
      chilled.nextState,
      {
        sceneId: state.sceneId,
        actorId: 'pc_seraphina',
        targetId: 'pc_kael',
        source: 'potion',
        itemId: 'potion-of-healing',
        reason: 'Beber poción',
      },
      makeFixedCtx([]),
    );
    expect(heal.ok).toBe(false);
    if (heal.ok) return;
    expect(heal.code).toBe('HEALING_BLOCKED');
    expect(chilled.nextState.characters.pc_seraphina?.inventory[0]?.quantity).toBe(1);
  });
});

describe('RUL-03 · sleep (SRD 5.2.1)', () => {
  function castSleep(options: { targetOverrides?: Partial<Character> } = {}) {
    const state = makeCombatState(
      makeState({ kaelOverrides: options.targetOverrides }),
    );
    const cast = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'sleep',
        targetId: 'pc_kael',
        declared: {},
      },
      // Salvación inicial de SAB: d20=3 + 0 vs CD 13 => falla.
      makeFixedCtx([3]),
    );
    return { state, cast };
  }

  it('fallo inicial: Incapacitado hasta el final de su próximo turno con salvación repetida pendiente', () => {
    const { cast } = castSleep();
    expect(cast.ok).toBe(true);
    if (!cast.ok) return;
    expect(cast.targetConditionApplied).toBe('incapacitated');
    const kael = cast.nextState.characters.pc_kael!;
    expect(kael.conditions).toContain('incapacitated');
    const effect = kael.activeEffects?.find((e) => e.slug === 'spell:sleep');
    expect(effect?.linkedCondition).toBe('incapacitated');
    expect(effect?.remainingRounds).toBe(1);
    expect(effect?.expiryTiming).toBe('end_of_owner_turn');
    expect(effect?.repeatSave).toEqual({
      ability: 'wis',
      dc: 13,
      failCondition: 'unconscious',
      failDurationRounds: 9,
    });
    expect(cast.nextState.characters.pc_seraphina?.concentratingOn).toBe('Dormir');
    // El combatiente clonado también queda incapacitado.
    const kaelCombatant = cast.nextState.combat?.combatants.find(
      (c) => c.id === 'pc_kael',
    );
    expect(kaelCombatant?.conditions).toContain('incapacitated');
  });

  it('al final del turno del objetivo repite SAB: si falla pasa a Inconsciente y sigue la concentración', () => {
    const { cast } = castSleep();
    expect(cast.ok).toBe(true);
    if (!cast.ok) return;

    const toKael = advanceCombatTurn(
      cast.nextState,
      { sceneId: cast.nextState.sceneId },
      makeFixedCtx([]),
    );
    expect(toKael.ok).toBe(true);
    if (!toKael.ok) return;
    expect(toKael.activeCombatant.id).toBe('pc_kael');
    expect(toKael.repeatSaves).toHaveLength(0);
    expect(toKael.nextState.characters.pc_kael?.conditions).toContain(
      'incapacitated',
    );

    const kaelTurnEnd = advanceCombatTurn(
      toKael.nextState,
      { sceneId: cast.nextState.sceneId },
      // Salvación repetida: d20=4 + 0 vs CD 13 => falla.
      makeFixedCtx([4]),
    );
    expect(kaelTurnEnd.ok).toBe(true);
    if (!kaelTurnEnd.ok) return;
    expect(kaelTurnEnd.repeatSaves).toEqual([
      {
        targetId: 'pc_kael',
        targetName: 'Kael',
        effectSlug: 'spell:sleep',
        ability: 'wis',
        dc: 13,
        naturalRoll: 4,
        modifier: 0,
        total: 4,
        saved: false,
        conditionApplied: 'unconscious',
      },
    ]);
    const kael = kaelTurnEnd.nextState.characters.pc_kael!;
    expect(kael.conditions).not.toContain('incapacitated');
    expect(kael.conditions).toContain('unconscious');
    const effect = kael.activeEffects?.find((e) => e.slug === 'spell:sleep');
    expect(effect?.linkedCondition).toBe('unconscious');
    expect(effect?.remainingRounds).toBe(9);
    expect(effect?.repeatSave).toBeUndefined();
    expect(
      kaelTurnEnd.nextState.characters.pc_seraphina?.concentratingOn,
    ).toBe('Dormir');
    // El evento registra las tiradas para auditoría.
    expect(
      (kaelTurnEnd.event.payload as { repeatSaves?: unknown[] }).repeatSaves,
    ).toHaveLength(1);
    const kaelCombatant = kaelTurnEnd.nextState.combat?.combatants.find(
      (c) => c.id === 'pc_kael',
    );
    expect(kaelCombatant?.conditions).not.toContain('incapacitated');
    expect(kaelCombatant?.conditions).toContain('unconscious');
  });

  it('si supera la salvación repetida, el conjuro termina y se libera la concentración', () => {
    const { cast } = castSleep();
    expect(cast.ok).toBe(true);
    if (!cast.ok) return;
    const toKael = advanceCombatTurn(
      cast.nextState,
      { sceneId: cast.nextState.sceneId },
      makeFixedCtx([]),
    );
    expect(toKael.ok).toBe(true);
    if (!toKael.ok) return;
    const kaelTurnEnd = advanceCombatTurn(
      toKael.nextState,
      { sceneId: cast.nextState.sceneId },
      // Salvación repetida superada: d20=18 vs CD 13.
      makeFixedCtx([18]),
    );
    expect(kaelTurnEnd.ok).toBe(true);
    if (!kaelTurnEnd.ok) return;
    expect(kaelTurnEnd.repeatSaves[0]?.saved).toBe(true);
    const kael = kaelTurnEnd.nextState.characters.pc_kael!;
    expect(kael.conditions).not.toContain('incapacitated');
    expect(kael.conditions).not.toContain('unconscious');
    expect(
      kael.activeEffects?.some((e) => e.slug === 'spell:sleep') ?? false,
    ).toBe(false);
    expect(
      kaelTurnEnd.nextState.characters.pc_seraphina?.concentratingOn,
    ).toBeNull();
  });

  it('recibir daño termina el conjuro sobre el objetivo dormido', () => {
    const { cast } = castSleep();
    expect(cast.ok).toBe(true);
    if (!cast.ok) return;
    // Devolvemos la Acción al lanzador (fixture) para que pueda atacar en la prueba.
    const baseState = cast.nextState;
    const forAttack: GameState = {
      ...baseState,
      combat: {
        ...baseState.combat!,
        combatants: baseState.combat!.combatants.map((c) =>
          c.id === 'pc_seraphina' ? { ...c, actionUsed: false } : c,
        ),
      },
    };
    const attack = resolveCombatAttack(
      forAttack,
      {
        sceneId: cast.nextState.sceneId,
        attackerId: 'pc_seraphina',
        targetId: 'pc_kael',
        attackId: 'unarmed',
        // Ataque +3 vs CA 15: 12+3=15 impacta; daño 1d4+1 con dado 2 = 3.
        declared: { attackDieResults: [12], damageDieResults: [2] },
      },
      makeFixedCtx([]),
    );
    expect(attack.ok).toBe(true);
    if (!attack.ok) return;
    expect(attack.hit).toBe(true);
    expect(attack.damageApplied).toBeGreaterThan(0);
    const kael = attack.nextState.characters.pc_kael!;
    expect(kael.conditions).not.toContain('incapacitated');
    expect(kael.conditions).not.toContain('unconscious');
    expect(
      kael.activeEffects?.some((e) => e.slug === 'spell:sleep') ?? false,
    ).toBe(false);
  });

  it('las criaturas que no duermen (elfos) superan automáticamente la salvación inicial', () => {
    const state = makeCombatState(
      makeState({
        kaelOverrides: { species: 'Elfo', speciesId: 'elf' },
      }),
    );
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'sleep',
        targetId: 'pc_kael',
        declared: {},
      },
      // Con d20=1 igual debería superar por ser elfo.
      makeFixedCtx([1]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.savingThrow?.saved).toBe(true);
    const kael = res.nextState.characters.pc_kael!;
    expect(kael.conditions).not.toContain('incapacitated');
    expect(
      kael.activeEffects?.some((e) => e.slug === 'spell:sleep') ?? false,
    ).toBe(false);
  });
});

describe('RUL-03 · divine-smite (SRD 5.2.1)', () => {
  it('exige un impacto cuerpo a cuerpo inmediatamente anterior', () => {
    const noCombat = makeState();
    const outside = resolveCastSpell(
      noCombat,
      {
        sceneId: noCombat.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'divine-smite',
        targetId: 'pc_kael',
        declared: { effectDieResults: [3, 5] },
      },
      makeFixedCtx([]),
    );
    expect(outside.ok).toBe(false);
    if (!outside.ok) expect(outside.code).toBe('SMITE_REQUIRES_MELEE_HIT');

    const combat = makeCombatState(makeState());
    const inCombat = resolveCastSpell(
      combat,
      {
        sceneId: combat.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'divine-smite',
        targetId: 'pc_kael',
        declared: { effectDieResults: [3, 5] },
      },
      makeFixedCtx([]),
    );
    expect(inCombat.ok).toBe(false);
    if (!inCombat.ok) expect(inCombat.code).toBe('SMITE_REQUIRES_MELEE_HIT');
  });

  it('un impacto a distancia no habilita Castigo divino', () => {
    const state = makeCombatState(
      makeState({
        casterInventory: [
          { itemId: 'shortbow', name: 'Arco corto', quantity: 1, equipped: true },
        ],
      }),
    );
    const attack = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_seraphina',
        targetId: 'pc_kael',
        attackId: 'shortbow',
        declared: { attackDieResults: [15], damageDieResults: [3] },
      },
      makeFixedCtx([]),
    );
    expect(attack.ok).toBe(true);
    if (!attack.ok) return;
    expect(attack.hit).toBe(true);
    const smite = resolveCastSpell(
      attack.nextState,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'divine-smite',
        targetId: 'pc_kael',
        declared: { effectDieResults: [3, 5] },
      },
      makeFixedCtx([]),
    );
    expect(smite.ok).toBe(false);
    if (!smite.ok) expect(smite.code).toBe('SMITE_REQUIRES_MELEE_HIT');
  });

  it('tras impactar cuerpo a cuerpo se lanza como Acción Adicional, consume el espacio y suma 2d8 radiantes', () => {
    const state = makeCombatState(
      makeState({
        casterInventory: [
          { itemId: 'mace', name: 'Maza', quantity: 1, equipped: true },
        ],
        kaelOverrides: { hp: { current: 40, max: 40, temp: 0 } },
      }),
    );
    const attack = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_seraphina',
        targetId: 'pc_kael',
        attackId: 'mace',
        // Ataque +3 vs CA 15: 12+3=15 impacta; daño 1d6+1 con dado 4 = 5.
        declared: { attackDieResults: [12], damageDieResults: [4] },
      },
      makeFixedCtx([]),
    );
    expect(attack.ok).toBe(true);
    if (!attack.ok) return;
    expect(attack.hit).toBe(true);
    expect(attack.nextState.characters.pc_kael?.hp.current).toBe(35);

    const smite = resolveCastSpell(
      attack.nextState,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'divine-smite',
        targetId: 'pc_kael',
        declared: { effectDieResults: [3, 5] },
      },
      makeFixedCtx([]),
    );
    expect(smite.ok).toBe(true);
    if (!smite.ok) return;
    expect(smite.kind).toBe('auto_hit');
    expect(smite.damageDiceUsed).toBe('2d8');
    expect(smite.damageApplied).toBe(8);
    expect(smite.damageType).toBe('radiant');
    const caster = smite.nextState.characters.pc_seraphina!;
    expect(caster.spellSlots['1']?.current).toBe(5);
    expect(smite.nextState.characters.pc_kael?.hp.current).toBe(27);
    const casterCombatant = smite.nextState.combat?.combatants.find(
      (c) => c.id === 'pc_seraphina',
    );
    expect(casterCombatant?.bonusActionUsed).toBe(true);
    expect(casterCombatant?.lastMeleeHitTargetId).toBeUndefined();
  });
});

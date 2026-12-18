import { describe, expect, it } from 'vitest';
import {
  createAguasQuietasInitialState,
  createDefaultAuthority,
  resolveCastSpell,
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
    now: () => '2026-12-13T12:00:00.000Z',
  };
}

const CASTER_SPELLS = [
  'hex',
  'bless',
  'entangle',
  'divine-smite',
  'chill-touch',
  'fire-bolt',
  'hold-person',
];

function makeCaster(id: string, name: string): Character {
  return {
    id,
    name,
    species: 'Humana',
    className: 'Clériga',
    level: 1,
    abilities: { str: 12, dex: 12, con: 14, int: 10, wis: 16, cha: 14 },
    skillProficiencies: {},
    savingThrowProficiencies: ['wis', 'cha'],
    hp: { current: 18, max: 18, temp: 0 },
    ac: 16,
    speed: 30,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [],
    spellSlots: {
      '1': { current: 6, max: 6 },
      '2': { current: 2, max: 2 },
      '3': { current: 1, max: 1 },
      '9': { current: 1, max: 1 },
    },
    spellcastingAbility: 'wis',
    knownSpells: [...CASTER_SPELLS],
    hitDice: { die: 'd8', current: 1, max: 1 },
    concentratingOn: null,
    authority: createDefaultAuthority('digital'),
    rollAuthority: 'engine-rolled',
  };
}

function makeState(options: { kaelConditions?: Character['conditions'] } = {}): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp_audit_spells',
    sessionId: 'sess_audit_spells',
    ruleset: '5e-full',
  });

  const kael = base.characters.pc_kael!;
  const targetKael: Character = {
    ...kael,
    hp: { current: 40, max: 40, temp: 0 },
    ac: 15,
    conditions: options.kaelConditions ?? [],
  };

  return {
    ...base,
    characters: {
      pc_seraphina: makeCaster('pc_seraphina', 'Seraphina Voss'),
      pc_mira: makeCaster('pc_mira', 'Mira Salcedo'),
      pc_kael: targetKael,
    },
  };
}

describe('C1 · upcast de divine-smite en el branch auto_hit', () => {
  const makeSmiteState = (): GameState => {
    const state = makeState();
    const caster = state.characters.pc_seraphina!;
    const target = state.characters.pc_kael!;
    return {
      ...state,
      combat: {
        active: true,
        round: 1,
        turnIndex: 0,
        combatants: [
          {
            id: 'pc_seraphina',
            actorId: 'pc_seraphina',
            kind: 'pc',
            name: caster.name,
            initiative: 20,
            hp: { current: caster.hp.current, max: caster.hp.max },
            ac: caster.ac,
            attacks: [],
            vulnerabilities: [],
            immunities: [],
            defeated: false,
            // SRD 5.2.1: Castigo divino exige un impacto cuerpo a cuerpo inmediato anterior.
            lastMeleeHitTargetId: 'pc_kael',
          },
          {
            id: 'pc_kael',
            actorId: 'pc_kael',
            kind: 'pc',
            name: target.name,
            initiative: 10,
            hp: { current: target.hp.current, max: target.hp.max },
            ac: target.ac,
            attacks: [],
            vulnerabilities: [],
            immunities: [],
            defeated: false,
          },
        ],
      },
    };
  };

  it('escala 2d8 base +1d8 por nivel de espacio (nivel 3 => 4d8)', () => {
    const state = makeSmiteState();
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'divine-smite',
        targetId: 'pc_kael',
        slotLevel: 3,
        declared: { effectDieResults: [4, 4, 4, 4] },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.damageDiceUsed).toBe('4d8');
    expect(res.damageRolls).toEqual([4, 4, 4, 4]);
    expect(res.damageApplied).toBe(16);
  });

  it('nivel 1 sigue siendo 2d8', () => {
    const state = makeSmiteState();
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'divine-smite',
        targetId: 'pc_kael',
        declared: { effectDieResults: [3, 5] },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.damageDiceUsed).toBe('2d8');
    expect(res.damageApplied).toBe(8);
  });

  it('SRD 5.2.1 sin tope legado 5.1: nivel 9 => 10d8', () => {
    const state = makeSmiteState();
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'divine-smite',
        targetId: 'pc_kael',
        slotLevel: 9,
        declared: { effectDieResults: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2] },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.damageDiceUsed).toBe('10d8');
    expect(res.damageRolls).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 2]);
    expect(res.damageApplied).toBe(20);
  });

  it('valida la cantidad de dados declarada contra la expresion TOTAL (nivel 3 con 3 dados => DIE_OUT_OF_RANGE)', () => {
    const state = makeSmiteState();
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'divine-smite',
        targetId: 'pc_kael',
        slotLevel: 3,
        declared: { effectDieResults: [4, 4, 4] },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe('DIE_OUT_OF_RANGE');
  });
});

describe('C2 · relanzar el mismo conjuro de concentracion purga el buff anterior', () => {
  it('hex sobre A y luego hex sobre B: A pierde el efecto y B lo recibe', () => {
    const state = makeState();
    const firstCast = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'hex',
        targetId: 'pc_kael',
      },
      makeFixedCtx([]),
    );
    expect(firstCast.ok).toBe(true);
    if (!firstCast.ok) return;

    const kaelEffect = firstCast.nextState.characters.pc_kael?.activeEffects?.[0];
    expect(kaelEffect?.slug).toBe('spell:hex');
    expect(firstCast.nextState.characters.pc_seraphina?.concentratingOn).toBe('Maleficio');

    const secondCast = resolveCastSpell(
      firstCast.nextState,
      {
        sceneId: firstCast.nextState.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'hex',
        targetId: 'pc_mira',
      },
      makeFixedCtx([]),
    );
    expect(secondCast.ok).toBe(true);
    if (!secondCast.ok) return;

    // El delta declara la purga del efecto viejo (objetivo A)...
    expect(secondCast.event.stateDelta.effectsRemoved).toEqual([
      { targetId: 'pc_kael', effectId: kaelEffect!.id },
    ]);
    // ...y el estado resultante no deja rastro huérfano en A.
    expect(secondCast.nextState.characters.pc_kael?.activeEffects ?? []).toHaveLength(0);
    expect(
      secondCast.nextState.characters.pc_mira?.activeEffects?.map((e) => e.slug),
    ).toEqual(['spell:hex']);
    // La concentración sigue (y sigue siendo el mismo conjuro, con cambio declarado).
    expect(secondCast.nextState.characters.pc_seraphina?.concentratingOn).toBe('Maleficio');
    expect(secondCast.event.stateDelta.concentrationChanges).toEqual([
      { actorId: 'pc_seraphina', before: 'Maleficio', after: 'Maleficio' },
    ]);
  });

  it('regresion: un conjuro de concentracion distinto tambien purga el anterior', () => {
    const state = makeState();
    const hexCast = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'hex',
        targetId: 'pc_kael',
      },
      makeFixedCtx([]),
    );
    expect(hexCast.ok).toBe(true);
    if (!hexCast.ok) return;
    const hexEffectId = hexCast.nextState.characters.pc_kael?.activeEffects?.[0]?.id;
    expect(hexEffectId).toBeTruthy();

    const blessCast = resolveCastSpell(
      hexCast.nextState,
      {
        sceneId: hexCast.nextState.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'bless',
        targetId: 'pc_kael',
      },
      makeFixedCtx([]),
    );
    expect(blessCast.ok).toBe(true);
    if (!blessCast.ok) return;

    expect(blessCast.event.stateDelta.effectsRemoved).toEqual([
      { targetId: 'pc_kael', effectId: hexEffectId! },
    ]);
    expect(
      blessCast.nextState.characters.pc_kael?.activeEffects?.map((e) => e.slug),
    ).toEqual(['spell:bless']);
    expect(blessCast.nextState.characters.pc_seraphina?.concentratingOn).toBe('Bendición');
  });
});

describe('C3 · entangle vincula la condicion restrained a la concentracion', () => {
  it('objetivo que falla la salvacion recibe ActiveEffect + restrained', () => {
    const state = makeState();
    // Salvación de FUE de Kael: d20=3 +1 = 4 < DC 13 => falla.
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'entangle',
        targetId: 'pc_kael',
        declared: {},
      },
      makeFixedCtx([3]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.targetConditionApplied).toBe('restrained');
    const kaelAfter = res.nextState.characters.pc_kael!;
    expect(kaelAfter.conditions).toContain('restrained');
    const effect = kaelAfter.activeEffects?.find((e) => e.slug === 'spell:entangle');
    expect(effect?.concentrationSpell).toBe('Enmarañar');
    expect(effect?.linkedCondition).toBe('restrained');
    expect(effect?.expiresOnCombatEnd).toBe(true);
    expect(res.nextState.characters.pc_seraphina?.concentratingOn).toBe('Enmarañar');
  });

  it('perder la concentracion por dano remueve el efecto Y la condicion restrained', () => {
    const state = makeState();
    const entangle = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'entangle',
        targetId: 'pc_kael',
      },
      makeFixedCtx([3]),
    );
    expect(entangle.ok).toBe(true);
    if (!entangle.ok) return;
    const entangledEffectId = entangle.nextState.characters.pc_kael?.activeEffects?.find(
      (e) => e.slug === 'spell:entangle',
    )?.id;
    expect(entangledEffectId).toBeTruthy();

    // Mira impacta a Seraphina con toque helado (1d10 necrótico declarado = 5) y
    // la salvación de CON de concentración falla (d20=2 +2 = 4 < DC 10).
    const breakCast = resolveCastSpell(
      entangle.nextState,
      {
        sceneId: entangle.nextState.sceneId,
        casterId: 'pc_mira',
        spellId: 'chill-touch',
        targetId: 'pc_seraphina',
        declared: { attackDieResults: [18], effectDieResults: [5] },
      },
      makeFixedCtx([2]),
    );
    expect(breakCast.ok).toBe(true);
    if (!breakCast.ok) return;

    expect(breakCast.nextState.characters.pc_seraphina?.concentratingOn).toBeNull();
    expect(breakCast.event.stateDelta.effectsRemoved).toContainEqual({
      targetId: 'pc_kael',
      effectId: entangledEffectId,
    });
    expect(breakCast.event.stateDelta.conditionsRemoved).toContainEqual({
      actorId: 'pc_kael',
      condition: 'restrained',
    });
    expect(breakCast.nextState.characters.pc_kael?.conditions).not.toContain('restrained');
    expect(
      breakCast.nextState.characters.pc_kael?.activeEffects?.some(
        (e) => e.slug === 'spell:entangle',
      ),
    ).toBe(false);
  });
});

describe('C4 · auto-critico de conjuros cuerpo a cuerpo contra inconscientes', () => {
  it('chill-touch (melee) contra un objetivo inconsciente es critico y duplica dados', () => {
    const state = makeState({ kaelConditions: ['unconscious'] });
    // Inconsciente concede ventaja a los atacantes => 2d20 (se toma 15 +5 = 20 vs AC 15).
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'chill-touch',
        targetId: 'pc_kael',
        declared: { attackDieResults: [15, 3], effectDieResults: [5, 5] },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.attackRoll?.hit).toBe(true);
    expect(res.attackRoll?.naturalRoll).toBe(15);
    expect(res.attackRoll?.isCritical).toBe(true);
    expect(res.damageDiceUsed).toBe('2d10');
    expect(res.damageApplied).toBe(10);
  });

  it('el mismo objetivo inconsciente no auto-critica con un conjuro a distancia', () => {
    const state = makeState({ kaelConditions: ['unconscious'] });
    const res = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'fire-bolt',
        targetId: 'pc_kael',
        declared: { attackDieResults: [15, 3], effectDieResults: [5] },
      },
      makeFixedCtx([]),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.attackRoll?.hit).toBe(true);
    expect(res.attackRoll?.isCritical).toBe(false);
    expect(res.damageDiceUsed).toBe('1d10');
    expect(res.damageApplied).toBe(5);
  });
});

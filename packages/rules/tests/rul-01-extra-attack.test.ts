import { describe, expect, it } from 'vitest';
import {
  advanceCombatTurn,
  createAguasQuietasInitialState,
  createDefaultAuthority,
  getCharacterAttacksPerAction,
  resolveCombatAttack,
  startCombat,
  validateCombatActionEconomy,
  validateCombatAttackAction,
  type Character,
  type Combatant,
  type CombatEnemyDefinition,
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

function makePc(
  id: string,
  name: string,
  opts: {
    level?: number;
    classId?: Character['classId'];
    className?: string;
    featureIds?: string[];
  } = {},
): Character {
  return {
    id,
    name,
    species: 'Humano',
    className: opts.className ?? 'Guerrero',
    ...(opts.classId ? { classId: opts.classId } : {}),
    level: opts.level ?? 1,
    abilities: { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
    skillProficiencies: {},
    savingThrowProficiencies: ['str', 'con'],
    hp: { current: 40, max: 40, temp: 0 },
    ac: 15,
    speed: 30,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [
      { itemId: 'shortsword', name: 'Espada corta', quantity: 1, equipped: true },
    ],
    spellSlots: {},
    ...(opts.featureIds
      ? {
          features: opts.featureIds.map((fid) => ({
            id: fid,
            nameEs: fid,
            source: 'class' as const,
            level: opts.level ?? 5,
            descriptionEs: fid,
          })),
        }
      : {}),
    concentratingOn: null,
    authority: createDefaultAuthority('digital'),
    rollAuthority: 'engine-rolled',
  };
}

function makeCombatant(
  id: string,
  kind: Combatant['kind'],
  overrides: Partial<Combatant> = {},
): Combatant {
  return {
    id,
    name: id,
    kind,
    ...(kind === 'pc' ? { actorId: id } : {}),
    initiative: 15,
    hp: { current: 40, max: 40 },
    ac: 15,
    attacks: [
      {
        id: 'shortsword',
        nameEs: 'Espada corta',
        attackBonus: 5,
        damageDice: '1d6+3',
        damageType: 'piercing',
      },
    ],
    vulnerabilities: [],
    immunities: [],
    defeated: false,
    actionUsed: false,
    bonusActionUsed: false,
    reactionUsed: false,
    ...overrides,
  };
}

function makeCombatState(options: {
  combatants: Combatant[];
  characters?: Record<string, Character>;
  turnIndex?: number;
}): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp_rul01',
    sessionId: 'sess_rul01',
    ruleset: '5e-full',
  });
  return {
    ...base,
    characters: options.characters ?? {},
    combat: {
      active: true,
      round: 1,
      turnIndex: options.turnIndex ?? 0,
      combatants: options.combatants,
    },
  };
}

function makeEnemyDefinition(
  id: string,
  overrides: Partial<CombatEnemyDefinition> = {},
): CombatEnemyDefinition {
  return {
    id,
    name: id,
    hp: 20,
    ac: 12,
    dexMod: 0,
    attacks: [
      {
        id: 'scimitar',
        nameEs: 'Cimitarra',
        attackBonus: 4,
        damageDice: '1d6+2',
        damageType: 'slashing',
      },
    ],
    ...overrides,
  };
}

describe('RUL-01 · getCharacterAttacksPerAction', () => {
  it('lee los rasgos de Ataque adicional (2/3/4) antes que clase y nivel', () => {
    expect(
      getCharacterAttacksPerAction(
        makePc('pc_a', 'A', { level: 5, classId: 'fighter', featureIds: ['extra_attack'] }),
      ),
    ).toBe(2);
    expect(
      getCharacterAttacksPerAction(
        makePc('pc_b', 'B', { level: 11, classId: 'fighter', featureIds: ['two_extra_attacks'] }),
      ),
    ).toBe(3);
    expect(
      getCharacterAttacksPerAction(
        makePc('pc_c', 'C', { level: 20, classId: 'fighter', featureIds: ['three_extra_attacks'] }),
      ),
    ).toBe(4);
  });

  it('cae a clase/nivel cuando el personaje no tiene rasgos cargados', () => {
    expect(getCharacterAttacksPerAction(makePc('f4', 'F', { level: 4, classId: 'fighter' }))).toBe(1);
    expect(getCharacterAttacksPerAction(makePc('f5', 'F', { level: 5, classId: 'fighter' }))).toBe(2);
    expect(getCharacterAttacksPerAction(makePc('f11', 'F', { level: 11, classId: 'fighter' }))).toBe(3);
    expect(getCharacterAttacksPerAction(makePc('f20', 'F', { level: 20, classId: 'fighter' }))).toBe(4);
    for (const classId of ['barbarian', 'ranger', 'monk', 'paladin'] as const) {
      expect(
        getCharacterAttacksPerAction(makePc(classId, classId, { level: 5, classId })),
      ).toBe(2);
    }
    // Inferencia por className en español (sin classId explícito).
    expect(
      getCharacterAttacksPerAction(
        makePc('exp', 'Exp', { level: 5, className: 'Exploradora' }),
      ),
    ).toBe(2);
    // Clases sin Ataque adicional en SRD 5.2.1.
    for (const [classId, className] of [
      ['wizard', 'Mago'],
      ['rogue', 'Pícaro'],
      ['cleric', 'Clérigo'],
      ['bard', 'Bardo'],
    ] as const) {
      expect(
        getCharacterAttacksPerAction(makePc(classId, classId, { level: 5, classId, className })),
      ).toBe(1);
    }
  });
});

describe('RUL-01 · startCombat inicializa ataques por Acción', () => {
  it('asigna Extra Attack a PJs, Multiattack a enemigos/aliados y 1 por defecto', () => {
    const fighter = makePc('pc_fighter', 'Guerrero', {
      level: 5,
      classId: 'fighter',
      featureIds: ['extra_attack'],
    });
    const base = createAguasQuietasInitialState({
      campaignId: 'camp_rul01_start',
      sessionId: 'sess_rul01_start',
      ruleset: '5e-full',
    });
    const state: GameState = { ...base, characters: { pc_fighter: fighter } };
    const started = startCombat(
      state,
      {
        sceneId: state.sceneId,
        enemies: [
          makeEnemyDefinition('enemy_multi', { attacksPerAction: 2 }),
          makeEnemyDefinition('enemy_plain'),
        ],
        allies: [makeEnemyDefinition('ally_multi', { attacksPerAction: 3 })],
      },
      makeFixedCtx([15, 12, 10, 8]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const byId = (id: string) =>
      started.combat.combatants.find((c) => c.id === id);
    expect(byId('pc_fighter')).toMatchObject({
      attacksPerAction: 2,
      attacksRemaining: 2,
      actionUsed: false,
    });
    expect(byId('enemy_multi')).toMatchObject({
      attacksPerAction: 2,
      attacksRemaining: 2,
    });
    expect(byId('enemy_plain')).toMatchObject({
      attacksPerAction: 1,
      attacksRemaining: 1,
    });
    expect(byId('ally_multi')).toMatchObject({
      attacksPerAction: 3,
      attacksRemaining: 3,
    });
  });
});

describe('RUL-01 · PJ con Ataque adicional (Digital)', () => {
  it('resuelve dos ataques con la misma Acción, no marca la Acción hasta el último y bloquea el tercero', () => {
    const state = makeCombatState({
      combatants: [
        makeCombatant('pc_fighter', 'pc', {
          attacksPerAction: 2,
          attacksRemaining: 2,
        }),
        makeCombatant('enemy_1', 'enemy', { ac: 15, hp: { current: 40, max: 40 } }),
      ],
    });
    const attackInput = {
      sceneId: state.sceneId,
      attackerId: 'pc_fighter',
      targetId: 'enemy_1',
      attackId: 'shortsword',
    };
    const declared = {
      declared: { attackDieResults: [15], damageDieResults: [4] },
    };

    const first = resolveCombatAttack(
      state,
      { ...attackInput, ...declared },
      makeFixedCtx([]),
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.hit).toBe(true);
    expect(first.attacksPerAction).toBe(2);
    expect(first.attacksRemaining).toBe(1);
    const attackerAfterFirst = first.combat.combatants.find(
      (c) => c.id === 'pc_fighter',
    )!;
    expect(attackerAfterFirst.actionUsed).toBe(false);
    expect(attackerAfterFirst.attacksRemaining).toBe(1);
    expect(
      (first.event.payload as { attacksRemaining?: number }).attacksRemaining,
    ).toBe(1);

    // Mientras la Acción está en curso no se puede gastar en otra cosa...
    const nonAttackEcon = validateCombatActionEconomy(attackerAfterFirst, 'action');
    expect(nonAttackEcon.ok).toBe(false);
    if (!nonAttackEcon.ok) {
      expect(nonAttackEcon.code).toBe('ACTION_ALREADY_USED');
      expect(nonAttackEcon.messageEs).toMatch(/ataques restantes \(1\/2\)/);
    }
    // ...pero el siguiente ataque de la misma Acción sí está permitido.
    expect(validateCombatAttackAction(attackerAfterFirst).ok).toBe(true);

    const second = resolveCombatAttack(
      first.nextState,
      { ...attackInput, ...declared },
      makeFixedCtx([]),
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.attacksRemaining).toBe(0);
    const attackerAfterSecond = second.combat.combatants.find(
      (c) => c.id === 'pc_fighter',
    )!;
    expect(attackerAfterSecond.actionUsed).toBe(true);
    expect(attackerAfterSecond.attacksRemaining).toBe(0);
    // Dos impactos de 1d6+3 con dado 4 = 7 de daño cada uno.
    expect(second.nextState.combat?.combatants[1]?.hp.current).toBe(26);

    const third = resolveCombatAttack(
      second.nextState,
      { ...attackInput, ...declared },
      makeFixedCtx([]),
    );
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.code).toBe('ACTION_ALREADY_USED');
  });

  it('permite intercalar una Acción Adicional entre los dos ataques de la Acción', () => {
    const state = makeCombatState({
      combatants: [
        makeCombatant('pc_fighter', 'pc', {
          attacksPerAction: 2,
          attacksRemaining: 2,
        }),
        makeCombatant('enemy_1', 'enemy', { ac: 15 }),
      ],
    });
    const baseInput = {
      sceneId: state.sceneId,
      attackerId: 'pc_fighter',
      targetId: 'enemy_1',
      attackId: 'shortsword',
      declared: { attackDieResults: [15], damageDieResults: [3] },
    };
    const first = resolveCombatAttack(state, baseInput, makeFixedCtx([]));
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const bonus = resolveCombatAttack(
      first.nextState,
      { ...baseInput, actionCost: 'bonus_action' },
      makeFixedCtx([]),
    );
    expect(bonus.ok).toBe(true);
    if (!bonus.ok) return;
    const attackerAfterBonus = bonus.combat.combatants.find(
      (c) => c.id === 'pc_fighter',
    )!;
    expect(attackerAfterBonus.bonusActionUsed).toBe(true);
    expect(attackerAfterBonus.actionUsed).toBe(false);
    expect(attackerAfterBonus.attacksRemaining).toBe(1);

    const second = resolveCombatAttack(
      bonus.nextState,
      baseInput,
      makeFixedCtx([]),
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.attacksRemaining).toBe(0);
    expect(
      second.combat.combatants.find((c) => c.id === 'pc_fighter')?.actionUsed,
    ).toBe(true);
  });
});

describe('RUL-01 · enemigo con Multiattack y reinicio de turno', () => {
  it('ejecuta los dos ataques de su Acción y el turno siguiente restaura el pool', () => {
    const state = makeCombatState({
      turnIndex: 0,
      combatants: [
        makeCombatant('enemy_brute', 'enemy', {
          attacksPerAction: 2,
          attacksRemaining: 2,
          initiative: 20,
        }),
        makeCombatant('pc_target', 'pc', {
          attacksPerAction: 1,
          attacksRemaining: 1,
          initiative: 10,
          hp: { current: 60, max: 60 },
        }),
      ],
    });
    const input = {
      sceneId: state.sceneId,
      attackerId: 'enemy_brute',
      targetId: 'pc_target',
      attackId: 'shortsword',
      declared: { attackDieResults: [15], damageDieResults: [4] },
    };
    const first = resolveCombatAttack(state, input, makeFixedCtx([]));
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.attacksRemaining).toBe(1);
    expect(
      first.combat.combatants.find((c) => c.id === 'enemy_brute')?.actionUsed,
    ).toBe(false);

    const second = resolveCombatAttack(first.nextState, input, makeFixedCtx([]));
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.attacksRemaining).toBe(0);
    expect(
      second.combat.combatants.find((c) => c.id === 'enemy_brute')?.actionUsed,
    ).toBe(true);
    const third = resolveCombatAttack(second.nextState, input, makeFixedCtx([]));
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.code).toBe('ACTION_ALREADY_USED');

    // Avanzar al turno del PJ y volver al enemigo (Ronda 2) restaura su pool.
    const toPc = advanceCombatTurn(
      second.nextState,
      { sceneId: state.sceneId },
      makeFixedCtx([]),
    );
    expect(toPc.ok).toBe(true);
    if (!toPc.ok) return;
    expect(toPc.activeCombatant.id).toBe('pc_target');
    expect(
      toPc.combat.combatants.find((c) => c.id === 'enemy_brute')?.actionUsed,
    ).toBe(true);

    const backToEnemy = advanceCombatTurn(
      toPc.nextState,
      { sceneId: state.sceneId },
      makeFixedCtx([]),
    );
    expect(backToEnemy.ok).toBe(true);
    if (!backToEnemy.ok) return;
    expect(backToEnemy.activeCombatant.id).toBe('enemy_brute');
    expect(backToEnemy.round).toBe(2);
    expect(backToEnemy.activeCombatant.actionUsed).toBe(false);
    expect(backToEnemy.activeCombatant.attacksRemaining).toBe(2);
  });
});

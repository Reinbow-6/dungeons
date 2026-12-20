import { describe, expect, it } from 'vitest';
import {
  advanceCombatTurn,
  computeAoeCells,
  createAguasQuietasInitialState,
  createDefaultAuthority,
  reduceEvents,
  resolveCastSpell,
  type Character,
  type CombatState,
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

function makeCtx(sequence: number[]) {
  let counter = 0;
  return {
    rng: makeFixedRng(sequence),
    createId: () => `evt_aoe_${++counter}`,
    now: () => '2026-12-19T12:00:00.000Z',
  };
}

function makeCaster(id: string, name: string, level = 5): Character {
  return {
    id,
    name,
    species: 'Humana',
    className: 'Maga',
    level,
    abilities: { str: 10, dex: 12, con: 12, int: 16, wis: 12, cha: 12 },
    skillProficiencies: {},
    savingThrowProficiencies: ['int', 'wis'],
    hp: { current: 30, max: 30, temp: 0 },
    ac: 13,
    speed: 30,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [],
    spellSlots: {
      '1': { current: 4, max: 4 },
      '2': { current: 3, max: 3 },
      '3': { current: 2, max: 2 },
    },
    spellcastingAbility: 'int',
    knownSpells: [
      'burning-hands',
      'thunderwave',
      'sleep',
      'faerie-fire',
      'bless',
      'eldritch-blast',
      'scorching-ray',
      'magic-missile',
    ],
    hitDice: { die: 'd6', current: level, max: level },
    concentratingOn: null,
    authority: createDefaultAuthority('digital'),
    rollAuthority: 'engine-rolled',
  };
}

function makePc(id: string, name: string, hp = 20): Character {
  return {
    id,
    name,
    species: 'Humano',
    className: 'Guerrero',
    level: 3,
    abilities: { str: 12, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    skillProficiencies: {},
    savingThrowProficiencies: [],
    hp: { current: hp, max: hp, temp: 0 },
    ac: 14,
    speed: 30,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [],
    spellSlots: {},
    concentratingOn: null,
    authority: createDefaultAuthority('digital'),
    rollAuthority: 'engine-rolled',
  };
}

function makeBoardState(options?: { casterLevel?: number }): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp_rul03b',
    sessionId: 'sess_rul03b',
    ruleset: '5e-full',
  });
  const caster = makeCaster('pc_lyra', 'Lyra', options?.casterLevel ?? 5);
  const ally = makePc('pc_ally', 'Bram', 25);
  const combat: CombatState = {
    active: true,
    round: 1,
    turnIndex: 0,
    board: { cols: 10, rows: 8, cellFeet: 5, tiles: {} },
    combatants: [
      {
        id: 'pc_lyra',
        actorId: 'pc_lyra',
        kind: 'pc',
        name: caster.name,
        initiative: 18,
        hp: { current: 30, max: 30 },
        ac: 13,
        position: { x: 2, y: 3 },
        attacks: [],
        vulnerabilities: [],
        immunities: [],
        actionUsed: false,
        bonusActionUsed: false,
        reactionUsed: false,
        movementRemaining: 30,
        defeated: false,
      },
      {
        id: 'pc_ally',
        actorId: 'pc_ally',
        kind: 'pc',
        name: ally.name,
        initiative: 14,
        hp: { current: 25, max: 25 },
        ac: 14,
        position: { x: 3, y: 3 },
        attacks: [],
        vulnerabilities: [],
        immunities: [],
        actionUsed: false,
        bonusActionUsed: false,
        reactionUsed: false,
        movementRemaining: 30,
        defeated: false,
      },
      {
        id: 'goblin_1',
        kind: 'enemy',
        name: 'Trasgo 1',
        initiative: 12,
        hp: { current: 15, max: 15 },
        ac: 12,
        abilities: { str: 8, dex: 10, con: 10, int: 8, wis: 10, cha: 8 },
        position: { x: 4, y: 3 },
        attacks: [],
        vulnerabilities: [],
        immunities: [],
        actionUsed: false,
        bonusActionUsed: false,
        reactionUsed: false,
        movementRemaining: 30,
        defeated: false,
      },
      {
        id: 'goblin_2',
        kind: 'enemy',
        name: 'Trasgo 2',
        initiative: 10,
        hp: { current: 15, max: 15 },
        ac: 12,
        abilities: { str: 8, dex: 10, con: 10, int: 8, wis: 10, cha: 8 },
        position: { x: 4, y: 4 },
        attacks: [],
        vulnerabilities: [],
        immunities: [],
        actionUsed: false,
        bonusActionUsed: false,
        reactionUsed: false,
        movementRemaining: 30,
        defeated: false,
      },
      {
        id: 'goblin_far',
        kind: 'enemy',
        name: 'Trasgo lejano',
        initiative: 8,
        hp: { current: 15, max: 15 },
        ac: 12,
        abilities: { str: 8, dex: 10, con: 10, int: 8, wis: 10, cha: 8 },
        position: { x: 9, y: 7 },
        attacks: [],
        vulnerabilities: [],
        immunities: [],
        actionUsed: false,
        bonusActionUsed: false,
        reactionUsed: false,
        movementRemaining: 30,
        defeated: false,
      },
    ],
  };

  return {
    ...base,
    characters: {
      pc_lyra: caster,
      pc_ally: ally,
    },
    combat,
  };
}

describe('RUL-03 parte B — plantillas AoE geométricas', () => {
  const board = { cols: 10, rows: 8 };

  it('calcula sphere, cube, cone y line con recorte de bordes y sin origen en cono/línea', () => {
    const sphere = computeAoeCells(board, {
      shape: 'sphere',
      sizeFeet: 5,
      origin: { x: 0, y: 0 },
    });
    // Esfera de 1 casilla en (0,0) recortada a 2×2.
    expect(sphere).toHaveLength(4);
    expect(sphere).toContainEqual({ x: 0, y: 0 });
    expect(sphere).toContainEqual({ x: 1, y: 1 });

    const cube = computeAoeCells(board, {
      shape: 'cube',
      sizeFeet: 15,
      origin: { x: 5, y: 4 },
    });
    expect(cube).toHaveLength(9);
    expect(cube).toContainEqual({ x: 4, y: 3 });
    expect(cube).toContainEqual({ x: 6, y: 5 });

    const cone = computeAoeCells(board, {
      shape: 'cone',
      sizeFeet: 15,
      origin: { x: 2, y: 3 },
      direction: { x: 5, y: 3 },
    });
    expect(cone).not.toContainEqual({ x: 2, y: 3 });
    expect(cone).toContainEqual({ x: 3, y: 3 });
    expect(cone).toContainEqual({ x: 4, y: 3 });
    expect(cone).toContainEqual({ x: 4, y: 4 });
    expect(cone).not.toContainEqual({ x: 1, y: 3 });

    const line = computeAoeCells(board, {
      shape: 'line',
      sizeFeet: 20,
      widthFeet: 5,
      origin: { x: 1, y: 2 },
      direction: { x: 6, y: 2 },
    });
    expect(line).not.toContainEqual({ x: 1, y: 2 });
    expect(line).toContainEqual({ x: 2, y: 2 });
    expect(line).toContainEqual({ x: 5, y: 2 });
    expect(line).not.toContainEqual({ x: 3, y: 4 });
  });
});

describe('RUL-03 parte B — resolución AoE híbrida, fuego amigo y multi-objetivo', () => {
  it('resuelve burning-hands (cono) con tirada compartida, fuego amigo, salvaciones individuales, overlay y replay exacto', () => {
    const state = makeBoardState();
    // 3d6 = [4, 4, 4] -> 12 daño base; salvaciones DES: Bram 18 (mitad=6), Trasgo 1 = 5 (12), Trasgo 2 = 16 (6)
    const res = resolveCastSpell(
      state,
      {
        sceneId: 'escena_01_orilla',
        casterId: 'pc_lyra',
        spellId: 'burning-hands',
        aoeOrigin: { origin: { x: 2, y: 3 }, direction: { x: 5, y: 3 } },
      },
      makeCtx([4, 4, 4, 18, 5, 16]),
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.rawDamage).toBe(12);
    expect(res.damageRolls).toEqual([4, 4, 4]);
    expect(res.aoeCells && res.aoeCells.length).toBeGreaterThan(0);
    // Excluye al lanzador (Lyra), incluye aliado Bram (fuego amigo) y los dos trasgos en cono; excluye al lejano.
    const targetIds = (res.targets ?? []).map((t) => t.targetId);
    expect(targetIds).toEqual(['pc_ally', 'goblin_1', 'goblin_2']);

    const byId = new Map(res.targets!.map((t) => [t.targetId, t]));
    expect(byId.get('pc_ally')?.savingThrow?.saved).toBe(true);
    expect(byId.get('pc_ally')?.damageApplied).toBe(6);
    expect(byId.get('goblin_1')?.savingThrow?.saved).toBe(false);
    expect(byId.get('goblin_1')?.damageApplied).toBe(12);
    expect(byId.get('goblin_2')?.savingThrow?.saved).toBe(true);
    expect(byId.get('goblin_2')?.damageApplied).toBe(6);

    expect(res.nextState.characters.pc_ally?.hp.current).toBe(19);
    expect(res.nextState.combat?.board?.lastAoeOverlay?.spellId).toBe(
      'burning-hands',
    );
    expect(res.event.stateDelta?.hpChanges).toHaveLength(1);

    // Paridad de replay
    const replayed = reduceEvents(state, [res.event]);
    expect(replayed.characters.pc_ally?.hp.current).toBe(19);
    expect(
      replayed.combat?.combatants.find((c) => c.id === 'goblin_1')?.hp.current,
    ).toBe(3);

    // El overlay del último AoE sobrevive al avance de turno (el DM suele encadenar
    // `cast_spell` + `combat_next_turn` en la misma respuesta y el Tablero lo muestra).
    const adv = advanceCombatTurn(res.nextState, { sceneId: 'escena_01_orilla' }, makeCtx([]));
    expect(adv.ok).toBe(true);
    if (adv.ok) {
      expect(adv.nextState.combat?.board?.lastAoeOverlay?.spellId).toBe(
        'burning-hands',
      );
    }
  });

  it('resuelve thunderwave (cubo) excluyendo al lanzador y sleep (esfera) aplicando condición a quienes fallan', () => {
    const state = makeBoardState();
    // Lyra en (2,3), cubo 15 ft centrado en (2,3) cubre x:1..3, y:2..4 -> solo Bram en (3,3), excluye Lyra
    const tw = resolveCastSpell(
      state,
      {
        sceneId: 'escena_01_orilla',
        casterId: 'pc_lyra',
        spellId: 'thunderwave',
        aoeOrigin: { origin: { x: 2, y: 3 } },
      },
      makeCtx([4, 4, 5]),
    );
    expect(tw.ok).toBe(true);
    if (tw.ok) {
      expect((tw.targets ?? []).map((t) => t.targetId)).toEqual(['pc_ally']);
      expect(tw.rawDamage).toBe(8);
    }

    // Sleep (esfera 5 ft) centrada en (4,3) alcanza a Bram (3,3), Trasgo 1 (4,3) y Trasgo 2 (4,4)
    const sl = resolveCastSpell(
      state,
      {
        sceneId: 'escena_01_orilla',
        casterId: 'pc_lyra',
        spellId: 'sleep',
        aoeOrigin: { origin: { x: 4, y: 3 } },
      },
      makeCtx([18, 2, 3]),
    );
    expect(sl.ok).toBe(true);
    if (sl.ok) {
      expect((sl.targets ?? []).map((t) => t.targetId)).toEqual([
        'pc_ally',
        'goblin_1',
        'goblin_2',
      ]);
      const byId = new Map(sl.targets!.map((t) => [t.targetId, t]));
      expect(byId.get('pc_ally')?.conditionApplied).toBeUndefined();
      expect(byId.get('goblin_1')?.conditionApplied).toBe('incapacitated');
      expect(byId.get('goblin_2')?.conditionApplied).toBe('incapacitated');
    }
  });

  it('admite targetIds explícitos sin aoeOrigin en faerie-fire y bless', () => {
    const state = makeBoardState();
    const ff = resolveCastSpell(
      state,
      {
        sceneId: 'escena_01_orilla',
        casterId: 'pc_lyra',
        spellId: 'faerie-fire',
        targetIds: ['goblin_1', 'goblin_far'],
      },
      makeCtx([3, 18]),
    );
    expect(ff.ok).toBe(true);
    if (ff.ok) {
      expect((ff.targets ?? []).map((t) => t.targetId)).toEqual([
        'goblin_1',
        'goblin_far',
      ]);
    }

    const bless = resolveCastSpell(
      state,
      {
        sceneId: 'escena_01_orilla',
        casterId: 'pc_lyra',
        spellId: 'bless',
        targetIds: ['pc_lyra', 'pc_ally'],
      },
      makeCtx([]),
    );
    expect(bless.ok).toBe(true);
    if (bless.ok) {
      expect((bless.targets ?? []).map((t) => t.targetId)).toEqual([
        'pc_lyra',
        'pc_ally',
      ]);
      expect(bless.event.stateDelta?.effectsAdded).toHaveLength(2);
    }
  });

  it('reparte rayos/proyectiles 1:1 con IDs repetidos sin doble resta y rechaza cantidad inválida', () => {
    const state = makeBoardState({ casterLevel: 5 });

    // Magic missile Nv.1 = 3 dardos -> ['goblin_1', 'goblin_1', 'goblin_2']
    const mm = resolveCastSpell(
      state,
      {
        sceneId: 'escena_01_orilla',
        casterId: 'pc_lyra',
        spellId: 'magic-missile',
        targetIds: ['goblin_1', 'goblin_1', 'goblin_2'],
      },
      makeCtx([4, 3, 2]),
    );
    expect(mm.ok).toBe(true);
    if (!mm.ok) return;

    // 1d4+1 => 5, 4, 3
    expect(mm.targets).toHaveLength(3);
    expect(mm.targets![0]?.damageApplied).toBe(5);
    expect(mm.targets![0]?.hpBefore).toBe(15);
    expect(mm.targets![0]?.hpAfter).toBe(10);
    expect(mm.targets![1]?.damageApplied).toBe(4);
    expect(mm.targets![1]?.hpBefore).toBe(10);
    expect(mm.targets![1]?.hpAfter).toBe(6);
    expect(mm.targets![2]?.damageApplied).toBe(3);
    expect(mm.damageApplied).toBe(12);
    expect(
      mm.nextState.combat?.combatants.find((c) => c.id === 'goblin_1')?.hp.current,
    ).toBe(6);
    expect(
      mm.nextState.combat?.combatants.find((c) => c.id === 'goblin_2')?.hp.current,
    ).toBe(12);

    // Eldritch blast Nv.5 = 2 rayos -> 2 objetivos distintos
    const eb = resolveCastSpell(
      state,
      {
        sceneId: 'escena_01_orilla',
        casterId: 'pc_lyra',
        spellId: 'eldritch-blast',
        targetIds: ['goblin_1', 'goblin_2'],
      },
      // rayo 1: d20=15 (impacta) daño=6; rayo 2: d20=2 (falla)
      makeCtx([15, 6, 2]),
    );
    expect(eb.ok).toBe(true);
    if (eb.ok) {
      expect(eb.beamAttacks).toHaveLength(2);
      expect(eb.targets![0]?.attackRoll?.hit).toBe(true);
      expect(eb.targets![0]?.damageApplied).toBe(6);
      expect(eb.targets![1]?.attackRoll?.hit).toBe(false);
      expect(eb.targets![1]?.damageApplied).toBe(0);
    }

    // Cantidad incorrecta -> INVALID_INPUT
    const bad = resolveCastSpell(
      state,
      {
        sceneId: 'escena_01_orilla',
        casterId: 'pc_lyra',
        spellId: 'magic-missile',
        targetIds: ['goblin_1', 'goblin_2'],
      },
      makeCtx([]),
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.code).toBe('INVALID_INPUT');
    }
  });
});

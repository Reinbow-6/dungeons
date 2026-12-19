import { describe, expect, it } from 'vitest';
import {
  advanceCombatTurn,
  createAguasQuietasInitialState,
  createDefaultAuthority,
  moveCombatantOnBoard,
  resolveCastSpell,
  resolveCombatAction,
  resolveCombatAttack,
  rollbackToSeq,
  startCombat,
  updateCombatBoard,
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
      return Math.max(min, Math.min(max, value));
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

function makeBoardState(): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp-9d',
    sessionId: 'sess-9d',
    ruleset: '5e-full',
  });
  const pc: Character = {
    id: 'pc_ranger',
    name: 'Kael',
    species: 'Humano',
    classId: 'ranger',
    className: 'Explorador',
    level: 2,
    abilities: { str: 12, dex: 16, con: 12, int: 10, wis: 14, cha: 10 },
    skillProficiencies: {},
    savingThrowProficiencies: ['str', 'dex'],
    hp: { current: 20, max: 20, temp: 0 },
    ac: 15,
    speed: 30,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [
      { itemId: 'shortsword', name: 'Espada corta', quantity: 1 },
      { itemId: 'shortbow', name: 'Arco corto', quantity: 1 },
    ],
    spellSlots: { '1': { current: 2, max: 2 } },
    spellcastingAbility: 'wis',
    knownSpells: ['burning-hands', 'healing-word'],
    concentratingOn: null,
    authority: createDefaultAuthority('digital'),
    rollAuthority: 'engine-rolled',
  };
  return { ...base, characters: { pc_ranger: pc } };
}

describe('RUL-05 (9D): Tablero Fase 2 (movimiento validado, terreno difícil y alcance)', () => {
  it('blocks obstacles, doubles cost on difficult/water tiles, enforces movementRemaining, and resets on next turn', () => {
    const base = makeBoardState();
    const started = startCombat(
      base,
      {
        sceneId: base.sceneId,
        enemies: [
          {
            id: 'wolf_1',
            name: 'Lobo',
            hp: 15,
            ac: 12,
            dexMod: 1,
            attacks: [
              {
                id: 'bite',
                nameEs: 'Mordisco',
                kind: 'melee',
                attackBonus: 4,
                damageDice: '1d6+2',
                damageType: 'piercing',
                reachFeet: 5,
              },
            ],
          },
        ],
      },
      makeFixedCtx([20, 5]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    // Place obstacle at (3,3) and difficult terrain along the path at (2,3)
    const t1 = updateCombatBoard(
      started.nextState,
      { action: 'set_tile', x: 3, y: 3, kind: 'obstacle' },
      makeFixedCtx([]),
    );
    expect(t1.ok).toBe(true);
    if (!t1.ok) return;
    const t2 = updateCombatBoard(
      t1.nextState,
      { action: 'set_tile', x: 2, y: 3, kind: 'difficult' },
      makeFixedCtx([]),
    );
    expect(t2.ok).toBe(true);
    if (!t2.ok) return;

    const pcStart = t2.nextState.combat!.combatants.find((c) => c.id === 'pc_ranger')!;
    const positioned = {
      ...t2.nextState,
      combat: {
        ...t2.nextState.combat!,
        combatants: t2.nextState.combat!.combatants.map((c) =>
          c.id === pcStart.id
            ? { ...c, position: { x: 1, y: 3 }, movementRemaining: 10 }
            : c.id === 'wolf_1'
              ? { ...c, position: { x: 8, y: 3 } }
              : c,
        ),
      },
    };

    // Moving directly onto obstacle fails with TILE_BLOCKED
    const obsMove = moveCombatantOnBoard(
      positioned,
      { combatantId: 'pc_ranger', to: { x: 3, y: 3 } },
      makeFixedCtx([]),
    );
    expect(obsMove.ok).toBe(false);
    if (!obsMove.ok) expect(obsMove.code).toBe('TILE_BLOCKED');

    // Moving onto difficult tile costs 10 ft (exact available 10 ft)
    const diffMove = moveCombatantOnBoard(
      positioned,
      { combatantId: 'pc_ranger', to: { x: 2, y: 3 } },
      makeFixedCtx([]),
    );
    expect(diffMove.ok).toBe(true);
    if (!diffMove.ok) return;
    expect(diffMove.costFeet).toBe(10);
    expect(diffMove.difficultSquares).toBe(1);
    expect(diffMove.movementRemainingAfter).toBe(0);
    expect(diffMove.nextState.combat?.board?.enforceRange).toBe(true);

    // Moving further with 0 remaining fails with INSUFFICIENT_MOVEMENT
    const tooFar = moveCombatantOnBoard(
      diffMove.nextState,
      { combatantId: 'pc_ranger', to: { x: 2, y: 2 } },
      makeFixedCtx([]),
    );
    expect(tooFar.ok).toBe(false);
    if (!tooFar.ok) expect(tooFar.code).toBe('INSUFFICIENT_MOVEMENT');

    // Rollback restores position & movementRemaining
    const rb = rollbackToSeq(
      positioned,
      [diffMove.event],
      positioned.lastSeq,
      makeFixedCtx([]),
    );
    expect(rb.ok).toBe(true);
    if (rb.ok) {
      const pcRb = rb.state.combat!.combatants.find((c) => c.id === 'pc_ranger')!;
      expect(pcRb.position).toEqual({ x: 1, y: 3 });
      expect(pcRb.movementRemaining).toBe(10);
    }

    // Advancing back to PC's turn restores full 30 ft movement
    const n1 = advanceCombatTurn(diffMove.nextState, { sceneId: base.sceneId }, makeFixedCtx([]));
    expect(n1.ok).toBe(true);
    if (!n1.ok) return;
    const n2 = advanceCombatTurn(n1.nextState, { sceneId: base.sceneId }, makeFixedCtx([]));
    expect(n2.ok).toBe(true);
    if (!n2.ok) return;
    expect(
      n2.nextState.combat!.combatants.find((c) => c.id === 'pc_ranger')?.movementRemaining,
    ).toBe(30);
  });

  it('prevents moving when grappled (movement 0)', () => {
    const base = makeBoardState();
    const started = startCombat(
      base,
      {
        sceneId: base.sceneId,
        enemies: [
          {
            id: 'ogre_1',
            name: 'Ogro',
            hp: 40,
            ac: 11,
            dexMod: -1,
            abilities: { str: 18, dex: 8, con: 16, int: 5, wis: 7, cha: 7 },
            attacks: [
              {
                id: 'club',
                nameEs: 'Garrote',
                kind: 'melee',
                attackBonus: 6,
                damageDice: '2d8+4',
                damageType: 'bludgeoning',
                reachFeet: 5,
              },
            ],
          },
        ],
      },
      makeFixedCtx([5, 20]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const grappled = resolveCombatAction(
      started.nextState,
      {
        sceneId: base.sceneId,
        actorId: 'ogre_1',
        action: 'grapple',
        targetId: 'pc_ranger',
      },
      makeFixedCtx([2]),
    );
    expect(grappled.ok).toBe(true);
    if (!grappled.ok) return;

    const blocked = moveCombatantOnBoard(
      grappled.nextState,
      { combatantId: 'pc_ranger', to: { x: 2, y: 3 } },
      makeFixedCtx([]),
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.code).toBe('INSUFFICIENT_MOVEMENT');
  });

  it('enforces melee, ranged, long-range disadvantage, and spell ranges on the grid', () => {
    const base = makeBoardState();
    const started = startCombat(
      base,
      {
        sceneId: base.sceneId,
        enforceRange: true,
        enemies: [
          {
            id: 'bandit_1',
            name: 'Bandido',
            hp: 20,
            ac: 12,
            dexMod: 1,
            attacks: [
              {
                id: 'dagger',
                nameEs: 'Daga',
                kind: 'melee',
                attackBonus: 3,
                damageDice: '1d4+1',
                damageType: 'piercing',
                reachFeet: 5,
              },
            ],
          },
        ],
      },
      makeFixedCtx([20, 5]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    // Board default is 10x8; resize to 22x8 to test long range (>80 ft = 16 squares)
    const resized = updateCombatBoard(
      started.nextState,
      { action: 'resize', cols: 22, rows: 8 },
      makeFixedCtx([]),
    );
    expect(resized.ok).toBe(true);
    if (!resized.ok) return;

    const farState = {
      ...resized.nextState,
      combat: {
        ...resized.nextState.combat!,
        board: { ...resized.nextState.combat!.board!, enforceRange: true },
        combatants: resized.nextState.combat!.combatants.map((c) =>
          c.id === 'pc_ranger'
            ? { ...c, position: { x: 0, y: 0 } }
            : { ...c, position: { x: 18, y: 0 } }, // 18 sq = 90 ft
        ),
      },
    };

    // Melee out of range
    const meleeOor = resolveCombatAttack(
      farState,
      {
        sceneId: base.sceneId,
        attackerId: 'pc_ranger',
        targetId: 'bandit_1',
        attackId: 'shortsword',
      },
      makeFixedCtx([15, 4]),
    );
    expect(meleeOor.ok).toBe(false);
    if (!meleeOor.ok) expect(meleeOor.code).toBe('OUT_OF_RANGE');

    // Shortbow (80/320) at 90 ft imposes disadvantage
    const longRangeShot = resolveCombatAttack(
      farState,
      {
        sceneId: base.sceneId,
        attackerId: 'pc_ranger',
        targetId: 'bandit_1',
        attackId: 'shortbow',
      },
      makeFixedCtx([19, 3]), // disadvantage picks 3 -> miss
    );
    expect(longRangeShot.ok).toBe(true);
    if (!longRangeShot.ok) return;
    expect(longRangeShot.effectiveMode).toBe('disadvantage');

    // Burning hands (15 ft) out of range at 90 ft
    const spellOor = resolveCastSpell(
      farState,
      {
        sceneId: base.sceneId,
        casterId: 'pc_ranger',
        spellId: 'burning-hands',
        slotLevel: 1,
        targetId: 'bandit_1',
      },
      makeFixedCtx([]),
    );
    expect(spellOor.ok).toBe(false);
    if (!spellOor.ok) expect(spellOor.code).toBe('OUT_OF_RANGE');
  });
});

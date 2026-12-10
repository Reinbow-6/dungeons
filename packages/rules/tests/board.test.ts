import { describe, expect, it } from 'vitest';
import {
  advanceCombatTurn,
  createAguasQuietasInitialState,
  createInitialBoardLayout,
  createRng,
  ensureCombatBoard,
  formatGridCoord,
  measureGridDistance,
  moveCombatantOnBoard,
  parseGridCoord,
  rollbackToSeq,
  startCombat,
  summarizeBoardForPrompt,
  updateCombatBoard,
  type GameEvent,
} from '../src/index.js';

function makeTestCtx(seed = 'board-test') {
  let seq = 0;
  return {
    rng: createRng(seed),
    createId: () => `ev-${++seq}`,
    now: () => '2026-12-10T00:00:00.000Z',
  };
}

function makeCombatState() {
  const ctx = makeTestCtx();
  const base = createAguasQuietasInitialState({
    campaignId: 'camp-board',
    sessionId: 'sess-board',
  });
  const started = startCombat(
    base,
    {
      sceneId: base.sceneId,
      enemies: [
        {
          id: 'lobo_1',
          name: 'Lobo',
          hp: 11,
          ac: 13,
          dexMod: 2,
          attacks: [
            {
              id: 'bite',
              nameEs: 'Mordisco',
              attackBonus: 4,
              damageDice: '2d4+2',
              damageType: 'piercing',
            },
          ],
        },
        {
          id: 'goblin_1',
          name: 'Goblin arquero',
          hp: 7,
          ac: 13,
          dexMod: 2,
          attacks: [
            {
              id: 'shortbow',
              nameEs: 'Arco corto',
              attackBonus: 4,
              damageDice: '1d6+2',
              damageType: 'piercing',
            },
          ],
        },
      ],
    },
    ctx,
  );
  if (!started.ok) {
    throw new Error(started.messageEs);
  }
  return { initialState: base, state: started.nextState, events: [started.event], ctx };
}

describe('HUD-03: Tablero Fase 1 (packages/rules/src/board.ts)', () => {
  it('formats and parses grid coordinates and measures 5e Chebyshev distance', () => {
    expect(formatGridCoord({ x: 0, y: 0 })).toBe('A1');
    expect(formatGridCoord({ x: 2, y: 2 })).toBe('C3');
    expect(parseGridCoord('c3')).toEqual({ x: 2, y: 2 });
    expect(parseGridCoord('L8')).toEqual({ x: 11, y: 7 });
    expect(parseGridCoord('99')).toBeNull();

    const melee = measureGridDistance({ x: 2, y: 2 }, { x: 3, y: 3 });
    expect(melee).toEqual({
      squares: 1,
      feet: 5,
      meters: 1.5,
      metersLabelEs: '1,5 m',
      band: 'melee',
    });

    const near = measureGridDistance({ x: 1, y: 3 }, { x: 4, y: 1 });
    expect(near.squares).toBe(3);
    expect(near.feet).toBe(15);
    expect(near.metersLabelEs).toBe('4,5 m');
    expect(near.band).toBe('near');
  });

  it('initializes collision-free board positions on startCombat and preserves them across combat turns', () => {
    const { state, ctx } = makeCombatState();
    const combat = state.combat!;
    expect(combat.board?.cols).toBe(10);
    expect(combat.board?.rows).toBe(8);

    const coords = new Set(
      combat.combatants.map((c) => `${c.position?.x},${c.position?.y}`),
    );
    expect(coords.size).toBe(combat.combatants.length);

    const nextTurn = advanceCombatTurn(state, { sceneId: state.sceneId }, ctx);
    expect(nextTurn.ok).toBe(true);
    if (nextTurn.ok) {
      expect(nextTurn.nextState.combat?.board).toEqual(combat.board);
      expect(nextTurn.nextState.combat?.combatants[0]?.position).toEqual(
        combat.combatants[0]?.position,
      );
    }
  });

  it('uses wider 12x8 board automatically for >8 combatants with zero collisions', () => {
    const dummy = Array.from({ length: 10 }, (_, idx) => ({
      id: `c-${idx}`,
      name: `Unit ${idx}`,
      kind: (idx < 4 ? 'pc' : 'enemy') as 'pc' | 'enemy',
      initiative: 20 - idx,
      hp: { current: 10, max: 10 },
      ac: 12,
      attacks: [],
      vulnerabilities: [],
      immunities: [],
      defeated: false,
    }));
    const layout = createInitialBoardLayout(dummy);
    expect(layout.board.cols).toBe(12);
    expect(layout.board.rows).toBe(8);
    const unique = new Set(
      Object.values(layout.positions).map((p) => `${p.x},${p.y}`),
    );
    expect(unique.size).toBe(10);
  });

  it('moves tokens purely, prevents occupied/out-of-bounds drops, and supports full rollback', () => {
    const { initialState, state, events, ctx } = makeCombatState();
    const pc = state.combat!.combatants.find((c) => c.kind === 'pc')!;
    const enemy = state.combat!.combatants.find((c) => c.kind === 'enemy')!;
    const originalPos = { ...pc.position! };

    // Move PC to D4
    const moved = moveCombatantOnBoard(
      state,
      { combatantId: pc.id, to: { x: 3, y: 3 } },
      ctx,
    );
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;

    const allEvents: GameEvent[] = [...events, moved.event];
    const movedPc = moved.nextState.combat!.combatants.find(
      (c) => c.id === pc.id,
    )!;
    expect(movedPc.position).toEqual({ x: 3, y: 3 });

    // Reject occupied cell
    const blocked = moveCombatantOnBoard(
      moved.nextState,
      { combatantId: enemy.id, to: { x: 3, y: 3 } },
      ctx,
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe('CELL_OCCUPIED');
    }

    // Reject out-of-bounds
    const oob = moveCombatantOnBoard(
      moved.nextState,
      { combatantId: enemy.id, to: { x: 20, y: 0 } },
      ctx,
    );
    expect(oob.ok).toBe(false);
    if (!oob.ok) {
      expect(oob.code).toBe('OUT_OF_BOUNDS');
    }

    // Rollback to startCombat restores original position
    const rb = rollbackToSeq(
      initialState,
      allEvents,
      events[0]!.seq,
      ctx,
    );
    expect(rb.ok).toBe(true);
    if (rb.ok) {
      const restoredPc = rb.state.combat!.combatants.find(
        (c) => c.id === pc.id,
      )!;
      expect(restoredPc.position).toEqual(originalPos);
    }
  });

  it('updates visual tiles, resizes cleanly, summarizes prompt, and fills legacy combats via ensureCombatBoard', () => {
    const { state, ctx } = makeCombatState();
    const tiled = updateCombatBoard(
      state,
      { action: 'set_tile', x: 0, y: 5, kind: 'water' },
      ctx,
    );
    expect(tiled.ok).toBe(true);
    if (!tiled.ok) return;
    expect(tiled.combat.board?.tiles?.['0,5']).toBe('water');

    const promptSummary = summarizeBoardForPrompt(tiled.nextState.combat);
    expect(promptSummary).toContain('Tablero táctico (10×8 · 1 casilla = 1,5 m)');
    expect(promptSummary).toContain('Distancias clave (Chebyshev 5e)');
    expect(promptSummary).toContain('agua (1 cas.)');

    // Legacy combat without board/positions
    const legacy = {
      ...state.combat!,
      board: undefined,
      combatants: state.combat!.combatants.map((c) => {
        const copy = { ...c };
        delete copy.position;
        return copy;
      }),
    };
    const repaired = ensureCombatBoard(legacy);
    expect(repaired.board?.cols).toBe(10);
    expect(repaired.combatants.every((c) => Boolean(c.position))).toBe(true);
  });
});

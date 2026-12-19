import { describe, expect, it } from 'vitest';
import {
  advanceCombatTurn,
  createAguasQuietasInitialState,
  createDefaultAuthority,
  moveCombatantOnBoard,
  resolveCombatAction,
  resolveCombatAttack,
  resolveOpportunityAttack,
  rollbackToSeq,
  startCombat,
  type Character,
  type GameEvent,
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

function makeFighterState(opts?: {
  level?: number;
  rollAuthority?: 'engine-rolled' | 'player-declared';
}): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp-9c',
    sessionId: 'sess-9c',
    ruleset: '5e-full',
  });
  const fighter: Character = {
    id: 'pc_fighter',
    name: 'Brenna',
    species: 'Humano',
    classId: 'fighter',
    className: 'Guerrero',
    level: opts?.level ?? 5,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10 },
    skillProficiencies: { stealth: 'proficient', athletics: 'proficient' },
    savingThrowProficiencies: ['str', 'con'],
    hp: { current: 44, max: 44, temp: 0 },
    ac: 16,
    speed: 30,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [{ itemId: 'longsword', name: 'Espada larga', quantity: 1 }],
    spellSlots: {},
    concentratingOn: null,
    authority: createDefaultAuthority(
      opts?.rollAuthority === 'player-declared' ? 'hybrid' : 'digital',
    ),
    rollAuthority: opts?.rollAuthority ?? 'engine-rolled',
  };
  return { ...base, characters: { pc_fighter: fighter } };
}

function startAdjacentCombat(
  state: GameState,
  enemyCount = 1,
): { state: GameState; startEvent: GameEvent } {
  const enemies = Array.from({ length: enemyCount }, (_, i) => ({
    id: `goblin_${i + 1}`,
    name: `Goblin #${i + 1}`,
    hp: 20,
    ac: 13,
    dexMod: 1,
    abilities: { str: 8, dex: 12, con: 10, int: 8, wis: 8, cha: 8 },
    attacks: [
      {
        id: 'scimitar',
        nameEs: 'Cimitarra',
        kind: 'melee' as const,
        attackBonus: 4,
        damageDice: '1d6+2',
        damageType: 'slashing',
        reachFeet: 5,
      },
    ],
  }));
  const started = startCombat(
    state,
    { sceneId: state.sceneId, enemies },
    makeFixedCtx([20, ...Array(enemyCount).fill(5)]),
  );
  if (!started.ok) throw new Error(started.messageEs);
  // Place enemies adjacent to pc_fighter at (1,3)
  const placed = {
    ...started.nextState,
    combat: {
      ...started.nextState.combat!,
      combatants: started.nextState.combat!.combatants.map((c) => {
        if (c.id === 'pc_fighter') return { ...c, position: { x: 1, y: 3 } };
        if (c.id === 'goblin_1') return { ...c, position: { x: 2, y: 3 } };
        if (c.id === 'goblin_2') return { ...c, position: { x: 2, y: 4 } };
        return c;
      }),
    },
  };
  return { state: placed, startEvent: started.event };
}

describe('RUL-02 (9C-1 & 9C-2): Acciones estándar, Grapple/Shove y Ataques de oportunidad', () => {
  it('supports Dash (doubles effective speed) and Dodge (disadvantage to attackers, expires next turn)', () => {
    const base = makeFighterState();
    const { state } = startAdjacentCombat(base);

    const dashed = resolveCombatAction(
      state,
      { sceneId: state.sceneId, actorId: 'pc_fighter', action: 'dash' },
      makeFixedCtx([]),
    );
    expect(dashed.ok).toBe(true);
    if (!dashed.ok) return;
    expect(dashed.movementAddedFeet).toBe(30);
    expect(dashed.movementRemainingAfter).toBe(60);

    // Dodge on a fresh turn
    const dodged = resolveCombatAction(
      state,
      { sceneId: state.sceneId, actorId: 'pc_fighter', action: 'dodge' },
      makeFixedCtx([]),
    );
    expect(dodged.ok).toBe(true);
    if (!dodged.ok) return;
    expect(
      dodged.nextState.characters.pc_fighter?.activeEffects?.some(
        (e) => e.slug === 'action:dodge',
      ),
    ).toBe(true);

    // Attack against dodging PC has disadvantage
    const atk = resolveCombatAttack(
      dodged.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'goblin_1',
        targetId: 'pc_fighter',
        attackId: 'scimitar',
      },
      makeFixedCtx([19, 3]), // disadvantage picks 3 -> miss
    );
    expect(atk.ok).toBe(true);
    if (!atk.ok) return;
    expect(atk.effectiveMode).toBe('disadvantage');
    expect(atk.hit).toBe(false);

    // Advancing back to PC's turn expires dodge
    const t1 = advanceCombatTurn(atk.nextState, { sceneId: state.sceneId }, makeFixedCtx([]));
    expect(t1.ok).toBe(true);
    if (!t1.ok) return;
    const t2 = advanceCombatTurn(t1.nextState, { sceneId: state.sceneId }, makeFixedCtx([]));
    expect(t2.ok).toBe(true);
    if (!t2.ok) return;
    expect(
      t2.nextState.characters.pc_fighter?.activeEffects?.some(
        (e) => e.slug === 'action:dodge',
      ) ?? false,
    ).toBe(false);
  });

  it('supports Help (consumed on next attack), Ready (stores trigger), and Hide (Stealth + hybrid guard)', () => {
    const base = makeFighterState();
    const { state } = startAdjacentCombat(base);

    const helped = resolveCombatAction(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_fighter',
        action: 'help',
        targetId: 'goblin_1',
      },
      makeFixedCtx([]),
    );
    expect(helped.ok).toBe(true);
    if (!helped.ok) return;

    const atkAdv = resolveCombatAttack(
      helped.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_fighter',
        targetId: 'goblin_1',
        attackId: 'longsword',
        actionCost: 'bonus_action',
      },
      makeFixedCtx([3, 18, 5]), // advantage picks 18 -> hit
    );
    expect(atkAdv.ok).toBe(true);
    if (!atkAdv.ok) return;
    expect(atkAdv.effectiveMode).toBe('advantage');
    const goblinAfter = atkAdv.nextState.combat!.combatants.find((c) => c.id === 'goblin_1')!;
    expect(
      (goblinAfter.activeEffects ?? []).some((e) => e.slug === 'action:help'),
    ).toBe(false);

    // Ready
    const readied = resolveCombatAction(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_fighter',
        action: 'ready',
        readyTriggerEs: 'cuando el goblin cruce la puerta',
      },
      makeFixedCtx([]),
    );
    expect(readied.ok).toBe(true);
    if (!readied.ok) return;
    expect(
      readied.nextState.characters.pc_fighter?.activeEffects?.find(
        (e) => e.slug === 'action:ready',
      )?.readyTriggerEs,
    ).toBe('cuando el goblin cruce la puerta');

    // Hide success grants invisible + advantage, consumed on attack
    const hidden = resolveCombatAction(
      state,
      { sceneId: state.sceneId, actorId: 'pc_fighter', action: 'hide', dc: 12 },
      makeFixedCtx([15]), // 15 + 5 = 20 >= 12
    );
    expect(hidden.ok).toBe(true);
    if (!hidden.ok) return;
    expect(hidden.checkResult?.success).toBe(true);
    expect(hidden.nextState.characters.pc_fighter?.conditions).toContain('invisible');

    // Attack from hidden consumes action:hide AND removes invisible condition
    const ambush = resolveCombatAttack(
      hidden.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_fighter',
        targetId: 'goblin_1',
        attackId: 'longsword',
        actionCost: 'bonus_action',
      },
      makeFixedCtx([4, 17, 5]),
    );
    expect(ambush.ok).toBe(true);
    if (!ambush.ok) return;
    expect(ambush.effectiveMode).toBe('advantage');
    expect(ambush.nextState.characters.pc_fighter?.conditions).not.toContain('invisible');

    // Hybrid PC Hide without declared returns WRONG_MODE
    const hybridState = makeFighterState({ rollAuthority: 'player-declared' });
    const { state: hybridCombat } = startAdjacentCombat(hybridState);
    const blockedHide = resolveCombatAction(
      hybridCombat,
      { sceneId: hybridCombat.sceneId, actorId: 'pc_fighter', action: 'hide' },
      makeFixedCtx([]),
    );
    expect(blockedHide.ok).toBe(false);
    if (!blockedHide.ok) expect(blockedHide.code).toBe('WRONG_MODE');
  });

  it('supports Grapple and Shove (prone & push) replacing one attack in Extra Attack', () => {
    const base = makeFighterState({ level: 5 });
    const { state } = startAdjacentCombat(base);

    // Grapple replaces attack 1 of 2 (DC = 8 + 3 STR + 3 PB = 14)
    const grappled = resolveCombatAction(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_fighter',
        action: 'grapple',
        targetId: 'goblin_1',
      },
      makeFixedCtx([5]), // goblin DEX save 5 + 1 = 6 < 14 -> grappled
    );
    expect(grappled.ok).toBe(true);
    if (!grappled.ok) return;
    expect(grappled.saveResult?.saved).toBe(false);
    expect(grappled.conditionApplied).toBe('grappled');
    expect(grappled.attacksRemaining).toBe(1);
    const g1 = grappled.nextState.combat!.combatants.find((c) => c.id === 'goblin_1')!;
    expect(g1.conditions).toContain('grappled');
    expect(g1.movementRemaining).toBe(0);

    // Shove (push) uses attack 2 of 2
    const shoved = resolveCombatAction(
      grappled.nextState,
      {
        sceneId: state.sceneId,
        actorId: 'pc_fighter',
        action: 'shove',
        shoveMode: 'push',
        targetId: 'goblin_1',
      },
      makeFixedCtx([4]),
    );
    expect(shoved.ok).toBe(true);
    if (!shoved.ok) return;
    expect(shoved.pushedFeet).toBe(5);
    expect(shoved.attacksRemaining).toBe(0);
    expect(
      shoved.nextState.combat!.combatants.find((c) => c.id === 'goblin_1')?.position,
    ).toEqual({ x: 3, y: 3 });

    // Shove (prone) from fresh state
    const proned = resolveCombatAction(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_fighter',
        action: 'shove',
        shoveMode: 'prone',
        targetId: 'goblin_1',
      },
      makeFixedCtx([4]),
    );
    expect(proned.ok).toBe(true);
    if (!proned.ok) return;
    expect(proned.conditionApplied).toBe('prone');
  });

  it('triggers Opportunity Attack on leaving reach, consumes reaction once, and blocks on Disengage or forced move', () => {
    const base = makeFighterState();
    const { state, startEvent } = startAdjacentCombat(base, 2);

    // Move away without Disengage -> provokes OA from goblin_1 and goblin_2
    const moved = moveCombatantOnBoard(
      state,
      { combatantId: 'pc_fighter', to: { x: 0, y: 0 } },
      makeFixedCtx([]),
    );
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.opportunityAttackTriggers.length).toBeGreaterThanOrEqual(1);
    expect(moved.nextState.combat?.pendingOpportunityAttacks?.length).toBeGreaterThanOrEqual(1);

    // Resolve OA reaction (even though target is now out of melee reach)
    const oa1 = resolveOpportunityAttack(
      moved.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'goblin_1',
        targetId: 'pc_fighter',
        attackId: 'scimitar',
      },
      makeFixedCtx([18, 4]),
    );
    expect(oa1.ok).toBe(true);
    if (!oa1.ok) return;
    expect(oa1.hit).toBe(true);

    // Second OA by same attacker fails with REACTION_ALREADY_USED
    const oa2 = resolveOpportunityAttack(
      oa1.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'goblin_1',
        targetId: 'pc_fighter',
        attackId: 'scimitar',
      },
      makeFixedCtx([18, 4]),
    );
    expect(oa2.ok).toBe(false);
    if (!oa2.ok) expect(oa2.code).toBe('REACTION_ALREADY_USED');

    // Rollback restores state cleanly
    const rb = rollbackToSeq(
      base,
      [startEvent, moved.event, oa1.event],
      startEvent.seq,
      makeFixedCtx([]),
    );
    expect(rb.ok).toBe(true);
    if (rb.ok) {
      expect(rb.state.combat?.pendingOpportunityAttacks).toBeUndefined();
      expect(rb.state.characters.pc_fighter?.hp.current).toBe(44);
    }

    // Disengage prevents OA
    const dis = resolveCombatAction(
      state,
      { sceneId: state.sceneId, actorId: 'pc_fighter', action: 'disengage' },
      makeFixedCtx([]),
    );
    expect(dis.ok).toBe(true);
    if (!dis.ok) return;
    const movedSafe = moveCombatantOnBoard(
      dis.nextState,
      { combatantId: 'pc_fighter', to: { x: 0, y: 0 } },
      makeFixedCtx([]),
    );
    expect(movedSafe.ok).toBe(true);
    if (!movedSafe.ok) return;
    expect(movedSafe.opportunityAttackTriggers).toEqual([]);

    const blockedOa = resolveOpportunityAttack(
      movedSafe.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'goblin_1',
        targetId: 'pc_fighter',
        attackId: 'scimitar',
      },
      makeFixedCtx([18, 4]),
    );
    expect(blockedOa.ok).toBe(false);
    if (!blockedOa.ok) expect(blockedOa.code).toBe('OPPORTUNITY_ATTACK_PREVENTED');

    // Forced movement skips movement cost & triggers no OA
    const forcedMove = moveCombatantOnBoard(
      state,
      { combatantId: 'pc_fighter', to: { x: 0, y: 0 }, forced: true },
      makeFixedCtx([]),
    );
    expect(forcedMove.ok).toBe(true);
    if (!forcedMove.ok) return;
    expect(forcedMove.opportunityAttackTriggers).toEqual([]);
    expect(forcedMove.costFeet).toBe(0);
    expect(forcedMove.movementRemainingAfter).toBe(30);
  });
});

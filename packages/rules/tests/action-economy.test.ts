import { describe, expect, it } from 'vitest';
import {
  advanceCombatTurn,
  createAguasQuietasInitialState,
  createDefaultAuthority,
  reduceEvents,
  resolveCastSpell,
  resolveCombatAttack,
  resolveHeal,
  rollbackToSeq,
  startCombat,
  type Character,
  type CombatEnemyDefinition,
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
    now: () => '2026-12-02T01:40:00.000Z',
  };
}

const BANDIT_ENEMY: CombatEnemyDefinition = {
  id: 'bandit_1',
  name: 'Bandido del muelle',
  hp: 30,
  ac: 12,
  speed: 40,
  dexMod: 1,
  attacks: [
    {
      id: 'scimitar',
      nameEs: 'Cimitarra',
      attackBonus: 4,
      damageDice: '1d6+2',
      damageType: 'slashing',
    },
  ],
};

function makeTestState(): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp_econ',
    sessionId: 'sess_econ',
    ruleset: '5e-full',
  });

  const kael: Character = {
    ...base.characters.pc_kael!,
    hp: { current: 6, max: 11, temp: 0 },
    inventory: [
      ...base.characters.pc_kael!.inventory,
      { itemId: 'potion-of-healing', name: 'Poción de curación', quantity: 2 },
    ],
  };

  const seraphina: Character = {
    id: 'pc_seraphina',
    name: 'Seraphina Voss',
    species: 'Humana',
    className: 'Clériga',
    level: 1,
    abilities: { str: 12, dex: 10, con: 14, int: 10, wis: 16, cha: 14 },
    skillProficiencies: { medicine: 'proficient', religion: 'proficient' },
    savingThrowProficiencies: ['wis', 'cha'],
    hp: { current: 7, max: 10, temp: 0 },
    ac: 16,
    speed: 30,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [
      { itemId: 'mace', name: 'Maza', quantity: 1 },
      { itemId: 'potion-of-healing', name: 'Poción de curación', quantity: 2 },
    ],
    spellSlots: { '1': { current: 4, max: 4 } },
    spellcastingAbility: 'wis',
    knownSpells: [
      'guiding-bolt',
      'healing-word',
      'shield-of-faith',
      'shield',
      'ray-of-frost',
    ],
    concentratingOn: null,
    authority: createDefaultAuthority('digital'),
    rollAuthority: 'engine-rolled',
  };

  return {
    ...base,
    characters: {
      pc_kael: kael,
      pc_seraphina: seraphina,
    },
  };
}

describe('Combat Action Economy (5e SRD 5.2.1)', () => {
  it('initializes economy fields in startCombat and enforces action, bonus_action, and reaction limits', () => {
    const initial = makeTestState();
    // Kael init 18, Seraphina init 14, Bandit init 10
    const started = startCombat(
      initial,
      { sceneId: initial.sceneId, enemies: [BANDIT_ENEMY] },
      makeFixedCtx([15, 14, 9]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const kaelCb = started.combat.combatants.find((c) => c.id === 'pc_kael')!;
    const banditCb = started.combat.combatants.find((c) => c.id === 'bandit_1')!;
    expect(kaelCb.actionUsed).toBe(false);
    expect(kaelCb.bonusActionUsed).toBe(false);
    expect(kaelCb.reactionUsed).toBe(false);
    expect(kaelCb.movementRemaining).toBe(35);
    expect(banditCb.speed).toBe(40);
    expect(banditCb.movementRemaining).toBe(40);

    // 1. Kael uses Action to attack
    const atk1 = resolveCombatAttack(
      started.nextState,
      {
        sceneId: initial.sceneId,
        attackerId: 'pc_kael',
        targetId: 'bandit_1',
        attackId: 'shortbow',
      },
      makeFixedCtx([15, 4]),
    );
    expect(atk1.ok).toBe(true);
    if (!atk1.ok) return;
    expect(atk1.combat.combatants.find((c) => c.id === 'pc_kael')?.actionUsed).toBe(true);

    // 2. Second Action attack in same turn fails with ACTION_ALREADY_USED
    const atk2 = resolveCombatAttack(
      atk1.nextState,
      {
        sceneId: initial.sceneId,
        attackerId: 'pc_kael',
        targetId: 'bandit_1',
        attackId: 'shortbow',
      },
      makeFixedCtx([15, 4]),
    );
    expect(atk2.ok).toBe(false);
    if (!atk2.ok) expect(atk2.code).toBe('ACTION_ALREADY_USED');

    // 3. Bonus action (off-hand attack) succeeds independently, then duplicate bonus_action fails
    const bonusAtk = resolveCombatAttack(
      atk1.nextState,
      {
        sceneId: initial.sceneId,
        attackerId: 'pc_kael',
        targetId: 'bandit_1',
        attackId: 'shortsword',
        actionCost: 'bonus_action',
      },
      makeFixedCtx([14, 3]),
    );
    expect(bonusAtk.ok).toBe(true);
    if (!bonusAtk.ok) return;
    expect(bonusAtk.combat.combatants.find((c) => c.id === 'pc_kael')?.bonusActionUsed).toBe(true);

    const dupBonusAtk = resolveCombatAttack(
      bonusAtk.nextState,
      {
        sceneId: initial.sceneId,
        attackerId: 'pc_kael',
        targetId: 'bandit_1',
        attackId: 'shortsword',
        actionCost: 'bonus_action',
      },
      makeFixedCtx([14, 3]),
    );
    expect(dupBonusAtk.ok).toBe(false);
    if (!dupBonusAtk.ok) expect(dupBonusAtk.code).toBe('BONUS_ACTION_ALREADY_USED');

    // 4. Reaction attack succeeds independently, then duplicate reaction fails
    const reactAtk = resolveCombatAttack(
      bonusAtk.nextState,
      {
        sceneId: initial.sceneId,
        attackerId: 'pc_kael',
        targetId: 'bandit_1',
        attackId: 'shortsword',
        actionCost: 'reaction',
      },
      makeFixedCtx([14, 3]),
    );
    expect(reactAtk.ok).toBe(true);
    if (!reactAtk.ok) return;
    expect(reactAtk.combat.combatants.find((c) => c.id === 'pc_kael')?.reactionUsed).toBe(true);

    const dupReactAtk = resolveCombatAttack(
      reactAtk.nextState,
      {
        sceneId: initial.sceneId,
        attackerId: 'pc_kael',
        targetId: 'bandit_1',
        attackId: 'shortsword',
        actionCost: 'reaction',
      },
      makeFixedCtx([14, 3]),
    );
    expect(dupReactAtk.ok).toBe(false);
    if (!dupReactAtk.ok) expect(dupReactAtk.code).toBe('REACTION_ALREADY_USED');
  });

  it('tracks spell action costs (action, bonus_action, reaction) in combat and stays unrestricted out of combat', () => {
    const initial = makeTestState();

    // Outside combat: multiple action/bonus/reaction spells succeed freely
    const out1 = resolveCastSpell(
      initial,
      {
        sceneId: initial.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'healing-word',
        targetId: 'pc_kael',
      },
      makeFixedCtx([3, 2]),
    );
    expect(out1.ok).toBe(true);
    if (!out1.ok) return;
    const out2 = resolveCastSpell(
      out1.nextState,
      {
        sceneId: initial.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'healing-word',
        targetId: 'pc_kael',
      },
      makeFixedCtx([2, 2]),
    );
    expect(out2.ok).toBe(true);

    const started = startCombat(
      initial,
      { sceneId: initial.sceneId, enemies: [BANDIT_ENEMY] },
      makeFixedCtx([15, 14, 9]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    // Action spell (guiding-bolt)
    const gb = resolveCastSpell(
      started.nextState,
      {
        sceneId: initial.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'guiding-bolt',
        targetId: 'bandit_1',
      },
      makeFixedCtx([15, 4, 4, 4, 4]),
    );
    expect(gb.ok).toBe(true);
    if (!gb.ok) return;

    // Bonus action spell (healing-word) in same turn succeeds
    const hw = resolveCastSpell(
      gb.nextState,
      {
        sceneId: initial.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'healing-word',
        targetId: 'pc_kael',
      },
      makeFixedCtx([2, 2]),
    );
    expect(hw.ok).toBe(true);
    if (!hw.ok) return;

    // Reaction spell (shield) in same round succeeds
    const sh = resolveCastSpell(
      hw.nextState,
      {
        sceneId: initial.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'shield',
        targetId: 'pc_seraphina',
      },
      makeFixedCtx([]),
    );
    expect(sh.ok).toBe(true);
    if (!sh.ok) return;

    const seraCb = sh.nextState.combat?.combatants.find((c) => c.id === 'pc_seraphina');
    expect(seraCb?.actionUsed).toBe(true);
    expect(seraCb?.bonusActionUsed).toBe(true);
    expect(seraCb?.reactionUsed).toBe(true);

    // Duplicate bonus action (shield-of-faith) fails without spending slots
    const dupBonus = resolveCastSpell(
      sh.nextState,
      {
        sceneId: initial.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'shield-of-faith',
        targetId: 'pc_kael',
      },
      makeFixedCtx([]),
    );
    expect(dupBonus.ok).toBe(false);
    if (!dupBonus.ok) expect(dupBonus.code).toBe('BONUS_ACTION_ALREADY_USED');
    expect(sh.nextState.characters.pc_seraphina?.spellSlots['1']?.current).toBe(1);

    // Duplicate reaction (shield) fails
    const dupReact = resolveCastSpell(
      sh.nextState,
      {
        sceneId: initial.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'shield',
      },
      makeFixedCtx([]),
    );
    expect(dupReact.ok).toBe(false);
    if (!dupReact.ok) expect(dupReact.code).toBe('REACTION_ALREADY_USED');
  });

  it('tracks resolveHeal action costs, syncs healed HP & unconscious removal to combat, and resets economy cleanly on turn advance + rollback', () => {
    const base = makeTestState();
    const downedKael: Character = {
      ...base.characters.pc_kael!,
      hp: { current: 0, max: 11, temp: 0 },
      conditions: ['unconscious'],
      deathSaves: { successes: 0, failures: 1, stable: false },
    };
    const initial: GameState = {
      ...base,
      characters: {
        ...base.characters,
        pc_kael: downedKael,
      },
    };
    const events: GameEvent[] = [];

    // Seraphina init=14 (idx 0), Kael init=8 (downed/defeated), Bandit init=7
    const started = startCombat(
      initial,
      { sceneId: initial.sceneId, enemies: [BANDIT_ENEMY] },
      makeFixedCtx([5, 14, 6]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    events.push(started.event);

    // 1. Seraphina uses bonus_action potion on downed Kael -> revives him and syncs combatant HP + clears unconscious
    const potionHeal = resolveHeal(
      started.nextState,
      {
        sceneId: initial.sceneId,
        actorId: 'pc_seraphina',
        targetId: 'pc_kael',
        source: 'potion',
        reason: 'Poción de emergencia',
      },
      makeFixedCtx([3, 3]), // 3+3+2 = 8 HP
    );
    expect(potionHeal.ok).toBe(true);
    if (!potionHeal.ok) return;
    events.push(potionHeal.event);

    const kaelAfterHeal = potionHeal.nextState.combat?.combatants.find(
      (c) => c.id === 'pc_kael',
    );
    const seraAfterHeal = potionHeal.nextState.combat?.combatants.find(
      (c) => c.id === 'pc_seraphina',
    );
    expect(kaelAfterHeal?.hp.current).toBe(8);
    expect(kaelAfterHeal?.defeated).toBe(false);
    expect(kaelAfterHeal?.conditions ?? []).not.toContain('unconscious');
    expect(seraAfterHeal?.bonusActionUsed).toBe(true);
    expect(seraAfterHeal?.actionUsed).toBe(false);

    // Second bonus_action potion in same turn fails before consuming inventory
    const dupPotion = resolveHeal(
      potionHeal.nextState,
      {
        sceneId: initial.sceneId,
        actorId: 'pc_seraphina',
        targetId: 'pc_seraphina',
        source: 'potion',
        reason: 'Segunda poción',
      },
      makeFixedCtx([2, 2]),
    );
    expect(dupPotion.ok).toBe(false);
    if (!dupPotion.ok) expect(dupPotion.code).toBe('BONUS_ACTION_ALREADY_USED');
    expect(
      potionHeal.nextState.characters.pc_seraphina?.inventory.find(
        (i) => i.itemId === 'potion-of-healing',
      )?.quantity,
    ).toBe(1);

    // 2. Seraphina casts Ray of Frost (Action) on Kael (test movementRemaining reset after expiry) & uses Shield (Reaction)
    const rof = resolveCastSpell(
      potionHeal.nextState,
      {
        sceneId: initial.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'ray-of-frost',
        targetId: 'pc_kael',
      },
      makeFixedCtx([18, 2]), // hit, 2 cold dmg -> Kael 6 HP
    );
    expect(rof.ok).toBe(true);
    if (!rof.ok) return;
    events.push(rof.event);

    const shield = resolveCastSpell(
      rof.nextState,
      {
        sceneId: initial.sceneId,
        casterId: 'pc_seraphina',
        spellId: 'shield',
      },
      makeFixedCtx([]),
    );
    expect(shield.ok).toBe(true);
    if (!shield.ok) return;
    events.push(shield.event);

    // 3. Advance turn from Seraphina -> Kael:
    // - Seraphina's reactionUsed stays TRUE until her next turn!
    // - Kael gets speed 25 (35 - 10 from Ray of Frost) on his turn start
    const toKael = advanceCombatTurn(
      shield.nextState,
      { sceneId: initial.sceneId },
      makeFixedCtx([]),
    );
    expect(toKael.ok).toBe(true);
    if (!toKael.ok) return;
    events.push(toKael.event);
    expect(toKael.activeCombatant.id).toBe('pc_kael');
    expect(toKael.activeCombatant.movementRemaining).toBe(25);
    expect(
      toKael.combat.combatants.find((c) => c.id === 'pc_seraphina')?.reactionUsed,
    ).toBe(true);

    // Advance turn Kael -> Bandit -> Seraphina:
    // - At start of Seraphina's turn, Shield AND Ray of Frost expire, and Seraphina's action/bonus/reaction reset!
    const toBandit = advanceCombatTurn(toKael.nextState, { sceneId: initial.sceneId }, makeFixedCtx([]));
    expect(toBandit.ok).toBe(true);
    if (!toBandit.ok) return;
    events.push(toBandit.event);

    const backToSera = advanceCombatTurn(toBandit.nextState, { sceneId: initial.sceneId }, makeFixedCtx([]));
    expect(backToSera.ok).toBe(true);
    if (!backToSera.ok) return;
    events.push(backToSera.event);
    expect(backToSera.activeCombatant.id).toBe('pc_seraphina');
    expect(backToSera.activeCombatant.actionUsed).toBe(false);
    expect(backToSera.activeCombatant.bonusActionUsed).toBe(false);
    expect(backToSera.activeCombatant.reactionUsed).toBe(false);
    expect(backToSera.activeCombatant.movementRemaining).toBe(30);

    // Advance to Kael again after Ray of Frost expired -> movementRemaining is back to 35!
    const toKaelAgain = advanceCombatTurn(backToSera.nextState, { sceneId: initial.sceneId }, makeFixedCtx([]));
    expect(toKaelAgain.ok).toBe(true);
    if (!toKaelAgain.ok) return;
    events.push(toKaelAgain.event);
    expect(toKaelAgain.activeCombatant.movementRemaining).toBe(35);

    // Replay & rollback parity
    expect(reduceEvents(initial, events)).toEqual(toKaelAgain.nextState);
    const rb = rollbackToSeq(initial, events, 2, {
      createId: () => 'rb_econ',
      now: () => '2026-12-02T01:45:00.000Z',
    });
    expect(rb.ok).toBe(true);
    if (!rb.ok) return;
    const seraAtSeq2 = rb.state.combat?.combatants.find((c) => c.id === 'pc_seraphina');
    expect(seraAtSeq2?.bonusActionUsed).toBe(true);
    expect(seraAtSeq2?.actionUsed).toBe(false);
    expect(seraAtSeq2?.reactionUsed).toBe(false);
  });
});

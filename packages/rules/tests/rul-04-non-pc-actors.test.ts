import { describe, expect, it } from 'vitest';
import {
  createAguasQuietasInitialState,
  createDefaultAuthority,
  resolveCastSpell,
  resolveCheck,
  resolveCombatAttack,
  resolveConditionChange,
  resolveDamageRoll,
  resolveSave,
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

function makePaladinState(): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp-9e',
    sessionId: 'sess-9e',
    ruleset: '5e-full',
  });
  const paladin: Character = {
    id: 'pc_paladin',
    name: 'Aldric',
    species: 'Humano',
    classId: 'paladin',
    className: 'Paladín',
    level: 2,
    abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 12, cha: 16 },
    skillProficiencies: { athletics: 'proficient' },
    savingThrowProficiencies: ['wis', 'cha'],
    hp: { current: 20, max: 20, temp: 0 },
    ac: 16,
    speed: 30,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [{ itemId: 'longsword', name: 'Espada larga', quantity: 1 }],
    spellSlots: { '1': { current: 2, max: 2 } },
    spellcastingAbility: 'cha',
    knownSpells: ['divine-smite', 'sleep', 'fire-bolt'],
    concentratingOn: null,
    authority: createDefaultAuthority('digital'),
    rollAuthority: 'engine-rolled',
  };
  return { ...base, characters: { pc_paladin: paladin } };
}

describe('RUL-04 (9E-1/2/3): Monstruos y PNJ como actores completos', () => {
  it('hydrates creatureType, savingThrows, skills, conditionImmunities, and traitsEs in startCombat', () => {
    const base = makePaladinState();
    const ctx = makeFixedCtx([15, 10, 5]);
    const started = startCombat(
      base,
      {
        sceneId: base.sceneId,
        enemies: [
          {
            id: 'necro_1',
            name: 'Necrófago',
            creatureType: 'Undead',
            hp: 22,
            ac: 12,
            dexMod: 2,
            abilities: { str: 13, dex: 14, con: 10, int: 7, wis: 10, cha: 6 },
            savingThrows: { wis: 5 },
            skills: { stealth: 6 },
            resistances: ['necrotic'],
            vulnerabilities: ['fire'],
            immunities: ['poison'],
            conditionImmunities: ['poisoned'],
            traitsEs: ['Anfibio'],
            attacks: [
              {
                id: 'claws',
                nameEs: 'Garras',
                kind: 'melee',
                attackBonus: 4,
                damageDice: '1d6+2',
                damageType: 'slashing',
                reachFeet: 5,
              },
            ],
          },
        ],
        allies: [
          {
            id: 'mireia',
            name: 'Comandante Mireia',
            creatureType: 'humanoid',
            hp: 38,
            ac: 15,
            dexMod: 3,
            abilities: { str: 14, dex: 16, con: 14, int: 13, wis: 14, cha: 14 },
            savingThrows: { str: 4, con: 4 },
            skills: { insight: 4 },
            attacks: [
              {
                id: 'sword',
                nameEs: 'Espada larga',
                kind: 'melee',
                attackBonus: 5,
                damageDice: '1d8+3',
                damageType: 'slashing',
                reachFeet: 5,
              },
            ],
          },
        ],
      },
      ctx,
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const necro = started.combat.combatants.find((c) => c.id === 'necro_1')!;
    expect(necro.creatureType).toBe('undead');
    expect(necro.savingThrows).toEqual({ wis: 5 });
    expect(necro.skills).toEqual({ stealth: 6 });
    expect(necro.resistances).toEqual(['necrotic']);
    expect(necro.conditionImmunities).toEqual(['poisoned']);
    expect(necro.traitsEs).toEqual(['Anfibio']);

    const mireia = started.combat.combatants.find((c) => c.id === 'mireia')!;
    expect(mireia.kind).toBe('ally');
    expect(mireia.savingThrows).toEqual({ str: 4, con: 4 });
  });

  it('supports non-PC actors in resolveCheck, resolveSave, resolveDamageRoll, and resolveConditionChange with rollback parity', () => {
    const base = makePaladinState();
    const startCtx = makeFixedCtx([15, 10]);
    const started = startCombat(
      base,
      {
        sceneId: base.sceneId,
        enemies: [
          {
            id: 'zombie_1',
            name: 'Zombi',
            creatureType: 'undead',
            hp: 20,
            ac: 10,
            dexMod: -2,
            abilities: { str: 13, dex: 6, con: 16, int: 3, wis: 6, cha: 5 },
            savingThrows: { wis: 4 },
            skills: { stealth: 5 },
            resistances: ['cold'],
            vulnerabilities: ['fire'],
            immunities: ['poison'],
            conditionImmunities: ['poisoned'],
            attacks: [
              {
                id: 'slam',
                nameEs: 'Golpe',
                kind: 'melee',
                attackBonus: 3,
                damageDice: '1d6+1',
                damageType: 'bludgeoning',
                reachFeet: 5,
              },
            ],
          },
        ],
      },
      startCtx,
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const events: GameEvent[] = [started.event];
    let state = started.nextState;

    // resolveCheck uses explicit skill (+5 stealth)
    const chk = resolveCheck(
      state,
      { sceneId: state.sceneId, actorId: 'zombie_1', skill: 'stealth', dc: 14 },
      makeFixedCtx([10]),
    );
    expect(chk.ok).toBe(true);
    if (!chk.ok) return;
    expect(chk.modifier).toBe(5);
    expect(chk.total).toBe(15);
    expect(chk.success).toBe(true);
    events.push(chk.event);
    state = chk.nextState;

    // resolveSave uses explicit savingThrow (+4 wis instead of -2 raw mod)
    const sav = resolveSave(
      state,
      { sceneId: state.sceneId, actorId: 'zombie_1', ability: 'wis', dc: 14 },
      makeFixedCtx([10]),
    );
    expect(sav.ok).toBe(true);
    if (!sav.ok) return;
    expect(sav.modifier).toBe(4);
    expect(sav.total).toBe(14);
    expect(sav.success).toBe(true);
    events.push(sav.event);
    state = sav.nextState;

    // resolveDamageRoll applies resistance (cold halved)
    const dmgCold = resolveDamageRoll(
      state,
      {
        sceneId: state.sceneId,
        sourceActorId: 'pc_paladin',
        targetActorId: 'zombie_1',
        diceExpression: '2d4',
        damageType: 'cold',
      },
      makeFixedCtx([3, 3]), // 6 cold -> 3 applied
    );
    expect(dmgCold.ok).toBe(true);
    if (!dmgCold.ok) return;
    expect(dmgCold.damageRolled).toBe(6);
    expect(dmgCold.damageApplied).toBe(3);
    expect(dmgCold.damageRelation).toBe('resistant');
    expect(dmgCold.hpAfter).toBe(17);
    events.push(dmgCold.event);
    state = dmgCold.nextState;

    // resolveConditionChange filters out immune 'poisoned' and applies 'prone'
    const cond = resolveConditionChange(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'zombie_1',
        addConditions: ['poisoned', 'prone'],
        reason: 'Trampa de veneno y derribo',
      },
      makeFixedCtx([]),
    );
    expect(cond.ok).toBe(true);
    if (!cond.ok) return;
    expect(cond.immuneConditions).toEqual(['poisoned']);
    expect(cond.conditionsAfter).toEqual(['prone']);
    events.push(cond.event);
    state = cond.nextState;

    // Rollback to startCombat restores full HP and removes conditions
    const rb = rollbackToSeq(base, events, started.event.seq, makeFixedCtx([]));
    expect(rb.ok).toBe(true);
    if (rb.ok) {
      const z = rb.state.combat!.combatants.find((c) => c.id === 'zombie_1')!;
      expect(z.hp.current).toBe(20);
      expect(z.conditions ?? []).toEqual([]);
    }
  });

  it('adds +1d8 radiant to divine-smite against undead/fiend and auto-succeeds sleep against undead', () => {
    const base = makePaladinState();
    const started = startCombat(
      base,
      {
        sceneId: base.sceneId,
        enemies: [
          {
            id: 'ghoul_1',
            name: 'Necrófago',
            creatureType: 'undead',
            hp: 40,
            ac: 10,
            dexMod: 0,
            abilities: { str: 12, dex: 10, con: 10, int: 6, wis: 10, cha: 6 },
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
          {
            id: 'bandit_1',
            name: 'Bandido',
            creatureType: 'humanoid',
            hp: 40,
            ac: 10,
            dexMod: 0,
            abilities: { str: 11, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
            attacks: [
              {
                id: 'sword',
                nameEs: 'Espada',
                kind: 'melee',
                attackBonus: 3,
                damageDice: '1d6+1',
                damageType: 'slashing',
                reachFeet: 5,
              },
            ],
          },
        ],
      },
      makeFixedCtx([20, 5, 4]), // paladin first
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    // Sleep auto-succeeds against undead even on natural 1
    const sleepUndead = resolveCastSpell(
      started.nextState,
      {
        sceneId: base.sceneId,
        casterId: 'pc_paladin',
        spellId: 'sleep',
        slotLevel: 1,
        targetId: 'ghoul_1',
      },
      makeFixedCtx([1]),
    );
    expect(sleepUndead.ok).toBe(true);
    if (!sleepUndead.ok) return;
    expect(sleepUndead.savingThrow?.saved).toBe(true);

    // Hit ghoul melee first, then Divine Smite -> 3d8 radiant (2d8 + 1d8 vs undead)
    const hitGhoul = resolveCombatAttack(
      started.nextState,
      {
        sceneId: base.sceneId,
        attackerId: 'pc_paladin',
        targetId: 'ghoul_1',
        attackId: 'longsword',
      },
      makeFixedCtx([15, 4]),
    );
    expect(hitGhoul.ok).toBe(true);
    if (!hitGhoul.ok) return;

    const smiteUndead = resolveCastSpell(
      hitGhoul.nextState,
      {
        sceneId: base.sceneId,
        casterId: 'pc_paladin',
        spellId: 'divine-smite',
        slotLevel: 1,
        targetId: 'ghoul_1',
      },
      makeFixedCtx([4, 5, 6]), // 3d8 = 15
    );
    expect(smiteUndead.ok).toBe(true);
    if (!smiteUndead.ok) return;
    expect(smiteUndead.damageDiceUsed).toBe('3d8');
    expect(smiteUndead.damageApplied).toBe(15);

    // Humanoid target only gets 2d8
    const hitBandit = resolveCombatAttack(
      started.nextState,
      {
        sceneId: base.sceneId,
        attackerId: 'pc_paladin',
        targetId: 'bandit_1',
        attackId: 'longsword',
      },
      makeFixedCtx([15, 4]),
    );
    expect(hitBandit.ok).toBe(true);
    if (!hitBandit.ok) return;

    const smiteBandit = resolveCastSpell(
      hitBandit.nextState,
      {
        sceneId: base.sceneId,
        casterId: 'pc_paladin',
        spellId: 'divine-smite',
        slotLevel: 1,
        targetId: 'bandit_1',
      },
      makeFixedCtx([4, 5]), // 2d8 = 9
    );
    expect(smiteBandit.ok).toBe(true);
    if (!smiteBandit.ok) return;
    expect(smiteBandit.damageDiceUsed).toBe('2d8');
    expect(smiteBandit.damageApplied).toBe(9);
  });
});

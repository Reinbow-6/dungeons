import { describe, expect, it } from 'vitest';
import {
  AGUAS_QUIETAS_PACK,
  buildCustomCharacter,
  calculateCombatXpReward,
  canCharacterLevelUp,
  CLASS_PROGRESSION_SPECS,
  createAguasQuietasInitialState,
  createRng,
  CR_TO_XP,
  endCombat,
  evaluateConcentrationCheck,
  getXpForCr,
  getXpForNextLevel,
  reduceEvents,
  resolveAwardXp,
  resolveCombatAttack,
  resolveLevelUp,
  rollbackToSeq,
  SRD_FEATS_521,
  startCombat,
  XP_THRESHOLDS_BY_LEVEL,
  type CombatEnemyDefinition,
  type GameEvent,
  type GameState,
  type Rng,
} from '../src/index.js';

function makeContext(seed = 42) {
  let idCounter = 0;
  return {
    rng: createRng(seed),
    createId: () => `prog_ev_${++idCounter}`,
    now: () => '2026-12-02T20:00:00.000Z',
  };
}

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
  let idCounter = 0;
  return {
    rng: makeFixedRng(sequence),
    createId: () => `fix_ev_${++idCounter}`,
    now: () => '2026-12-02T20:05:00.000Z',
  };
}

function makeFighterState(): GameState {
  const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
  const built = buildCustomCharacter(
    {
      id: 'pc_brenna',
      name: 'Brenna de Piedrafría',
      speciesId: 'human',
      classId: 'fighter',
      backgroundId: 'soldier',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 15, dex: 12, con: 14, int: 10, wis: 13, cha: 8 },
      backgroundBonuses: { str: 2, con: 1 }, // STR 17, CON 15 (+2 mod)
      chosenSkills: ['athletics', 'perception'],
    },
    'digital',
  );
  if (!built.ok) throw new Error(built.messageEs);
  return {
    ...base,
    characters: {
      pc_brenna: built.character,
    },
  };
}

describe('SRD 5.2.1 Progression, XP, Feats & Level-Up', () => {
  it('exposes official SRD 5.2.1 XP thresholds, CR-to-XP table, 6 core classes, and 6 feats', () => {
    expect(XP_THRESHOLDS_BY_LEVEL[1]).toBe(0);
    expect(XP_THRESHOLDS_BY_LEVEL[2]).toBe(300);
    expect(XP_THRESHOLDS_BY_LEVEL[5]).toBe(6500);
    expect(XP_THRESHOLDS_BY_LEVEL[20]).toBe(355000);

    expect(getXpForNextLevel(1)).toBe(300);
    expect(getXpForNextLevel(4)).toBe(6500);
    expect(getXpForNextLevel(20)).toBeNull();

    expect(CR_TO_XP[0.5]).toBe(100);
    expect(CR_TO_XP[2]).toBe(450);
    expect(getXpForCr(0.125)).toBe(25);
    expect(getXpForCr(5)).toBe(1800);

    expect(Object.keys(CLASS_PROGRESSION_SPECS).sort()).toEqual([
      'barbarian',
      'bard',
      'cleric',
      'druid',
      'fighter',
      'monk',
      'paladin',
      'ranger',
      'rogue',
      'sorcerer',
      'warlock',
      'wizard',
    ]);
    expect(CLASS_PROGRESSION_SPECS.wizard.spellSlotsByLevel[5]).toEqual({
      '1': 4,
      '2': 3,
      '3': 2,
    });
    expect(CLASS_PROGRESSION_SPECS.ranger.spellSlotsByLevel[1]).toEqual({
      '1': 2,
    });

    expect(Object.keys(SRD_FEATS_521).sort()).toEqual([
      'alert',
      'athlete',
      'lucky',
      'magic_initiate',
      'musician',
      'observant',
      'savage_attacker',
      'skilled',
      'tough',
      'war_caster',
    ]);
  });

  it('computes combat XP reward from bestiary and exposes enemyXpTotal on endCombat victory', () => {
    const initial = makeFighterState();
    const scout: CombatEnemyDefinition = {
      id: 'exp_1',
      name: 'Explorador de la Espesura',
      creatureId: 'explorador_espesura',
      hp: 5,
      ac: 10,
      dexMod: 2,
      attacks: [
        {
          id: 'bow',
          nameEs: 'Arco',
          attackBonus: 4,
          damageDice: '1d6+2',
          damageType: 'piercing',
        },
      ],
    };
    const mireia: CombatEnemyDefinition = {
      id: 'mireia_1',
      name: 'Comandante Mireia',
      creatureId: 'comandante_mireia',
      hp: 38,
      ac: 15,
      dexMod: 3,
      attacks: [
        {
          id: 'sword',
          nameEs: 'Espada',
          attackBonus: 5,
          damageDice: '1d8+3',
          damageType: 'slashing',
        },
      ],
    };

    const started = startCombat(
      initial,
      { sceneId: 'escena_01_orilla', enemies: [scout, mireia] },
      makeFixedCtx([18, 5, 4]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    // Defeat scout_1 (5 HP) -> d20=15, 1d8=5+3=8 dmg
    const atk = resolveCombatAttack(
      started.nextState,
      {
        sceneId: 'escena_01_orilla',
        attackerId: 'pc_brenna',
        targetId: 'exp_1',
      },
      makeFixedCtx([15, 5]),
    );
    expect(atk.ok).toBe(true);
    if (!atk.ok) return;

    // Only exp_1 is defeated -> 100 XP (explorador_espesura CR 1/2 = 100), not Mireia (still alive)
    expect(
      calculateCombatXpReward(atk.combat, AGUAS_QUIETAS_PACK.bestiary),
    ).toBe(100);

    const endedVictory = endCombat(
      atk.nextState,
      { sceneId: 'escena_01_orilla', outcome: 'victory' },
      makeContext(),
      { bestiary: AGUAS_QUIETAS_PACK.bestiary },
    );
    expect(endedVictory.ok).toBe(true);
    if (!endedVictory.ok) return;
    expect(endedVictory.enemyXpTotal).toBe(100);
    expect(endedVictory.event.payload.enemyXpTotal).toBe(100);

    const endedFled = endCombat(
      atk.nextState,
      { sceneId: 'escena_01_orilla', outcome: 'fled' },
      makeContext(),
      { bestiary: AGUAS_QUIETAS_PACK.bestiary },
    );
    expect(endedFled.ok).toBe(true);
    if (!endedFled.ok) return;
    expect(endedFled.enemyXpTotal).toBeUndefined();
  });

  it('awards XP (split & direct), validates thresholds, applies Tough feat + rollback deterministically', () => {
    const initial = makeFighterState();
    const ctx = makeContext(12);
    const events: GameEvent[] = [];

    expect(canCharacterLevelUp(initial.characters.pc_brenna!)).toBe(false);

    // 1. Level-up without enough XP fails
    const premature = resolveLevelUp(
      initial,
      { actorId: 'pc_brenna', hpMethod: 'average' },
      ctx,
    );
    expect(premature.ok).toBe(false);
    if (!premature.ok) expect(premature.code).toBe('INSUFFICIENT_XP');

    // 2. Award 2700 XP (enough to reach level 4 threshold)
    const award = resolveAwardXp(
      initial,
      {
        sceneId: 'escena_01_orilla',
        amount: 2700,
        reason: 'Vencieron a la patrulla ribereña',
      },
      ctx,
    );
    expect(award.ok).toBe(true);
    if (!award.ok) return;
    events.push(award.event);
    expect(award.awards[0]).toMatchObject({
      actorId: 'pc_brenna',
      xpBefore: 0,
      xpGained: 2700,
      xpAfter: 2700,
      canLevelUp: true,
      nextLevelXp: 300,
    });

    // 3. Level 1 -> 2 (average: d10 -> 6 + 2 CON = 8 HP; 12 -> 20)
    const lv2 = resolveLevelUp(
      award.nextState,
      { actorId: 'pc_brenna', hpMethod: 'average' },
      ctx,
    );
    expect(lv2.ok).toBe(true);
    if (!lv2.ok) return;
    events.push(lv2.event);
    expect(lv2.levelAfter).toBe(2);
    expect(lv2.hpGained).toBe(8);
    expect(lv2.hpMaxAfter).toBe(20);
    expect(lv2.nextState.characters.pc_brenna!.hitDice).toEqual({
      die: 'd10',
      current: 2,
      max: 2,
    });
    expect(
      lv2.nextState.characters.pc_brenna!.features?.some(
        (f) => f.id === 'action_surge',
      ),
    ).toBe(true);

    // Passing feat at level 3 must fail (ASI_NOT_AVAILABLE)
    const badFeatLv3 = resolveLevelUp(
      lv2.nextState,
      { actorId: 'pc_brenna', featId: 'tough' },
      ctx,
    );
    expect(badFeatLv3.ok).toBe(false);
    if (!badFeatLv3.ok) expect(badFeatLv3.code).toBe('ASI_NOT_AVAILABLE');

    // 4. Level 2 -> 3 (rolled HP: fixed roll 9 + 2 CON = 11 HP; 20 -> 31)
    const lv3 = resolveLevelUp(
      lv2.nextState,
      { actorId: 'pc_brenna', hpMethod: 'roll' },
      makeFixedCtx([9]),
    );
    expect(lv3.ok).toBe(true);
    if (!lv3.ok) return;
    events.push(lv3.event);
    expect(lv3.hitDieRoll).toBe(9);
    expect(lv3.hpGained).toBe(11);
    expect(lv3.hpMaxAfter).toBe(31);

    // 5. Level 3 -> 4 with Tough feat (+2 * 4 = +8 retroactive/current HP + 8 base = +16 HP; 31 -> 47)
    const lv4 = resolveLevelUp(
      lv3.nextState,
      { actorId: 'pc_brenna', hpMethod: 'average', featId: 'tough' },
      ctx,
    );
    expect(lv4.ok).toBe(true);
    if (!lv4.ok) return;
    events.push(lv4.event);
    expect(lv4.levelAfter).toBe(4);
    expect(lv4.featApplied?.id).toBe('tough');
    expect(lv4.hpGained).toBe(16);
    expect(lv4.hpMaxAfter).toBe(47);
    expect(lv4.nextState.characters.pc_brenna!.hp.current).toBe(47);

    // 6. Milestone level 4 -> 5 continues Tough +2 HP/level (8 base + 2 Tough = +10 HP; 47 -> 57)
    const lv5 = resolveLevelUp(
      lv4.nextState,
      { actorId: 'pc_brenna', hpMethod: 'average', milestone: true },
      ctx,
    );
    expect(lv5.ok).toBe(true);
    if (!lv5.ok) return;
    events.push(lv5.event);
    expect(lv5.levelAfter).toBe(5);
    expect(lv5.hpGained).toBe(10);
    expect(lv5.hpMaxAfter).toBe(57);
    expect(
      lv5.nextState.characters.pc_brenna!.features?.some(
        (f) => f.id === 'extra_attack',
      ),
    ).toBe(true);

    // Replay parity
    expect(reduceEvents(initial, events)).toEqual(lv5.nextState);

    // Rollback to seq 3 (level 3, before Tough feat at seq 4)
    const rb = rollbackToSeq(initial, events, 3, {
      createId: () => 'rb_prog_1',
      now: () => '2026-12-02T20:10:00.000Z',
    });
    expect(rb.ok).toBe(true);
    if (!rb.ok) return;
    expect(rb.state.characters.pc_brenna!.level).toBe(3);
    expect(rb.state.characters.pc_brenna!.hp.max).toBe(31);
    expect(
      rb.state.characters.pc_brenna!.features?.some((f) => f.id === 'tough'),
    ).toBe(false);
  });

  it('updates spell slots & knownSpells on caster level-up, applies retroactive CON on ASI, and enforces Alert/War Caster feats', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const wizBuilt = buildCustomCharacter(
      {
        id: 'pc_theron',
        name: 'Theron Ashveil',
        speciesId: 'high_elf',
        classId: 'wizard',
        backgroundId: 'sage',
        abilityMethod: 'standard-array',
        baseAbilities: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
        backgroundBonuses: { int: 2, con: 1 }, // INT 17, CON 14 (+2)
        chosenSkills: ['arcana', 'investigation'],
      },
      'digital',
    );
    if (!wizBuilt.ok) throw new Error(wizBuilt.messageEs);
    const state: GameState = {
      ...base,
      characters: {
        pc_theron: {
          ...wizBuilt.character,
          xp: 3500,
          concentratingOn: 'Bendición',
        },
      },
    };
    const ctx = makeContext(55);

    // Lv 1 -> 2: spell slots 1st level 2 -> 3, learns new spell
    const lv2 = resolveLevelUp(
      state,
      {
        actorId: 'pc_theron',
        hpMethod: 'average',
        newSpells: ['thunderwave'],
      },
      ctx,
    );
    expect(lv2.ok).toBe(true);
    if (!lv2.ok) return;
    expect(lv2.nextState.characters.pc_theron!.spellSlots['1']).toEqual({
      current: 3,
      max: 3,
    });
    expect(lv2.nextState.characters.pc_theron!.knownSpells).toContain(
      'thunderwave',
    );

    // Lv 2 -> 3: unlocks 2nd-level spell slots (2)
    const lv3 = resolveLevelUp(
      lv2.nextState,
      {
        actorId: 'pc_theron',
        hpMethod: 'average',
        newSpells: ['scorching-ray'],
      },
      ctx,
    );
    expect(lv3.ok).toBe(true);
    if (!lv3.ok) return;
    expect(lv3.nextState.characters.pc_theron!.spellSlots['2']).toEqual({
      current: 2,
      max: 2,
    });

    // Lv 3 -> 4: ASI +2 CON (14 -> 16, mod +2 -> +3) grants +3 retroactive HP for levels 1..3 + (4+3)=7 = +10 HP!
    const lv4 = resolveLevelUp(
      lv3.nextState,
      {
        actorId: 'pc_theron',
        hpMethod: 'average',
        asi: { con: 2 },
      },
      ctx,
    );
    expect(lv4.ok).toBe(true);
    if (!lv4.ok) return;
    expect(lv4.nextState.characters.pc_theron!.abilities.con).toBe(16);
    expect(lv4.hpGained).toBe(10);

    // War Caster grants Advantage on concentration checks (rolls 2 and 15 -> picks 15!)
    const withWarCaster = {
      ...lv4.nextState.characters.pc_theron!,
      features: [
        ...(lv4.nextState.characters.pc_theron!.features ?? []),
        {
          id: 'war_caster',
          nameEs: 'Conjurador de guerra',
          source: 'feat' as const,
          level: 4,
          descriptionEs: 'Ventaja en concentración.',
        },
      ],
    };
    const conc = evaluateConcentrationCheck({
      character: withWarCaster,
      damageApplied: 10,
      hpAfter: 15,
      ruleset: '5e-full',
      rng: makeFixedRng([2, 15]),
    });
    expect(conc?.naturalRoll).toBe(15);
    expect(conc?.maintained).toBe(true);

    // Alert grants +PB (+2 at lv 4) to initiative in startCombat
    const withAlert = {
      ...lv4.nextState,
      characters: {
        pc_theron: {
          ...withWarCaster,
          features: [
            ...withWarCaster.features,
            {
              id: 'alert',
              nameEs: 'Alerta',
              source: 'feat' as const,
              level: 4,
              descriptionEs: '+Comp a iniciativa.',
            },
          ],
        },
      },
    };
    const combat = startCombat(
      withAlert,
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
      makeFixedCtx([10, 10]),
    );
    expect(combat.ok).toBe(true);
    if (!combat.ok) return;
    // Theron: nat 10 + 2 DEX + 2 PB (Alert) = 14
    expect(
      combat.combat.combatants.find((c) => c.id === 'pc_theron')?.initiative,
    ).toBe(14);
  });

  it('splits XP evenly across multiple party members when splitAcrossParty is true', () => {
    const state = makeFighterState();
    const second = buildCustomCharacter(
      {
        id: 'pc_lira',
        name: 'Lira Vael',
        speciesId: 'half_elf',
        classId: 'bard',
        backgroundId: 'entertainer',
        abilityMethod: 'standard-array',
        baseAbilities: { str: 8, dex: 14, con: 12, int: 10, wis: 13, cha: 15 },
        backgroundBonuses: { cha: 2, dex: 1 },
        chosenSkills: ['persuasion', 'deception', 'performance'],
      },
      'digital',
    );
    if (!second.ok) throw new Error(second.messageEs);
    const partyState: GameState = {
      ...state,
      characters: {
        ...state.characters,
        pc_lira: second.character,
      },
    };

    const res = resolveAwardXp(
      partyState,
      { amount: 600, splitAcrossParty: true, reason: 'Emboscada superada' },
      makeContext(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.awards.every((a) => a.xpGained === 300)).toBe(true);
    expect(res.nextState.characters.pc_brenna?.xp).toBe(300);
    expect(res.nextState.characters.pc_lira?.xp).toBe(300);
  });

  it('validates newSpells on resolveLevelUp (non-caster, empty, duplicates, and slot level cap)', () => {
    const fighterState = makeFighterState();
    const ctx = makeContext(77);

    // Non-spellcaster rejected with INVALID_INPUT
    const nonCaster = resolveLevelUp(
      fighterState,
      { actorId: 'pc_brenna', milestone: true, newSpells: ['fire-bolt'] },
      ctx,
    );
    expect(nonCaster.ok).toBe(false);
    if (!nonCaster.ok) expect(nonCaster.code).toBe('INVALID_INPUT');

    // Wizard Lv 1 -> 2 (max slot level 1)
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const wizBuilt = buildCustomCharacter(
      {
        id: 'pc_wiz_val',
        name: 'Alden',
        speciesId: 'human',
        classId: 'wizard',
        abilityMethod: 'standard-array',
        baseAbilities: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
        backgroundBonuses: { int: 2, con: 1 },
        chosenSkills: ['arcana', 'investigation'],
      },
      'digital',
    );
    if (!wizBuilt.ok) throw new Error(wizBuilt.messageEs);
    const wizState: GameState = {
      ...base,
      characters: { pc_wiz_val: wizBuilt.character },
    };

    // Whitespace-only spell rejected
    const blankSpell = resolveLevelUp(
      wizState,
      { actorId: 'pc_wiz_val', milestone: true, newSpells: ['   '] },
      ctx,
    );
    expect(blankSpell.ok).toBe(false);
    if (!blankSpell.ok) expect(blankSpell.code).toBe('INVALID_INPUT');

    // Duplicate in newSpells rejected
    const dupInInput = resolveLevelUp(
      wizState,
      {
        actorId: 'pc_wiz_val',
        milestone: true,
        newSpells: ['thunderwave', 'thunderwave'],
      },
      ctx,
    );
    expect(dupInInput.ok).toBe(false);
    if (!dupInInput.ok) expect(dupInInput.code).toBe('INVALID_INPUT');

    // Already known spell rejected
    const alreadyKnown = resolveLevelUp(
      wizState,
      { actorId: 'pc_wiz_val', milestone: true, newSpells: ['magic-missile'] },
      ctx,
    );
    expect(alreadyKnown.ok).toBe(false);
    if (!alreadyKnown.ok) expect(alreadyKnown.code).toBe('INVALID_INPUT');

    // Level 2 spell rejected at character level 2 (maxSlotLevel = 1)
    const tooHighSpell = resolveLevelUp(
      wizState,
      { actorId: 'pc_wiz_val', milestone: true, newSpells: ['scorching-ray'] },
      ctx,
    );
    expect(tooHighSpell.ok).toBe(false);
    if (!tooHighSpell.ok) expect(tooHighSpell.code).toBe('INVALID_INPUT');

    // Cantrip (level 0) + 1st-level spell accepted
    const validLearn = resolveLevelUp(
      wizState,
      {
        actorId: 'pc_wiz_val',
        milestone: true,
        newSpells: ['prestidigitation', 'thunderwave'],
      },
      ctx,
    );
    expect(validLearn.ok).toBe(true);
    if (validLearn.ok) {
      expect(validLearn.newSpellsLearned).toEqual([
        'prestidigitation',
        'thunderwave',
      ]);
    }
  });
});

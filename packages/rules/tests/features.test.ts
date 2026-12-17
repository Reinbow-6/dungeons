import { describe, expect, it } from 'vitest';
import {
  advanceCombatTurn,
  buildCustomCharacter,
  buildWeaponAttack,
  createAguasQuietasInitialState,
  createRng,
  reduceEvents,
  resolveCastSpell,
  resolveCheck,
  resolveCombatAttack,
  ResolveCastSpellInputSchema,
  ResolveCombatAttackInputSchema,
  resolveHeal,
  resolveTakeRest,
  resolveUseFeature,
  rollbackToSeq,
  startCombat,
  type GameEvent,
  type GameState,
} from '../src/index.js';

function makeCtx(seed = 'feat-test') {
  let idx = 0;
  return {
    rng: createRng(seed),
    createId: () => `ev_feat_${++idx}`,
    now: () => '2026-12-12T12:00:00.000Z',
  };
}

function makeBasePartyState(): GameState {
  const fighter = buildCustomCharacter({
    id: 'pc_fighter',
    name: 'Brenna',
    speciesId: 'dragonborn',
    classId: 'fighter',
    abilityMethod: 'standard-array',
    baseAbilities: { str: 15, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    backgroundBonuses: { str: 2, con: 1 },
    chosenSkills: ['athletics', 'perception'],
    fightingStyleId: 'dueling',
    weaponMasteries: ['longsword', 'handaxe', 'shortbow'],
  });
  const rogue = buildCustomCharacter({
    id: 'pc_rogue',
    name: 'Lira',
    speciesId: 'human',
    classId: 'rogue',
    abilityMethod: 'standard-array',
    baseAbilities: { str: 8, dex: 15, con: 13, int: 12, wis: 14, cha: 10 },
    backgroundBonuses: { dex: 2, con: 1 },
    chosenSkills: ['stealth', 'acrobatics', 'perception', 'investigation'],
    expertiseSkills: ['stealth', 'perception'],
  });
  const bard = buildCustomCharacter({
    id: 'pc_bard',
    name: 'Orfeo',
    speciesId: 'half_elf',
    classId: 'bard',
    abilityMethod: 'standard-array',
    baseAbilities: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 },
    backgroundBonuses: { cha: 2, con: 1 },
    chosenSkills: ['persuasion', 'performance', 'insight'],
  });
  const wizard = buildCustomCharacter({
    id: 'pc_wizard',
    name: 'Theron',
    speciesId: 'high_elf',
    classId: 'wizard',
    abilityMethod: 'standard-array',
    baseAbilities: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    backgroundBonuses: { int: 2, con: 1 },
    chosenSkills: ['arcana', 'investigation'],
    knownSpells: ['fire-bolt', 'magic-missile', 'detect-magic', 'shield'],
  });

  if (!fighter.ok || !rogue.ok || !bard.ok || !wizard.ok) {
    throw new Error('Failed to build test party');
  }

  const base = createAguasQuietasInitialState();
  return {
    ...base,
    characters: {
      pc_fighter: fighter.character,
      pc_rogue: rogue.character,
      pc_bard: bard.character,
      pc_wizard: wizard.character,
    },
  };
}

describe('FEA-04 Class Features & Racial Magic', () => {
  it('wires Fighter Second Wind (use_feature & resolveHeal), short-rest recharge, and rollback', () => {
    const ctx = makeCtx('second-wind');
    const initial = makeBasePartyState();
    initial.characters.pc_fighter!.hp.current = 4;

    const events: GameEvent[] = [];
    const use1 = resolveUseFeature(
      initial,
      { sceneId: initial.sceneId, actorId: 'pc_fighter', featureId: 'second_wind', declaredRoll: 5 },
      ctx,
    );
    expect(use1.ok).toBe(true);
    if (!use1.ok) return;
    events.push(use1.event);
    expect(use1.hpHealed).toBe(6); // 5 + level 1
    expect(use1.usesBefore).toBe(2);
    expect(use1.usesAfter).toBe(1);
    expect(use1.nextState.characters.pc_fighter?.hp.current).toBe(10);
    expect(use1.nextState.characters.pc_fighter?.featureUses?.second_wind?.current).toBe(1);

    // Second wind via resolveHeal(source: 'feature') also consumes second_wind pool
    const use2 = resolveHeal(
      use1.nextState,
      {
        sceneId: initial.sceneId,
        actorId: 'pc_fighter',
        targetId: 'pc_fighter',
        source: 'feature',
        diceExpression: '1d10+1',
        reason: 'Tomar aliento',
      },
      ctx,
    );
    expect(use2.ok).toBe(true);
    if (!use2.ok) return;
    events.push(use2.event);
    expect(use2.nextState.characters.pc_fighter?.featureUses?.second_wind?.current).toBe(0);

    // Fails when 0 uses remain
    const use3 = resolveUseFeature(
      use2.nextState,
      { sceneId: initial.sceneId, actorId: 'pc_fighter', featureId: 'second_wind' },
      ctx,
    );
    expect(use3.ok).toBe(false);
    if (!use3.ok) expect(use3.code).toBe('NO_FEATURE_USES');

    // Short rest restores second_wind to 2/2
    const rest = resolveTakeRest(
      use2.nextState,
      { sceneId: initial.sceneId, actorId: 'pc_fighter', restType: 'short', hitDiceToSpend: 0 },
      ctx,
    );
    expect(rest.ok).toBe(true);
    if (!rest.ok) return;
    expect(rest.nextState.characters.pc_fighter?.featureUses?.second_wind?.current).toBe(2);

    // Rollback to seq 0 restores HP 4 and 2/2 uses
    const rb = rollbackToSeq(initial, events, 0, ctx);
    expect(rb.ok).toBe(true);
    if (!rb.ok) return;
    expect(rb.state.characters.pc_fighter?.hp.current).toBe(4);
    expect(rb.state.characters.pc_fighter?.featureUses?.second_wind?.current).toBe(2);
    expect(reduceEvents(initial, rb.events).characters.pc_fighter?.featureUses?.second_wind?.current).toBe(2);
  });

  it('triggers Rogue Sneak Attack once per turn with advantage or adjacent ally, never with disadvantage', () => {
    const ctx = makeCtx('sneak-attack');
    const base = makeBasePartyState();
    const combatStartRes = startCombat(
      base,
      {
        sceneId: base.sceneId,
        enemies: [
          {
            id: 'bandit_1',
            name: 'Bandido',
            hp: 40,
            ac: 10,
            dexMod: 0,
            attacks: [
              { id: 'scimitar', nameEs: 'Cimitarra', attackBonus: 3, damageDice: '1d6+1', damageType: 'slashing' },
            ],
          },
        ],
      },
      ctx,
    );
    expect(combatStartRes.ok).toBe(true);
    if (!combatStartRes.ok) return;

    const state = combatStartRes.nextState;
    // Place pc_rogue, pc_fighter (adjacent to bandit_1) and bandit_1 on board
    state.combat!.combatants = state.combat!.combatants.map((c) => {
      if (c.actorId === 'pc_rogue') return { ...c, position: { x: 1, y: 1 } };
      if (c.actorId === 'pc_fighter') return { ...c, position: { x: 2, y: 1 } };
      if (c.id === 'bandit_1') return { ...c, position: { x: 3, y: 1 } };
      return c;
    });

    // Hit with adjacent ally -> Sneak Attack (+1d6) triggers
    const atk1 = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_rogue',
        targetId: 'bandit_1',
        attackId: 'shortsword',
        declared: { attackDieResults: [15], damageDieResults: [4] },
      },
      ctx,
    );
    expect(atk1.ok).toBe(true);
    if (!atk1.ok) return;
    expect(atk1.hit).toBe(true);
    expect(atk1.sneakAttackApplied).toBeDefined();
    expect(atk1.sneakAttackApplied?.dice).toBe('1d6');
    expect(atk1.combat.combatants.find((c) => c.actorId === 'pc_rogue')?.sneakAttackUsedThisTurn).toBe(true);

    // Second attack same turn (bonus action) cannot trigger Sneak Attack again
    const atk2 = resolveCombatAttack(
      atk1.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_rogue',
        targetId: 'bandit_1',
        attackId: 'dagger',
        actionCost: 'bonus_action',
        declared: { attackDieResults: [15, 14], damageDieResults: [3] },
      },
      ctx,
    );
    expect(atk2.ok).toBe(true);
    if (!atk2.ok) return;
    expect(atk2.sneakAttackApplied).toBeUndefined();

    // Advance turn around back to rogue resets sneakAttackUsedThisTurn
    let turnState = atk2.nextState;
    for (let i = 0; i < turnState.combat!.combatants.length; i += 1) {
      const adv = advanceCombatTurn(turnState, { sceneId: turnState.sceneId }, ctx);
      if (!adv.ok) break;
      turnState = adv.nextState;
      if (adv.activeCombatant.actorId === 'pc_rogue') break;
    }
    expect(
      turnState.combat!.combatants.find((c) => c.actorId === 'pc_rogue')?.sneakAttackUsedThisTurn,
    ).toBe(false);

    // Disadvantage blocks Sneak Attack even with adjacent ally
    const atkDisadv = resolveCombatAttack(
      turnState,
      {
        sceneId: turnState.sceneId,
        attackerId: 'pc_rogue',
        targetId: 'bandit_1',
        attackId: 'shortsword',
        mode: 'disadvantage',
        declared: { attackDieResults: [15, 16], damageDieResults: [4] },
      },
      ctx,
    );
    expect(atkDisadv.ok).toBe(true);
    if (!atkDisadv.ok) return;
    expect(atkDisadv.sneakAttackApplied).toBeUndefined();
  });

  it('wires Bardic Inspiration (+1d6 consumed on next d20 check) and rollback', () => {
    const ctx = makeCtx('bardic-insp');
    const initial = makeBasePartyState();

    const grant = resolveUseFeature(
      initial,
      { sceneId: initial.sceneId, actorId: 'pc_bard', targetId: 'pc_rogue', featureId: 'bardic_inspiration' },
      ctx,
    );
    expect(grant.ok).toBe(true);
    if (!grant.ok) return;
    expect(grant.usesAfter).toBe(2); // CHA 17 (+3) -> 3 max -> 2 left
    expect(grant.nextState.characters.pc_rogue?.activeEffects).toHaveLength(1);

    const chk = resolveCheck(
      grant.nextState,
      { sceneId: initial.sceneId, actorId: 'pc_rogue', skill: 'stealth', dc: 12 },
      ctx,
    );
    expect(chk.ok).toBe(true);
    if (!chk.ok) return;
    expect(chk.breakdown?.some((b) => b.slug === 'feature:bardic_inspiration:d20')).toBe(true);
    // Consumed on use
    expect(chk.nextState.characters.pc_rogue?.activeEffects).toHaveLength(0);

    const rb = rollbackToSeq(initial, [grant.event, chk.event], 0, ctx);
    expect(rb.ok).toBe(true);
    if (!rb.ok) return;
    expect(rb.state.characters.pc_bard?.featureUses?.bardic_inspiration?.current).toBe(3);
    expect(rb.state.characters.pc_rogue?.activeEffects ?? []).toHaveLength(0);
  });

  it('wires Wizard Arcane Recovery (short rest slots) and Ritual Adept (detect-magic without slot)', () => {
    const ctx = makeCtx('wizard-fea');
    const initial = makeBasePartyState();
    initial.characters.pc_wizard!.spellSlots['1']!.current = 0;

    // Ritual spell out of combat spends 0 slots
    const ritual = resolveCastSpell(
      initial,
      { sceneId: initial.sceneId, casterId: 'pc_wizard', spellId: 'detect-magic', asRitual: true },
      ctx,
    );
    expect(ritual.ok).toBe(true);
    if (!ritual.ok) return;
    expect(ritual.castAsRitual).toBe(true);
    expect(ritual.slotLevelUsed).toBe(0);
    expect(ritual.nextState.characters.pc_wizard?.spellSlots['1']?.current).toBe(0);

    // Arcane recovery restores 1 level-1 slot and consumes 1/1 pool
    const rec = resolveUseFeature(
      ritual.nextState,
      { sceneId: initial.sceneId, actorId: 'pc_wizard', featureId: 'arcane_recovery' },
      ctx,
    );
    expect(rec.ok).toBe(true);
    if (!rec.ok) return;
    expect(rec.recoveredSlots).toEqual({ '1': 1 });
    expect(rec.nextState.characters.pc_wizard?.spellSlots['1']?.current).toBe(1);
    expect(rec.nextState.characters.pc_wizard?.featureUses?.arcane_recovery?.current).toBe(0);

    // Long rest restores arcane_recovery pool
    const longRest = resolveTakeRest(
      rec.nextState,
      { sceneId: initial.sceneId, actorId: 'pc_wizard', restType: 'long' },
      ctx,
    );
    expect(longRest.ok).toBe(true);
    if (!longRest.ok) return;
    expect(longRest.nextState.characters.pc_wizard?.featureUses?.arcane_recovery?.current).toBe(1);
  });

  it('wires Dragonborn Breath Weapon, Barbarian Rage, Paladin Lay on Hands, Sorcerer Innate Sorcery, and Fighter Dueling', () => {
    const ctx = makeCtx('other-fea');
    const initial = makeBasePartyState();

    // Fighter Dueling adds +2 damage to longsword (1d8+3 -> +2 = 1d8+5)
    const longswordProfile = buildWeaponAttack(initial.characters.pc_fighter!, 'longsword');
    expect(longswordProfile.damageDice).toBe('1d8+5');

    // Combat with enemy for Dragonborn Breath Weapon & Barbarian Rage
    const barb = buildCustomCharacter({
      id: 'pc_barb',
      name: 'Kragg',
      speciesId: 'human',
      classId: 'barbarian',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
      backgroundBonuses: { str: 2, con: 1 },
      chosenSkills: ['athletics', 'intimidation'],
    });
    const paladin = buildCustomCharacter({
      id: 'pc_paladin',
      name: 'Aurelia',
      speciesId: 'human',
      classId: 'paladin',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 15, dex: 10, con: 13, int: 8, wis: 12, cha: 14 },
      backgroundBonuses: { str: 2, cha: 1 },
      chosenSkills: ['athletics', 'religion'],
    });
    const sorcerer = buildCustomCharacter({
      id: 'pc_sorc',
      name: 'Lyra',
      speciesId: 'tiefling',
      classId: 'sorcerer',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 },
      backgroundBonuses: { cha: 2, con: 1 },
      chosenSkills: ['arcana', 'persuasion'],
    });
    if (!barb.ok || !paladin.ok || !sorcerer.ok) throw new Error('Failed extra builders');

    const state: GameState = {
      ...initial,
      characters: {
        pc_fighter: initial.characters.pc_fighter!,
        pc_barb: barb.character,
        pc_paladin: { ...paladin.character, hp: { ...paladin.character.hp, current: 5 } },
        pc_sorc: sorcerer.character,
      },
    };

    const combat = startCombat(
      state,
      {
        sceneId: state.sceneId,
        enemies: [
          {
            id: 'goblin_1',
            name: 'Goblin',
            hp: 25,
            ac: 12,
            dexMod: 1,
            attacks: [
              { id: 'club', nameEs: 'Garrote', attackBonus: 4, damageDice: '1d6+2', damageType: 'bludgeoning' },
            ],
          },
        ],
      },
      ctx,
    );
    expect(combat.ok).toBe(true);
    if (!combat.ok) return;

    // Dragonborn Breath Weapon
    const breath = resolveUseFeature(
      combat.nextState,
      { sceneId: state.sceneId, actorId: 'pc_fighter', targetId: 'goblin_1', featureId: 'breath_weapon', damageType: 'fire' },
      ctx,
    );
    expect(breath.ok).toBe(true);
    if (!breath.ok) return;
    expect(breath.breathSave?.dc).toBe(12); // 8 + CON(+2) + PB(+2)
    expect(breath.usesAfter).toBe(1);

    // Barbarian Rage
    const rage = resolveUseFeature(
      breath.nextState,
      { sceneId: state.sceneId, actorId: 'pc_barb', featureId: 'rage' },
      ctx,
    );
    expect(rage.ok).toBe(true);
    if (!rage.ok) return;
    expect(rage.usesAfter).toBe(1);
    expect(rage.nextState.characters.pc_barb?.activeEffects?.some((e) => e.slug === 'feature:rage')).toBe(true);

    // Paladin Lay on Hands (heals 4 from 5 -> 9, leaving 1/5 in pool)
    const loh = resolveUseFeature(
      rage.nextState,
      { sceneId: state.sceneId, actorId: 'pc_paladin', targetId: 'pc_paladin', featureId: 'lay_on_hands', amount: 4 },
      ctx,
    );
    expect(loh.ok).toBe(true);
    if (!loh.ok) return;
    expect(loh.hpAfter).toBe(9);
    expect(loh.usesAfter).toBe(1);

    // Sorcerer Innate Sorcery
    const innate = resolveUseFeature(
      loh.nextState,
      { sceneId: state.sceneId, actorId: 'pc_sorc', featureId: 'innate_sorcery' },
      ctx,
    );
    expect(innate.ok).toBe(true);
    if (!innate.ok) return;
    expect(innate.usesAfter).toBe(1);
    expect(innate.nextState.characters.pc_sorc?.activeEffects?.some((e) => e.slug === 'feature:innate_sorcery')).toBe(true);
  });

  it('tolera el campo `reason` que agrega el modelo en use_feature, cast_spell y combat_attack', () => {
    const base = makeBasePartyState();
    const withReason = resolveUseFeature(
      base,
      {
        sceneId: base.sceneId,
        actorId: 'pc_fighter',
        featureId: 'second_wind',
        declaredRoll: 4,
        reason: 'Cubre la retaguardia',
      },
      makeCtx('reason-tolerance'),
    );
    expect(withReason.ok).toBe(true);

    expect(
      ResolveCastSpellInputSchema.safeParse({
        sceneId: base.sceneId,
        casterId: 'pc_wizard',
        spellId: 'fire-bolt',
        reason: 'Ataca a distancia',
      }).success,
    ).toBe(true);
    expect(
      ResolveCombatAttackInputSchema.safeParse({
        sceneId: base.sceneId,
        attackerId: 'pc_fighter',
        targetId: 'enemigo',
        reason: 'Cubre a Kael',
      }).success,
    ).toBe(true);
  });
});

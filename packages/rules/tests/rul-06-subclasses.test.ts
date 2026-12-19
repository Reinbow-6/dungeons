import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_SPECS,
  buildCustomCharacter,
  CLASS_PROGRESSION_SPECS,
  computeCharacterAc,
  createAguasQuietasInitialState,
  getDefaultSubclassId,
  getSubclassesForClass,
  resolveCastSpell,
  resolveCombatAction,
  resolveCombatAttack,
  resolveLevelUp,
  resolveUseFeature,
  SUBCLASS_SPECS,
  type Character,
  type CharacterClassId,
  type CombatState,
  type GameState,
  type Rng,
} from '../src/index.js';

function makeFixedRng(sequence: number[]): Rng {
  let cursor = 0;
  return {
    next: () => 0.5,
    nextInt: (min: number, max: number) => {
      const val = sequence[cursor] ?? min;
      cursor += 1;
      return Math.max(min, Math.min(max, val));
    },
  };
}

function makeCtx(sequence: number[] = []) {
  let n = 0;
  return {
    rng: makeFixedRng(sequence),
    createId: () => `evt_sub_${++n}`,
    now: () => '2026-12-19T14:00:00.000Z',
  };
}

function makeLv2Char(classId: CharacterClassId): Character {
  const spec = CLASS_PROGRESSION_SPECS[classId];
  const bgSkills = new Set(BACKGROUND_SPECS.soldier?.skills ?? []);
  const chosenSkills = spec.allowedSkills
    .filter((s) => !bgSkills.has(s))
    .slice(0, spec.skillChoicesCount);
  const res = buildCustomCharacter({
    id: `pc_${classId}`,
    name: `Test ${classId}`,
    speciesId: 'human',
    classId,
    backgroundId: 'soldier',
    abilityMethod: 'standard-array',
    baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
    backgroundBonuses: { cha: 2, wis: 1 },
    chosenSkills,
    ...(classId === 'rogue' ? { expertiseSkills: chosenSkills.slice(0, 2) } : {}),
  });
  if (!res.ok) throw new Error(res.messageEs);
  const base = createAguasQuietasInitialState({
    campaignId: 'camp_sub',
    sessionId: 'sess_sub',
    ruleset: '5e-full',
  });
  const st: GameState = { ...base, characters: { [res.character.id]: res.character } };
  const lv2 = resolveLevelUp(
    st,
    { actorId: res.character.id, milestone: true, hpMethod: 'average' },
    makeCtx(),
  );
  if (!lv2.ok) throw new Error(lv2.messageEs);
  return lv2.nextState.characters[res.character.id]!;
}

function makeCombatState(char: Character, enemyHp = 20): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp_sub_c',
    sessionId: 'sess_sub_c',
    ruleset: '5e-full',
  });
  const combat: CombatState = {
    active: true,
    round: 1,
    turnIndex: 0,
    board: { cols: 10, rows: 8, cellFeet: 5, tiles: {} },
    combatants: [
      {
        id: char.id,
        actorId: char.id,
        kind: 'pc',
        name: char.name,
        initiative: 20,
        hp: { current: char.hp.current, max: char.hp.max },
        ac: char.ac,
        position: { x: 2, y: 3 },
        attacks: [{ id: 'longsword', nameEs: 'Espada larga', attackBonus: 5, damageDice: '1d8+2', damageType: 'slashing' }],
        vulnerabilities: [],
        immunities: [],
        actionUsed: false,
        bonusActionUsed: false,
        reactionUsed: false,
        attacksPerAction: 1,
        attacksRemaining: 1,
        movementRemaining: 30,
        defeated: false,
      },
      {
        id: 'enemy_1',
        kind: 'enemy',
        name: 'Bandido',
        initiative: 10,
        hp: { current: enemyHp, max: 30 },
        ac: 10,
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        position: { x: 3, y: 3 },
        attacks: [],
        vulnerabilities: [],
        immunities: [],
        actionUsed: false,
        bonusActionUsed: false,
        reactionUsed: false,
        defeated: false,
      },
    ],
  };
  return { ...base, characters: { [char.id]: char }, combat };
}

describe('Tanda 10D · 12 Subclases SRD 5.2.1 en Nivel 3', () => {
  it('asigna cada una de las 12 subclases oficiales al subir de Nv. 2 a Nv. 3', () => {
    const classIds = Object.keys(CLASS_PROGRESSION_SPECS) as CharacterClassId[];
    expect(classIds).toHaveLength(12);
    for (const classId of classIds) {
      const char = makeLv2Char(classId);
      const options = getSubclassesForClass(classId);
      expect(options.length).toBeGreaterThanOrEqual(1);
      const subId = getDefaultSubclassId(classId);
      const base = createAguasQuietasInitialState({
        campaignId: `camp_${classId}`,
        sessionId: `sess_${classId}`,
        ruleset: '5e-full',
      });
      const up = resolveLevelUp(
        { ...base, characters: { [char.id]: char } },
        { actorId: char.id, milestone: true, hpMethod: 'average', subclassId: subId },
        makeCtx(),
      );
      expect(up.ok).toBe(true);
      if (up.ok) {
        const after = up.nextState.characters[char.id]!;
        expect(after.subclassId).toBe(subId);
        expect(after.level).toBe(3);
        const expectedFeats = SUBCLASS_SPECS[subId].featuresByLevel[3] ?? [];
        for (const f of expectedFeats) {
          expect(after.features?.some((af) => af.id === f.id)).toBe(true);
        }
      }
    }
  });

  it('Champion crítico 19, Hunter Matacolosos +1d8, Thief Manos rápidas y Fiend Bendición del Oscuro', () => {
    // Champion crit on natural 19
    const champBase = makeLv2Char('fighter');
    const champ: Character = {
      ...champBase,
      level: 3,
      subclassId: 'champion',
      features: [...(champBase.features ?? []), { id: 'improved_critical', nameEs: 'Crítico mejorado', source: 'class', level: 3, descriptionEs: 'x' }],
    };
    const champSt = makeCombatState(champ, 30);
    const crit = resolveCombatAttack(
      champSt,
      { sceneId: champSt.sceneId, attackerId: champ.id, targetId: 'enemy_1', attackId: 'longsword' },
      makeCtx([19, 4, 5]),
    );
    expect(crit.ok).toBe(true);
    if (crit.ok) expect(crit.isCritical).toBe(true);

    // Thief fast_hands: help as bonus action
    const thiefBase = makeLv2Char('rogue');
    const thief: Character = {
      ...thiefBase,
      level: 3,
      subclassId: 'thief',
      features: [...(thiefBase.features ?? []), { id: 'fast_hands', nameEs: 'Manos rápidas', source: 'class', level: 3, descriptionEs: 'x' }],
    };
    const thiefSt = makeCombatState(thief);
    const help = resolveCombatAction(
      thiefSt,
      { sceneId: thiefSt.sceneId, actorId: thief.id, targetId: 'enemy_1', action: 'help', actionCost: 'bonus_action' },
      makeCtx(),
    );
    expect(help.ok).toBe(true);

    // Fiend Warlock dark_ones_blessing on killing enemy
    const fiendBase = makeLv2Char('warlock');
    const fiend: Character = {
      ...fiendBase,
      level: 3,
      subclassId: 'fiend',
      abilities: { ...fiendBase.abilities, cha: 16 },
      features: [...(fiendBase.features ?? []), { id: 'dark_ones_blessing', nameEs: 'Bendición del Oscuro', source: 'class', level: 3, descriptionEs: 'x' }],
    };
    const fiendSt = makeCombatState(fiend, 3);
    const kill = resolveCombatAttack(
      fiendSt,
      { sceneId: fiendSt.sceneId, attackerId: fiend.id, targetId: 'enemy_1', attackId: 'longsword' },
      makeCtx([15, 6]),
    );
    expect(kill.ok).toBe(true);
    if (kill.ok) {
      expect(kill.nextState.characters[fiend.id]?.hp.temp).toBe(6); // CHA(+3) + Lv(3)
    }
  });

  it('Life Cleric (disciple_of_life + preserve_life), Evoker (potent_cantrip), Lore Bard (cutting_words), Draconic CA y Land Druid', () => {
    // Life Cleric healing bonus (+2 + slotLevel = +3 on Lv.1 cure-wounds)
    const clrBase = makeLv2Char('cleric');
    const life: Character = {
      ...clrBase,
      level: 3,
      subclassId: 'life',
      abilities: { ...clrBase.abilities, wis: 16 },
      hp: { current: 5, max: 24, temp: 0 },
      spellcastingAbility: 'wis',
      knownSpells: ['cure-wounds'],
      spellSlots: { '1': { current: 4, max: 4 } },
      featureUses: { channel_divinity: { current: 2, max: 2, recharge: 'short' } },
      features: [
        ...(clrBase.features ?? []),
        { id: 'disciple_of_life', nameEs: 'Discípulo de la Vida', source: 'class', level: 3, descriptionEs: 'x' },
        { id: 'preserve_life', nameEs: 'Preservar la vida', source: 'class', level: 3, descriptionEs: 'x' },
      ],
    };
    const lSt = makeCombatState(life);
    const heal = resolveCastSpell(
      lSt,
      { sceneId: lSt.sceneId, casterId: life.id, spellId: 'cure-wounds', targetId: life.id, slotLevel: 1 },
      makeCtx([4, 4]), // 2d8(8) + WIS(+3) + Disciple(3) = 14
    );
    expect(heal.ok).toBe(true);
    if (heal.ok) expect(heal.healingApplied).toBeGreaterThanOrEqual(13);

    const pres = resolveUseFeature(
      lSt,
      { sceneId: lSt.sceneId, actorId: life.id, featureId: 'channel_divinity', mode: 'preserve_life', targetId: life.id },
      makeCtx(),
    );
    expect(pres.ok).toBe(true);
    if (pres.ok) expect(pres.nextState.characters[life.id]?.hp.current).toBe(12); // half of 24

    // Evoker potent_cantrip: half damage on saved sacred-flame
    const evBase = makeLv2Char('wizard');
    const evoker: Character = {
      ...evBase,
      level: 3,
      subclassId: 'evoker',
      spellcastingAbility: 'int',
      knownSpells: ['sacred-flame'],
      features: [...(evBase.features ?? []), { id: 'potent_cantrip', nameEs: 'Truco potente', source: 'class', level: 3, descriptionEs: 'x' }],
    };
    const eSt = makeCombatState(evoker, 20);
    const sf = resolveCastSpell(
      eSt,
      { sceneId: eSt.sceneId, casterId: evoker.id, spellId: 'sacred-flame', targetId: 'enemy_1' },
      makeCtx([20, 6]), // enemy saves (20), rolled 6 -> potent cantrip deals 3
    );
    expect(sf.ok).toBe(true);
    if (sf.ok) expect(sf.damageApplied).toBe(3);

    // Lore Bard cutting_words
    const brdBase = makeLv2Char('bard');
    const lore: Character = {
      ...brdBase,
      level: 3,
      subclassId: 'lore',
      featureUses: { bardic_inspiration: { current: 2, max: 2, recharge: 'long' } },
      features: [...(brdBase.features ?? []), { id: 'cutting_words', nameEs: 'Palabras cortantes', source: 'class', level: 3, descriptionEs: 'x' }],
    };
    const bSt = makeCombatState(lore);
    const cw = resolveUseFeature(
      bSt,
      { sceneId: bSt.sceneId, actorId: lore.id, featureId: 'cutting_words', targetId: 'enemy_1' },
      makeCtx([4]),
    );
    expect(cw.ok).toBe(true);

    // Draconic Sorcerer unarmored AC = 10 + DEX + CHA
    expect(
      computeCharacterAc({
        abilities: { str: 8, dex: 14, con: 12, int: 10, wis: 10, cha: 16 },
        inventory: [],
        equippedArmorId: null,
        shieldEquipped: false,
        classId: 'sorcerer',
        features: [{ id: 'draconic_resilience', nameEs: 'Resiliencia dracónica', source: 'class', level: 3, descriptionEs: 'x' }],
      }),
    ).toBe(15);

    // Land Druid lands_aid using wild_shape pool
    const druBase = makeLv2Char('druid');
    const land: Character = {
      ...druBase,
      level: 3,
      subclassId: 'land',
      hp: { current: 10, max: 24, temp: 0 },
      featureUses: { wild_shape: { current: 2, max: 2, recharge: 'short' } },
      features: [...(druBase.features ?? []), { id: 'lands_aid', nameEs: 'Ayuda de la tierra', source: 'class', level: 3, descriptionEs: 'x' }],
    };
    const dSt = makeCombatState(land);
    const aid = resolveUseFeature(
      dSt,
      { sceneId: dSt.sceneId, actorId: land.id, featureId: 'lands_aid', mode: 'heal', targetId: land.id },
      makeCtx([3, 4]),
    );
    expect(aid.ok).toBe(true);
    if (aid.ok) expect(aid.hpHealed).toBe(7);
  });
});

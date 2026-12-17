import { describe, expect, it } from 'vitest';
import {
  addPartyMember,
  BACKGROUND_SPECS,
  buildCustomCharacter,
  CLASS_PROGRESSION_SPECS,
  CORE_CLASS_SPECS,
  createAguasQuietasInitialState,
  createRng,
  getCheckModifier,
  LIGHT_EQUIPMENT_BONUS_GOLD,
  PLAYABLE_SPECIES_SPECS,
  resolveAwardXp,
  resolveLevelUp,
  resolveTakeRest,
  SPECIES_SPECS,
  STANDARD_ARRAY,
  UPCOMING_CLASSES_ES,
  validateBackgroundBonuses,
  validatePointBuy,
  validateStandardArray,
  type CharacterClassId,
} from '../src/index.js';

describe('SRD 5.2.1 Character Builder & Catalogs', () => {
  it('exposes 9 playable SRD 5.2.1 species without sub-species, backgrounds, standard array, and all 12 SRD 5.2.1 classes', () => {
    expect(PLAYABLE_SPECIES_SPECS.map((s) => s.id).sort()).toEqual([
      'dragonborn',
      'dwarf',
      'elf',
      'gnome',
      'goliath',
      'halfling',
      'human',
      'orc',
      'tiefling',
    ]);
    expect(SPECIES_SPECS.dwarf.nameEs).toBe('Enano');
    expect(Object.keys(SPECIES_SPECS).sort()).toEqual([
      'dragonborn',
      'dwarf',
      'elf',
      'gnome',
      'goliath',
      'half_elf',
      'halfling',
      'high_elf',
      'hill_dwarf',
      'human',
      'orc',
      'tiefling',
      'wood_elf',
    ]);
    expect(CORE_CLASS_SPECS).toHaveLength(12);
    expect(UPCOMING_CLASSES_ES).toHaveLength(0);
    expect(STANDARD_ARRAY).toEqual([15, 14, 13, 12, 10, 8]);
    expect(Object.keys(BACKGROUND_SPECS).length).toBeGreaterThanOrEqual(8);
  });

  it('validates 27-point buy and standard array allocations strictly', () => {
    const valid27 = validatePointBuy({
      str: 15, // 9
      dex: 14, // 7
      con: 13, // 5
      int: 12, // 4
      wis: 10, // 2
      cha: 8, // 0 -> total 27
    });
    expect(valid27).toEqual({
      valid: true,
      pointsUsed: 27,
      pointsRemaining: 0,
    });

    const triple15 = validatePointBuy({
      str: 15,
      dex: 15,
      con: 15,
      int: 8,
      wis: 8,
      cha: 8,
    });
    expect(triple15.valid).toBe(true);
    expect(triple15.pointsUsed).toBe(27);

    const overBudget = validatePointBuy({
      str: 15,
      dex: 15,
      con: 15,
      int: 10,
      wis: 8,
      cha: 8,
    });
    expect(overBudget.valid).toBe(false);
    expect(overBudget.pointsUsed).toBe(29);

    const underBudget = validatePointBuy({
      str: 14,
      dex: 14,
      con: 13,
      int: 12,
      wis: 10,
      cha: 8,
    });
    expect(underBudget.valid).toBe(false);
    expect(underBudget.pointsRemaining).toBe(2);

    const outOfRange = validatePointBuy({
      str: 16,
      dex: 14,
      con: 12,
      int: 10,
      wis: 10,
      cha: 8,
    });
    expect(outOfRange.valid).toBe(false);

    expect(
      validateStandardArray({
        str: 8,
        dex: 15,
        con: 14,
        int: 12,
        wis: 13,
        cha: 10,
      }).valid,
    ).toBe(true);

    expect(
      validateStandardArray({
        str: 15,
        dex: 15,
        con: 13,
        int: 12,
        wis: 10,
        cha: 8,
      }).valid,
    ).toBe(false);
  });

  it('validates SRD 5.2.1 background ability bonuses (+2/+1 and +1/+1/+1)', () => {
    expect(validateBackgroundBonuses({ str: 2, con: 1 }).valid).toBe(true);
    expect(
      validateBackgroundBonuses({ dex: 1, con: 1, wis: 1 }).valid,
    ).toBe(true);
    expect(validateBackgroundBonuses({ str: 2, con: 2 }).valid).toBe(false);
    expect(validateBackgroundBonuses({ str: 1, dex: 1 }).valid).toBe(false);
  });

  it('builds complete level-1 characters with point-buy, +2/+1, HP, AC, integer gold, features, and hybrid/digital authority', () => {
    // 1. Hill Dwarf Cleric (point-buy, +2/+1, scale-mail + shield, Dwarven Toughness +1 HP)
    const clericRes = buildCustomCharacter(
      {
        name: 'Doran Escudoferro',
        playerName: 'Eze',
        speciesId: 'hill_dwarf',
        classId: 'cleric',
        backgroundId: 'acolyte',
        abilityMethod: 'point-buy',
        baseAbilities: { str: 14, dex: 10, con: 14, int: 8, wis: 15, cha: 10 }, // 7+2+7+0+9+2 = 27
        backgroundBonuses: { wis: 2, con: 1 }, // WIS 17, CON 15 (+2)
        chosenSkills: ['medicine', 'persuasion'],
      },
      'hybrid',
    );
    expect(clericRes.ok).toBe(true);
    if (!clericRes.ok) return;

    const cleric = clericRes.character;
    expect(cleric.level).toBe(1);
    expect(cleric.xp).toBe(0);
    // Acolyte (8 po) + Cleric bonus (10 po) = 18 po integer
    expect(cleric.gold).toBe(18);
    expect(Number.isInteger(cleric.gold)).toBe(true);
    expect(cleric.abilities).toEqual({
      str: 14,
      dex: 10,
      con: 15,
      int: 8,
      wis: 17,
      cha: 10,
    });
    // d8 (8) + CON (+2) + Dwarven Toughness (+1) = 11 HP
    expect(cleric.hp).toEqual({ current: 11, max: 11, temp: 0 });
    // Scale mail (14 + min(0, 2)) + Shield (+2) = 16 AC
    expect(cleric.ac).toBe(16);
    expect(cleric.equippedArmorId).toBe('scale-mail');
    expect(cleric.shieldEquipped).toBe(true);
    expect(cleric.hitDice).toEqual({ die: 'd8', current: 1, max: 1 });
    expect(cleric.spellSlots).toEqual({ '1': { current: 2, max: 2 } });
    expect(cleric.spellcastingAbility).toBe('wis');
    expect(cleric.resistances).toEqual(['poison']);
    expect(cleric.rollAuthority).toBe('player-declared');
    expect(cleric.authority.abilities).toBe('mirrored');
    expect(cleric.skillProficiencies.religion).toBe('proficient');
    expect(cleric.skillProficiencies.medicine).toBe('proficient');

    // 2. Wood Elf Rogue with +1/+1/+1, leather armor, expertise
    const rogueRes = buildCustomCharacter(
      {
        name: 'Vespera Sombra',
        speciesId: 'wood_elf',
        classId: 'rogue',
        backgroundId: 'criminal',
        abilityMethod: 'standard-array',
        baseAbilities: { str: 8, dex: 15, con: 13, int: 12, wis: 14, cha: 10 },
        backgroundBonuses: { dex: 1, con: 1, int: 1 }, // DEX 16 (+3), CON 14 (+2)
        chosenSkills: ['acrobatics', 'investigation', 'perception', 'stealth'],
        expertiseSkills: ['stealth', 'perception'],
      },
      'digital',
    );
    expect(rogueRes.ok).toBe(true);
    if (!rogueRes.ok) return;
    const rogue = rogueRes.character;
    // Leather (11) + DEX (+3) = 14 AC
    expect(rogue.ac).toBe(14);
    expect(rogue.speed).toBe(35);
    expect(rogue.skillProficiencies.stealth).toBe('expertise');
    expect(rogue.skillProficiencies.perception).toBe('expertise');
    expect(rogue.rollAuthority).toBe('engine-rolled');
    expect(rogue.authority.abilities).toBe('engine');

    // Integrates cleanly into GameState via addPartyMember
    const initial = createAguasQuietasInitialState();
    const added = addPartyMember(
      initial,
      { character: rogue },
      {
        rng: createRng(1),
        createId: () => 'ev_add_1',
        now: () => '2026-12-02T20:00:00.000Z',
      },
    );
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.nextState.characters[rogue.id]?.gold).toBe(rogue.gold);
  });

  it('rejects invalid skill choices and non-proficient armor/shield combinations', () => {
    const badArmor = buildCustomCharacter({
      name: 'Mago Blindado',
      speciesId: 'human',
      classId: 'wizard',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 10, dex: 14, con: 13, int: 15, wis: 12, cha: 8 },
      backgroundBonuses: { int: 2, con: 1 },
      chosenSkills: ['arcana', 'history'],
      startingArmorId: 'plate',
    });
    expect(badArmor.ok).toBe(false);
    if (!badArmor.ok) expect(badArmor.code).toBe('INVALID_EQUIPMENT');

    const badShield = buildCustomCharacter({
      name: 'Pícaro con Escudo',
      speciesId: 'halfling',
      classId: 'rogue',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 8, dex: 15, con: 14, int: 12, wis: 13, cha: 10 },
      backgroundBonuses: { dex: 2, con: 1 },
      chosenSkills: ['acrobatics', 'stealth', 'perception', 'sleight_of_hand'],
      shieldEquipped: true,
    });
    expect(badShield.ok).toBe(false);
    if (!badShield.ok) expect(badShield.code).toBe('INVALID_EQUIPMENT');

    const badSkillCount = buildCustomCharacter({
      name: 'Guerrero Incompleto',
      speciesId: 'human',
      classId: 'fighter',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 15, dex: 12, con: 14, int: 10, wis: 13, cha: 8 },
      backgroundBonuses: { str: 2, con: 1 },
      chosenSkills: ['athletics'], // needs 2
    });
    expect(badSkillCount.ok).toBe(false);
    if (!badSkillCount.ok) expect(badSkillCount.code).toBe('INVALID_SKILLS');
  });

  it('rejects overpriced Lv1 armor/shield (breastplate/plate/ranger shield) and wires Lv1 ranger hunters-mark & featureUses', () => {
    const rangerBreastplate = buildCustomCharacter({
      name: 'Explorador Con Coraza',
      speciesId: 'wood_elf',
      classId: 'ranger',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 10, dex: 15, con: 13, int: 8, wis: 14, cha: 12 },
      backgroundBonuses: { dex: 2, wis: 1 },
      chosenSkills: ['perception', 'stealth', 'survival'],
      startingArmorId: 'breastplate',
    });
    expect(rangerBreastplate.ok).toBe(false);
    if (!rangerBreastplate.ok) expect(rangerBreastplate.code).toBe('INVALID_EQUIPMENT');

    const fighterPlate = buildCustomCharacter({
      name: 'Guerrero Con Placas',
      speciesId: 'human',
      classId: 'fighter',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 15, dex: 10, con: 14, int: 8, wis: 13, cha: 12 },
      backgroundBonuses: { str: 2, con: 1 },
      chosenSkills: ['athletics', 'perception'],
      startingArmorId: 'plate',
    });
    expect(fighterPlate.ok).toBe(false);
    if (!fighterPlate.ok) expect(fighterPlate.code).toBe('INVALID_EQUIPMENT');

    const rangerShield = buildCustomCharacter({
      name: 'Explorador Con Escudo',
      speciesId: 'wood_elf',
      classId: 'ranger',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 10, dex: 15, con: 13, int: 8, wis: 14, cha: 12 },
      backgroundBonuses: { dex: 2, wis: 1 },
      chosenSkills: ['perception', 'stealth', 'survival'],
      startingArmorId: 'leather',
      shieldEquipped: true,
    });
    expect(rangerShield.ok).toBe(false);
    if (!rangerShield.ok) expect(rangerShield.code).toBe('INVALID_EQUIPMENT');

    const legalRanger = buildCustomCharacter({
      name: 'Lyra Sendero',
      speciesId: 'wood_elf',
      classId: 'ranger',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 10, dex: 15, con: 13, int: 8, wis: 14, cha: 12 },
      backgroundBonuses: { dex: 2, wis: 1 },
      chosenSkills: ['perception', 'stealth', 'survival'],
      startingArmorId: 'studded-leather',
      shieldEquipped: false,
      knownSpells: ['cure-wounds'],
    });
    expect(legalRanger.ok).toBe(true);
    if (!legalRanger.ok) return;
    expect(legalRanger.character.knownSpells).toContain('hunters-mark');
    expect(legalRanger.character.knownSpells).toContain('cure-wounds');
    expect(legalRanger.character.featureUses).toEqual({
      favored_enemy: { current: 2, max: 2, recharge: 'long' },
    });
  });

  it('creates and levels up all 12 SRD 5.2.1 classes in digital and hybrid modes (CLS-01)', () => {
    const classIds: CharacterClassId[] = [
      'fighter',
      'ranger',
      'rogue',
      'cleric',
      'wizard',
      'bard',
      'barbarian',
      'druid',
      'monk',
      'paladin',
      'sorcerer',
      'warlock',
    ];

    for (const [idx, classId] of classIds.entries()) {
      const spec = CLASS_PROGRESSION_SPECS[classId];
      const chosenSkills = spec.allowedSkills.slice(0, spec.skillChoicesCount);
      const mode = idx % 2 === 0 ? 'digital' : 'hybrid';
      const built = buildCustomCharacter(
        {
          id: `pc_test_${classId}`,
          name: `Héroe ${spec.nameEs}`,
          speciesId: 'human',
          classId,
          abilityMethod: 'standard-array',
          baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
          backgroundBonuses: { str: 2, con: 1 },
          chosenSkills,
        },
        mode,
      );
      expect(built.ok, `Expected ${classId} to build cleanly`).toBe(true);
      if (!built.ok) continue;

      const ch = built.character;
      expect(ch.classId).toBe(classId);
      expect(ch.rollAuthority).toBe(
        mode === 'hybrid' ? 'player-declared' : 'engine-rolled',
      );
      expect(Number.isInteger(ch.gold)).toBe(true);

      let state = createAguasQuietasInitialState();
      state = {
        ...state,
        characters: { [ch.id]: ch },
      };
      const xpRes = resolveAwardXp(
        state,
        { actorIds: [ch.id], amount: 300, reason: 'Hito Nv 2' },
        { rng: createRng(1), createId: () => `xp_${classId}`, now: () => '2026-12-12T00:00:00Z' },
      );
      expect(xpRes.ok).toBe(true);
      if (!xpRes.ok) continue;

      const lvlRes = resolveLevelUp(
        xpRes.nextState,
        { actorId: ch.id, hpMethod: 'average' },
        { rng: createRng(2), createId: () => `lvl_${classId}`, now: () => '2026-12-12T00:01:00Z' },
      );
      expect(lvlRes.ok, `Expected ${classId} to level up to 2`).toBe(true);
      if (!lvlRes.ok) continue;
      expect(lvlRes.levelAfter).toBe(2);
      expect(lvlRes.nextState.characters[ch.id]?.level).toBe(2);
    }

    // Barbarian & Monk Unarmored Defense + Warlock Pact Magic Nv 1 -> 2 -> 3 + short rest
    const barb = buildCustomCharacter({
      name: 'Kragg',
      speciesId: 'human',
      classId: 'barbarian',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
      backgroundBonuses: { str: 2, con: 1 }, // CON 15 (+2), DEX 13 (+1) => AC 13
      chosenSkills: ['athletics', 'intimidation'],
    });
    expect(barb.ok).toBe(true);
    if (barb.ok) {
      expect(barb.character.ac).toBe(13); // 10 + DEX(1) + CON(2)
      expect(barb.character.hp.max).toBe(14); // d12 + CON(2)
      expect(barb.character.featureUses?.rage).toEqual({
        current: 2,
        max: 2,
        recharge: 'long',
      });
    }

    const monk = buildCustomCharacter({
      name: 'Lin',
      speciesId: 'human',
      classId: 'monk',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 10, dex: 15, con: 13, int: 8, wis: 14, cha: 12 },
      backgroundBonuses: { dex: 2, wis: 1 }, // DEX 17 (+3), WIS 15 (+2) => AC 15
      chosenSkills: ['acrobatics', 'stealth'],
    });
    expect(monk.ok).toBe(true);
    if (monk.ok) {
      expect(monk.character.ac).toBe(15);
    }

    const warlockRes = buildCustomCharacter({
      id: 'pc_warlock',
      name: 'Vesper',
      speciesId: 'tiefling',
      classId: 'warlock',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 },
      backgroundBonuses: { cha: 2, con: 1 },
      chosenSkills: ['arcana', 'deception'],
    });
    expect(warlockRes.ok).toBe(true);
    if (!warlockRes.ok) return;
    expect(warlockRes.character.spellSlots).toEqual({ '1': { current: 1, max: 1 } });
    expect(warlockRes.character.knownSpells).toContain('thaumaturgy');

    let wState = createAguasQuietasInitialState();
    wState = {
      ...wState,
      characters: {
        pc_warlock: {
          ...warlockRes.character,
          xp: 1000,
          spellSlots: { '1': { current: 0, max: 1 } },
        },
      },
    };
    const shortRest = resolveTakeRest(
      wState,
      { sceneId: wState.sceneId, actorId: 'pc_warlock', restType: 'short' },
      { rng: createRng(3), createId: () => 'rest_w', now: () => '2026-12-12T00:02:00Z' },
    );
    expect(shortRest.ok).toBe(true);
    if (!shortRest.ok) return;
    expect(shortRest.slotsRestored).toBe(true);
    expect(shortRest.nextState.characters.pc_warlock?.spellSlots).toEqual({
      '1': { current: 1, max: 1 },
    });

    const wLvl2 = resolveLevelUp(
      shortRest.nextState,
      { actorId: 'pc_warlock', hpMethod: 'average' },
      { rng: createRng(4), createId: () => 'wl2', now: () => '2026-12-12T00:03:00Z' },
    );
    expect(wLvl2.ok).toBe(true);
    if (!wLvl2.ok) return;
    expect(wLvl2.nextState.characters.pc_warlock?.spellSlots).toEqual({
      '1': { current: 2, max: 2 },
    });
    const wLvl3 = resolveLevelUp(
      wLvl2.nextState,
      { actorId: 'pc_warlock', hpMethod: 'average' },
      { rng: createRng(5), createId: () => 'wl3', now: () => '2026-12-12T00:04:00Z' },
    );
    expect(wLvl3.ok).toBe(true);
    if (!wLvl3.ok) return;
    expect(wLvl3.nextState.characters.pc_warlock?.spellSlots).toEqual({
      '2': { current: 2, max: 2 },
    });
  });

  it('applies Fighter fighting style/masteries, Cleric divine order, High Elf cantrip, and Dragonborn breath pool', () => {
    const fighterDef = buildCustomCharacter({
      name: 'Valerius',
      speciesId: 'dragonborn',
      classId: 'fighter',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 15, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
      backgroundBonuses: { str: 2, con: 1 },
      chosenSkills: ['athletics', 'perception'],
      fightingStyleId: 'defense',
      weaponMasteries: ['longsword', 'handaxe', 'shortbow'],
    });
    expect(fighterDef.ok).toBe(true);
    if (fighterDef.ok) {
      // chain-mail (16) + shield (+2) + Defense (+1) = 19 AC
      expect(fighterDef.character.ac).toBe(19);
      expect(fighterDef.character.weaponMasteries).toEqual([
        'longsword',
        'handaxe',
        'shortbow',
      ]);
      expect(fighterDef.character.featureUses).toEqual({
        second_wind: { current: 2, max: 2, recharge: 'short' },
        breath_weapon: { current: 2, max: 2, recharge: 'long' },
      });
    }

    const clericProtector = buildCustomCharacter({
      name: 'Aldous',
      speciesId: 'high_elf',
      classId: 'cleric',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 14, dex: 10, con: 13, int: 12, wis: 15, cha: 8 },
      backgroundBonuses: { wis: 2, str: 1 },
      chosenSkills: ['religion', 'insight'],
      divineOrder: 'protector',
      startingArmorId: 'chain-mail',
      shieldEquipped: true,
      highElfCantrip: 'ray-of-frost',
    });
    expect(clericProtector.ok).toBe(true);
    if (clericProtector.ok) {
      expect(clericProtector.character.ac).toBe(18);
      expect(clericProtector.character.knownSpells).toContain('ray-of-frost');
    }

    const clericThaum = buildCustomCharacter({
      name: 'Selena',
      speciesId: 'human',
      classId: 'cleric',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 10, dex: 12, con: 13, int: 14, wis: 15, cha: 8 }, // INT +2, WIS 17 (+3)
      backgroundBonuses: { wis: 2, con: 1 },
      chosenSkills: ['religion', 'insight'],
      divineOrder: 'thaumaturge',
    });
    expect(clericThaum.ok).toBe(true);
    if (clericThaum.ok) {
      expect(clericThaum.character.knownSpells).toContain('thaumaturgy');
      // Religion = INT(+2) + PB(+2) + Thaumaturge WIS(+3) = +7
      expect(
        getCheckModifier(clericThaum.character, 'religion', '5e-full').totalMod,
      ).toBe(7);
    }
  });

  it('adds LIGHT_EQUIPMENT_BONUS_GOLD (+50 po) and clears armor/shield when equipmentChoice is light-gold, and matches class complexity tiers', () => {
    const lightCleric = buildCustomCharacter({
      name: 'Lyra Ligera',
      speciesId: 'human',
      classId: 'cleric',
      backgroundId: 'acolyte',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 12, dex: 14, con: 13, int: 10, wis: 15, cha: 8 },
      backgroundBonuses: { wis: 2, con: 1 },
      chosenSkills: ['religion', 'insight'],
      equipmentChoice: 'light-gold',
      startingArmorId: 'scale-mail',
      shieldEquipped: true,
    });
    expect(lightCleric.ok).toBe(true);
    if (lightCleric.ok) {
      expect(lightCleric.character.equippedArmorId).toBeNull();
      expect(lightCleric.character.shieldEquipped).toBe(false);
      // Acolyte (8) + Cleric bonus (10) + light-gold (+50) = 68 po
      expect(lightCleric.character.gold).toBe(18 + LIGHT_EQUIPMENT_BONUS_GOLD);
    }

    const byComplexity = {
      low: Object.values(CLASS_PROGRESSION_SPECS)
        .filter((c) => c.complexity === 'low')
        .map((c) => c.id)
        .sort(),
      medium: Object.values(CLASS_PROGRESSION_SPECS)
        .filter((c) => c.complexity === 'medium')
        .map((c) => c.id)
        .sort(),
      high: Object.values(CLASS_PROGRESSION_SPECS)
        .filter((c) => c.complexity === 'high')
        .map((c) => c.id)
        .sort(),
    };
    expect(byComplexity).toEqual({
      low: ['fighter', 'rogue'],
      medium: ['barbarian', 'cleric', 'paladin', 'ranger', 'wizard'],
      high: ['bard', 'druid', 'monk', 'sorcerer', 'warlock'],
    });
  });

  it('grants 2 level-1 weapon masteries to rogue and ranger with kit defaults and preserves thaumaturgy when knownSpells is provided', () => {
    const rogueDefault = buildCustomCharacter({
      name: 'Kira',
      speciesId: 'human',
      classId: 'rogue',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 8, dex: 15, con: 14, int: 12, wis: 13, cha: 10 },
      backgroundBonuses: { dex: 2, con: 1 },
      chosenSkills: ['stealth', 'acrobatics', 'perception', 'sleight_of_hand'],
    });
    expect(rogueDefault.ok).toBe(true);
    if (rogueDefault.ok) {
      expect(rogueDefault.character.weaponMasteries).toEqual([
        'shortsword',
        'dagger',
      ]);
    }

    const rangerCustom = buildCustomCharacter({
      name: 'Aelar',
      speciesId: 'elf',
      classId: 'ranger',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 10, dex: 15, con: 13, int: 8, wis: 14, cha: 12 },
      backgroundBonuses: { dex: 2, wis: 1 },
      chosenSkills: ['perception', 'stealth', 'survival'],
      weaponMasteries: ['longbow', 'rapier'],
    });
    expect(rangerCustom.ok).toBe(true);
    if (rangerCustom.ok) {
      expect(rangerCustom.character.weaponMasteries).toEqual([
        'longbow',
        'rapier',
      ]);
    }

    const rogueTooMany = buildCustomCharacter({
      name: 'Kira Exceso',
      speciesId: 'human',
      classId: 'rogue',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 8, dex: 15, con: 14, int: 12, wis: 13, cha: 10 },
      backgroundBonuses: { dex: 2, con: 1 },
      chosenSkills: ['stealth', 'acrobatics', 'perception', 'sleight_of_hand'],
      weaponMasteries: ['shortsword', 'dagger', 'rapier'],
    });
    expect(rogueTooMany.ok).toBe(false);
    if (!rogueTooMany.ok) expect(rogueTooMany.code).toBe('INVALID_INPUT');

    const clericCustomSpells = buildCustomCharacter({
      name: 'Selena Custom',
      speciesId: 'human',
      classId: 'cleric',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 10, dex: 12, con: 13, int: 14, wis: 15, cha: 8 },
      backgroundBonuses: { wis: 2, con: 1 },
      chosenSkills: ['religion', 'insight'],
      divineOrder: 'thaumaturge',
      knownSpells: ['cure-wounds', 'bless'],
    });
    expect(clericCustomSpells.ok).toBe(true);
    if (clericCustomSpells.ok) {
      expect(clericCustomSpells.character.knownSpells).toEqual([
        'cure-wounds',
        'bless',
        'thaumaturgy',
      ]);
    }

    const clericWithThaumAlready = buildCustomCharacter({
      name: 'Selena Dedup',
      speciesId: 'human',
      classId: 'cleric',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 10, dex: 12, con: 13, int: 14, wis: 15, cha: 8 },
      backgroundBonuses: { wis: 2, con: 1 },
      chosenSkills: ['religion', 'insight'],
      divineOrder: 'thaumaturge',
      knownSpells: ['thaumaturgy', 'cure-wounds'],
    });
    expect(clericWithThaumAlready.ok).toBe(true);
    if (clericWithThaumAlready.ok) {
      expect(clericWithThaumAlready.character.knownSpells).toEqual([
        'thaumaturgy',
        'cure-wounds',
      ]);
    }
  });
});

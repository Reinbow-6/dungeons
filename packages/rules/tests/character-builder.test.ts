import { describe, expect, it } from 'vitest';
import {
  addPartyMember,
  BACKGROUND_SPECS,
  buildCustomCharacter,
  createAguasQuietasInitialState,
  createRng,
  SPECIES_SPECS,
  STANDARD_ARRAY,
  UPCOMING_CLASSES_ES,
  validateBackgroundBonuses,
  validatePointBuy,
  validateStandardArray,
} from '../src/index.js';

describe('SRD 5.2.1 Character Builder & Catalogs', () => {
  it('exposes 8 species, backgrounds, standard array, and 6 upcoming classes', () => {
    expect(Object.keys(SPECIES_SPECS).sort()).toEqual([
      'dragonborn',
      'half_elf',
      'halfling',
      'high_elf',
      'hill_dwarf',
      'human',
      'tiefling',
      'wood_elf',
    ]);
    expect(UPCOMING_CLASSES_ES).toHaveLength(6);
    expect(UPCOMING_CLASSES_ES.every((c) => c.status === 'coming_soon')).toBe(
      true,
    );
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
});

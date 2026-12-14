import { describe, expect, it } from 'vitest';
import {
  ASI_LEVELS,
  buildCustomCharacter,
  CLASS_PROGRESSION_SPECS,
  createAguasQuietasInitialState,
  createRng,
  FIGHTER_ASI_LEVELS,
  resolveLevelUp,
  ROGUE_ASI_LEVELS,
  type CharacterClassId,
} from '../src/index.js';

/**
 * Audit of SRD 5.2.1 class-table Ability Score Improvement / feat levels
 * declared in `CLASS_PROGRESSION_SPECS[x].asiLevels`.
 *
 * Source: SRD 5.2.1 class tables — Fighter: 4, 6, 8, 12, 14, 16 (+ Epic Boon 19);
 * Rogue: 4, 8, 10, 12, 16 (+ Epic Boon 19). The remaining classes keep the
 * standard 4/8/12/16/19 progression.
 */
const ALL_CLASS_IDS = Object.keys(
  CLASS_PROGRESSION_SPECS,
) as CharacterClassId[];

const ASI_FEATURE_ID = /^asi_/;
const ASI_FEATURE_NAME = /Mejora de característica/i;

describe('SRD 5.2.1 class ASI levels', () => {
  it('fighter has ASI at 4, 6, 8, 12, 14, 16 and 19', () => {
    const fighter = CLASS_PROGRESSION_SPECS.fighter;
    expect(fighter.asiLevels).toEqual([4, 6, 8, 12, 14, 16, 19]);
    expect(fighter.asiLevels).toContain(6);
    expect(fighter.asiLevels).toContain(14);
    expect(FIGHTER_ASI_LEVELS).toEqual([4, 6, 8, 12, 14, 16, 19]);
    // The fighter progression must be a strict superset of the standard one.
    for (const level of ASI_LEVELS) {
      expect(fighter.asiLevels).toContain(level);
    }
    expect(fighter.asiLevels).toHaveLength(ASI_LEVELS.length + 2);
  });

  it('rogue has ASI at 4, 8, 10, 12, 16 and 19', () => {
    const rogue = CLASS_PROGRESSION_SPECS.rogue;
    expect(rogue.asiLevels).toEqual([4, 8, 10, 12, 16, 19]);
    expect(rogue.asiLevels).toContain(10);
    expect(ROGUE_ASI_LEVELS).toEqual([4, 8, 10, 12, 16, 19]);
    for (const level of ASI_LEVELS) {
      expect(rogue.asiLevels).toContain(level);
    }
    expect(rogue.asiLevels).toHaveLength(ASI_LEVELS.length + 1);
  });

  it('keeps the standard 4/8/12/16/19 progression for every other class', () => {
    const unaffected = ALL_CLASS_IDS.filter(
      (id) => id !== 'fighter' && id !== 'rogue',
    );
    expect(unaffected).toHaveLength(10);

    for (const classId of unaffected) {
      expect(
        CLASS_PROGRESSION_SPECS[classId].asiLevels,
        `${classId} must keep the standard ASI progression`,
      ).toEqual([4, 8, 12, 16, 19]);
    }

    // Explicit control classes called out by the audit.
    expect(CLASS_PROGRESSION_SPECS.wizard.asiLevels).toEqual([4, 8, 12, 16, 19]);
    expect(CLASS_PROGRESSION_SPECS.cleric.asiLevels).toEqual([4, 8, 12, 16, 19]);
    expect(CLASS_PROGRESSION_SPECS.ranger.asiLevels).toEqual([4, 8, 12, 16, 19]);
    expect(CLASS_PROGRESSION_SPECS.barbarian.asiLevels).toEqual([
      4, 8, 12, 16, 19,
    ]);
  });

  it('declares strictly ascending, duplicate-free asiLevels for all classes', () => {
    for (const classId of ALL_CLASS_IDS) {
      const levels = CLASS_PROGRESSION_SPECS[classId].asiLevels;
      expect(levels.length, `${classId} must declare ASI levels`).toBeGreaterThan(0);
      expect(new Set(levels).size, `${classId} has duplicate ASI levels`).toBe(
        levels.length,
      );
      for (let i = 1; i < levels.length; i += 1) {
        expect(
          levels[i]! > levels[i - 1]!,
          `${classId} ASI levels must be strictly ascending`,
        ).toBe(true);
      }
      for (const level of levels) {
        expect(Number.isInteger(level)).toBe(true);
        expect(level).toBeGreaterThanOrEqual(1);
        expect(level).toBeLessThanOrEqual(20);
      }
    }
  });

  it('does not duplicate ASI entries in featuresByLevel at the extra class levels', () => {
    // `asiLevels` is the single source of truth: the extra levels are not
    // redeclared as feature templates.
    const extraLevels: Array<{ classId: CharacterClassId; levels: number[] }> = [
      { classId: 'fighter', levels: [6, 14] },
      { classId: 'rogue', levels: [10] },
    ];

    for (const { classId, levels } of extraLevels) {
      const spec = CLASS_PROGRESSION_SPECS[classId];
      for (const level of levels) {
        expect(spec.asiLevels).toContain(level);
        const templates = spec.featuresByLevel[level] ?? [];
        const asiTemplates = templates.filter(
          (tmpl) =>
            ASI_FEATURE_ID.test(tmpl.id) || ASI_FEATURE_NAME.test(tmpl.nameEs),
        );
        expect(
          asiTemplates,
          `${classId} level ${level} must not redeclare the ASI as a feature template`,
        ).toEqual([]);
      }
    }

    // Global invariant: any class feature that represents an ASI/feat must sit
    // on a level listed in that class's asiLevels.
    for (const classId of ALL_CLASS_IDS) {
      const spec = CLASS_PROGRESSION_SPECS[classId];
      for (const [rawLevel, templates] of Object.entries(spec.featuresByLevel)) {
        const level = Number(rawLevel);
        const hasAsiTemplate = templates.some(
          (tmpl) =>
            ASI_FEATURE_ID.test(tmpl.id) || ASI_FEATURE_NAME.test(tmpl.nameEs),
        );
        if (hasAsiTemplate) {
          expect(
            spec.asiLevels,
            `${classId} level ${level} declares an ASI feature template but is not an ASI level`,
          ).toContain(level);
        }
      }
    }
  });
});

describe('SRD 5.2.1 class ASI levels — enforcement en resolveLevelUp', () => {
  const buildAtLevel = (
    classId: 'fighter' | 'rogue' | 'wizard',
    level: number,
  ) => {
    const skillsByClass = {
      fighter: ['athletics', 'intimidation'],
      rogue: ['stealth', 'acrobatics', 'perception', 'deception'],
      wizard: ['arcana', 'history'],
    } as const;
    const baseAbilities =
      classId === 'wizard'
        ? { str: 10, dex: 13, con: 14, int: 15, wis: 12, cha: 8 }
        : { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 };
    const backgroundBonuses =
      classId === 'wizard'
        ? { int: 2, con: 1 }
        : classId === 'rogue'
          ? { dex: 2, con: 1 }
          : { str: 2, con: 1 };
    const built = buildCustomCharacter({
      name: `probe_${classId}`,
      speciesId: 'human',
      classId,
      abilityMethod: 'standard-array',
      baseAbilities,
      backgroundBonuses,
      chosenSkills: [...skillsByClass[classId]],
    });
    expect(built.ok).toBe(true);
    if (!built.ok) throw new Error(`buildCustomCharacter failed for ${classId}`);
    let state = createAguasQuietasInitialState();
    state = {
      ...state,
      characters: { [built.character.id]: { ...built.character, level } },
    };
    return { state, actorId: built.character.id };
  };

  it('fighter 5→6 con asi es aceptado (nivel extra de clase)', () => {
    const { state, actorId } = buildAtLevel('fighter', 5);
    const res = resolveLevelUp(
      state,
      { actorId, milestone: true, asi: { str: 2 } },
      {
        rng: createRng(3),
        createId: () => 'lvlup_f6',
        now: () => '2026-12-13T00:00:00Z',
      },
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.levelAfter).toBe(6);
      // FUE 15 base + 2 trasfondo + 2 ASI = 19
      expect(res.nextState.characters[actorId]?.abilities.str).toBe(19);
    }
  });

  it('rogue 9→10 con asi es aceptado (nivel extra de clase)', () => {
    const { state, actorId } = buildAtLevel('rogue', 9);
    const res = resolveLevelUp(
      state,
      { actorId, milestone: true, asi: { dex: 2 } },
      {
        rng: createRng(3),
        createId: () => 'lvlup_r10',
        now: () => '2026-12-13T00:00:00Z',
      },
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.levelAfter).toBe(10);
      // DES 13 base + 2 trasfondo + 2 ASI = 17
      expect(res.nextState.characters[actorId]?.abilities.dex).toBe(17);
    }
  });

  it('wizard 5→6 con asi sigue rechazado (6 no es nivel de ASI del mago)', () => {
    const { state, actorId } = buildAtLevel('wizard', 5);
    const res = resolveLevelUp(
      state,
      { actorId, milestone: true, asi: { int: 2 } },
      {
        rng: createRng(3),
        createId: () => 'lvlup_w6',
        now: () => '2026-12-13T00:00:00Z',
      },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('ASI_NOT_AVAILABLE');
    }
  });
});

import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_SPECS,
  buildCustomCharacter,
  CLASS_PROGRESSION_SPECS,
  createAguasQuietasInitialState,
  createDefaultAuthority,
  getCheckModifier,
  getEffectiveSpeed,
  getSavingThrowModifier,
  getStandFromProneCostFeet,
  reduceEvents,
  resolveCombatAction,
  resolveLevelUp,
  resolveUseFeature,
  WILD_SHAPE_FORMS,
  type Character,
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
    createId: () => `evt_t10_${++n}`,
    now: () => '2026-12-19T14:00:00.000Z',
  };
}

function makeStateWithChar(char: Character, withCombat = false): GameState {
  const base = createAguasQuietasInitialState({
    campaignId: 'camp_t10',
    sessionId: 'sess_t10',
    ruleset: '5e-full',
  });
  const combat: CombatState | undefined = withCombat
    ? {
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
            initiative: 18,
            speed: char.speed,
            hp: { current: char.hp.current, max: char.hp.max },
            ac: char.ac,
            attacks: [],
            vulnerabilities: [],
            immunities: [],
            actionUsed: false,
            bonusActionUsed: false,
            reactionUsed: false,
            attacksPerAction: 1,
            attacksRemaining: 1,
            movementRemaining: getEffectiveSpeed(char).effectiveSpeed,
            defeated: false,
          },
          {
            id: 'enemy_undead',
            kind: 'enemy',
            creatureType: 'undead',
            name: 'Zombi',
            initiative: 10,
            hp: { current: 22, max: 22 },
            ac: 10,
            abilities: { str: 12, dex: 8, con: 14, int: 3, wis: 6, cha: 5 },
            attacks: [],
            vulnerabilities: [],
            immunities: [],
            actionUsed: false,
            bonusActionUsed: false,
            reactionUsed: false,
            defeated: false,
          },
        ],
      }
    : undefined;

  return {
    ...base,
    characters: { [char.id]: char },
    ...(combat ? { combat } : {}),
  };
}

function buildBasicChar(
  id: string,
  classId: Character['classId'] & string,
  backgroundId = 'soldier',
): Character {
  const spec = CLASS_PROGRESSION_SPECS[classId];
  const bgSkills = new Set(BACKGROUND_SPECS[backgroundId]?.skills ?? []);
  const chosenSkills = spec.allowedSkills
    .filter((s) => !bgSkills.has(s))
    .slice(0, spec.skillChoicesCount);
  const res = buildCustomCharacter({
    id,
    name: `Heroe ${classId}`,
    speciesId: 'human',
    classId,
    backgroundId,
    abilityMethod: 'standard-array',
    baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
    backgroundBonuses: { str: 2, con: 1 },
    chosenSkills,
    ...(classId === 'rogue' ? { expertiseSkills: chosenSkills.slice(0, 2) } : {}),
  });
  if (!res.ok) throw new Error(res.messageEs);
  return res.character;
}

describe('Tanda 10 · Origin Feats y pasivos de Nivel 2–5', () => {
  it('otorga Origin Feat desde backgroundId (tough +2 PG, lucky pool)', () => {
    const haunted = buildBasicChar('pc_haunted', 'fighter', 'haunted_one');
    expect(haunted.backgroundId).toBe('haunted_one');
    expect(haunted.features?.some((f) => f.id === 'tough')).toBe(true);
    // Fighter d10 (10) + CON 14 (+2) + Tough (+2) = 14
    expect(haunted.hp.max).toBe(14);

    const merchant = buildBasicChar('pc_merch', 'rogue', 'merchant');
    expect(merchant.features?.some((f) => f.id === 'lucky')).toBe(true);
    expect(merchant.featureUses?.lucky?.max).toBe(2);
  });

  it('aplica unarmored_movement, fast_movement, jack_of_all_trades, danger_sense y athlete', () => {
    let monk = buildBasicChar('pc_monk', 'monk', 'guide');
    monk = { ...monk, equippedArmorId: null, shieldEquipped: false };
    const m2 = resolveLevelUp(
      makeStateWithChar(monk),
      { actorId: monk.id, milestone: true, hpMethod: 'average' },
      makeCtx(),
    );
    expect(m2.ok).toBe(true);
    if (m2.ok) {
      const mChar = m2.nextState.characters[monk.id]!;
      expect(getEffectiveSpeed(mChar).effectiveSpeed).toBe(40);
      expect(mChar.featureUses?.monks_focus?.max).toBe(2);
    }

    const barb: Character = {
      ...buildBasicChar('pc_barb', 'barbarian'),
      level: 5,
      equippedArmorId: null,
      features: [
        { id: 'fast_movement', nameEs: 'Movimiento rápido', source: 'class', level: 5, descriptionEs: '+10 ft' },
        { id: 'danger_sense', nameEs: 'Sentido del peligro', source: 'class', level: 2, descriptionEs: 'Ventaja DES' },
      ],
    };
    expect(getEffectiveSpeed(barb).effectiveSpeed).toBe(40);
    expect(getSavingThrowModifier(barb, 'dex', '5e-full').grantsAdvantage).toBe(true);

    const bard: Character = {
      ...buildBasicChar('pc_bard', 'bard'),
      level: 2,
      skillProficiencies: {},
      features: [
        { id: 'jack_of_all_trades', nameEs: 'Polifacético', source: 'class', level: 2, descriptionEs: '+1/2 PB' },
      ],
    };
    expect(
      getCheckModifier(bard, 'history', '5e-full').breakdown.some(
        (b) => b.slug === 'feature:jack_of_all_trades' && b.value === 1,
      ),
    ).toBe(true);

    expect(getStandFromProneCostFeet({ speed: 30, features: [] })).toBe(15);
    expect(
      getStandFromProneCostFeet({ speed: 30, features: [{ id: 'athlete' }] }),
    ).toBe(5);
  });

  it('permite cunning_action (dash/disengage/hide) como Acción Adicional en Pícaro Nv. 2+', () => {
    let rogue = buildBasicChar('pc_rogue', 'rogue', 'criminal');
    const r2 = resolveLevelUp(
      makeStateWithChar(rogue),
      { actorId: rogue.id, milestone: true, hpMethod: 'average' },
      makeCtx(),
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    rogue = r2.nextState.characters[rogue.id]!;

    const st = makeStateWithChar(rogue, true);
    const dash = resolveCombatAction(
      st,
      {
        sceneId: st.sceneId,
        actorId: rogue.id,
        action: 'dash',
        actionCost: 'bonus_action',
      },
      makeCtx(),
    );
    expect(dash.ok).toBe(true);
    if (dash.ok) {
      expect(dash.nextState.combat?.combatants[0]?.bonusActionUsed).toBe(true);
      expect(dash.nextState.combat?.combatants[0]?.actionUsed).toBe(false);
    }
  });
});

describe('Tanda 10 · Rasgos activos Nv. 2–5, Wild Shape (4 formas) y replay', () => {
  it('action_surge, tactical_mind y tactical_shift funcionan con paridad de replay', () => {
    const fighter: Character = {
      ...buildBasicChar('pc_ftr', 'fighter'),
      level: 5,
      hp: { current: 20, max: 44, temp: 0 },
      featureUses: {
        second_wind: { current: 3, max: 3, recharge: 'short' },
        action_surge: { current: 1, max: 1, recharge: 'short' },
      },
      features: [
        { id: 'action_surge', nameEs: 'Oleada de acción', source: 'class', level: 2, descriptionEs: 'x' },
        { id: 'tactical_mind', nameEs: 'Mente táctica', source: 'class', level: 2, descriptionEs: 'x' },
        { id: 'tactical_shift', nameEs: 'Desplazamiento táctico', source: 'class', level: 5, descriptionEs: 'x' },
      ],
    };
    const st = makeStateWithChar(fighter, true);
    st.combat!.combatants[0]!.actionUsed = true;
    st.combat!.combatants[0]!.attacksRemaining = 0;
    st.combat!.combatants[0]!.attacksPerAction = 2;

    const surge = resolveUseFeature(
      st,
      { sceneId: st.sceneId, actorId: fighter.id, featureId: 'action_surge' },
      makeCtx(),
    );
    expect(surge.ok).toBe(true);
    if (!surge.ok) return;
    expect(surge.nextState.combat?.combatants[0]?.actionUsed).toBe(false);
    expect(surge.nextState.combat?.combatants[0]?.attacksRemaining).toBe(2);

    const mind = resolveUseFeature(
      surge.nextState,
      { sceneId: st.sceneId, actorId: fighter.id, featureId: 'tactical_mind' },
      makeCtx(),
    );
    expect(mind.ok).toBe(true);
    if (!mind.ok) return;
    expect(
      mind.nextState.characters[fighter.id]?.activeEffects?.some(
        (e) => e.slug === 'feature:tactical_mind',
      ),
    ).toBe(true);

    const sw = resolveUseFeature(
      mind.nextState,
      { sceneId: st.sceneId, actorId: fighter.id, featureId: 'second_wind' },
      makeCtx([7]),
    );
    expect(sw.ok).toBe(true);
    if (!sw.ok) return;
    expect(
      sw.nextState.characters[fighter.id]?.activeEffects?.some(
        (e) => e.slug === 'action:disengage' && e.preventsOpportunityAttacks,
      ),
    ).toBe(true);

    const replayed = reduceEvents(st, [surge.event, mind.event, sw.event]);
    expect(replayed.characters[fighter.id]?.featureUses?.second_wind?.current).toBe(1);
    expect(replayed.characters[fighter.id]?.featureUses?.action_surge?.current).toBe(0);
  });

  it('wild_shape soporta las 4 formas tácticas (wolf, brown_bear, cat, hawk)', () => {
    expect(Object.keys(WILD_SHAPE_FORMS).sort()).toEqual([
      'brown_bear',
      'cat',
      'hawk',
      'wolf',
    ]);
    const druid: Character = {
      ...buildBasicChar('pc_dru', 'druid'),
      level: 2,
      featureUses: { wild_shape: { current: 4, max: 4, recharge: 'short' } },
      features: [
        { id: 'wild_shape', nameEs: 'Forma salvaje', source: 'class', level: 2, descriptionEs: 'x' },
      ],
    };
    const st = makeStateWithChar(druid, true);
    for (const form of ['wolf', 'brown_bear', 'cat', 'hawk'] as const) {
      const res = resolveUseFeature(
        st,
        { sceneId: st.sceneId, actorId: druid.id, featureId: 'wild_shape', beastForm: form },
        makeCtx(),
      );
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.beastForm).toBe(form);
        expect(res.nextState.characters[druid.id]?.hp.temp).toBe(
          WILD_SHAPE_FORMS[form].tempHp,
        );
      }
    }
  });

  it('channel_divinity, monks_focus, uncanny_metabolism, deflect_attacks, font_of_magic, magical_cunning, steady_aim, uncanny_dodge, reckless_attack y lucky', () => {
    const cleric: Character = {
      ...buildBasicChar('pc_clr', 'cleric'),
      level: 5,
      abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 16, cha: 12 },
      featureUses: { channel_divinity: { current: 2, max: 2, recharge: 'short' } },
      features: [
        { id: 'channel_divinity', nameEs: 'Canalizar divinidad', source: 'class', level: 2, descriptionEs: 'x' },
        { id: 'sear_undead', nameEs: 'Abrasar muertos vivientes', source: 'class', level: 5, descriptionEs: 'x' },
      ],
    };
    const clrState = makeStateWithChar(cleric, true);
    const turn = resolveUseFeature(
      clrState,
      { sceneId: clrState.sceneId, actorId: cleric.id, featureId: 'channel_divinity', mode: 'turn_undead' },
      makeCtx([3, 3, 3, 2]),
    );
    expect(turn.ok).toBe(true);
    if (turn.ok) {
      expect(turn.nextState.combat?.combatants[1]?.conditions).toContain('frightened');
    }

    const monk: Character = {
      ...buildBasicChar('pc_mnk', 'monk'),
      level: 5,
      hp: { current: 18, max: 35, temp: 0 },
      featureUses: {
        monks_focus: { current: 5, max: 5, recharge: 'short' },
        uncanny_metabolism: { current: 1, max: 1, recharge: 'long' },
      },
      features: [
        { id: 'monks_focus', nameEs: 'Concentración monástica', source: 'class', level: 2, descriptionEs: 'x' },
        { id: 'stunning_strike', nameEs: 'Golpe aturdidor', source: 'class', level: 5, descriptionEs: 'x' },
        { id: 'uncanny_metabolism', nameEs: 'Metabolismo asombroso', source: 'class', level: 2, descriptionEs: 'x' },
        { id: 'deflect_attacks', nameEs: 'Desviar ataques', source: 'class', level: 3, descriptionEs: 'x' },
      ],
    };
    const mSt = makeStateWithChar(monk, true);
    const stun = resolveUseFeature(
      mSt,
      { sceneId: mSt.sceneId, actorId: monk.id, featureId: 'monks_focus', mode: 'stunning_strike', targetId: 'enemy_undead' },
      makeCtx([1]),
    );
    expect(stun.ok).toBe(true);
    if (stun.ok) {
      expect(stun.nextState.combat?.combatants[1]?.conditions).toContain('stunned');
    }
    const meta = resolveUseFeature(
      stun.ok ? stun.nextState : mSt,
      { sceneId: mSt.sceneId, actorId: monk.id, featureId: 'uncanny_metabolism' },
      makeCtx([4]),
    );
    expect(meta.ok).toBe(true);
    if (meta.ok) {
      expect(meta.nextState.characters[monk.id]?.featureUses?.monks_focus?.current).toBe(5);
    }
    const deflect = resolveUseFeature(
      mSt,
      { sceneId: mSt.sceneId, actorId: monk.id, featureId: 'deflect_attacks' },
      makeCtx([6]),
    );
    expect(deflect.ok).toBe(true);
    if (deflect.ok) {
      expect(deflect.damageReduced).toBeGreaterThanOrEqual(11);
    }

    const sorc: Character = {
      ...buildBasicChar('pc_src', 'sorcerer'),
      level: 3,
      spellSlots: { '1': { current: 2, max: 4 } },
      featureUses: { font_of_magic: { current: 3, max: 3, recharge: 'long' } },
      features: [
        { id: 'font_of_magic', nameEs: 'Fuente de magia', source: 'class', level: 2, descriptionEs: 'x' },
      ],
    };
    const sSt = makeStateWithChar(sorc);
    const toSlot = resolveUseFeature(
      sSt,
      { sceneId: sSt.sceneId, actorId: sorc.id, featureId: 'font_of_magic', mode: 'to_slot', slotLevel: 1 },
      makeCtx(),
    );
    expect(toSlot.ok).toBe(true);
    if (toSlot.ok) {
      expect(toSlot.nextState.characters[sorc.id]?.spellSlots['1']?.current).toBe(3);
      expect(toSlot.nextState.characters[sorc.id]?.featureUses?.font_of_magic?.current).toBe(1);
    }

    const warlock: Character = {
      ...buildBasicChar('pc_wlk', 'warlock'),
      level: 2,
      spellSlots: { '1': { current: 0, max: 2 } },
      featureUses: { magical_cunning: { current: 1, max: 1, recharge: 'long' } },
      features: [
        { id: 'magical_cunning', nameEs: 'Astucia mágica', source: 'class', level: 2, descriptionEs: 'x' },
      ],
    };
    const wSt = makeStateWithChar(warlock);
    const cunning = resolveUseFeature(
      wSt,
      { sceneId: wSt.sceneId, actorId: warlock.id, featureId: 'magical_cunning' },
      makeCtx(),
    );
    expect(cunning.ok).toBe(true);
    if (cunning.ok) {
      expect(cunning.nextState.characters[warlock.id]?.spellSlots['1']?.current).toBe(1);
    }

    const rogue: Character = {
      ...buildBasicChar('pc_rgu', 'rogue', 'merchant'),
      level: 5,
      authority: createDefaultAuthority('digital'),
      featureUses: { lucky: { current: 3, max: 3, recharge: 'long' } },
      features: [
        { id: 'steady_aim', nameEs: 'Puntería firme', source: 'class', level: 3, descriptionEs: 'x' },
        { id: 'uncanny_dodge', nameEs: 'Esquiva asombrosa', source: 'class', level: 5, descriptionEs: 'x' },
        { id: 'lucky', nameEs: 'Afortunado', source: 'feat', level: 1, descriptionEs: 'x' },
      ],
    };
    const rSt = makeStateWithChar(rogue, true);
    expect(
      resolveUseFeature(rSt, { sceneId: rSt.sceneId, actorId: rogue.id, featureId: 'steady_aim' }, makeCtx()).ok,
    ).toBe(true);
    expect(
      resolveUseFeature(rSt, { sceneId: rSt.sceneId, actorId: rogue.id, featureId: 'uncanny_dodge' }, makeCtx()).ok,
    ).toBe(true);
    expect(
      resolveUseFeature(rSt, { sceneId: rSt.sceneId, actorId: rogue.id, featureId: 'lucky', mode: 'advantage' }, makeCtx()).ok,
    ).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildCustomCharacter,
  buildWeaponAttack,
  createAguasQuietasInitialState,
  createRng,
  getAbilityModifier,
  getCombatantEffectiveSpeed,
  getProficiencyBonus,
  getWeaponMasteryProperty,
  isWeaponProficient,
  isWeaponProficientForClass,
  ownsWeaponMastery,
  resolveCombatAttack,
  StandardWeaponIdSchema,
  startCombat,
  WEAPON_MASTERY_LABELS_ES,
  WEAPON_MASTERY_PROPERTY_BY_WEAPON,
  type GameState,
  type StandardWeaponId,
} from '../src/index.js';

function makeCtx(seed = 'mastery-test') {
  let idx = 0;
  return {
    rng: createRng(seed),
    createId: () => `ev_mastery_${++idx}`,
    now: () => '2026-12-12T12:00:00.000Z',
  };
}

function makeFighter(opts: {
  id: string;
  weaponId: StandardWeaponId;
  masteries: StandardWeaponId[];
  divineOrder?: 'protector' | 'thaumaturge';
  classId?: 'fighter' | 'wizard' | 'cleric';
}): GameState {
  const built = buildCustomCharacter({
    id: opts.id,
    name: 'Brenna',
    speciesId: 'human',
    classId: opts.classId ?? 'fighter',
    abilityMethod: 'standard-array',
    baseAbilities: { str: 15, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    backgroundBonuses: { str: 2, con: 1 },
    chosenSkills:
      opts.classId === 'wizard'
        ? ['arcana', 'investigation']
        : opts.classId === 'cleric'
          ? ['insight', 'religion']
          : ['athletics', 'perception'],
    startingWeaponId: opts.weaponId,
    ...(opts.classId === 'fighter'
      ? { fightingStyleId: 'dueling' as const }
      : {}),
    ...(opts.classId === 'cleric'
      ? { divineOrder: opts.divineOrder ?? 'protector' }
      : {}),
    weaponMasteries: opts.masteries,
  });
  if (!built.ok) throw new Error(`No se pudo crear el PJ: ${built.messageEs}`);

  const base = createAguasQuietasInitialState();
  return {
    ...base,
    characters: { [opts.id]: built.character },
  };
}

function startDuel(state: GameState, ctx: ReturnType<typeof makeCtx>) {
  const started = startCombat(
    state,
    {
      sceneId: state.sceneId,
      enemies: [
        {
          id: 'bandit_1',
          name: 'Bandido',
          hp: 40,
          ac: 10,
          dexMod: 0,
          attacks: [
            {
              id: 'scimitar',
              nameEs: 'Cimitarra',
              attackBonus: 3,
              damageDice: '1d6+1',
              damageType: 'slashing',
            },
          ],
        },
      ],
    },
    ctx,
  );
  if (!started.ok) throw new Error(`No se pudo iniciar el combate: ${started.messageEs}`);
  return started.nextState;
}

function banditOf(state: GameState) {
  return state.combat?.combatants.find((c) => c.id === 'bandit_1');
}

describe('FEA-04 Maestría con armas y competencia (SRD 5.2.1)', () => {
  it('cubre todas las armas del catálogo con una propiedad y 8 etiquetas', () => {
    for (const weaponId of StandardWeaponIdSchema.options) {
      expect(WEAPON_MASTERY_PROPERTY_BY_WEAPON).toHaveProperty(weaponId);
    }
    expect(Object.keys(WEAPON_MASTERY_LABELS_ES)).toHaveLength(8);
    expect(getWeaponMasteryProperty('longsword')).toBe('sap');
    expect(getWeaponMasteryProperty('greataxe')).toBe('cleave');
    expect(getWeaponMasteryProperty('greatsword')).toBe('graze');
    expect(getWeaponMasteryProperty('battleaxe')).toBe('topple');
    expect(getWeaponMasteryProperty('dagger')).toBe('nick');
    expect(getWeaponMasteryProperty('warhammer')).toBe('push');
    expect(getWeaponMasteryProperty('longbow')).toBe('slow');
    expect(getWeaponMasteryProperty('rapier')).toBe('vex');
    expect(getWeaponMasteryProperty('antorcha-inventada')).toBeNull();
    expect(getWeaponMasteryProperty(undefined)).toBeNull();
  });

  it('sin competencia no suma el bonificador de competencia con armas marciales', () => {
    const wizardState = makeFighter({
      id: 'pc_wizard',
      classId: 'wizard',
      weaponId: 'dagger',
      masteries: [],
    });
    const wizard = wizardState.characters.pc_wizard!;

    expect(isWeaponProficient(wizard, 'dagger')).toBe(true);
    expect(isWeaponProficient(wizard, 'longsword')).toBe(false);

    const pb = getProficiencyBonus(wizard.level);
    const strMod = getAbilityModifier(wizard.abilities.str);
    const dexMod = getAbilityModifier(wizard.abilities.dex);
    const finesseMod = Math.max(strMod, dexMod);

    // Daga: simple -> competente (suma competencia; es sutil, usa el mejor mod).
    expect(buildWeaponAttack(wizard, 'dagger').attackBonus).toBe(finesseMod + pb);
    // Espada larga: marcial sin competencia -> no suma competencia.
    expect(buildWeaponAttack(wizard, 'longsword').attackBonus).toBe(strMod);
  });

  it('Orden divina Protector habilita armas marciales; Taumaturgo no', () => {
    expect(isWeaponProficientForClass('cleric', 'thaumaturge', 'longsword')).toBe(false);
    expect(isWeaponProficientForClass('cleric', 'protector', 'longsword')).toBe(true);
    expect(isWeaponProficientForClass('fighter', null, 'longsword')).toBe(true);
    expect(isWeaponProficientForClass('wizard', null, 'dagger')).toBe(true);
    expect(isWeaponProficientForClass('wizard', null, 'longbow')).toBe(false);

    const protector = makeFighter({
      id: 'pc_cleric',
      classId: 'cleric',
      divineOrder: 'protector',
      weaponId: 'longsword',
      masteries: [],
    }).characters.pc_cleric!;
    expect(
      protector.features?.some((f) => f.id === 'divine_order:protector'),
    ).toBe(true);
    expect(isWeaponProficient(protector, 'longsword')).toBe(true);
    expect(ownsWeaponMastery(protector, 'longsword')).toBe(false);
  });

  it('Derribar (Topple) pide salvación de CON con CD 8 + mod + competencia', () => {
    const ctx = makeCtx('topple');
    const state = startDuel(
      makeFighter({ id: 'pc_f', weaponId: 'battleaxe', masteries: ['battleaxe'] }),
      ctx,
    );
    const fighter = state.characters.pc_f!;
    const expectedDc =
      8 + getAbilityModifier(fighter.abilities.str) + getProficiencyBonus(fighter.level);

    const res = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'battleaxe',
        declared: { attackDieResults: [18], damageDieResults: [5] },
      },
      ctx,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.hit).toBe(true);
    expect(res.weaponMastery?.property).toBe('topple');
    expect(res.weaponMastery?.save?.dc).toBe(expectedDc);
    expect(typeof res.weaponMastery?.save?.total).toBe('number');

    const prone = banditOf(res.nextState)?.conditions?.includes('prone') ?? false;
    expect(prone).toBe(!res.weaponMastery!.save!.saved);
  });

  it('Empujar (Push) mueve al objetivo 2 casillas y Socavar aplica desventaja', () => {
    const ctx = makeCtx('push');
    const state = startDuel(
      makeFighter({ id: 'pc_f', weaponId: 'warhammer', masteries: ['warhammer'] }),
      ctx,
    );
    state.combat!.combatants = state.combat!.combatants.map((c) => {
      if (c.actorId === 'pc_f') return { ...c, position: { x: 1, y: 1 } };
      if (c.id === 'bandit_1') return { ...c, position: { x: 2, y: 1 } };
      return c;
    });

    const pushRes = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'warhammer',
        declared: { attackDieResults: [18], damageDieResults: [5] },
      },
      ctx,
    );
    expect(pushRes.ok).toBe(true);
    if (!pushRes.ok) return;
    expect(pushRes.weaponMastery?.property).toBe('push');
    expect(pushRes.weaponMastery?.pushedFeet).toBe(10);
    expect(banditOf(pushRes.nextState)?.position).toEqual({ x: 4, y: 1 });

    // Socavar (longsword): efecto con desventaja en el próximo ataque del objetivo.
    const sapCtx = makeCtx('sap');
    const sapState = startDuel(
      makeFighter({ id: 'pc_f', weaponId: 'longsword', masteries: ['longsword'] }),
      sapCtx,
    );
    const sapRes = resolveCombatAttack(
      sapState,
      {
        sceneId: sapState.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'longsword',
        declared: { attackDieResults: [18], damageDieResults: [5] },
      },
      sapCtx,
    );
    expect(sapRes.ok).toBe(true);
    if (!sapRes.ok) return;
    expect(sapRes.weaponMastery?.property).toBe('sap');
    const sapEffect = banditOf(sapRes.nextState)?.activeEffects?.find(
      (e) => e.slug === 'mastery:sap',
    );
    expect(sapEffect).toBeDefined();
    expect(
      sapEffect?.modifiers.some((m) => m.target === 'attack' && m.imposesDisadvantage),
    ).toBe(true);
  });

  it('Ralentizar (Slow) quita 10 pies de velocidad al impactar', () => {
    const ctx = makeCtx('slow');
    const state = startDuel(
      makeFighter({ id: 'pc_f', weaponId: 'longbow', masteries: ['longbow'] }),
      ctx,
    );
    const before = getCombatantEffectiveSpeed(banditOf(state)!, state);

    const res = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'longbow',
        declared: { attackDieResults: [18], damageDieResults: [5] },
      },
      ctx,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.weaponMastery?.property).toBe('slow');
    const after = getCombatantEffectiveSpeed(banditOf(res.nextState)!, res.nextState);
    expect(after).toBe(Math.max(0, before - 10));
  });

  it('Vexar (Vex) da ventaja en el siguiente ataque del turno', () => {
    const ctx = makeCtx('vex');
    const state = startDuel(
      makeFighter({ id: 'pc_f', weaponId: 'rapier', masteries: ['rapier'] }),
      ctx,
    );
    const first = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'rapier',
        declared: { attackDieResults: [18], damageDieResults: [5] },
      },
      ctx,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.weaponMastery?.property).toBe('vex');
    expect(
      first.nextState.characters.pc_f?.activeEffects?.some(
        (e) => e.slug === 'mastery:vex',
      ),
    ).toBe(true);

    const second = resolveCombatAttack(
      first.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'rapier',
        actionCost: 'bonus_action',
        declared: { attackDieResults: [12, 3], damageDieResults: [4] },
      },
      ctx,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.effectiveMode).toBe('advantage');
  });

  it('Rozar (Graze) hace daño igual al modificador aunque falle', () => {
    const ctx = makeCtx('graze');
    const state = startDuel(
      makeFighter({ id: 'pc_f', weaponId: 'greatsword', masteries: ['greatsword'] }),
      ctx,
    );
    const fighter = state.characters.pc_f!;
    const strMod = Math.max(0, getAbilityModifier(fighter.abilities.str));

    // d20 = 2 contra CA 10: falla salvo bonificador enorme (aquí es +5 con dueling).
    const res = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'greatsword',
        mode: 'normal',
        declared: { attackDieResults: [2] },
      },
      ctx,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.hit).toBe(false);
    expect(res.weaponMastery?.property).toBe('graze');
    expect(res.damageApplied).toBe(strMod);
    expect(res.targetHpAfter).toBe(res.targetHpBefore - strMod);
  });

  it('Mellar (Nick) no gasta la Acción Adicional una vez por turno', () => {
    const ctx = makeCtx('nick');
    const state = startDuel(
      makeFighter({ id: 'pc_f', weaponId: 'dagger', masteries: ['dagger'] }),
      ctx,
    );
    const first = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'dagger',
        actionCost: 'bonus_action',
        declared: { attackDieResults: [18], damageDieResults: [3] },
      },
      ctx,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const afterFirst = first.nextState.combat!.combatants.find(
      (c) => c.actorId === 'pc_f',
    )!;
    expect(afterFirst.nickUsedThisTurn).toBe(true);
    expect(afterFirst.bonusActionUsed).toBe(false);

    const second = resolveCombatAttack(
      first.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'dagger',
        actionCost: 'bonus_action',
        declared: { attackDieResults: [18], damageDieResults: [3] },
      },
      ctx,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(
      second.nextState.combat!.combatants.find((c) => c.actorId === 'pc_f')
        ?.bonusActionUsed,
    ).toBe(true);
  });

  it('Hender (Cleave) habilita un ataque extra sin modificador de daño', () => {
    const ctx = makeCtx('cleave');
    const state = startDuel(
      makeFighter({ id: 'pc_f', weaponId: 'greataxe', masteries: ['greataxe'] }),
      ctx,
    );
    const first = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'greataxe',
        declared: { attackDieResults: [18], damageDieResults: [6] },
      },
      ctx,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.weaponMastery?.property).toBe('cleave');
    const attackerAfter = first.nextState.combat!.combatants.find(
      (c) => c.actorId === 'pc_f',
    )!;
    expect(attackerAfter.cleaveReady).toBe(true);

    // Ataque extra gratuito: el daño no suma el modificador de habilidad.
    const followUp = resolveCombatAttack(
      first.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'greataxe',
        actionCost: 'free',
        declared: { attackDieResults: [18], damageDieResults: [6] },
      },
      ctx,
    );
    expect(followUp.ok).toBe(true);
    if (!followUp.ok) return;
    expect(followUp.rawDamage).toBe(6);
    expect(
      followUp.nextState.combat!.combatants.find((c) => c.actorId === 'pc_f')
        ?.cleaveReady,
    ).toBe(false);
  });
});

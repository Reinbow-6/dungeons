import { describe, expect, it } from 'vitest';
import {
  advanceCombatTurn,
  buildRollTags,
  createAguasQuietasInitialState,
  createDefaultAuthority,
  getCheckModifier,
  getEffectiveSpeed,
  getSpellcastingStats,
  resolveCastSpell,
  resolveCombatAttack,
  resolveDeathSave,
  resolveHeal,
  resolveUseFeature,
  startCombat,
  type Character,
  type CombatEnemyDefinition,
  type Condition5e,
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
    createId: () => `evt_ba_${++counter}`,
    now: () => '2026-12-17T12:00:00.000Z',
  };
}

const ENEMY_WITH_ABILITIES: CombatEnemyDefinition = {
  id: 'orc_1',
  name: 'Orco bruto',
  hp: 30,
  ac: 13,
  dexMod: 1,
  abilities: { str: 16, dex: 14, con: 18, int: 7, wis: 11, cha: 10 },
  attacks: [
    {
      id: 'greataxe',
      nameEs: 'Gran hacha',
      attackBonus: 5,
      damageDice: '1d12+3',
      damageType: 'slashing',
    },
  ],
};

describe('Bloque A · Reglas de combate, efectos, conjuros y modo manual', () => {
  it('copia abilities de enemigos/aliados en startCombat y en 5e-full marca defeated solo con >=3 fallos', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const downStable: Character = {
      ...base.characters.pc_kael!,
      id: 'pc_kael',
      hp: { current: 0, max: 11, temp: 0 },
      conditions: ['unconscious'],
      deathSaves: { successes: 1, failures: 2, stable: false },
    };
    const deadPc: Character = {
      ...base.characters.pc_kael!,
      id: 'pc_brenna',
      name: 'Brenna',
      hp: { current: 0, max: 12, temp: 0 },
      conditions: ['unconscious'],
      deathSaves: { successes: 0, failures: 3, stable: false },
    };
    const state: GameState = {
      ...base,
      characters: {
        pc_kael: downStable,
        pc_brenna: deadPc,
      },
    };

    const started = startCombat(
      state,
      {
        sceneId: state.sceneId,
        enemies: [ENEMY_WITH_ABILITIES],
        allies: [
          {
            ...ENEMY_WITH_ABILITIES,
            id: 'ally_guard',
            name: 'Guardia aliado',
          },
        ],
      },
      makeFixedCtx([15, 5, 12, 10]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const kaelComb = started.combat.combatants.find((c) => c.id === 'pc_kael');
    const brennaComb = started.combat.combatants.find((c) => c.id === 'pc_brenna');
    const orcComb = started.combat.combatants.find((c) => c.id === 'orc_1');
    const allyComb = started.combat.combatants.find((c) => c.id === 'ally_guard');

    expect(kaelComb?.defeated).toBe(false);
    expect(brennaComb?.defeated).toBe(true);
    expect(orcComb?.abilities).toEqual(ENEMY_WITH_ABILITIES.abilities);
    expect(allyComb?.abilities).toEqual(ENEMY_WITH_ABILITIES.abilities);
  });

  it('no devuelve ALL_PCS_DEFEATED en advanceCombatTurn si hay un aliado activo', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const deadPc: Character = {
      ...base.characters.pc_kael!,
      hp: { current: 0, max: 11, temp: 0 },
      conditions: ['unconscious'],
      deathSaves: { successes: 0, failures: 3, stable: false },
    };
    const state: GameState = {
      ...base,
      characters: { pc_kael: deadPc },
    };

    const started = startCombat(
      state,
      {
        sceneId: state.sceneId,
        enemies: [ENEMY_WITH_ABILITIES],
        allies: [
          {
            ...ENEMY_WITH_ABILITIES,
            id: 'ally_1',
            name: 'Explorador aliado',
          },
        ],
      },
      makeFixedCtx([2, 15, 10]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const adv = advanceCombatTurn(
      started.nextState,
      { sceneId: state.sceneId },
      makeFixedCtx([]),
    );
    expect(adv.ok).toBe(true);
    if (!adv.ok) return;
    expect(['ally_1', 'orc_1']).toContain(adv.activeCombatant.id);
  });

  it('push mastery frena antes de bordes del tablero, obstáculos y combatientes no derrotados', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const kael: Character = {
      ...base.characters.pc_kael!,
      weaponMasteries: ['warhammer'],
      inventory: [
        ...base.characters.pc_kael!.inventory,
        { itemId: 'warhammer', name: 'Martillo de guerra', quantity: 1, equipped: true },
      ],
    };
    const started = startCombat(
      { ...base, characters: { pc_kael: kael } },
      {
        sceneId: base.sceneId,
        enemies: [
          ENEMY_WITH_ABILITIES,
          { ...ENEMY_WITH_ABILITIES, id: 'orc_blocker', name: 'Orco detrás' },
        ],
      },
      makeFixedCtx([20, 10, 5]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    // 1. Obstáculo a 2 casillas -> empuja solo 1 casilla (5 ft)
    const obstacleState: GameState = {
      ...started.nextState,
      combat: {
        ...started.nextState.combat!,
        board: {
          cols: 6,
          rows: 6,
          cellFeet: 5,
          tiles: { '4,2': 'obstacle' },
        },
        combatants: started.nextState.combat!.combatants.map((c) => {
          if (c.id === 'pc_kael') return { ...c, position: { x: 1, y: 2 } };
          if (c.id === 'orc_1') return { ...c, position: { x: 2, y: 2 } };
          if (c.id === 'orc_blocker') return { ...c, position: { x: 5, y: 5 } };
          return c;
        }),
      },
    };
    const pushObs = resolveCombatAttack(
      obstacleState,
      {
        sceneId: base.sceneId,
        attackerId: 'pc_kael',
        targetId: 'orc_1',
        attackId: 'warhammer',
      },
      makeFixedCtx([18, 4]),
    );
    expect(pushObs.ok).toBe(true);
    if (!pushObs.ok) return;
    expect(pushObs.weaponMastery?.pushedFeet).toBe(5);
    expect(
      pushObs.nextState.combat!.combatants.find((c) => c.id === 'orc_1')?.position,
    ).toEqual({ x: 3, y: 2 });

    // 2. Borde del tablero a 1 casilla -> empuja 0 casillas (0 ft)
    const edgeState: GameState = {
      ...started.nextState,
      combat: {
        ...started.nextState.combat!,
        board: { cols: 6, rows: 6, cellFeet: 5 },
        combatants: started.nextState.combat!.combatants.map((c) => {
          if (c.id === 'pc_kael') return { ...c, position: { x: 4, y: 2 } };
          if (c.id === 'orc_1') return { ...c, position: { x: 5, y: 2 } };
          if (c.id === 'orc_blocker') return { ...c, position: { x: 0, y: 0 } };
          return c;
        }),
      },
    };
    const pushEdge = resolveCombatAttack(
      edgeState,
      {
        sceneId: base.sceneId,
        attackerId: 'pc_kael',
        targetId: 'orc_1',
        attackId: 'warhammer',
      },
      makeFixedCtx([18, 4]),
    );
    expect(pushEdge.ok).toBe(true);
    if (!pushEdge.ok) return;
    expect(pushEdge.weaponMastery?.pushedFeet).toBe(0);
    expect(
      pushEdge.nextState.combat!.combatants.find((c) => c.id === 'orc_1')?.position,
    ).toEqual({ x: 5, y: 2 });

    // 3. Ocupante no derrotado en (4,2) frena en (3,2); derrotado en (4,2) NO frena
    const occupiedState: GameState = {
      ...started.nextState,
      combat: {
        ...started.nextState.combat!,
        board: { cols: 6, rows: 6, cellFeet: 5 },
        combatants: started.nextState.combat!.combatants.map((c) => {
          if (c.id === 'pc_kael') return { ...c, position: { x: 1, y: 2 } };
          if (c.id === 'orc_1') return { ...c, position: { x: 2, y: 2 } };
          if (c.id === 'orc_blocker') return { ...c, position: { x: 4, y: 2 }, defeated: false };
          return c;
        }),
      },
    };
    const pushOcc = resolveCombatAttack(
      occupiedState,
      {
        sceneId: base.sceneId,
        attackerId: 'pc_kael',
        targetId: 'orc_1',
        attackId: 'warhammer',
      },
      makeFixedCtx([18, 4]),
    );
    expect(pushOcc.ok).toBe(true);
    if (!pushOcc.ok) return;
    expect(pushOcc.weaponMastery?.pushedFeet).toBe(5);
    expect(
      pushOcc.nextState.combat!.combatants.find((c) => c.id === 'orc_1')?.position,
    ).toEqual({ x: 3, y: 2 });
  });

  it('topple mastery suma el modificador de CON de target.abilities para PNJ/enemigos', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const kael: Character = {
      ...base.characters.pc_kael!,
      weaponMasteries: ['battleaxe'],
      inventory: [
        ...base.characters.pc_kael!.inventory,
        { itemId: 'battleaxe', name: 'Hacha de batalla', quantity: 1, equipped: true },
      ],
    };
    const started = startCombat(
      { ...base, characters: { pc_kael: kael } },
      { sceneId: base.sceneId, enemies: [ENEMY_WITH_ABILITIES] },
      makeFixedCtx([20, 5]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    // Attack hit (18), Topple CON save d20=9 + CON(+4) = 13 vs CD 13 -> saved!, damage (5)
    const atk = resolveCombatAttack(
      started.nextState,
      {
        sceneId: base.sceneId,
        attackerId: 'pc_kael',
        targetId: 'orc_1',
        attackId: 'battleaxe',
      },
      makeFixedCtx([18, 9, 5]),
    );
    expect(atk.ok).toBe(true);
    if (!atk.ok) return;
    expect(atk.weaponMastery?.property).toBe('topple');
    expect(atk.weaponMastery?.save?.total).toBe(13);
    expect(atk.weaponMastery?.save?.saved).toBe(true);
  });

  it('getEffectiveSpeed devuelve 0 para condiciones inmovilizantes y -10 ft por FUE insuficiente en armadura pesada', () => {
    const zeroConds: Condition5e[] = [
      'grappled',
      'restrained',
      'paralyzed',
      'petrified',
      'stunned',
      'unconscious',
    ];
    for (const cond of zeroConds) {
      const res = getEffectiveSpeed({ speed: 30, conditions: [cond] });
      expect(res.effectiveSpeed).toBe(0);
      expect(res.breakdown.some((b) => b.slug === `condition:${cond}`)).toBe(true);
    }

    const slowHeavy = getEffectiveSpeed({
      speed: 30,
      conditions: [],
      equippedArmorId: 'chain-mail', // minStr 13
      abilities: { str: 10 },
    });
    expect(slowHeavy.effectiveSpeed).toBe(20);
    expect(slowHeavy.breakdown.some((b) => b.slug === 'armor:str_penalty')).toBe(true);

    const strongHeavy = getEffectiveSpeed({
      speed: 30,
      conditions: [],
      equippedArmorId: 'chain-mail',
      abilities: { str: 14 },
    });
    expect(strongHeavy.effectiveSpeed).toBe(30);
  });

  it('getCheckModifier impone desventaja en Sigilo cuando la armadura equipada tiene stealthDisadvantage', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const noisyPc: Character = {
      ...base.characters.pc_kael!,
      equippedArmorId: 'chain-mail',
    };
    const stealthRes = getCheckModifier(noisyPc, 'stealth', '5e-full');
    expect(stealthRes.imposesDisadvantage).toBe(true);
    expect(
      stealthRes.breakdown.some((b) => b.slug === 'armor:stealth_disadvantage:chain-mail'),
    ).toBe(true);

    const acroRes = getCheckModifier(noisyPc, 'acrobatics', '5e-full');
    expect(acroRes.imposesDisadvantage).toBe(false);

    const quietPc: Character = {
      ...base.characters.pc_kael!,
      equippedArmorId: 'breastplate',
    };
    const quietStealth = getCheckModifier(quietPc, 'stealth', '5e-full');
    expect(quietStealth.imposesDisadvantage).toBe(false);
  });

  it('innate_sorcery otorga +1 CD y ventaja solo en ataques con conjuro (isSpellAttack), no en armas', () => {
    const spellTags = buildRollTags({ kind: 'attack', isSpellAttack: true });
    const weaponTags = buildRollTags({ kind: 'attack', attackKind: 'melee' });
    expect(spellTags.has('spell_attack')).toBe(true);
    expect(weaponTags.has('spell_attack')).toBe(false);

    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const sorc: Character = {
      ...base.characters.pc_kael!,
      id: 'pc_sorc',
      name: 'Vesper',
      classId: 'sorcerer',
      className: 'Hechicero',
      spellcastingAbility: 'cha',
      abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 16 },
      knownSpells: ['fire-bolt', 'burning-hands'],
      spellSlots: { '1': { current: 2, max: 2 } },
      featureUses: {
        innate_sorcery: { current: 2, max: 2, recharge: 'long' },
      },
    };
    const state: GameState = {
      ...base,
      characters: { pc_sorc: sorc },
    };

    const beforeStats = getSpellcastingStats(sorc);
    expect(beforeStats?.spellSaveDc).toBe(13); // 8 + 2 + 3

    const started = startCombat(
      state,
      { sceneId: state.sceneId, enemies: [ENEMY_WITH_ABILITIES] },
      makeFixedCtx([20, 5]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const innate = resolveUseFeature(
      started.nextState,
      { sceneId: state.sceneId, actorId: 'pc_sorc', featureId: 'innate_sorcery' },
      makeFixedCtx([]),
    );
    expect(innate.ok).toBe(true);
    if (!innate.ok) return;
    expect(innate.summaryEs).toContain('+1');

    const activeSorc = innate.nextState.characters.pc_sorc!;
    const afterStats = getSpellcastingStats(activeSorc);
    expect(afterStats?.spellSaveDc).toBe(14);

    // Weapon attack does NOT receive innate_sorcery advantage
    const weaponAtk = resolveCombatAttack(
      innate.nextState,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_sorc',
        targetId: 'orc_1',
        attackId: 'unarmed',
      },
      makeFixedCtx([15, 1]),
    );
    expect(weaponAtk.ok).toBe(true);
    if (!weaponAtk.ok) return;
    expect(weaponAtk.effectiveMode).toBe('normal');

    // Spell attack DOES receive innate_sorcery advantage (rolls 2 d20)
    const spellAtk = resolveCastSpell(
      innate.nextState,
      {
        sceneId: state.sceneId,
        casterId: 'pc_sorc',
        spellId: 'fire-bolt',
        targetId: 'orc_1',
        actionCost: 'free',
      },
      makeFixedCtx([4, 17, 6]),
    );
    expect(spellAtk.ok).toBe(true);
    if (!spellAtk.ok) return;
    expect(spellAtk.attackRoll?.effectiveMode).toBe('advantage');
    expect(spellAtk.attackRoll?.rolls).toEqual([4, 17]);

    // Save spell uses +1 DC (14) and adds enemy DEX (+2) to enemy save
    const saveSpell = resolveCastSpell(
      innate.nextState,
      {
        sceneId: state.sceneId,
        casterId: 'pc_sorc',
        spellId: 'burning-hands',
        targetId: 'orc_1',
        actionCost: 'free',
      },
      makeFixedCtx([12, 3, 3, 3]), // 12 + DEX(+2) = 14 >= DC 14 -> saved!
    );
    expect(saveSpell.ok).toBe(true);
    if (!saveSpell.ok) return;
    expect(saveSpell.savingThrow?.dc).toBe(14);
    expect(saveSpell.savingThrow?.modifier).toBe(2);
    expect(saveSpell.savingThrow?.total).toBe(14);
    expect(saveSpell.savingThrow?.saved).toBe(true);
  });

  it('breath_weapon suma DES del objetivo PNJ y resolveUseFeature exige declaredRoll en player-declared', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const dragonborn: Character = {
      ...base.characters.pc_kael!,
      rollAuthority: 'player-declared',
      authority: createDefaultAuthority('hybrid'),
      featureUses: {
        second_wind: { current: 2, max: 2, recharge: 'short' },
        breath_weapon: { current: 2, max: 2, recharge: 'long' },
        innate_sorcery: { current: 1, max: 1, recharge: 'long' },
      },
    };
    const state: GameState = { ...base, characters: { pc_kael: dragonborn } };
    const started = startCombat(
      state,
      { sceneId: state.sceneId, enemies: [ENEMY_WITH_ABILITIES] },
      makeFixedCtx([20, 5]),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    // Missing declaredRoll -> WRONG_MODE
    const swMissing = resolveUseFeature(
      started.nextState,
      { sceneId: state.sceneId, actorId: 'pc_kael', featureId: 'second_wind' },
      makeFixedCtx([]),
    );
    expect(swMissing.ok).toBe(false);
    if (!swMissing.ok) expect(swMissing.code).toBe('WRONG_MODE');

    const bwMissing = resolveUseFeature(
      started.nextState,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        featureId: 'breath_weapon',
        targetId: 'orc_1',
      },
      makeFixedCtx([]),
    );
    expect(bwMissing.ok).toBe(false);
    if (!bwMissing.ok) expect(bwMissing.code).toBe('WRONG_MODE');

    // Non-dice feature succeeds without declaredRoll
    const innateOk = resolveUseFeature(
      started.nextState,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        featureId: 'innate_sorcery',
        actionCost: 'free',
      },
      makeFixedCtx([]),
    );
    expect(innateOk.ok).toBe(true);

    // Breath weapon with declaredRoll=8; enemy save d20=10 + DEX(+2) = 12 >= DC 11 -> saved (half=4)
    const bwOk = resolveUseFeature(
      started.nextState,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        featureId: 'breath_weapon',
        targetId: 'orc_1',
        declaredRoll: 8,
      },
      makeFixedCtx([10]),
    );
    expect(bwOk.ok).toBe(true);
    if (!bwOk.ok) return;
    expect(bwOk.breathSave?.total).toBe(12);
    expect(bwOk.breathSave?.saved).toBe(true);
    expect(bwOk.breathSave?.damageApplied).toBe(4);
    expect(bwOk.event.source).toBe('player-declared');
    expect(bwOk.event.declaredTotal).toBe(8);
  });

  it('resolveCastSpell y resolveDeathSave registran source player-declared y declaredTotal coherente', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const cleric: Character = {
      ...base.characters.pc_kael!,
      id: 'pc_theron',
      name: 'Theron',
      rollAuthority: 'player-declared',
      authority: createDefaultAuthority('hybrid'),
      hp: { current: 5, max: 10, temp: 0 },
      spellcastingAbility: 'wis',
      knownSpells: ['cure-wounds'],
      spellSlots: { '1': { current: 2, max: 2 } },
    };
    const dyingKael: Character = {
      ...base.characters.pc_kael!,
      rollAuthority: 'player-declared',
      authority: createDefaultAuthority('hybrid'),
      hp: { current: 0, max: 11, temp: 0 },
      conditions: ['unconscious'],
      deathSaves: { successes: 0, failures: 0, stable: false },
    };
    const state: GameState = {
      ...base,
      characters: { pc_theron: cleric, pc_kael: dyingKael },
    };

    const cast = resolveCastSpell(
      state,
      {
        sceneId: state.sceneId,
        casterId: 'pc_theron',
        spellId: 'cure-wounds',
        targetId: 'pc_theron',
        declared: { effectDieResults: [6, 5] },
      },
      makeFixedCtx([]),
    );
    expect(cast.ok).toBe(true);
    if (!cast.ok) return;
    expect(cast.event.source).toBe('player-declared');
    expect(cast.event.declaredTotal).toBe(cast.healingApplied);

    const ds = resolveDeathSave(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        declared: { dieResults: [14] },
      },
      makeFixedCtx([]),
    );
    expect(ds.ok).toBe(true);
    if (!ds.ok) return;
    expect(ds.event.source).toBe('player-declared');
    expect(ds.event.declaredTotal).toBe(14);
  });

  it('resolveHeal exige declaredRoll en player-declared para potion, medicine_stabilize y feature', () => {
    const base = createAguasQuietasInitialState({ ruleset: '5e-full' });
    const hybridKael: Character = {
      ...base.characters.pc_kael!,
      rollAuthority: 'player-declared',
      authority: createDefaultAuthority('hybrid'),
      hp: { current: 4, max: 11, temp: 0 },
      inventory: [
        ...base.characters.pc_kael!.inventory,
        { itemId: 'potion-of-healing', name: 'Poción de curación', quantity: 1 },
      ],
      featureUses: {
        second_wind: { current: 1, max: 1, recharge: 'short' },
      },
    };
    const dyingAlly: Character = {
      ...base.characters.pc_kael!,
      id: 'pc_brenna',
      name: 'Brenna',
      hp: { current: 0, max: 12, temp: 0 },
      conditions: ['unconscious'],
      deathSaves: { successes: 0, failures: 1, stable: false },
    };
    const state: GameState = {
      ...base,
      characters: { pc_kael: hybridKael, pc_brenna: dyingAlly },
    };

    const potFail = resolveHeal(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        targetId: 'pc_kael',
        source: 'potion',
        reason: 'Poción',
      },
      makeFixedCtx([]),
    );
    expect(potFail.ok).toBe(false);
    if (!potFail.ok) expect(potFail.code).toBe('WRONG_MODE');

    const medFail = resolveHeal(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        targetId: 'pc_brenna',
        source: 'medicine_stabilize',
        reason: 'Estabilizar',
      },
      makeFixedCtx([]),
    );
    expect(medFail.ok).toBe(false);
    if (!medFail.ok) expect(medFail.code).toBe('WRONG_MODE');

    const featFail = resolveHeal(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        targetId: 'pc_kael',
        source: 'feature',
        reason: 'Tomar aliento',
      },
      makeFixedCtx([]),
    );
    expect(featFail.ok).toBe(false);
    if (!featFail.ok) expect(featFail.code).toBe('WRONG_MODE');

    const badDice = resolveHeal(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        targetId: 'pc_kael',
        source: 'potion',
        declaredRoll: [6], // expects 2d4
        reason: 'Poción',
      },
      makeFixedCtx([]),
    );
    expect(badDice.ok).toBe(false);
    if (!badDice.ok) expect(badDice.code).toBe('DIE_OUT_OF_RANGE');

    const potOk = resolveHeal(
      state,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        targetId: 'pc_kael',
        source: 'potion',
        declaredRoll: [3, 4],
        reason: 'Poción',
      },
      makeFixedCtx([]),
    );
    expect(potOk.ok).toBe(true);
    if (!potOk.ok) return;
    expect(potOk.event.source).toBe('player-declared');
    expect(potOk.event.declaredTotal).toBe(9); // 3+4+2
    expect(potOk.nextState.characters.pc_kael?.hp.current).toBe(11);

    const medOk = resolveHeal(
      potOk.nextState,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        targetId: 'pc_brenna',
        source: 'medicine_stabilize',
        declaredRoll: [14],
        reason: 'Estabilizar',
      },
      makeFixedCtx([]),
    );
    expect(medOk.ok).toBe(true);
    if (!medOk.ok) return;
    expect(medOk.stabilized).toBe(true);
    expect(medOk.event.source).toBe('player-declared');
    expect(medOk.event.declaredTotal).toBe(14 + getCheckModifier(hybridKael, 'medicine', '5e-full').totalMod);

    const featOk = resolveHeal(
      medOk.nextState,
      {
        sceneId: state.sceneId,
        actorId: 'pc_kael',
        targetId: 'pc_kael',
        source: 'feature',
        declaredRoll: [5],
        reason: 'Tomar aliento',
      },
      makeFixedCtx([]),
    );
    expect(featOk.ok).toBe(true);
    if (!featOk.ok) return;
    expect(featOk.rolls).toEqual([5]);
    expect(featOk.event.source).toBe('player-declared');
    expect(featOk.event.declaredTotal).toBe(6);
  });
});

import { describe, expect, it } from 'vitest';
import {
  advanceCombatTurn,
  buildCustomCharacter,
  buildWeaponAttack,
  createAguasQuietasInitialState,
  createRng,
  endCombat,
  getAbilityModifier,
  getProficiencyBonus,
  isWeaponProficient,
  isWeaponProficientForClass,
  resolveCombatAttack,
  resolveCombatDisposition,
  startCombat,
  type Character,
  type CombatEnemyDefinition,
  type GameState,
  type Rng,
  type StandardWeaponId,
} from '../src/index.js';

/**
 * Bloque 4 — Spec A: auditoría de maestrías (Graze/Sap/Slow/Vex), elegibilidad de
 * turno compartida por `advanceCombatTurn` y `resolveCombatDisposition`,
 * competencia con ballesta ligera y CD de Derribar del Monje.
 */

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

function makeFixedContext(sequence: number[] = []) {
  let idCounter = 0;
  return {
    rng: makeFixedRng(sequence),
    createId: () => `fix_b4_${++idCounter}`,
    now: () => '2026-12-13T12:00:00.000Z',
  };
}

function makeSeedContext(seed = 'block4-spec-a') {
  let idCounter = 0;
  return {
    rng: createRng(seed),
    createId: () => `ev_b4_${++idCounter}`,
    now: () => '2026-12-13T12:00:00.000Z',
  };
}

type PcClassId = 'fighter' | 'wizard' | 'monk' | 'cleric';

const SKILLS_BY_CLASS: Record<PcClassId, [string, string]> = {
  fighter: ['athletics', 'perception'],
  wizard: ['arcana', 'investigation'],
  monk: ['acrobatics', 'stealth'],
  cleric: ['insight', 'religion'],
};

function buildPc(opts: {
  id: string;
  name?: string;
  classId: PcClassId;
  weaponId: StandardWeaponId;
  masteries?: StandardWeaponId[];
  abilities?: { str: number; dex: number; con: number; int: number; wis: number; cha: number };
}): Character {
  const built = buildCustomCharacter({
    id: opts.id,
    name: opts.name ?? 'Brenna',
    speciesId: 'human',
    classId: opts.classId,
    abilityMethod: 'manual',
    baseAbilities:
      opts.abilities ?? { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 },
    backgroundBonuses: { int: 1, wis: 1, cha: 1 },
    chosenSkills: SKILLS_BY_CLASS[opts.classId],
    startingWeaponId: opts.weaponId,
    ...(opts.masteries ? { weaponMasteries: opts.masteries } : {}),
  });
  if (!built.ok) throw new Error(`No se pudo crear el PJ: ${built.messageEs}`);
  return built.character;
}

const BANDIT_ATTACK = {
  id: 'scimitar',
  nameEs: 'Cimitarra',
  attackBonus: 3,
  damageDice: '1d6+1',
  damageType: 'slashing',
};

function bandit(overrides: Partial<CombatEnemyDefinition> = {}): CombatEnemyDefinition {
  return {
    id: 'bandit_1',
    name: 'Bandido',
    hp: 40,
    ac: 10,
    dexMod: 0,
    attacks: [{ ...BANDIT_ATTACK }],
    ...overrides,
  };
}

function stateWith(
  characters: Character[],
  ruleset: '5e-lite' | '5e-full' = '5e-lite',
): GameState {
  const base = createAguasQuietasInitialState();
  return {
    ...base,
    ruleset,
    characters: Object.fromEntries(characters.map((c) => [c.id, c])),
  };
}

function startEncounter(
  state: GameState,
  enemies: CombatEnemyDefinition[],
  sequence: number[] = [],
): GameState {
  const started = startCombat(state, { sceneId: state.sceneId, enemies }, makeFixedContext(sequence));
  if (!started.ok) throw new Error(`No se pudo iniciar el combate: ${started.messageEs}`);
  return started.nextState;
}

function combatantOf(state: GameState, id: string) {
  return state.combat?.combatants.find((c) => c.id === id || c.actorId === id);
}

function effectOf(state: GameState, ownerId: string, slug: string) {
  const pc = state.characters[ownerId];
  const source = pc?.activeEffects ?? combatantOf(state, ownerId)?.activeEffects ?? [];
  return source.find((e) => e.slug === slug);
}

/** Ordena los combatientes de forma explícita y deja el turno en el índice 0. */
function orderedCombat(state: GameState, ids: string[]): GameState {
  const combat = state.combat!;
  const byId = new Map(combat.combatants.map((c) => [c.id, c]));
  return {
    ...state,
    combat: {
      ...combat,
      combatants: ids.map((id) => {
        const found = byId.get(id);
        if (!found) throw new Error(`Combatiente inexistente: ${id}`);
        return found;
      }),
      turnIndex: 0,
    },
  };
}

/** Marca a un PJ como estable-inconsciente dentro del combate (no derrotado). */
function makeStableUnconscious(state: GameState, pcId: string): GameState {
  const pc = state.characters[pcId]!;
  return {
    ...state,
    characters: {
      ...state.characters,
      [pcId]: {
        ...pc,
        hp: { ...pc.hp, current: 0 },
        conditions: ['unconscious'],
        deathSaves: { successes: 3, failures: 0, stable: true },
      },
    },
    combat: state.combat
      ? {
          ...state.combat,
          combatants: state.combat.combatants.map((c) =>
            c.id === pcId
              ? { ...c, hp: { ...c.hp, current: 0 }, conditions: ['unconscious'], defeated: false }
              : c,
          ),
        }
      : null,
  };
}

function defeatCombatant(state: GameState, id: string): GameState {
  return {
    ...state,
    combat: state.combat
      ? {
          ...state.combat,
          combatants: state.combat.combatants.map((c) =>
            c.id === id ? { ...c, defeated: true, hp: { ...c.hp, current: 0 } } : c,
          ),
        }
      : null,
  };
}

describe('A1 · Rozar (Graze) respeta relación de daño, 0 PG y concentración', () => {
  it('un objetivo inmune al tipo de daño del arma recibe 0 de daño por Rozar', () => {
    const fighter = buildPc({
      id: 'pc_f',
      classId: 'fighter',
      weaponId: 'greatsword',
      masteries: ['greatsword'],
      abilities: { str: 17, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const state = startEncounter(
      stateWith([fighter]),
      [bandit({ immunities: ['slashing'] })],
      [18, 5],
    );
    const strMod = getAbilityModifier(state.characters.pc_f!.abilities.str);
    expect(strMod).toBe(3);

    const res = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'greatsword',
        declared: { attackDieResults: [2] },
      },
      makeFixedContext(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.hit).toBe(false);
    expect(res.weaponMastery?.property).toBe('graze');
    expect(res.rawDamage).toBe(strMod);
    expect(res.damageRelation).toBe('immune');
    expect(res.damageApplied).toBe(0);
    expect(res.targetHpAfter).toBe(res.targetHpBefore);
    expect(combatantOf(res.nextState, 'bandit_1')?.hp.current).toBe(40);
  });

  it('un objetivo resistente recibe la mitad del daño de Rozar', () => {
    const fighter = buildPc({
      id: 'pc_f',
      classId: 'fighter',
      weaponId: 'greatsword',
      masteries: ['greatsword'],
      abilities: { str: 17, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const state = startEncounter(stateWith([fighter]), [bandit({ resistances: ['slashing'] })], [18, 5]);

    const res = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'greatsword',
        declared: { attackDieResults: [2] },
      },
      makeFixedContext(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.hit).toBe(false);
    expect(res.damageRelation).toBe('resistant');
    expect(res.damageApplied).toBe(1); // floor(3 / 2)
  });

  it('un PJ 5e-full estable a 0 PG recibe Rozar y suma +1 fallo de salvación de muerte', () => {
    const fighter = buildPc({
      id: 'pc_f',
      classId: 'fighter',
      weaponId: 'greatsword',
      masteries: ['greatsword'],
      abilities: { str: 17, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const target = buildPc({
      id: 'pc_t',
      name: 'Kirra',
      classId: 'wizard',
      weaponId: 'dagger',
      abilities: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    });
    const downed: Character = {
      ...target,
      hp: { ...target.hp, current: 0 },
      conditions: ['unconscious'],
      deathSaves: { successes: 3, failures: 0, stable: true },
    };
    const seeded = startEncounter(stateWith([fighter, downed], '5e-full'), [bandit()], [18, 12, 5]);
    const state = makeStableUnconscious(seeded, 'pc_t');
    expect(combatantOf(state, 'pc_t')?.defeated).toBe(false);

    const res = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'pc_t',
        weaponId: 'greatsword',
        // El objetivo está inconsciente: el ataque tiene ventaja -> 2 d20 declarados.
        declared: { attackDieResults: [2, 1] },
      },
      makeFixedContext(),
    );
    expect(res.ok, res.ok ? '' : `${res.code}: ${res.messageEs}`).toBe(true);
    if (!res.ok) return;

    expect(res.hit).toBe(false);
    expect(res.weaponMastery?.property).toBe('graze');
    expect(res.damageApplied).toBe(3);
    expect(res.nextState.characters.pc_t!.hp.current).toBe(0);
    expect(res.nextState.characters.pc_t!.deathSaves).toEqual({
      successes: 3,
      failures: 1,
      stable: false,
    });
    expect(res.event.stateDelta.deathSaveChanges?.[0]?.after).toEqual({
      successes: 3,
      failures: 1,
      stable: false,
    });
  });

  it('Rozar que tumba a 0 PG a un PJ agrega inconsciente y resetea salvaciones', () => {
    const fighter = buildPc({
      id: 'pc_f',
      classId: 'fighter',
      weaponId: 'greatsword',
      masteries: ['greatsword'],
      abilities: { str: 17, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const target = buildPc({
      id: 'pc_t',
      name: 'Kirra',
      classId: 'wizard',
      weaponId: 'dagger',
      abilities: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    });
    const wounded: Character = {
      ...target,
      hp: { ...target.hp, current: 2 },
      conditions: [],
      deathSaves: { successes: 1, failures: 1, stable: false },
    };
    const state = startEncounter(stateWith([fighter, wounded], '5e-full'), [bandit()], [18, 12, 5]);

    const res = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'pc_t',
        weaponId: 'greatsword',
        declared: { attackDieResults: [2] },
      },
      makeFixedContext(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.hit).toBe(false);
    expect(res.targetHpAfter).toBe(0);
    expect(res.nextState.characters.pc_t!.conditions).toContain('unconscious');
    expect(res.nextState.characters.pc_t!.deathSaves).toEqual({
      successes: 0,
      failures: 0,
      stable: false,
    });
    expect(res.event.stateDelta.conditionsAdded).toEqual([
      { actorId: 'pc_t', condition: 'unconscious' },
    ]);
  });

  it('Rozar sobre un PJ concentrando fuerza el chequeo de concentración', () => {
    const fighter = buildPc({
      id: 'pc_f',
      classId: 'fighter',
      weaponId: 'greatsword',
      masteries: ['greatsword'],
      abilities: { str: 17, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const caster = buildPc({
      id: 'pc_t',
      name: 'Seraphina',
      classId: 'wizard',
      weaponId: 'dagger',
      abilities: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    });
    const concentrating: Character = {
      ...caster,
      hp: { ...caster.hp, current: 20, max: 20 },
      concentratingOn: 'Bendición',
    };
    const state = startEncounter(stateWith([fighter, concentrating]), [bandit()], [18, 12, 5]);

    const res = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'pc_t',
        weaponId: 'greatsword',
        declared: { attackDieResults: [2] },
      },
      makeSeedContext('graze-concentration'),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.hit).toBe(false);
    expect(res.damageApplied).toBe(3);
    expect(res.concentrationCheck).toBeDefined();
    expect(res.concentrationCheck?.spell).toBe('Bendición');
    expect(res.concentrationCheck?.dc).toBe(10);
    expect(res.event.payload.concentrationCheck).not.toBeNull();
  });
});

describe('A2 · Sap / Slow / Vex duran hasta el final del próximo turno del atacante', () => {
  it('Sap nace con duración de 2 ticks, expira al final del próximo turno y muere con el combate', () => {
    const fighter = buildPc({
      id: 'pc_f',
      classId: 'fighter',
      weaponId: 'longsword',
      masteries: ['longsword'],
      abilities: { str: 17, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const state = startEncounter(stateWith([fighter]), [bandit()], [18, 5]);

    const hit = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'longsword',
        declared: { attackDieResults: [18], damageDieResults: [5] },
      },
      makeFixedContext(),
    );
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    expect(hit.weaponMastery?.property).toBe('sap');

    const sap = effectOf(hit.nextState, 'bandit_1', 'mastery:sap');
    expect(sap).toBeDefined();
    expect(sap?.remainingRounds).toBe(2);
    expect(sap?.durationRounds).toBe(2);
    expect(sap?.expiryTiming).toBe('end_of_source_turn');
    expect(sap?.expiresOnCombatEnd).toBe(true);
    expect(sap?.consumeOnUse).toBe(true);

    // Turno del atacante -> Bandido: el efecto se descuenta pero sigue vivo.
    const t1 = advanceCombatTurn(hit.nextState, { sceneId: state.sceneId }, makeFixedContext());
    expect(t1.ok).toBe(true);
    if (!t1.ok) return;
    expect(t1.activeCombatant.id).toBe('bandit_1');
    expect(effectOf(t1.nextState, 'bandit_1', 'mastery:sap')?.remainingRounds).toBe(1);

    // Turno del Bandido -> atacante: el efecto sigue activo durante el turno del atacante.
    const t2 = advanceCombatTurn(t1.nextState, { sceneId: state.sceneId }, makeFixedContext());
    expect(t2.ok).toBe(true);
    if (!t2.ok) return;
    expect(t2.activeCombatant.id).toBe('pc_f');
    expect(t2.expiredEffects.some((e) => e.slug === 'mastery:sap')).toBe(false);
    expect(effectOf(t2.nextState, 'bandit_1', 'mastery:sap')).toBeDefined();

    // Fin del próximo turno del atacante: el efecto expira.
    const t3 = advanceCombatTurn(t2.nextState, { sceneId: state.sceneId }, makeFixedContext());
    expect(t3.ok).toBe(true);
    if (!t3.ok) return;
    expect(t3.expiredEffects.map((e) => e.slug)).toContain('mastery:sap');
    expect(effectOf(t3.nextState, 'bandit_1', 'mastery:sap')).toBeUndefined();
  });

  it('Slow y Vex comparten la misma ventana de expiración y el flag de fin de combate', () => {
    const archer = buildPc({
      id: 'pc_a',
      classId: 'fighter',
      weaponId: 'longbow',
      masteries: ['longbow'],
      abilities: { str: 12, dex: 17, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const slowState = startEncounter(stateWith([archer]), [bandit()], [18, 5]);
    const slowHit = resolveCombatAttack(
      slowState,
      {
        sceneId: slowState.sceneId,
        attackerId: 'pc_a',
        targetId: 'bandit_1',
        weaponId: 'longbow',
        declared: { attackDieResults: [18], damageDieResults: [5] },
      },
      makeFixedContext(),
    );
    expect(slowHit.ok).toBe(true);
    if (!slowHit.ok) return;
    expect(slowHit.weaponMastery?.property).toBe('slow');
    const slow = effectOf(slowHit.nextState, 'bandit_1', 'mastery:slow');
    expect(slow?.remainingRounds).toBe(2);
    expect(slow?.durationRounds).toBe(2);
    expect(slow?.expiryTiming).toBe('end_of_source_turn');
    expect(slow?.expiresOnCombatEnd).toBe(true);

    const duelist = buildPc({
      id: 'pc_v',
      classId: 'fighter',
      weaponId: 'rapier',
      masteries: ['rapier'],
      abilities: { str: 12, dex: 17, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const vexState = startEncounter(stateWith([duelist]), [bandit()], [18, 5]);
    const vexHit = resolveCombatAttack(
      vexState,
      {
        sceneId: vexState.sceneId,
        attackerId: 'pc_v',
        targetId: 'bandit_1',
        weaponId: 'rapier',
        declared: { attackDieResults: [18], damageDieResults: [5] },
      },
      makeFixedContext(),
    );
    expect(vexHit.ok).toBe(true);
    if (!vexHit.ok) return;
    expect(vexHit.weaponMastery?.property).toBe('vex');
    const vex = effectOf(vexHit.nextState, 'pc_v', 'mastery:vex');
    expect(vex?.remainingRounds).toBe(2);
    expect(vex?.durationRounds).toBe(2);
    expect(vex?.expiryTiming).toBe('end_of_source_turn');
    expect(vex?.expiresOnCombatEnd).toBe(true);
    expect(vex?.consumeOnUse).toBe(true);
  });

  it('endCombat purga Sap del combatiente enemigo y Vex del PJ', () => {
    const fighter = buildPc({
      id: 'pc_f',
      classId: 'fighter',
      weaponId: 'rapier',
      masteries: ['rapier'],
      abilities: { str: 17, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const duelist = startEncounter(stateWith([fighter]), [bandit()], [18, 5]);

    // Vex viaja por effectsAdded al Character del PJ atacante.
    const vexHit = resolveCombatAttack(
      duelist,
      {
        sceneId: duelist.sceneId,
        attackerId: 'pc_f',
        targetId: 'bandit_1',
        weaponId: 'rapier',
        declared: { attackDieResults: [18], damageDieResults: [4] },
      },
      makeFixedContext(),
    );
    expect(vexHit.ok).toBe(true);
    if (!vexHit.ok) return;
    expect(vexHit.nextState.characters.pc_f!.activeEffects?.some((e) => e.slug === 'mastery:vex')).toBe(
      true,
    );

    // Sap queda en el combatiente enemigo (no hay Character para él): se siembra
    // con la forma que produce `resolveCombatAttack` al impactar con Socavar.
    const seeded: GameState = {
      ...vexHit.nextState,
      combat: {
        ...vexHit.nextState.combat!,
        combatants: vexHit.nextState.combat!.combatants.map((c) =>
          c.id === 'bandit_1'
            ? {
                ...c,
                activeEffects: [
                  ...(c.activeEffects ?? []),
                  {
                    id: 'eff_sap_manual',
                    slug: 'mastery:sap',
                    labelEs: 'Socavado',
                    sourceActorId: 'pc_f',
                    durationRounds: 2,
                    remainingRounds: 2,
                    expiryTiming: 'end_of_source_turn' as const,
                    expiresOnCombatEnd: true,
                    consumeOnUse: true,
                    modifiers: [],
                  },
                ],
              }
            : c,
        ),
      },
    };

    const ended = endCombat(seeded, { sceneId: seeded.sceneId, outcome: 'victory' }, makeFixedContext());
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    const slugs = ended.expiredEffects.map((e) => e.slug);
    expect(slugs).toContain('mastery:sap');
    expect(slugs).toContain('mastery:vex');
    expect(
      ended.nextState.characters.pc_f!.activeEffects?.some((e) => e.slug === 'mastery:vex'),
    ).toBe(false);
  });
});

describe('A3 · resolveCombatDisposition comparte elegibilidad de turno con advanceCombatTurn', () => {
  function makeArena(): GameState {
    const live = buildPc({
      id: 'pc_live',
      name: 'Brenna',
      classId: 'fighter',
      weaponId: 'longsword',
      abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const stable = buildPc({
      id: 'pc_stable',
      name: 'Kael',
      classId: 'fighter',
      weaponId: 'longsword',
      abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 13 },
    });
    const started = startEncounter(
      stateWith([live, stable], '5e-full'),
      [bandit({ id: 'e1', name: 'Lobo 1' }), bandit({ id: 'e2', name: 'Lobo 2' })],
      [18, 12, 9, 5, 3],
    );
    return started;
  }

  it('(i) el enemigo activo pasa a neutral y el turno cae en el otro enemigo vivo', () => {
    const arena = orderedCombat(makeArena(), ['e1', 'e2', 'pc_live', 'pc_stable']);
    const res = resolveCombatDisposition(
      arena,
      { sceneId: arena.sceneId, combatantId: 'e1', disposition: 'neutral' },
      makeFixedContext(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.combat.combatants[res.combat.turnIndex]?.id).toBe('e2');
  });

  it('(ii) salta al PJ estable-inconsciente y toma al PJ vivo', () => {
    const arena = makeStableUnconscious(
      orderedCombat(makeArena(), ['e1', 'pc_stable', 'pc_live', 'e2']),
      'pc_stable',
    );
    expect(combatantOf(arena, 'pc_stable')?.defeated).toBe(false);
    expect(arena.characters.pc_stable!.hp.current).toBe(0);

    const res = resolveCombatDisposition(
      arena,
      { sceneId: arena.sceneId, combatantId: 'e1', disposition: 'neutral' },
      makeFixedContext(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.combat.combatants[res.combat.turnIndex]?.id).toBe('pc_live');
  });

  it('(iii) con solo PJ vivos el turno cae en el PJ', () => {
    const arena = defeatCombatant(
      orderedCombat(makeArena(), ['e1', 'pc_live', 'e2', 'pc_stable']),
      'e2',
    );
    const res = resolveCombatDisposition(
      arena,
      { sceneId: arena.sceneId, combatantId: 'e1', disposition: 'neutral' },
      makeFixedContext(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.combat.combatants[res.combat.turnIndex]?.id).toBe('pc_live');
  });

  it('(iv) sin candidatos elegibles el turno queda estable y se reporta la guía existente', () => {
    const arena = defeatCombatant(
      makeStableUnconscious(orderedCombat(makeArena(), ['e1', 'pc_stable', 'e2', 'pc_live']), 'pc_stable'),
      'e2',
    );
    const liveCombatant = combatantOf(arena, 'pc_live')!;
    expect(liveCombatant.defeated).toBe(false);
    const withoutLive: GameState = {
      ...arena,
      combat: {
        ...arena.combat!,
        combatants: arena.combat!.combatants.filter((c) => c.id !== 'pc_live'),
      },
    };

    const res = resolveCombatDisposition(
      withoutLive,
      { sceneId: withoutLive.sceneId, combatantId: 'e1', disposition: 'neutral' },
      makeFixedContext(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.combat.turnIndex).toBe(0);
    expect(res.event.payload.allEnemiesDefeated).toBe(true);
    expect(res.allEnemiesDefeated).toBe(true);

    const nextTurn = advanceCombatTurn(res.nextState, { sceneId: withoutLive.sceneId }, makeFixedContext());
    expect(nextTurn.ok).toBe(false);
    if (!nextTurn.ok) expect(nextTurn.code).toBe('ALL_PCS_DEFEATED');
  });
});

describe('A4 · Ballesta ligera es arma simple en SRD 5.2.1', () => {
  it('un mago sin entrenamiento marcial suma competencia con ballesta ligera', () => {
    expect(isWeaponProficientForClass('wizard', null, 'light-crossbow')).toBe(true);

    const wizard = buildPc({
      id: 'pc_w',
      classId: 'wizard',
      weaponId: 'light-crossbow',
      abilities: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    });
    expect(isWeaponProficient(wizard, 'light-crossbow')).toBe(true);
    const expected = getAbilityModifier(wizard.abilities.dex) + getProficiencyBonus(wizard.level);
    expect(buildWeaponAttack(wizard, 'light-crossbow').attackBonus).toBe(expected);

    // Control: las marciales a distancia siguen requiriendo competencia marcial.
    expect(isWeaponProficient(wizard, 'longbow')).toBe(false);
    expect(buildWeaponAttack(wizard, 'longbow').attackBonus).toBe(
      getAbilityModifier(wizard.abilities.dex),
    );
  });
});

describe('A5 · CD de Derribar del Monje usa el modificador con el que atacó', () => {
  it('monje con DES 18 / FUE 10 y bastón pide CD 8 + mod(DES) + competencia', () => {
    // El creador no otorga maestrías al Monje en nivel 1: se construye el PJ con
    // maestría de Bastón y luego se fija la clase Monje (Artes Marciales).
    const monk = {
      ...buildPc({
        id: 'pc_m',
        classId: 'fighter',
        weaponId: 'quarterstaff',
        masteries: ['quarterstaff'],
        abilities: { str: 10, dex: 18, con: 12, int: 8, wis: 13, cha: 10 },
      }),
      classId: 'monk',
    } satisfies Character;
    expect(getAbilityModifier(monk.abilities.str)).toBe(0);
    expect(getAbilityModifier(monk.abilities.dex)).toBe(4);

    const state = startEncounter(stateWith([monk]), [bandit()], [18, 5]);
    const res = resolveCombatAttack(
      state,
      {
        sceneId: state.sceneId,
        attackerId: 'pc_m',
        targetId: 'bandit_1',
        weaponId: 'quarterstaff',
        declared: { attackDieResults: [18], damageDieResults: [4] },
      },
      makeFixedContext(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.hit).toBe(true);
    expect(res.weaponMastery?.property).toBe('topple');
    const expectedDc =
      8 + getAbilityModifier(monk.abilities.dex) + getProficiencyBonus(monk.level);
    expect(res.weaponMastery?.save?.dc).toBe(expectedDc);
  });
});

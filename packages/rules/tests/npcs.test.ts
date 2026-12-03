import { describe, expect, it } from 'vitest';
import {
  AGUAS_QUIETAS_PACK,
  createAguasQuietasInitialState,
  createRng,
  getNpcAffinityLabelEs,
  isNpcPresentInCurrentScene,
  resolveCombatDisposition,
  resolveNpcUpdate,
  rollbackToSeq,
  seedNpcsFromAdventurePack,
  startCombat,
  type GameEvent,
} from '../src/index.js';

function makeCtx(seed = 'npcs-test') {
  const rng = createRng(seed);
  let seq = 0;
  return {
    rng,
    createId: () => `id_${++seq}`,
    now: () => '2026-12-02T10:00:00.000Z',
  };
}

describe('NPC vivo, afinidad, presencia en escena y rollback', () => {
  it('seedNpcsFromAdventurePack inicializa los NPCs de Aguas Quietas con presencia y arquetipo de voz', () => {
    const seeded = seedNpcsFromAdventurePack(AGUAS_QUIETAS_PACK);
    expect(seeded).toBeDefined();
    expect(seeded!.comandante_mireia).toMatchObject({
      id: 'comandante_mireia',
      name: 'Comandante Mireia',
      voiceArchetype: 'authority',
      encountered: false,
    });

    const baseState = createAguasQuietasInitialState({
      campaignId: 'camp_1',
      sessionId: 'sess_1',
    });
    const withNpcs = { ...baseState, npcs: seeded };
    expect(
      isNpcPresentInCurrentScene(
        withNpcs.npcs!.comandante_mireia!,
        withNpcs,
        AGUAS_QUIETAS_PACK,
      ),
    ).toBe(false);

    const inTorreState = { ...withNpcs, sceneId: 'escena_06_comandante' };
    expect(
      isNpcPresentInCurrentScene(
        inTorreState.npcs!.comandante_mireia!,
        inTorreState,
        AGUAS_QUIETAS_PACK,
      ),
    ).toBe(true);
  });

  it('resolveNpcUpdate crea/actualiza afinidad (-5..+5), recuerdos cortos y soporta rollbackToSeq', () => {
    const ctx = makeCtx();
    const initialState = createAguasQuietasInitialState({
      campaignId: 'camp_npc',
      sessionId: 'sess_npc',
    });

    const createRes = resolveNpcUpdate(
      initialState,
      {
        name: 'Posadero Bardo',
        roleEs: 'Posadero de la ribera',
        affinityDelta: 2,
        addMemory: 'Nos dio refugio de la lluvia sin hacer preguntas.',
      },
      ctx,
    );
    expect(createRes.ok).toBe(true);
    if (!createRes.ok) return;

    expect(createRes.created).toBe(true);
    expect(createRes.npc.affinity).toBe(2);
    expect(createRes.npc.disposition).toBe('friendly');
    expect(getNpcAffinityLabelEs(createRes.npc.affinity)).toBe('Amistoso');
    expect(createRes.npc.memories).toContain(
      'Nos dio refugio de la lluvia sin hacer preguntas.',
    );

    const clampRes = resolveNpcUpdate(
      createRes.state,
      {
        npcId: createRes.npc.id,
        affinityDelta: 10,
        addMemory: 'Prometió un bote al amanecer.',
      },
      ctx,
    );
    expect(clampRes.ok).toBe(true);
    if (!clampRes.ok) return;
    expect(clampRes.npc.affinity).toBe(5);
    expect(getNpcAffinityLabelEs(clampRes.npc.affinity)).toBe('Aliado leal');
    expect(clampRes.npc.memories).toHaveLength(2);

    const events: GameEvent[] = [createRes.event, clampRes.event];
    const rb = rollbackToSeq(initialState, events, createRes.event.seq, ctx);
    expect(rb.ok).toBe(true);
    if (!rb.ok) return;
    expect(rb.state.npcs?.[createRes.npc.id]?.affinity).toBe(2);
    expect(rb.state.npcs?.[createRes.npc.id]?.memories).toHaveLength(1);
  });

  it('resolveCombatDisposition sincroniza el vínculo y recuerdo del NPC afectado', () => {
    const ctx = makeCtx('combat-npc');
    const baseState = createAguasQuietasInitialState({
      campaignId: 'camp_c',
      sessionId: 'sess_c',
    });
    const mireia = AGUAS_QUIETAS_PACK.bestiary.find(
      (c) => c.id === 'comandante_mireia',
    )!;
    const inTowerState = {
      ...baseState,
      sceneId: 'escena_06_comandante',
      npcs: seedNpcsFromAdventurePack(AGUAS_QUIETAS_PACK, 'escena_06_comandante'),
    };
    const combatRes = startCombat(
      inTowerState,
      {
        sceneId: 'escena_06_comandante',
        enemies: [
          {
            id: 'comandante_mireia_1',
            name: mireia.nameEs,
            hp: mireia.hp,
            ac: mireia.ac,
            dexMod: 2,
            attacks: mireia.attacks.map((atk, idx) => ({
              id: atk.id ?? `atk_${idx}`,
              nameEs: atk.nameEs,
              attackBonus: atk.attackBonus,
              damageDice: atk.damageDice,
              damageType: atk.damageType,
            })),
          },
        ],
      },
      ctx,
    );
    expect(combatRes.ok).toBe(true);
    if (!combatRes.ok) return;

    const dispRes = resolveCombatDisposition(
      combatRes.nextState,
      {
        sceneId: 'escena_06_comandante',
        combatantId: 'comandante_mireia_1',
        disposition: 'ally',
        reasonEs: 'Aceptó el salvoconducto del consejo',
      },
      ctx,
    );
    expect(dispRes.ok).toBe(true);
    if (!dispRes.ok) return;

    const targetNpc = dispRes.nextState.npcs?.comandante_mireia;
    expect(targetNpc).toBeDefined();
    expect(targetNpc!.disposition).toBe('friendly');
    expect(targetNpc!.affinity).toBeGreaterThanOrEqual(2);
    expect(
      targetNpc!.memories.some((m) =>
        m.includes('Aceptó el salvoconducto del consejo'),
      ),
    ).toBe(true);
  });
});

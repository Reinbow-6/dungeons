import { describe, expect, it } from 'vitest';
import {
  buildCustomCharacter,
  computeCharacterAc,
  createAguasQuietasInitialState,
  createRng,
  getMerchantContext,
  normalizeArmorId,
  normalizeGoldPrice,
  reduceEvents,
  resolveCurrencyChange,
  resolveEquipItem,
  resolveTrade,
  rollbackToSeq,
  STANDARD_ARMORS,
  STANDARD_SHOP_ITEMS,
  type GameEvent,
  type GameState,
} from '../src/index.js';

function makeContext(seed = 7) {
  let idCounter = 0;
  return {
    rng: createRng(seed),
    createId: () => `econ_ev_${++idCounter}`,
    now: () => '2026-12-02T20:15:00.000Z',
  };
}

function makeMerchantTestState(): GameState {
  const base = createAguasQuietasInitialState();
  const built = buildCustomCharacter(
    {
      id: 'pc_alric',
      name: 'Alric Valen',
      speciesId: 'human',
      classId: 'fighter',
      backgroundId: 'merchant',
      abilityMethod: 'standard-array',
      baseAbilities: { str: 15, dex: 14, con: 13, int: 10, wis: 12, cha: 8 }, // DEX 14 (+2)
      backgroundBonuses: { str: 2, dex: 1 }, // STR 17, DEX 15 (+2)
      chosenSkills: ['athletics', 'perception'],
      startingArmorId: 'leather',
      shieldEquipped: false,
    },
    'digital',
  );
  if (!built.ok) throw new Error(built.messageEs);
  return {
    ...base,
    characters: {
      pc_alric: built.character,
    },
  };
}

describe('SRD 5.2.1 Integer-Gold Economy, Shop & Equipment AC', () => {
  it('enforces integer gold prices >= 1 po across standard armors and shop items', () => {
    expect(Object.keys(STANDARD_ARMORS).sort()).toEqual([
      'breastplate',
      'chain-mail',
      'chain-shirt',
      'half-plate',
      'hide',
      'leather',
      'padded',
      'plate',
      'ring-mail',
      'scale-mail',
      'shield',
      'splint',
      'studded-leather',
    ]);

    for (const armor of Object.values(STANDARD_ARMORS)) {
      expect(Number.isInteger(armor.goldPrice)).toBe(true);
      expect(armor.goldPrice).toBeGreaterThanOrEqual(1);
    }

    for (const item of Object.values(STANDARD_SHOP_ITEMS)) {
      expect(Number.isInteger(item.goldPrice)).toBe(true);
      expect(item.goldPrice).toBeGreaterThanOrEqual(1);
    }

    expect(normalizeGoldPrice(0.01)).toBe(1);
    expect(normalizeGoldPrice(0.2)).toBe(1);
    expect(normalizeGoldPrice(0.5)).toBe(1);
    expect(normalizeGoldPrice(2.6)).toBe(3);
  });

  it('computes AC accurately for unarmored, light, medium (capped +2), heavy, and shield', () => {
    const highDexAbilities = {
      str: 16,
      dex: 18, // +4
      con: 14,
      int: 10,
      wis: 12,
      cha: 8,
    };

    expect(
      computeCharacterAc({
        abilities: highDexAbilities,
        inventory: [],
        equippedArmorId: null,
        shieldEquipped: false,
      }),
    ).toBe(14); // 10 + 4

    expect(
      computeCharacterAc({
        abilities: highDexAbilities,
        inventory: [],
        equippedArmorId: 'studded-leather',
        shieldEquipped: false,
      }),
    ).toBe(16); // 12 + 4

    expect(
      computeCharacterAc({
        abilities: highDexAbilities,
        inventory: [],
        equippedArmorId: 'breastplate',
        shieldEquipped: true,
      }),
    ).toBe(18); // 14 + min(4, 2) + 2 shield

    expect(
      computeCharacterAc({
        abilities: highDexAbilities,
        inventory: [],
        equippedArmorId: 'plate',
        shieldEquipped: true,
      }),
    ).toBe(20); // 18 + 2 shield (ignores DEX)

    expect(
      computeCharacterAc({
        abilities: { ...highDexAbilities, dex: 8 }, // -1 DEX
        inventory: [],
        equippedArmorId: 'scale-mail',
        shieldEquipped: false,
      }),
    ).toBe(13); // 14 + (-1)
  });

  it('executes atomic currency changes, integer po trades, equipment swaps, and rollback cleanly', () => {
    const initial = makeMerchantTestState();
    const ctx = makeContext();
    const events: GameEvent[] = [];
    // Starting gold: merchant (22) + fighter bonus (10) = 32 po; leather (11+2 = 13 AC)
    expect(initial.characters.pc_alric!.gold).toBe(32);
    expect(initial.characters.pc_alric!.ac).toBe(13);

    // 1. Add 100 po reward -> 132 po
    const rewardGold = resolveCurrencyChange(
      initial,
      {
        sceneId: 'escena_01_orilla',
        actorId: 'pc_alric',
        goldDelta: 100,
        reason: 'Recompensa del contrato',
      },
      ctx,
    );
    expect(rewardGold.ok).toBe(true);
    if (!rewardGold.ok) return;
    events.push(rewardGold.event);
    expect(rewardGold.goldAfter).toBe(132);

    // Overspend fails cleanly without mutating state
    const badSpend = resolveCurrencyChange(
      rewardGold.nextState,
      {
        actorId: 'pc_alric',
        goldDelta: -200,
        reason: 'Soborno imposible',
      },
      ctx,
    );
    expect(badSpend.ok).toBe(false);
    if (!badSpend.ok) expect(badSpend.code).toBe('INSUFFICIENT_GOLD');

    // 2. Buy chain-mail (75 po) + shield (10 po) + 2x rations (1 po each = 2 po)
    const buyChain = resolveTrade(
      rewardGold.nextState,
      {
        actorId: 'pc_alric',
        action: 'buy',
        itemId: 'chain-mail',
        quantity: 1,
        merchantName: 'Herrero del puerto',
      },
      ctx,
    );
    expect(buyChain.ok).toBe(true);
    if (!buyChain.ok) return;
    events.push(buyChain.event);
    expect(buyChain.totalGold).toBe(75);
    expect(buyChain.goldAfter).toBe(57);

    const buyShield = resolveTrade(
      buyChain.nextState,
      {
        actorId: 'pc_alric',
        action: 'buy',
        itemId: 'shield',
        quantity: 1,
      },
      ctx,
    );
    expect(buyShield.ok).toBe(true);
    if (!buyShield.ok) return;
    events.push(buyShield.event);
    expect(buyShield.goldAfter).toBe(47);

    const buyRations = resolveTrade(
      buyShield.nextState,
      {
        actorId: 'pc_alric',
        action: 'buy',
        itemId: 'rations',
        quantity: 2,
      },
      ctx,
    );
    expect(buyRations.ok).toBe(true);
    if (!buyRations.ok) return;
    events.push(buyRations.event);
    expect(buyRations.unitPriceGold).toBe(1);
    expect(buyRations.totalGold).toBe(2);
    expect(buyRations.goldAfter).toBe(45);
    expect(buyRations.quantityAfter).toBe(5); // 3 starting + 2 bought

    // 3. Equip chain-mail -> unequips leather, updates AC 13 -> 16
    const equipChain = resolveEquipItem(
      buyRations.nextState,
      {
        actorId: 'pc_alric',
        itemId: 'chain-mail',
        equipped: true,
      },
      ctx,
    );
    expect(equipChain.ok).toBe(true);
    if (!equipChain.ok) return;
    events.push(equipChain.event);
    expect(equipChain.acAfter).toBe(16);
    expect(equipChain.nextState.characters.pc_alric!.equippedArmorId).toBe(
      'chain-mail',
    );
    expect(
      equipChain.nextState.characters.pc_alric!.inventory.find(
        (i) => i.itemId === 'leather',
      )?.equipped,
    ).toBe(false);

    // 4. Equip shield -> updates AC 16 -> 18
    const equipShield = resolveEquipItem(
      equipChain.nextState,
      {
        actorId: 'pc_alric',
        itemId: 'shield',
        equipped: true,
      },
      ctx,
    );
    expect(equipShield.ok).toBe(true);
    if (!equipShield.ok) return;
    events.push(equipShield.event);
    expect(equipShield.acAfter).toBe(18);
    expect(equipShield.nextState.characters.pc_alric!.shieldEquipped).toBe(true);

    // 5. Sell old leather armor (10 po -> half = 5 po) -> 45 + 5 = 50 po
    const sellLeather = resolveTrade(
      equipShield.nextState,
      {
        actorId: 'pc_alric',
        action: 'sell',
        itemId: 'leather',
        quantity: 1,
      },
      ctx,
    );
    expect(sellLeather.ok).toBe(true);
    if (!sellLeather.ok) return;
    events.push(sellLeather.event);
    expect(sellLeather.totalGold).toBe(5);
    expect(sellLeather.goldAfter).toBe(50);

    // 6. Selling currently equipped shield clears shieldEquipped & drops AC 18 -> 16
    const sellShield = resolveTrade(
      sellLeather.nextState,
      {
        actorId: 'pc_alric',
        action: 'sell',
        itemId: 'shield',
        quantity: 1,
      },
      ctx,
    );
    expect(sellShield.ok).toBe(true);
    if (!sellShield.ok) return;
    events.push(sellShield.event);
    expect(sellShield.goldAfter).toBe(55);
    expect(sellShield.nextState.characters.pc_alric!.shieldEquipped).toBe(false);
    expect(sellShield.nextState.characters.pc_alric!.ac).toBe(16);

    // Cannot equip unowned item
    const equipMissing = resolveEquipItem(
      sellShield.nextState,
      { actorId: 'pc_alric', itemId: 'plate', equipped: true },
      ctx,
    );
    expect(equipMissing.ok).toBe(false);
    if (!equipMissing.ok) expect(equipMissing.code).toBe('ITEM_NOT_OWNED');

    // Replay parity
    expect(reduceEvents(initial, events)).toEqual(sellShield.nextState);

    // Rollback to seq 1 (after +100 po reward, before trades & equips)
    const rb = rollbackToSeq(initial, events, 1, {
      createId: () => 'rb_econ_1',
      now: () => '2026-12-02T20:20:00.000Z',
    });
    expect(rb.ok).toBe(true);
    if (!rb.ok) return;
    expect(rb.state.characters.pc_alric!.gold).toBe(132);
    expect(rb.state.characters.pc_alric!.ac).toBe(13);
    expect(rb.state.characters.pc_alric!.equippedArmorId).toBe('leather');
    expect(rb.state.characters.pc_alric!.shieldEquipped).toBe(false);
  });

  it('evaluates contextual merchant availability (NPC, flag, scene, hostility, combat)', () => {
    const base = makeMerchantTestState();
    expect(getMerchantContext(base).available).toBe(false);

    const withMerchantNpc: GameState = {
      ...base,
      npcs: {
        ...base.npcs,
        npc_bram: {
          id: 'npc_bram',
          name: 'Bram',
          roleEs: 'Mercader fluvial',
          disposition: 'neutral',
          affinity: 0,
          voiceArchetype: 'merchant',
          sceneIds: ['escena_01_orilla'],
          encountered: true,
          memories: [],
        },
      },
    };
    expect(getMerchantContext(withMerchantNpc)).toMatchObject({
      available: true,
      merchantName: 'Bram',
    });

    const withHostileMerchant: GameState = {
      ...withMerchantNpc,
      npcs: {
        ...withMerchantNpc.npcs,
        npc_bram: {
          ...withMerchantNpc.npcs!.npc_bram!,
          disposition: 'hostile',
        },
      },
    };
    expect(getMerchantContext(withHostileMerchant).available).toBe(false);

    const withFlag: GameState = {
      ...base,
      flags: { ...base.flags, merchant_present: true },
    };
    expect(getMerchantContext(withFlag).available).toBe(true);

    const inCombat: GameState = {
      ...withMerchantNpc,
      combat: {
        active: true,
        round: 1,
        turnIndex: 0,
        combatants: [],
      },
    };
    expect(getMerchantContext(inCombat).available).toBe(false);
  });

  it('supports hide, half-plate, ring-mail, and splint armors and normalizes SRD armor aliases', () => {
    expect(normalizeArmorId('hide-armor')).toBe('hide');
    expect(normalizeArmorId('half-plate-armor')).toBe('half-plate');
    expect(normalizeArmorId('splint-armor')).toBe('splint');
    expect(normalizeArmorId('ring-mail')).toBe('ring-mail');

    const base = makeMerchantTestState();
    const richState: GameState = {
      ...base,
      characters: {
        pc_alric: {
          ...base.characters.pc_alric!,
          gold: 2000,
          abilities: { ...base.characters.pc_alric!.abilities, str: 14 }, // < 15 for splint warning
        },
      },
    };
    const ctx = makeContext(19);

    // Buy via SRD alias 'hide-armor' -> canonical 'hide' (10 po), equip -> AC 12 + 2 = 14
    const buyHide = resolveTrade(
      richState,
      { actorId: 'pc_alric', action: 'buy', itemId: 'hide-armor', quantity: 1 },
      ctx,
    );
    expect(buyHide.ok).toBe(true);
    if (!buyHide.ok) return;
    expect(buyHide.itemId).toBe('hide');
    expect(buyHide.totalGold).toBe(10);

    const equipHide = resolveEquipItem(
      buyHide.nextState,
      { actorId: 'pc_alric', itemId: 'hide-armor', equipped: true },
      ctx,
    );
    expect(equipHide.ok).toBe(true);
    if (!equipHide.ok) return;
    expect(equipHide.equippedArmorId).toBe('hide');
    expect(equipHide.acAfter).toBe(14);

    // Buy & equip half-plate (750 po, AC 15 + 2 = 17)
    const buyHalfPlate = resolveTrade(
      equipHide.nextState,
      {
        actorId: 'pc_alric',
        action: 'buy',
        itemId: 'half-plate-armor',
        quantity: 1,
      },
      ctx,
    );
    expect(buyHalfPlate.ok).toBe(true);
    if (!buyHalfPlate.ok) return;
    expect(buyHalfPlate.itemId).toBe('half-plate');
    expect(buyHalfPlate.totalGold).toBe(750);

    const equipHalfPlate = resolveEquipItem(
      buyHalfPlate.nextState,
      { actorId: 'pc_alric', itemId: 'half-plate', equipped: true },
      ctx,
    );
    expect(equipHalfPlate.ok).toBe(true);
    if (!equipHalfPlate.ok) return;
    expect(equipHalfPlate.acAfter).toBe(17);

    // Buy & equip ring-mail (30 po, heavy AC 14)
    const buyRingMail = resolveTrade(
      equipHalfPlate.nextState,
      { actorId: 'pc_alric', action: 'buy', itemId: 'ring-mail', quantity: 1 },
      ctx,
    );
    expect(buyRingMail.ok).toBe(true);
    if (!buyRingMail.ok) return;
    expect(buyRingMail.totalGold).toBe(30);

    const equipRingMail = resolveEquipItem(
      buyRingMail.nextState,
      { actorId: 'pc_alric', itemId: 'ring-mail', equipped: true },
      ctx,
    );
    expect(equipRingMail.ok).toBe(true);
    if (!equipRingMail.ok) return;
    expect(equipRingMail.acAfter).toBe(14);

    // Buy & equip splint-armor (200 po, heavy AC 17, STR 15 warning on STR 14)
    const buySplint = resolveTrade(
      equipRingMail.nextState,
      {
        actorId: 'pc_alric',
        action: 'buy',
        itemId: 'splint-armor',
        quantity: 1,
      },
      ctx,
    );
    expect(buySplint.ok).toBe(true);
    if (!buySplint.ok) return;
    expect(buySplint.itemId).toBe('splint');
    expect(buySplint.totalGold).toBe(200);

    const equipSplint = resolveEquipItem(
      buySplint.nextState,
      { actorId: 'pc_alric', itemId: 'splint', equipped: true },
      ctx,
    );
    expect(equipSplint.ok).toBe(true);
    if (!equipSplint.ok) return;
    expect(equipSplint.acAfter).toBe(17);
    expect(equipSplint.strRequirementWarningEs).toContain('15');
  });
});

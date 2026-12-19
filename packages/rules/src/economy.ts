import { z } from 'zod';
import {
  applyDelta,
  type CharacterUpdateDelta,
  type GameEvent,
  type GameStateDelta,
} from './events.js';
import { getAbilityModifier } from './modifiers.js';
import type { ResolverContext } from './resolvers.js';
import {
  VisibilitySchema,
  type Character,
  type GameState,
  type InventoryItem,
} from './types.js';

export type ArmorCategory = 'light' | 'medium' | 'heavy' | 'shield';

export type StandardArmorId =
  | 'padded'
  | 'leather'
  | 'studded-leather'
  | 'hide'
  | 'chain-shirt'
  | 'scale-mail'
  | 'breastplate'
  | 'half-plate'
  | 'ring-mail'
  | 'chain-mail'
  | 'splint'
  | 'plate'
  | 'shield';

export interface ArmorSpec {
  id: StandardArmorId;
  nameEs: string;
  category: ArmorCategory;
  baseAc: number;
  maxDexBonus: number | null;
  stealthDisadvantage: boolean;
  minStr: number | null;
  goldPrice: number;
}

/**
 * Standard SRD 5.2.1 armors and shield with integer gold prices (`po`).
 */
export const STANDARD_ARMORS: Record<StandardArmorId, ArmorSpec> = {
  padded: {
    id: 'padded',
    nameEs: 'Armadura acolchada',
    category: 'light',
    baseAc: 11,
    maxDexBonus: null,
    stealthDisadvantage: true,
    minStr: null,
    goldPrice: 5,
  },
  leather: {
    id: 'leather',
    nameEs: 'Armadura de cuero',
    category: 'light',
    baseAc: 11,
    maxDexBonus: null,
    stealthDisadvantage: false,
    minStr: null,
    goldPrice: 10,
  },
  'studded-leather': {
    id: 'studded-leather',
    nameEs: 'Cuero tachonado',
    category: 'light',
    baseAc: 12,
    maxDexBonus: null,
    stealthDisadvantage: false,
    minStr: null,
    goldPrice: 45,
  },
  hide: {
    id: 'hide',
    nameEs: 'Pieles',
    category: 'medium',
    baseAc: 12,
    maxDexBonus: 2,
    stealthDisadvantage: false,
    minStr: null,
    goldPrice: 10,
  },
  'chain-shirt': {
    id: 'chain-shirt',
    nameEs: 'Camisote de mallas',
    category: 'medium',
    baseAc: 13,
    maxDexBonus: 2,
    stealthDisadvantage: false,
    minStr: null,
    goldPrice: 50,
  },
  'scale-mail': {
    id: 'scale-mail',
    nameEs: 'Cota de escamas',
    category: 'medium',
    baseAc: 14,
    maxDexBonus: 2,
    stealthDisadvantage: true,
    minStr: null,
    goldPrice: 50,
  },
  breastplate: {
    id: 'breastplate',
    nameEs: 'Coraza',
    category: 'medium',
    baseAc: 14,
    maxDexBonus: 2,
    stealthDisadvantage: false,
    minStr: null,
    goldPrice: 400,
  },
  'half-plate': {
    id: 'half-plate',
    nameEs: 'Media armadura',
    category: 'medium',
    baseAc: 15,
    maxDexBonus: 2,
    stealthDisadvantage: true,
    minStr: null,
    goldPrice: 750,
  },
  'ring-mail': {
    id: 'ring-mail',
    nameEs: 'Cota de anillas',
    category: 'heavy',
    baseAc: 14,
    maxDexBonus: 0,
    stealthDisadvantage: true,
    minStr: null,
    goldPrice: 30,
  },
  'chain-mail': {
    id: 'chain-mail',
    nameEs: 'Cota de mallas',
    category: 'heavy',
    baseAc: 16,
    maxDexBonus: 0,
    stealthDisadvantage: true,
    minStr: 13,
    goldPrice: 75,
  },
  splint: {
    id: 'splint',
    nameEs: 'Armadura de bandas',
    category: 'heavy',
    baseAc: 17,
    maxDexBonus: 0,
    minStr: 15,
    stealthDisadvantage: true,
    goldPrice: 200,
  },
  plate: {
    id: 'plate',
    nameEs: 'Armadura de placas',
    category: 'heavy',
    baseAc: 18,
    maxDexBonus: 0,
    stealthDisadvantage: true,
    minStr: 15,
    goldPrice: 1500,
  },
  shield: {
    id: 'shield',
    nameEs: 'Escudo',
    category: 'shield',
    baseAc: 2,
    maxDexBonus: 0,
    stealthDisadvantage: false,
    minStr: null,
    goldPrice: 10,
  },
};

const ARMOR_ID_ALIASES: Record<string, StandardArmorId> = {
  'padded-armor': 'padded',
  'leather-armor': 'leather',
  'studded-leather-armor': 'studded-leather',
  'hide-armor': 'hide',
  'half-plate-armor': 'half-plate',
  'splint-armor': 'splint',
  'plate-armor': 'plate',
};

export function normalizeArmorId(value: string): string {
  const normalized = value.trim().toLowerCase();
  return ARMOR_ID_ALIASES[normalized] ?? normalized;
}

export function isStandardArmorId(value: string): value is StandardArmorId {
  return Object.prototype.hasOwnProperty.call(STANDARD_ARMORS, value);
}

/**
 * Normalizes any gold price (including fractional values under 1 po) to integer `>= 1 po`.
 */
export function normalizeGoldPrice(rawPo: number): number {
  return Math.max(1, Math.round(rawPo));
}

export type ShopItemCategory =
  | 'weapon'
  | 'armor'
  | 'shield'
  | 'consumable'
  | 'gear';

export interface ShopItemSpec {
  id: string;
  nameEs: string;
  category: ShopItemCategory;
  goldPrice: number;
  descriptionEs: string;
}

/**
 * Curated SRD 5.2.1 shop catalog priced strictly in integer gold pieces (`po >= 1`).
 */
export const STANDARD_SHOP_ITEMS: Record<string, ShopItemSpec> = {
  // Weapons
  dagger: {
    id: 'dagger',
    nameEs: 'Daga',
    category: 'weapon',
    goldPrice: 2,
    descriptionEs: 'Arma sutil ligera (1d4 perforante).',
  },
  handaxe: {
    id: 'handaxe',
    nameEs: 'Hacha de mano',
    category: 'weapon',
    goldPrice: 5,
    descriptionEs: 'Arma ligera arrojadiza (1d6 cortante).',
  },
  mace: {
    id: 'mace',
    nameEs: 'Maza',
    category: 'weapon',
    goldPrice: 5,
    descriptionEs: 'Arma cuerpo a cuerpo sencilla (1d6 contundente).',
  },
  quarterstaff: {
    id: 'quarterstaff',
    nameEs: 'Bastón',
    category: 'weapon',
    goldPrice: normalizeGoldPrice(0.2), // 2 sp -> 1 po
    descriptionEs: 'Arma versátil sencilla (1d6 contundente).',
  },
  spear: {
    id: 'spear',
    nameEs: 'Lanza',
    category: 'weapon',
    goldPrice: 1,
    descriptionEs: 'Arma sencilla arrojadiza y versátil (1d6 perforante).',
  },
  shortsword: {
    id: 'shortsword',
    nameEs: 'Espada corta',
    category: 'weapon',
    goldPrice: 10,
    descriptionEs: 'Arma marcial sutil y ligera (1d6 perforante).',
  },
  longsword: {
    id: 'longsword',
    nameEs: 'Espada larga',
    category: 'weapon',
    goldPrice: 15,
    descriptionEs: 'Arma marcial versátil (1d8 cortante).',
  },
  battleaxe: {
    id: 'battleaxe',
    nameEs: 'Hacha de batalla',
    category: 'weapon',
    goldPrice: 10,
    descriptionEs: 'Arma marcial versátil (1d8 cortante).',
  },
  rapier: {
    id: 'rapier',
    nameEs: 'Estoque',
    category: 'weapon',
    goldPrice: 25,
    descriptionEs: 'Arma marcial sutil (1d8 perforante).',
  },
  greatsword: {
    id: 'greatsword',
    nameEs: 'Espadón',
    category: 'weapon',
    goldPrice: 50,
    descriptionEs: 'Arma marcial pesada a dos manos (2d6 cortante).',
  },
  greataxe: {
    id: 'greataxe',
    nameEs: 'Hacha grande',
    category: 'weapon',
    goldPrice: 30,
    descriptionEs: 'Arma marcial pesada a dos manos (1d12 cortante).',
  },
  shortbow: {
    id: 'shortbow',
    nameEs: 'Arco corto',
    category: 'weapon',
    goldPrice: 25,
    descriptionEs: 'Arma a distancia (1d6 perforante, 24/96 m).',
  },
  longbow: {
    id: 'longbow',
    nameEs: 'Arco largo',
    category: 'weapon',
    goldPrice: 50,
    descriptionEs: 'Arma marcial a distancia pesada (1d8 perforante, 45/180 m).',
  },
  'light-crossbow': {
    id: 'light-crossbow',
    nameEs: 'Ballesta ligera',
    category: 'weapon',
    goldPrice: 25,
    descriptionEs: 'Arma sencilla a distancia con recarga (1d8 perforante).',
  },
  warhammer: {
    id: 'warhammer',
    nameEs: 'Martillo de guerra',
    category: 'weapon',
    goldPrice: 15,
    descriptionEs: 'Arma marcial versátil (1d8 contundente; maestría Empuje).',
  },
  torch: {
    id: 'torch',
    nameEs: 'Antorcha',
    category: 'gear',
    goldPrice: normalizeGoldPrice(0.01), // 1 cp -> 1 po
    descriptionEs: 'Ilumina 6 m con luz brillante durante 1 hora (1d4 fuego).',
  },
  // Armors & Shield
  padded: {
    id: 'padded',
    nameEs: STANDARD_ARMORS.padded.nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS.padded.goldPrice,
    descriptionEs: 'Armadura ligera: CA 11 + mod. DES (desventaja en Sigilo).',
  },
  leather: {
    id: 'leather',
    nameEs: STANDARD_ARMORS.leather.nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS.leather.goldPrice,
    descriptionEs: 'Armadura ligera: CA 11 + mod. DES.',
  },
  'studded-leather': {
    id: 'studded-leather',
    nameEs: STANDARD_ARMORS['studded-leather'].nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS['studded-leather'].goldPrice,
    descriptionEs: 'Armadura ligera: CA 12 + mod. DES.',
  },
  hide: {
    id: 'hide',
    nameEs: STANDARD_ARMORS.hide.nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS.hide.goldPrice,
    descriptionEs: 'Armadura media: CA 12 + mod. DES (máx. +2).',
  },
  'chain-shirt': {
    id: 'chain-shirt',
    nameEs: STANDARD_ARMORS['chain-shirt'].nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS['chain-shirt'].goldPrice,
    descriptionEs: 'Armadura media: CA 13 + mod. DES (máx. +2).',
  },
  'scale-mail': {
    id: 'scale-mail',
    nameEs: STANDARD_ARMORS['scale-mail'].nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS['scale-mail'].goldPrice,
    descriptionEs: 'Armadura media: CA 14 + mod. DES (máx. +2, desventaja en Sigilo).',
  },
  breastplate: {
    id: 'breastplate',
    nameEs: STANDARD_ARMORS.breastplate.nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS.breastplate.goldPrice,
    descriptionEs: 'Armadura media: CA 14 + mod. DES (máx. +2).',
  },
  'half-plate': {
    id: 'half-plate',
    nameEs: STANDARD_ARMORS['half-plate'].nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS['half-plate'].goldPrice,
    descriptionEs: 'Armadura media: CA 15 + mod. DES (máx. +2, desventaja en Sigilo).',
  },
  'ring-mail': {
    id: 'ring-mail',
    nameEs: STANDARD_ARMORS['ring-mail'].nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS['ring-mail'].goldPrice,
    descriptionEs: 'Armadura pesada: CA 14 fija (desventaja en Sigilo).',
  },
  'chain-mail': {
    id: 'chain-mail',
    nameEs: STANDARD_ARMORS['chain-mail'].nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS['chain-mail'].goldPrice,
    descriptionEs: 'Armadura pesada: CA 16 fija (requiere FUE 13, desventaja en Sigilo).',
  },
  splint: {
    id: 'splint',
    nameEs: STANDARD_ARMORS.splint.nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS.splint.goldPrice,
    descriptionEs: 'Armadura pesada: CA 17 fija (requiere FUE 15, desventaja en Sigilo).',
  },
  plate: {
    id: 'plate',
    nameEs: STANDARD_ARMORS.plate.nameEs,
    category: 'armor',
    goldPrice: STANDARD_ARMORS.plate.goldPrice,
    descriptionEs: 'Armadura pesada: CA 18 fija (requiere FUE 15, desventaja en Sigilo).',
  },
  shield: {
    id: 'shield',
    nameEs: STANDARD_ARMORS.shield.nameEs,
    category: 'shield',
    goldPrice: STANDARD_ARMORS.shield.goldPrice,
    descriptionEs: 'Otorga +2 a la CA mientras esté equipado en una mano.',
  },
  // Consumables & Adventuring Gear
  'potion-of-healing': {
    id: 'potion-of-healing',
    nameEs: 'Poción de curación',
    category: 'consumable',
    goldPrice: 50,
    descriptionEs: 'Restaura 2d4+2 PG como acción adicional.',
  },
  rations: {
    id: 'rations',
    nameEs: 'Raciones de viaje',
    category: 'consumable',
    goldPrice: normalizeGoldPrice(0.5), // 5 sp -> 1 po
    descriptionEs: 'Alimento seco para un día de travesía.',
  },
  'healers-kit': {
    id: 'healers-kit',
    nameEs: 'Botiquín de sanador',
    category: 'gear',
    goldPrice: 5,
    descriptionEs: 'Estuche con vendas y ungüentos (10 usos) para estabilizar aliados.',
  },
  'thieves-tools': {
    id: 'thieves-tools',
    nameEs: 'Herramientas de ladrón',
    category: 'gear',
    goldPrice: 25,
    descriptionEs: 'Ganzúas y limas para abrir cerraduras y desactivar trampas.',
  },
  'rope-hempen': {
    id: 'rope-hempen',
    nameEs: 'Cuerda de cáñamo (15 m)',
    category: 'gear',
    goldPrice: 1,
    descriptionEs: 'Cuerda resistente de 15 m.',
  },
  'arrows-20': {
    id: 'arrows-20',
    nameEs: 'Carcaj con 20 flechas',
    category: 'gear',
    goldPrice: 1,
    descriptionEs: 'Munición estándar para arco corto o arco largo.',
  },
  backpack: {
    id: 'backpack',
    nameEs: 'Mochila de aventurero',
    category: 'gear',
    goldPrice: 2,
    descriptionEs: 'Mochila de cuero resistente con correas.',
  },
  bedroll: {
    id: 'bedroll',
    nameEs: 'Saco de dormir',
    category: 'gear',
    goldPrice: 1,
    descriptionEs: 'Manta enrollable para acampar a la intemperie.',
  },
  waterskin: {
    id: 'waterskin',
    nameEs: 'Odre de agua',
    category: 'gear',
    goldPrice: normalizeGoldPrice(0.2), // 2 sp -> 1 po
    descriptionEs: 'Recipiente de cuero con capacidad para 4 pintas.',
  },
  spellbook: {
    id: 'spellbook',
    nameEs: 'Libro de conjuros',
    category: 'gear',
    goldPrice: 50,
    descriptionEs: 'Tomo encuadernado con 100 páginas de pergamino.',
  },
  'holy-symbol': {
    id: 'holy-symbol',
    nameEs: 'Símbolo sagrado',
    category: 'gear',
    goldPrice: 5,
    descriptionEs: 'Foco divino consagrado para clérigos.',
  },
  'component-pouch': {
    id: 'component-pouch',
    nameEs: 'Bolsa de componentes',
    category: 'gear',
    goldPrice: 25,
    descriptionEs: 'Estuche impermeable con componentes materiales arcanos.',
  },
  'druidic-focus': {
    id: 'druidic-focus',
    nameEs: 'Foco druídico',
    category: 'gear',
    goldPrice: 1,
    descriptionEs: 'Varita, muérdago o bastón ceremonial para canalizar magia primigenia.',
  },
  'arcane-focus': {
    id: 'arcane-focus',
    nameEs: 'Foco arcano',
    category: 'gear',
    goldPrice: 10,
    descriptionEs: 'Orbe, vara o cristal preparado para canalizar conjuros arcanos.',
  },
};

export function getShopItemSpec(itemId: string): ShopItemSpec | undefined {
  const raw = itemId.trim().toLowerCase();
  return STANDARD_SHOP_ITEMS[raw] ?? STANDARD_SHOP_ITEMS[normalizeArmorId(raw)];
}

export function listStandardShopItems(): ShopItemSpec[] {
  return Object.values(STANDARD_SHOP_ITEMS);
}

/**
 * Resolves a character's effective equipped armor ID from explicit state or inventory flags.
 */
export function resolveEquippedArmorId(
  character: Pick<Character, 'inventory' | 'equippedArmorId'>,
): StandardArmorId | null {
  if (character.equippedArmorId !== undefined) {
    if (character.equippedArmorId !== null) {
      const normalized = normalizeArmorId(character.equippedArmorId);
      if (isStandardArmorId(normalized) && normalized !== 'shield') {
        return normalized;
      }
    }
    return null;
  }

  for (const item of character.inventory) {
    if (item.quantity <= 0 || item.equipped !== true) continue;
    const normalized = normalizeArmorId(item.itemId);
    if (isStandardArmorId(normalized) && normalized !== 'shield') {
      return normalized;
    }
  }
  return null;
}

/**
 * Resolves whether a character currently has a shield equipped.
 */
export function resolveShieldEquipped(
  character: Pick<Character, 'inventory' | 'shieldEquipped'>,
): boolean {
  if (character.shieldEquipped !== undefined) {
    return character.shieldEquipped;
  }
  return character.inventory.some(
    (item) =>
      item.itemId.trim().toLowerCase() === 'shield' &&
      item.quantity > 0 &&
      item.equipped === true,
  );
}

/**
 * Computes SRD 5.2.1 Armor Class deterministically from abilities, equipped armor, and shield:
 * - Unarmored: 10 + DEX mod
 * - Light: base + DEX mod
 * - Medium: base + min(DEX mod, 2)
 * - Heavy: base
 * - Shield: +2
 */
export function computeCharacterAc(
  character: Pick<
    Character,
    'abilities' | 'inventory' | 'equippedArmorId' | 'shieldEquipped'
  > &
    Partial<Pick<Character, 'classId' | 'features'>>,
): number {
  const dexMod = getAbilityModifier(character.abilities.dex);
  const armorId = resolveEquippedArmorId(character);
  const hasShield = resolveShieldEquipped(character);
  let baseAc = 10 + dexMod;

  if (!armorId) {
    if (character.classId === 'barbarian') {
      baseAc = 10 + dexMod + getAbilityModifier(character.abilities.con);
    } else if (character.classId === 'monk' && !hasShield) {
      baseAc = 10 + dexMod + getAbilityModifier(character.abilities.wis);
    } else if (
      (character.features ?? []).some((f) => f.id === 'draconic_resilience')
    ) {
      baseAc = Math.max(
        baseAc,
        10 + dexMod + getAbilityModifier(character.abilities.cha),
      );
    }
  } else {
    const armor = STANDARD_ARMORS[armorId];
    if (armor.category === 'light') {
      baseAc = armor.baseAc + dexMod;
    } else if (armor.category === 'medium') {
      baseAc = armor.baseAc + Math.min(dexMod, armor.maxDexBonus ?? 2);
    } else if (armor.category === 'heavy') {
      baseAc = armor.baseAc;
    }
    if (
      (character.features ?? []).some((f) => f.id === 'fighting_style:defense')
    ) {
      baseAc += 1;
    }
  }

  return Math.max(1, baseAc + (hasShield ? STANDARD_ARMORS.shield.baseAc : 0));
}

// ---------- resolveCurrencyChange ----------

export const ResolveCurrencyChangeInputSchema = z
  .object({
    sceneId: z.string().min(1).optional(),
    actorId: z.string().min(1),
    goldDelta: z
      .number()
      .int()
      .refine((v) => v !== 0, 'goldDelta no puede ser 0.'),
    reason: z.string().min(1).max(300),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type ResolveCurrencyChangeInput = z.infer<
  typeof ResolveCurrencyChangeInputSchema
>;

export type EconomyErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_SCENE'
  | 'UNKNOWN_ACTOR'
  | 'INSUFFICIENT_GOLD'
  | 'INSUFFICIENT_ITEMS'
  | 'PRICE_REQUIRED'
  | 'ITEM_NOT_OWNED';

export type ResolveCurrencyChangeResult =
  | {
      ok: true;
      actorId: string;
      actorName: string;
      goldBefore: number;
      goldAfter: number;
      goldDelta: number;
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code:
        | 'INVALID_INPUT'
        | 'INVALID_SCENE'
        | 'UNKNOWN_ACTOR'
        | 'INSUFFICIENT_GOLD';
      messageEs: string;
    };

export function resolveCurrencyChange(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveCurrencyChangeResult {
  const parsed = ResolveCurrencyChangeInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en cambio de oro: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
    };
  }

  const input = parsed.data;
  const sceneId = input.sceneId ?? state.sceneId;
  if (input.sceneId !== undefined && (input.sceneId !== state.sceneId || !state.scenes[input.sceneId])) {
    return {
      ok: false,
      code: 'INVALID_SCENE',
      messageEs: `La escena "${input.sceneId}" no coincide con la escena activa ("${state.sceneId}").`,
    };
  }

  const actor = state.characters[input.actorId];
  if (!actor) {
    return {
      ok: false,
      code: 'UNKNOWN_ACTOR',
      messageEs: `No existe el personaje "${input.actorId}" en el estado actual.`,
    };
  }

  const goldBefore = actor.gold ?? 0;
  const goldAfter = goldBefore + input.goldDelta;
  if (goldAfter < 0) {
    return {
      ok: false,
      code: 'INSUFFICIENT_GOLD',
      messageEs: `${actor.name} tiene ${goldBefore} po y no alcanza para restar ${Math.abs(input.goldDelta)} po.`,
    };
  }

  const nextSeq = state.lastSeq + 1;
  const stateDelta: GameStateDelta = {
    goldChanges: [
      {
        actorId: actor.id,
        before: goldBefore,
        after: goldAfter,
      },
    ],
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'CURRENCY_CHANGED',
    source: 'engine',
    visibility: input.visibility ?? 'public',
    actor: actor.id,
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      sceneId,
      actorId: actor.id,
      actorName: actor.name,
      goldDelta: input.goldDelta,
      goldBefore,
      goldAfter,
      reason: input.reason,
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    actorId: actor.id,
    actorName: actor.name,
    goldBefore,
    goldAfter,
    goldDelta: input.goldDelta,
    event,
    nextState,
  };
}

// ---------- resolveCurrencyTransfer ----------

export const ResolveCurrencyTransferInputSchema = z
  .object({
    sceneId: z.string().min(1).optional(),
    fromActorId: z.string().min(1),
    toActorId: z.string().min(1),
    amount: z.number().int().min(1),
    reason: z.string().min(1).max(300).optional(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type ResolveCurrencyTransferInput = z.infer<
  typeof ResolveCurrencyTransferInputSchema
>;

export type ResolveCurrencyTransferResult =
  | {
      ok: true;
      fromActorId: string;
      fromActorName: string;
      toActorId: string;
      toActorName: string;
      amount: number;
      fromGoldBefore: number;
      fromGoldAfter: number;
      toGoldBefore: number;
      toGoldAfter: number;
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code:
        | 'INVALID_INPUT'
        | 'INVALID_SCENE'
        | 'UNKNOWN_ACTOR'
        | 'INSUFFICIENT_GOLD';
      messageEs: string;
    };

export function resolveCurrencyTransfer(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveCurrencyTransferResult {
  const parsed = ResolveCurrencyTransferInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en transferencia de oro: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
    };
  }

  const input = parsed.data;
  if (input.fromActorId === input.toActorId) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: 'El origen y el destino de la transferencia deben ser distintos.',
    };
  }

  const sceneId = input.sceneId ?? state.sceneId;
  if (
    input.sceneId !== undefined &&
    (input.sceneId !== state.sceneId || !state.scenes[input.sceneId])
  ) {
    return {
      ok: false,
      code: 'INVALID_SCENE',
      messageEs: `La escena "${input.sceneId}" no coincide con la escena activa ("${state.sceneId}").`,
    };
  }

  const fromActor = state.characters[input.fromActorId];
  const toActor = state.characters[input.toActorId];
  if (!fromActor || !toActor) {
    return {
      ok: false,
      code: 'UNKNOWN_ACTOR',
      messageEs:
        'Uno de los personajes indicados para la transferencia no existe en el estado actual.',
    };
  }

  const fromGoldBefore = fromActor.gold ?? 0;
  const fromGoldAfter = fromGoldBefore - input.amount;
  if (fromGoldAfter < 0) {
    return {
      ok: false,
      code: 'INSUFFICIENT_GOLD',
      messageEs: `${fromActor.name} tiene ${fromGoldBefore} po y no alcanza para transferir ${input.amount} po.`,
    };
  }

  const toGoldBefore = toActor.gold ?? 0;
  const toGoldAfter = toGoldBefore + input.amount;
  const nextSeq = state.lastSeq + 1;
  const reason =
    input.reason ??
    `Transferencia de ${input.amount} po de ${fromActor.name} a ${toActor.name}`;

  const stateDelta: GameStateDelta = {
    goldChanges: [
      {
        actorId: fromActor.id,
        before: fromGoldBefore,
        after: fromGoldAfter,
      },
      {
        actorId: toActor.id,
        before: toGoldBefore,
        after: toGoldAfter,
      },
    ],
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'CURRENCY_CHANGED',
    source: 'engine',
    visibility: input.visibility ?? 'public',
    actor: fromActor.id,
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      sceneId,
      actorId: fromActor.id,
      actorName: fromActor.name,
      targetActorId: toActor.id,
      targetActorName: toActor.name,
      amount: input.amount,
      goldDelta: -input.amount,
      goldBefore: fromGoldBefore,
      goldAfter: fromGoldAfter,
      targetGoldBefore: toGoldBefore,
      targetGoldAfter: toGoldAfter,
      reason,
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    fromActorId: fromActor.id,
    fromActorName: fromActor.name,
    toActorId: toActor.id,
    toActorName: toActor.name,
    amount: input.amount,
    fromGoldBefore,
    fromGoldAfter,
    toGoldBefore,
    toGoldAfter,
    event,
    nextState,
  };
}

// ---------- resolveTrade ----------

export const ResolveTradeInputSchema = z
  .object({
    sceneId: z.string().min(1).optional(),
    actorId: z.string().min(1),
    action: z.enum(['buy', 'sell']),
    itemId: z.string().min(1),
    itemName: z.string().min(1).optional(),
    quantity: z.number().int().min(1).max(99).default(1),
    unitPriceGold: z.number().int().min(1).optional(),
    merchantName: z.string().min(1).max(100).optional(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type ResolveTradeInput = z.infer<typeof ResolveTradeInputSchema>;

export type ResolveTradeResult =
  | {
      ok: true;
      actorId: string;
      actorName: string;
      action: 'buy' | 'sell';
      itemId: string;
      itemName: string;
      quantity: number;
      unitPriceGold: number;
      totalGold: number;
      goldBefore: number;
      goldAfter: number;
      quantityBefore: number;
      quantityAfter: number;
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code:
        | 'INVALID_INPUT'
        | 'INVALID_SCENE'
        | 'UNKNOWN_ACTOR'
        | 'INSUFFICIENT_GOLD'
        | 'INSUFFICIENT_ITEMS'
        | 'PRICE_REQUIRED';
      messageEs: string;
    };

export function resolveTrade(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveTradeResult {
  const parsed = ResolveTradeInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos en comercio: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
    };
  }

  const input = parsed.data;
  const sceneId = input.sceneId ?? state.sceneId;
  if (input.sceneId !== undefined && (input.sceneId !== state.sceneId || !state.scenes[input.sceneId])) {
    return {
      ok: false,
      code: 'INVALID_SCENE',
      messageEs: `La escena "${input.sceneId}" no coincide con la escena activa ("${state.sceneId}").`,
    };
  }

  const actor = state.characters[input.actorId];
  if (!actor) {
    return {
      ok: false,
      code: 'UNKNOWN_ACTOR',
      messageEs: `No existe el personaje "${input.actorId}" en el estado actual.`,
    };
  }

  const rawItemId = input.itemId.trim().toLowerCase();
  const normalizedItemId = normalizeArmorId(rawItemId);
  const shopItem = getShopItemSpec(normalizedItemId);
  const existingItem = actor.inventory.find((item) => {
    const id = item.itemId.trim().toLowerCase();
    return id === rawItemId || normalizeArmorId(id) === normalizedItemId;
  });
  const targetInventoryId = existingItem?.itemId ?? normalizedItemId;

  let unitPriceGold: number;
  if (input.unitPriceGold !== undefined) {
    unitPriceGold = input.unitPriceGold;
  } else if (shopItem) {
    unitPriceGold =
      input.action === 'buy'
        ? shopItem.goldPrice
        : Math.max(1, Math.floor(shopItem.goldPrice / 2));
  } else {
    return {
      ok: false,
      code: 'PRICE_REQUIRED',
      messageEs: `El objeto "${input.itemId}" no figura en el catálogo estándar; especificá unitPriceGold en piezas de oro (po).`,
    };
  }

  const totalGold = unitPriceGold * input.quantity;
  const goldBefore = actor.gold ?? 0;
  const quantityBefore = existingItem?.quantity ?? 0;
  const resolvedName =
    existingItem?.name ?? input.itemName ?? shopItem?.nameEs ?? input.itemId;

  let goldAfter: number;
  let qtyDelta: number;
  let quantityAfter: number;
  const characterUpdates: CharacterUpdateDelta[] = [];

  if (input.action === 'buy') {
    if (goldBefore < totalGold) {
      return {
        ok: false,
        code: 'INSUFFICIENT_GOLD',
        messageEs: `${actor.name} necesita ${totalGold} po para comprar ${input.quantity}× ${resolvedName} (tiene ${goldBefore} po).`,
      };
    }
    goldAfter = goldBefore - totalGold;
    qtyDelta = input.quantity;
    quantityAfter = quantityBefore + input.quantity;
  } else {
    if (quantityBefore < input.quantity) {
      return {
        ok: false,
        code: 'INSUFFICIENT_ITEMS',
        messageEs: `${actor.name} no posee ${input.quantity}× ${resolvedName} para vender (tiene ${quantityBefore}).`,
      };
    }
    goldAfter = goldBefore + totalGold;
    qtyDelta = -input.quantity;
    quantityAfter = quantityBefore - input.quantity;

    // If selling the last unit of equipped armor or shield, clear equipment & recalculate AC
    if (quantityAfter === 0) {
      const equippedArmor = resolveEquippedArmorId(actor);
      const hasShield = resolveShieldEquipped(actor);
      const remainingInventory = actor.inventory.filter(
        (i) => i.itemId !== targetInventoryId,
      );
      if (equippedArmor === normalizedItemId) {
        const nextAc = computeCharacterAc({
          abilities: actor.abilities,
          inventory: remainingInventory,
          equippedArmorId: null,
          shieldEquipped: hasShield,
          classId: actor.classId,
          features: actor.features,
        });
        characterUpdates.push({
          actorId: actor.id,
          equippedArmorId: null,
          ac: nextAc,
        });
      } else if (normalizedItemId === 'shield' && hasShield) {
        const nextAc = computeCharacterAc({
          abilities: actor.abilities,
          inventory: remainingInventory,
          equippedArmorId: actor.equippedArmorId,
          shieldEquipped: false,
          classId: actor.classId,
          features: actor.features,
        });
        characterUpdates.push({
          actorId: actor.id,
          shieldEquipped: false,
          ac: nextAc,
        });
      }
    }
  }

  const nextSeq = state.lastSeq + 1;
  const stateDelta: GameStateDelta = {
    goldChanges: [
      {
        actorId: actor.id,
        before: goldBefore,
        after: goldAfter,
      },
    ],
    inventoryDelta: [
      {
        actorId: actor.id,
        itemId: targetInventoryId,
        name: resolvedName,
        qtyDelta,
      },
    ],
    ...(characterUpdates.length > 0 ? { characterUpdates } : {}),
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'TRADE_COMPLETED',
    source: 'engine',
    visibility: input.visibility ?? 'public',
    actor: actor.id,
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      sceneId,
      actorId: actor.id,
      actorName: actor.name,
      action: input.action,
      itemId: targetInventoryId,
      itemName: resolvedName,
      quantity: input.quantity,
      unitPriceGold,
      totalGold,
      goldBefore,
      goldAfter,
      quantityBefore,
      quantityAfter,
      merchantName: input.merchantName ?? null,
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    actorId: actor.id,
    actorName: actor.name,
    action: input.action,
    itemId: targetInventoryId,
    itemName: resolvedName,
    quantity: input.quantity,
    unitPriceGold,
    totalGold,
    goldBefore,
    goldAfter,
    quantityBefore,
    quantityAfter,
    event,
    nextState,
  };
}

// ---------- resolveEquipItem ----------

export const ResolveEquipItemInputSchema = z
  .object({
    sceneId: z.string().min(1).optional(),
    actorId: z.string().min(1),
    itemId: z.string().min(1),
    equipped: z.boolean(),
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type ResolveEquipItemInput = z.infer<typeof ResolveEquipItemInputSchema>;

export type ResolveEquipItemResult =
  | {
      ok: true;
      actorId: string;
      actorName: string;
      itemId: string;
      itemName: string;
      equipped: boolean;
      acBefore: number;
      acAfter: number;
      equippedArmorId: string | null;
      shieldEquipped: boolean;
      strRequirementWarningEs?: string;
      event: GameEvent;
      nextState: GameState;
    }
  | {
      ok: false;
      code:
        | 'INVALID_INPUT'
        | 'INVALID_SCENE'
        | 'UNKNOWN_ACTOR'
        | 'ITEM_NOT_OWNED';
      messageEs: string;
    };

export function resolveEquipItem(
  state: GameState,
  rawInput: unknown,
  ctx: ResolverContext,
): ResolveEquipItemResult {
  const parsed = ResolveEquipItemInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      messageEs: `Parámetros inválidos al equipar objeto: ${parsed.error.issues[0]?.message ?? 'formato incorrecto'}.`,
    };
  }

  const input = parsed.data;
  const sceneId = input.sceneId ?? state.sceneId;
  if (input.sceneId !== undefined && (input.sceneId !== state.sceneId || !state.scenes[input.sceneId])) {
    return {
      ok: false,
      code: 'INVALID_SCENE',
      messageEs: `La escena "${input.sceneId}" no coincide con la escena activa ("${state.sceneId}").`,
    };
  }

  const actor = state.characters[input.actorId];
  if (!actor) {
    return {
      ok: false,
      code: 'UNKNOWN_ACTOR',
      messageEs: `No existe el personaje "${input.actorId}" en el estado actual.`,
    };
  }

  const rawId = input.itemId.trim().toLowerCase();
  const normalizedId = normalizeArmorId(rawId);
  const targetItem = actor.inventory.find((item) => {
    const id = item.itemId.trim().toLowerCase();
    return (
      (id === rawId || normalizeArmorId(id) === normalizedId) &&
      item.quantity > 0
    );
  });
  if (!targetItem) {
    return {
      ok: false,
      code: 'ITEM_NOT_OWNED',
      messageEs: `${actor.name} no tiene "${input.itemId}" en su inventario.`,
    };
  }

  const currentArmorId = resolveEquippedArmorId(actor);
  const currentShield = resolveShieldEquipped(actor);
  let nextArmorId: StandardArmorId | null = currentArmorId;
  let nextShield = currentShield;
  let strRequirementWarningEs: string | undefined;

  const inventoryDelta: NonNullable<GameStateDelta['inventoryDelta']> = [];

  if (isStandardArmorId(normalizedId)) {
    if (normalizedId === 'shield') {
      nextShield = input.equipped;
      inventoryDelta.push({
        actorId: actor.id,
        itemId: targetItem.itemId,
        qtyDelta: 0,
        equipped: input.equipped,
      });
    } else {
      const armorSpec = STANDARD_ARMORS[normalizedId];
      if (input.equipped) {
        if (armorSpec.minStr !== null && actor.abilities.str < armorSpec.minStr) {
          strRequirementWarningEs = `${armorSpec.nameEs} requiere FUE ${armorSpec.minStr}; ${actor.name} tiene FUE ${actor.abilities.str} (su velocidad se reduce en 3 m según SRD 5.2.1).`;
        }
        if (currentArmorId && currentArmorId !== normalizedId) {
          const prevItem = actor.inventory.find(
            (i) => normalizeArmorId(i.itemId) === currentArmorId,
          );
          if (prevItem) {
            inventoryDelta.push({
              actorId: actor.id,
              itemId: prevItem.itemId,
              qtyDelta: 0,
              equipped: false,
            });
          }
        }
        nextArmorId = normalizedId;
        inventoryDelta.push({
          actorId: actor.id,
          itemId: targetItem.itemId,
          qtyDelta: 0,
          equipped: true,
        });
      } else {
        if (currentArmorId === normalizedId) {
          nextArmorId = null;
        }
        inventoryDelta.push({
          actorId: actor.id,
          itemId: targetItem.itemId,
          qtyDelta: 0,
          equipped: false,
        });
      }
    }
  } else {
    inventoryDelta.push({
      actorId: actor.id,
      itemId: targetItem.itemId,
      qtyDelta: 0,
      equipped: input.equipped,
    });
  }

  const simulatedInventory: InventoryItem[] = actor.inventory.map((item) => {
    const match = inventoryDelta.find((d) => d.itemId === item.itemId);
    if (match && match.equipped !== undefined) {
      return { ...item, equipped: match.equipped };
    }
    return { ...item };
  });

  const acBefore = actor.ac;
  const acAfter = isStandardArmorId(normalizedId)
    ? computeCharacterAc({
        abilities: actor.abilities,
        inventory: simulatedInventory,
        equippedArmorId: nextArmorId,
        shieldEquipped: nextShield,
        classId: actor.classId,
        features: actor.features,
      })
    : actor.ac;

  const characterUpdates: CharacterUpdateDelta[] = [];
  if (isStandardArmorId(normalizedId)) {
    characterUpdates.push({
      actorId: actor.id,
      equippedArmorId: nextArmorId,
      shieldEquipped: nextShield,
      ac: acAfter,
    });
  }

  const nextSeq = state.lastSeq + 1;
  const stateDelta: GameStateDelta = {
    inventoryDelta,
    ...(characterUpdates.length > 0 ? { characterUpdates } : {}),
  };

  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'EQUIPMENT_CHANGED',
    source: 'engine',
    visibility: input.visibility ?? 'public',
    actor: actor.id,
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      sceneId,
      actorId: actor.id,
      actorName: actor.name,
      itemId: targetItem.itemId,
      itemName: targetItem.name,
      equipped: input.equipped,
      acBefore,
      acAfter,
      equippedArmorIdAfter: nextArmorId,
      shieldEquippedAfter: nextShield,
      ...(strRequirementWarningEs ? { strRequirementWarningEs } : {}),
    },
    stateDelta,
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, stateDelta, nextSeq);

  return {
    ok: true,
    actorId: actor.id,
    actorName: actor.name,
    itemId: targetItem.itemId,
    itemName: targetItem.name,
    equipped: input.equipped,
    acBefore,
    acAfter,
    equippedArmorId: nextArmorId,
    shieldEquipped: nextShield,
    ...(strRequirementWarningEs ? { strRequirementWarningEs } : {}),
    event,
    nextState,
  };
}

export interface MerchantContextResult {
  available: boolean;
  merchantName?: string;
  reasonEs: string;
}

const MERCHANT_NPC_PATTERN =
  /mercader|comerciante|tendero|posadero|tabernero|herrero|vendedor|boticar|armadur|tiend|bazar/i;
const MERCHANT_SCENE_PATTERN =
  /mercado|tienda|posada|taberna|herrer[ií]a|mercader|bazar|puesto comercial/i;

/**
 * Determines whether a merchant/shop is contextually available in the active scene.
 * Commerce is blocked during active combat and requires a non-hostile merchant NPC
 * in the current scene, a trade/inn scene, or an explicit `merchant_present` flag.
 */
export function getMerchantContext(state: GameState): MerchantContextResult {
  if (state.combat?.active) {
    return {
      available: false,
      reasonEs: 'No se puede comerciar durante un combate activo.',
    };
  }

  const sceneId = state.sceneId;
  const npcs = Object.values(state.npcs ?? {});
  const merchantNpc = npcs.find(
    (npc) =>
      npc.disposition !== 'hostile' &&
      npc.sceneIds.includes(sceneId) &&
      MERCHANT_NPC_PATTERN.test(`${npc.name} ${npc.roleEs}`),
  );
  if (merchantNpc) {
    return {
      available: true,
      merchantName: merchantNpc.name,
      reasonEs: `Mercader disponible: ${merchantNpc.name}.`,
    };
  }

  if (
    state.flags?.['merchant_present'] === true ||
    state.flags?.[`merchant:${sceneId}`] === true
  ) {
    return {
      available: true,
      reasonEs: 'Hay un mercader disponible en esta escena.',
    };
  }

  const scene = state.scenes[sceneId];
  if (scene && MERCHANT_SCENE_PATTERN.test(`${scene.titleEs} ${scene.summaryEs}`)) {
    return {
      available: true,
      merchantName: scene.titleEs,
      reasonEs: `Comercio disponible en ${scene.titleEs}.`,
    };
  }

  return {
    available: false,
    reasonEs: 'No hay ningún mercader presente en esta escena.',
  };
}

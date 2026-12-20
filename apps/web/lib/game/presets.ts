import {
  AGUAS_QUIETAS_PACK,
  buildCustomCharacter,
  CLASS_PROGRESSION_SPECS,
  createDefaultAuthority,
  CustomCharacterInputSchema,
  FIGHTING_STYLE_SPECS,
  MAX_LOCAL_PARTY_SIZE,
  seedNpcsFromAdventurePack,
  SPECIES_SPECS,
  type AdventurePack,
  type Character,
  type CharacterClassId,
  type CharacterFeature,
  type CharacterSpeciesId,
  type CustomCharacterInput,
  type GameState,
  type RulesetProfile,
} from "@dungeons/rules";

import { prepareCharacterForCampaign } from "@/lib/game/character-exchange";

export type CharacterPresetId =
  | "pc_seraphina"
  | "pc_theron"
  | "pc_malakor"
  | "pc_kurok"
  | "pc_brenna"
  | "pc_lilly"
  | "pc_kael"
  | "pc_pip";

export interface CharacterPresetInfo {
  id: CharacterPresetId;
  name: string;
  species: string;
  className: string;
  summaryEs: string;
}

export const CHARACTER_PRESETS: CharacterPresetInfo[] = [
  {
    id: "pc_seraphina",
    name: "Seraphina Voss",
    species: "Humana",
    className: "Clériga",
    summaryEs:
      "CA 16 · Magia divina (SAB CD 13, +5) · Saeta guía, Curar heridas, Bendición",
  },
  {
    id: "pc_theron",
    name: "Theron Ashveil",
    species: "Dracónido",
    className: "Hechicero",
    summaryEs:
      "Resistencia al fuego · Magia innata (CAR CD 13, +5) · Descarga de fuego, Escudo",
  },
  {
    id: "pc_malakor",
    name: "Malakor Vane",
    species: "Tiefling",
    className: "Brujo",
    summaryEs:
      "Resistencia al fuego · Magia de pacto (CAR CD 13, +5) · Explosión sobrenatural, Maleficio",
  },
  {
    id: "pc_kurok",
    name: "Kurok el Quieto",
    species: "Orco",
    className: "Monje",
    summaryEs:
      "CA 16 sin armadura · Artes marciales (DES/SAB +3) · Acrobacias, Sigilo, Atletismo",
  },
  {
    id: "pc_brenna",
    name: "Brenna de Piedrafría",
    species: "Enana de las Colinas",
    className: "Guerrera",
    summaryEs: "PG 13 · CA 17 · Atletismo +5 · Supervivencia/Intimidación",
  },
  {
    id: "pc_lilly",
    name: "Lilly Dedos-Rápidos",
    species: "Mediana",
    className: "Pícara",
    summaryEs:
      "CA 14 · Sigilo/Investigación +7/+6 · Juego de manos +5 · Dagas y arco corto",
  },
  {
    id: "pc_kael",
    name: "Kael de Oakhaven",
    species: "Elfo del Bosque",
    className: "Explorador",
    summaryEs: "Sigilo +5 · Percepción/Investigación +4 · Arco corto",
  },
  {
    id: "pc_pip",
    name: "Pip Bramble",
    species: "Gnomo",
    className: "Mago",
    summaryEs:
      "Astucia gnómica · Magia arcana (INT CD 13, +5) · Proyectil mágico, Escudo, Dormir",
  },
];

export function isPresetId(value: string): value is CharacterPresetId {
  return (
    value === "pc_seraphina" ||
    value === "pc_theron" ||
    value === "pc_malakor" ||
    value === "pc_kurok" ||
    value === "pc_brenna" ||
    value === "pc_lilly" ||
    value === "pc_kael" ||
    value === "pc_pip"
  );
}

export type PartyMemberSpec =
  | {
      presetId: CharacterPresetId;
      playerName?: string;
    }
  | {
      custom: CustomCharacterInput;
      playerName?: string;
    }
  | {
      character: Character;
      playerName?: string;
    };

export function isPresetPartyMember(
  member: PartyMemberSpec,
): member is { presetId: CharacterPresetId; playerName?: string } {
  return "presetId" in member && typeof member.presetId === "string";
}

export type ResolveCustomMemberResult =
  | {
      ok: true;
      custom: CustomCharacterInput;
      character: Character;
      playerName?: string;
    }
  | {
      ok: false;
      code: string;
      messageEs: string;
    };

/**
 * Validates raw `CustomCharacterInput` (Zod v3 boundary) and builds a level-1 `Character`.
 */
export function resolveCustomPartyMember(
  rawCustom: unknown,
  mode: "digital" | "hybrid",
  outerPlayerName?: string,
): ResolveCustomMemberResult {
  const parsed = CustomCharacterInputSchema.safeParse(rawCustom);
  if (!parsed.success) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      messageEs: `Personaje personalizado inválido: ${parsed.error.issues[0]?.message ?? "datos incorrectos"}.`,
    };
  }
  const cleanPlayer =
    (outerPlayerName?.trim() || parsed.data.playerName?.trim() || "")
      .slice(0, 40) || undefined;
  const normalizedCustom: CustomCharacterInput = {
    ...parsed.data,
    ...(cleanPlayer ? { playerName: cleanPlayer } : {}),
  };
  if (!cleanPlayer) {
    delete normalizedCustom.playerName;
  }
  const built = buildCustomCharacter(normalizedCustom, mode);
  if (!built.ok) {
    return {
      ok: false,
      code: built.code,
      messageEs: built.messageEs,
    };
  }
  return {
    ok: true,
    custom: normalizedCustom,
    character: built.character,
    ...(cleanPlayer ? { playerName: cleanPlayer } : {}),
  };
}

function buildPresetFeatures(
  classId: CharacterClassId,
  speciesId: CharacterSpeciesId,
): CharacterFeature[] {
  const classFeatures = (CLASS_PROGRESSION_SPECS[classId].featuresByLevel[1] ?? []).map(
    (f) => ({
      id: f.id,
      nameEs: f.nameEs,
      source: "class" as const,
      level: 1,
      descriptionEs: f.descriptionEs,
    }),
  );
  const speciesTraits = SPECIES_SPECS[speciesId].traits.map((t) => ({
    id: t.id,
    nameEs: t.nameEs,
    source: "species" as const,
    level: 1,
    descriptionEs: t.descriptionEs,
  }));
  return [...classFeatures, ...speciesTraits];
}

export function createPresetCharacter(
  presetId: CharacterPresetId,
  mode: "digital" | "hybrid" = "digital",
  options?: { playerName?: string },
): Character {
  const cleanPlayer = options?.playerName?.trim().slice(0, 40);
  const baseChar = buildPresetCharacterBase(presetId, mode);
  return cleanPlayer ? { ...baseChar, playerName: cleanPlayer } : baseChar;
}

function buildPresetCharacterBase(
  presetId: CharacterPresetId,
  mode: "digital" | "hybrid",
): Character {
  const authority = createDefaultAuthority(mode);
  const rollAuthority = mode === "hybrid" ? "player-declared" : "engine-rolled";

  if (presetId === "pc_brenna") {
    return {
      id: "pc_brenna",
      name: "Brenna de Piedrafría",
      species: "Enana de las Colinas",
      speciesId: "hill_dwarf",
      className: "Guerrera",
      classId: "fighter",
      level: 1,
      xp: 0,
      gold: 15,
      abilities: {
        str: 16, // +3
        dex: 12, // +1
        con: 16, // +3
        int: 10, // +0
        wis: 12, // +1
        cha: 8, // -1
      },
      skillProficiencies: {
        athletics: "proficient", // +5
        intimidation: "proficient", // +1
        perception: "proficient", // +3
        survival: "proficient", // +3
      },
      savingThrowProficiencies: ["str", "con"],
      hp: { current: 13, max: 13, temp: 0 },
      ac: 17,
      speed: 30,
      conditions: [],
      exhaustionLevel: 0,
      resistances: ["poison"],
      weaponMasteries: ["longsword", "handaxe", "shortbow"],
      inventory: [
        { itemId: "longsword", name: "Espada larga", quantity: 1, equipped: true },
        { itemId: "chain-shirt", name: "Camisote de mallas", quantity: 1, equipped: true },
        { itemId: "shield", name: "Escudo", quantity: 1, equipped: true },
        { itemId: "potion-of-healing", name: "Poción de curación", quantity: 1 },
        { itemId: "rations", name: "Raciones de viaje", quantity: 3 },
      ],
      equippedArmorId: "chain-shirt",
      shieldEquipped: true,
      spellSlots: {},
      hitDice: { die: "d10", current: 1, max: 1 },
      concentratingOn: null,
      features: buildPresetFeatures("fighter", "hill_dwarf").map((f) =>
        f.id === "fighting_style"
          ? {
              id: "fighting_style:defense",
              nameEs: `Estilo de combate: ${FIGHTING_STYLE_SPECS.defense.nameEs}`,
              source: "class" as const,
              level: 1,
              descriptionEs: FIGHTING_STYLE_SPECS.defense.descriptionEs,
            }
          : f,
      ),
      featureUses: {
        second_wind: { current: 2, max: 2, recharge: "short" },
      },
      authority,
      rollAuthority,
    };
  }

  if (presetId === "pc_lilly") {
    return {
      id: "pc_lilly",
      name: "Lilly Dedos-Rápidos",
      species: "Mediana",
      speciesId: "halfling",
      className: "Pícara",
      classId: "rogue",
      level: 1,
      xp: 0,
      gold: 15,
      abilities: {
        str: 8, // -1
        dex: 16, // +3
        con: 12, // +1
        int: 14, // +2
        wis: 12, // +1
        cha: 14, // +2
      },
      skillProficiencies: {
        deception: "proficient", // +4
        investigation: "expertise", // +6
        perception: "proficient", // +3
        sleight_of_hand: "proficient", // +5
        stealth: "expertise", // +7
      },
      savingThrowProficiencies: ["dex", "int"],
      hp: { current: 9, max: 9, temp: 0 },
      ac: 14,
      speed: 30,
      conditions: [],
      exhaustionLevel: 0,
      weaponMasteries: ["dagger", "shortbow"],
      inventory: [
        { itemId: "dagger", name: "Daga", quantity: 2, equipped: true },
        { itemId: "shortbow", name: "Arco corto", quantity: 1, equipped: true },
        { itemId: "leather", name: "Armadura de cuero", quantity: 1, equipped: true },
        { itemId: "thieves-tools", name: "Herramientas de ladrón", quantity: 1 },
        { itemId: "potion-of-healing", name: "Poción de curación", quantity: 1 },
        { itemId: "rations", name: "Raciones de viaje", quantity: 2 },
      ],
      equippedArmorId: "leather",
      shieldEquipped: false,
      spellSlots: {},
      hitDice: { die: "d8", current: 1, max: 1 },
      concentratingOn: null,
      features: buildPresetFeatures("rogue", "halfling"),
      authority,
      rollAuthority,
    };
  }

  if (presetId === "pc_seraphina") {
    return {
      id: "pc_seraphina",
      name: "Seraphina Voss",
      species: "Humana",
      speciesId: "human",
      className: "Clériga",
      classId: "cleric",
      level: 1,
      xp: 0,
      gold: 15,
      abilities: {
        str: 12, // +1
        dex: 10, // +0
        con: 14, // +2
        int: 10, // +0
        wis: 16, // +3
        cha: 14, // +2
      },
      skillProficiencies: {
        insight: "proficient", // +5
        medicine: "proficient", // +5
        persuasion: "proficient", // +4
        religion: "proficient", // +2
      },
      savingThrowProficiencies: ["wis", "cha"],
      hp: { current: 10, max: 10, temp: 0 },
      ac: 16,
      speed: 30,
      conditions: [],
      exhaustionLevel: 0,
      inventory: [
        { itemId: "mace", name: "Maza", quantity: 1, equipped: true },
        { itemId: "scale-mail", name: "Cota de escamas", quantity: 1, equipped: true },
        { itemId: "shield", name: "Escudo", quantity: 1, equipped: true },
        { itemId: "potion-of-healing", name: "Poción de curación", quantity: 1 },
        { itemId: "rations", name: "Raciones de viaje", quantity: 3 },
      ],
      equippedArmorId: "scale-mail",
      shieldEquipped: true,
      spellSlots: {
        "1": { current: 2, max: 2 },
      },
      spellcastingAbility: "wis",
      knownSpells: [
        "sacred-flame",
        "guidance",
        "guiding-bolt",
        "cure-wounds",
        "healing-word",
        "bless",
        "shield-of-faith",
      ],
      hitDice: { die: "d8", current: 1, max: 1 },
      concentratingOn: null,
      features: buildPresetFeatures("cleric", "human"),
      authority,
      rollAuthority,
    };
  }

  if (presetId === "pc_theron") {
    return {
      id: "pc_theron",
      name: "Theron Ashveil",
      species: "Dracónido",
      speciesId: "dragonborn",
      className: "Hechicero",
      classId: "sorcerer",
      level: 1,
      xp: 0,
      gold: 15,
      abilities: {
        str: 8, // -1
        dex: 14, // +2
        con: 14, // +2
        int: 12, // +1
        wis: 10, // +0
        cha: 16, // +3
      },
      skillProficiencies: {
        arcana: "proficient", // +3
        deception: "proficient", // +5
        intimidation: "proficient", // +5
        persuasion: "proficient", // +5
      },
      savingThrowProficiencies: ["con", "cha"],
      hp: { current: 8, max: 8, temp: 0 },
      ac: 12,
      speed: 30,
      conditions: [],
      exhaustionLevel: 0,
      resistances: ["fire"],
      inventory: [
        { itemId: "dagger", name: "Daga", quantity: 2, equipped: true },
        { itemId: "potion-of-healing", name: "Poción de curación", quantity: 1 },
        { itemId: "rations", name: "Raciones de viaje", quantity: 2 },
      ],
      equippedArmorId: null,
      shieldEquipped: false,
      spellSlots: {
        "1": { current: 2, max: 2 },
      },
      spellcastingAbility: "cha",
      knownSpells: [
        "fire-bolt",
        "ray-of-frost",
        "prestidigitation",
        "magic-missile",
        "burning-hands",
        "shield",
      ],
      hitDice: { die: "d6", current: 1, max: 1 },
      concentratingOn: null,
      features: buildPresetFeatures("sorcerer", "dragonborn"),
      featureUses: {
        innate_sorcery: { current: 2, max: 2, recharge: "long" },
      },
      authority,
      rollAuthority,
    };
  }

  if (presetId === "pc_malakor") {
    return {
      id: "pc_malakor",
      name: "Malakor Vane",
      species: "Tiefling",
      speciesId: "tiefling",
      className: "Brujo",
      classId: "warlock",
      level: 1,
      xp: 0,
      gold: 15,
      abilities: {
        str: 8, // -1
        dex: 12, // +1
        con: 14, // +2
        int: 14, // +2
        wis: 10, // +0
        cha: 16, // +3
      },
      skillProficiencies: {
        arcana: "proficient", // +4
        deception: "proficient", // +5
        insight: "proficient", // +2
        persuasion: "proficient", // +5
      },
      savingThrowProficiencies: ["wis", "cha"],
      hp: { current: 10, max: 10, temp: 0 },
      ac: 12,
      speed: 30,
      conditions: [],
      exhaustionLevel: 0,
      resistances: ["fire"],
      inventory: [
        { itemId: "dagger", name: "Daga", quantity: 1, equipped: true },
        { itemId: "leather", name: "Armadura de cuero", quantity: 1, equipped: true },
        { itemId: "potion-of-healing", name: "Poción de curación", quantity: 1 },
        { itemId: "rations", name: "Raciones de viaje", quantity: 2 },
      ],
      equippedArmorId: "leather",
      shieldEquipped: false,
      spellSlots: {
        "1": { current: 1, max: 1 },
      },
      spellcastingAbility: "cha",
      knownSpells: [
        "eldritch-blast",
        "chill-touch",
        "thaumaturgy",
        "hex",
        "hellish-rebuke",
      ],
      hitDice: { die: "d8", current: 1, max: 1 },
      concentratingOn: null,
      features: buildPresetFeatures("warlock", "tiefling"),
      authority,
      rollAuthority,
    };
  }

  if (presetId === "pc_kurok") {
    return {
      id: "pc_kurok",
      name: "Kurok el Quieto",
      species: "Orco",
      speciesId: "orc",
      className: "Monje",
      classId: "monk",
      level: 1,
      xp: 0,
      gold: 15,
      abilities: {
        str: 12, // +1
        dex: 16, // +3
        con: 14, // +2
        int: 10, // +0
        wis: 16, // +3
        cha: 8, // -1
      },
      skillProficiencies: {
        acrobatics: "proficient", // +5
        athletics: "proficient", // +3
        insight: "proficient", // +5
        stealth: "proficient", // +5
      },
      savingThrowProficiencies: ["str", "dex"],
      hp: { current: 10, max: 10, temp: 0 },
      ac: 16,
      speed: 30,
      conditions: [],
      exhaustionLevel: 0,
      inventory: [
        { itemId: "shortsword", name: "Espada corta", quantity: 1, equipped: true },
        { itemId: "dart", name: "Dardo", quantity: 10 },
        { itemId: "potion-of-healing", name: "Poción de curación", quantity: 1 },
        { itemId: "rations", name: "Raciones de viaje", quantity: 3 },
      ],
      equippedArmorId: null,
      shieldEquipped: false,
      spellSlots: {},
      hitDice: { die: "d8", current: 1, max: 1 },
      concentratingOn: null,
      features: buildPresetFeatures("monk", "orc"),
      authority,
      rollAuthority,
    };
  }

  if (presetId === "pc_pip") {
    return {
      id: "pc_pip",
      name: "Pip Bramble",
      species: "Gnomo",
      speciesId: "gnome",
      className: "Mago",
      classId: "wizard",
      level: 1,
      xp: 0,
      gold: 15,
      abilities: {
        str: 8, // -1
        dex: 14, // +2
        con: 14, // +2
        int: 16, // +3
        wis: 12, // +1
        cha: 10, // +0
      },
      skillProficiencies: {
        arcana: "proficient", // +5
        history: "proficient", // +5
        investigation: "proficient", // +5
        perception: "proficient", // +3
      },
      savingThrowProficiencies: ["int", "wis"],
      hp: { current: 8, max: 8, temp: 0 },
      ac: 12,
      speed: 30,
      conditions: [],
      exhaustionLevel: 0,
      inventory: [
        { itemId: "quarterstaff", name: "Bastón arcano", quantity: 1, equipped: true },
        { itemId: "dagger", name: "Daga", quantity: 1, equipped: true },
        { itemId: "potion-of-healing", name: "Poción de curación", quantity: 1 },
        { itemId: "rations", name: "Raciones de viaje", quantity: 2 },
      ],
      equippedArmorId: null,
      shieldEquipped: false,
      spellSlots: {
        "1": { current: 2, max: 2 },
      },
      spellcastingAbility: "int",
      knownSpells: [
        "fire-bolt",
        "ray-of-frost",
        "prestidigitation",
        "magic-missile",
        "burning-hands",
        "shield",
        "sleep",
      ],
      hitDice: { die: "d6", current: 1, max: 1 },
      concentratingOn: null,
      features: buildPresetFeatures("wizard", "gnome"),
      featureUses: {
        arcane_recovery: { current: 1, max: 1, recharge: "long" },
      },
      authority,
      rollAuthority,
    };
  }

  return {
    id: "pc_kael",
    name: "Kael de Oakhaven",
    species: "Elfo del Bosque",
    speciesId: "wood_elf",
    className: "Explorador",
    classId: "ranger",
    level: 1,
    xp: 0,
    gold: 15,
    abilities: {
      str: 12, // +1
      dex: 16, // +3
      con: 12, // +1
      int: 14, // +2
      wis: 14, // +2
      cha: 10, // +0
    },
    skillProficiencies: {
      investigation: "proficient", // +4
      perception: "proficient", // +4
      stealth: "proficient", // +5
      survival: "proficient", // +4
    },
    savingThrowProficiencies: ["str", "dex"],
    hp: { current: 11, max: 11, temp: 0 },
    ac: 14,
    speed: 35,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [
      { itemId: "shortbow", name: "Arco corto", quantity: 1, equipped: true },
      { itemId: "shortsword", name: "Espada corta", quantity: 1, equipped: true },
      { itemId: "leather", name: "Armadura de cuero", quantity: 1, equipped: true },
      { itemId: "potion-of-healing", name: "Poción de curación", quantity: 1 },
      { itemId: "rations", name: "Raciones de viaje", quantity: 3 },
    ],
    equippedArmorId: "leather",
    shieldEquipped: false,
    spellSlots: {
      "1": { current: 2, max: 2 },
    },
    spellcastingAbility: "wis",
    knownSpells: ["hunters-mark", "cure-wounds"],
    hitDice: { die: "d10", current: 1, max: 1 },
    concentratingOn: null,
    features: buildPresetFeatures("ranger", "wood_elf"),
    featureUses: {
      favored_enemy: { current: 2, max: 2, recharge: "long" },
    },
    authority,
    rollAuthority,
  };
}

export function buildInitialPartyCampaignState(params: {
  campaignId: string;
  sessionId: string;
  party: readonly PartyMemberSpec[];
  mode: "digital" | "hybrid";
  ruleset: RulesetProfile;
  adventurePack?: AdventurePack;
}): GameState {
  const characters: Record<string, Character> = {};
  for (const member of params.party) {
    if (Object.keys(characters).length >= MAX_LOCAL_PARTY_SIZE) break;
    if (isPresetPartyMember(member)) {
      const ch = createPresetCharacter(member.presetId, params.mode, {
        playerName: member.playerName,
      });
      if (characters[ch.id]) {
        throw new Error(`DUPLICATE_ACTOR_ID:${ch.id}`);
      }
      characters[ch.id] = ch;
    } else if ("character" in member && member.character) {
      const prepared = prepareCharacterForCampaign(member.character, {
        tableMode: params.mode,
        playerName: member.playerName,
        existingIds: Object.keys(characters),
      });
      characters[prepared.id] = prepared;
    } else if ("custom" in member) {
      const resolved = resolveCustomPartyMember(
        member.custom,
        params.mode,
        member.playerName,
      );
      if (!resolved.ok) {
        throw new Error(`INVALID_CUSTOM_CHARACTER:${resolved.messageEs}`);
      }
      if (characters[resolved.character.id]) {
        throw new Error(`DUPLICATE_ACTOR_ID:${resolved.character.id}`);
      }
      characters[resolved.character.id] = resolved.character;
    }
  }

  if (Object.keys(characters).length === 0) {
    const fallback = createPresetCharacter("pc_kael", params.mode);
    characters[fallback.id] = fallback;
  }

  const pack = params.adventurePack ?? AGUAS_QUIETAS_PACK;
  const seededNpcs = seedNpcsFromAdventurePack(pack, pack.initialSceneId);

  return {
    campaignId: params.campaignId,
    sessionId: params.sessionId,
    adventureId: pack.id,
    ruleset: params.ruleset,
    sceneId: pack.initialSceneId,
    lastSeq: 0,
    characters,
    flags: {},
    unlockedClues: {},
    scenes: pack.scenes,
    ...(seededNpcs ? { npcs: seededNpcs } : {}),
  };
}

export function buildInitialCampaignState(params: {
  campaignId: string;
  sessionId: string;
  presetId: CharacterPresetId;
  mode: "digital" | "hybrid";
  ruleset: RulesetProfile;
  adventurePack?: AdventurePack;
}): GameState {
  return buildInitialPartyCampaignState({
    campaignId: params.campaignId,
    sessionId: params.sessionId,
    party: [{ presetId: params.presetId }],
    mode: params.mode,
    ruleset: params.ruleset,
    adventurePack: params.adventurePack,
  });
}

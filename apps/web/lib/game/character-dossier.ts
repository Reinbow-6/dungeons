import {
  CLASS_PROGRESSION_SPECS,
  SKILL_TO_ABILITY,
  SPECIES_SPECS,
  STANDARD_ARMORS,
  WEAPON_MASTERY_DESCRIPTIONS_ES,
  WEAPON_MASTERY_LABELS_ES,
  getWeaponMasteryProperty,
  isStandardArmorId,
  resolveEquippedArmorId,
  resolveShieldEquipped,
  type Ability,
  type Character,
  type CharacterFeature,
  type CharacterFeatureSource,
  type CombatantAttack,
  type FeatureUsePool,
  type Skill,
} from "@dungeons/rules";

import { formatFeetAsMeters } from "@/lib/utils";

export const ABILITY_ORDER: readonly Ability[] = [
  "str",
  "dex",
  "con",
  "int",
  "wis",
  "cha",
];

export const ABILITY_META: Record<
  Ability,
  { shortEs: string; nameEs: string }
> = {
  str: { shortEs: "FUE", nameEs: "Fuerza" },
  dex: { shortEs: "DES", nameEs: "Destreza" },
  con: { shortEs: "CON", nameEs: "Constitución" },
  int: { shortEs: "INT", nameEs: "Inteligencia" },
  wis: { shortEs: "SAB", nameEs: "Sabiduría" },
  cha: { shortEs: "CAR", nameEs: "Carisma" },
};

export const SKILL_NAMES_ES: Record<Skill, string> = {
  acrobatics: "Acrobacias",
  animal_handling: "Trato con Animales",
  arcana: "Arcano",
  athletics: "Atletismo",
  deception: "Engaño",
  history: "Historia",
  insight: "Perspicacia",
  intimidation: "Intimidación",
  investigation: "Investigación",
  medicine: "Medicina",
  nature: "Naturaleza",
  perception: "Percepción",
  performance: "Interpretación",
  persuasion: "Persuasión",
  religion: "Religión",
  sleight_of_hand: "Juego de Manos",
  stealth: "Sigilo",
  survival: "Supervivencia",
};

export const SKILL_ORDER: Skill[] = (
  Object.keys(SKILL_TO_ABILITY) as Skill[]
).sort((a, b) => SKILL_NAMES_ES[a].localeCompare(SKILL_NAMES_ES[b], "es"));

export const CONDITION_LABELS_ES: Record<string, string> = {
  blinded: "Cegado",
  charmed: "Hechizado",
  deafened: "Ensordecido",
  frightened: "Asustado",
  grappled: "Agarrado",
  incapacitated: "Incapacitado",
  invisible: "Invisible",
  paralyzed: "Paralizado",
  petrified: "Petrificado",
  poisoned: "Envenenado",
  prone: "Derribado",
  restrained: "Apresado",
  stunned: "Aturdido",
  unconscious: "Inconsciente",
  exhaustion: "Agotamiento",
};

export const FEATURE_SOURCE_LABEL_ES: Record<CharacterFeatureSource, string> = {
  class: "Clase",
  species: "Especie",
  feat: "Dote",
  background: "Trasfondo",
};

const DAMAGE_SHORT_ES: Record<string, string> = {
  acid: "ácido",
  bludgeoning: "cont.",
  cold: "frío",
  fire: "fuego",
  force: "fuerza",
  lightning: "relámp.",
  necrotic: "necrót.",
  piercing: "perf.",
  poison: "veneno",
  psychic: "psíquico",
  radiant: "radiante",
  slashing: "cort.",
  thunder: "trueno",
};

export interface DossierFlavorProfile {
  regCode: string;
  mottoEs: string;
  personalityEs: string;
  underPressureEs: string;
  signatureEs: string;
  /** Sutil luz de recorte oklch para el marco 4:5 y la cabecera del dossier. */
  rimOklch: string;
}

/**
 * Perfiles editoriales para los 8 héroes prearmados (sin tocar el esquema de `@dungeons/rules`).
 * Los personajes creados por jugadores hacen fallback a sus rasgos SRD reales.
 */
export const DOSSIER_PROFILES_BY_ID: Readonly<
  Record<string, DossierFlavorProfile>
> = {
  pc_seraphina: {
    regCode: "REG-01",
    mottoEs: "«La fe no evita las heridas; decide por quién sangrás.»",
    personalityEs:
      "Resoluta, protectora y directa. Prefiere actuar con firmeza antes que predicar.",
    underPressureEs:
      "Se planta al frente del grupo aunque le falte aliento; nunca deja atrás a un caído.",
    signatureEs:
      "Sol partido en plata y cicatriz ritual en la muñeca bajo guantes de lino.",
    rimOklch: "oklch(0.74 0.14 68)",
  },
  pc_theron: {
    regCode: "REG-02",
    mottoEs:
      "«La chispa no se aprende en libros: corre en la sangre o no existe.»",
    personalityEs:
      "Aristocrático, contenido y orgulloso de su linaje dracónico.",
    underPressureEs:
      "Canaliza Hechicería Innata para dominar la sala antes de que el enemigo reaccione.",
    signatureEs:
      "Escamas azul pizarra con filo bronce y abrigo noble con ampollas arcanas.",
    rimOklch: "oklch(0.72 0.14 205)",
  },
  pc_malakor: {
    regCode: "REG-03",
    mottoEs:
      "«Leé la letra chica antes de invocar un nombre que no podés pagar.»",
    personalityEs:
      "Calculador, carismático y dueño de una sonrisa de estrado implacable.",
    underPressureEs:
      "Negocia incluso en combate; si la diplomacia falla, ejecuta la cláusula de rescisión.",
    signatureEs:
      "Levita de magistrado carbón/borgoña, pluma de latón y libro de contratos sellado.",
    rimOklch: "oklch(0.64 0.2 22)",
  },
  pc_kurok: {
    regCode: "REG-04",
    mottoEs: "«Quien golpea con rabia llega tarde. Respirá primero.»",
    personalityEs:
      "Lacónico, observador y dueño de una calma física que desarma a los violentos.",
    underPressureEs:
      "Reduce el ruido mental al mínimo y responde con precisión cinética.",
    signatureEs:
      "Vendas de lino gastadas, rosario de hierro y madera oscura, guardia serena.",
    rimOklch: "oklch(0.69 0.14 55)",
  },
  pc_brenna: {
    regCode: "REG-05",
    mottoEs: "«Detrás de mi pavés no pasa ni el viento ni el miedo.»",
    personalityEs: "Feroz, leal y sin paciencia para rodeos ni excusas.",
    underPressureEs:
      "Planta el escudo en diagonal, absorbe el golpe y contraataca con Segundo Aliento.",
    signatureEs:
      "Trenzas cobrizas con aros de latón y un pavés con runas de clan casi de su altura.",
    rimOklch: "oklch(0.68 0.16 42)",
  },
  pc_lilly: {
    regCode: "REG-06",
    mottoEs:
      "«Ninguna cerradura es personal; todas ceden si escuchás el clic.»",
    personalityEs:
      "Eléctrica, irónica y siempre dos pasos adelante del guardia más atento.",
    underPressureEs:
      "Se escurre al flanco ciego y clava un Ataque Furtivo con una sonrisa ladina.",
    signatureEs:
      "Corte vikingo con sien tatuada, cuero negro mate y estilete oscuro.",
    rimOklch: "oklch(0.73 0.13 215)",
  },
  pc_kael: {
    regCode: "REG-07",
    mottoEs:
      "«El barro recuerda a todos los que juraron no haber estado aquí.»",
    personalityEs:
      "Austero, paciente y acostumbrado a leer huellas antes que palabras.",
    underPressureEs:
      "Marca a la presa prioritaria y mantiene distancia táctica desde cobertura.",
    signatureEs:
      "Arco curvo de tejo a medio tensar y una única flecha de pluma negra en el carcaj.",
    rimOklch: "oklch(0.68 0.14 140)",
  },
  pc_pip: {
    regCode: "REG-08",
    mottoEs:
      "«¡No explotó! Eso fue una liberación controlada de hipótesis.»",
    personalityEs:
      "Curioso, veloz de mente y eternamente a un paso de un eureka peligroso.",
    underPressureEs:
      "Mide trayectorias con su lente y resuelve la escena con precisión arcana.",
    signatureEs:
      "Cabello carmesí revuelto, ocular de latón y mano derecha mecánica de relojería.",
    rimOklch: "oklch(0.62 0.22 18)",
  },
};

export const RESOURCE_FALLBACK_LABELS_ES: Readonly<Record<string, string>> = {
  second_wind: "Segundo aliento",
  action_surge: "Oleada de acción",
  favored_enemy: "Enemigo predilecto",
  arcane_recovery: "Recuperación arcana",
  innate_sorcery: "Hechicería innata",
  rage: "Furia",
  bardic_inspiration: "Inspiración bárdica",
  channel_divinity: "Canalizar divinidad",
  wild_shape: "Forma salvaje",
  lay_on_hands: "Imposición de manos",
  focus_points: "Puntos de enfoque",
  relentless_endurance: "Resistencia implacable",
  adrenaline_rush: "Subidón de adrenalina",
  breath_weapon: "Arma de aliento",
};

export function getDossierProfile(
  character: Character,
): DossierFlavorProfile | null {
  return DOSSIER_PROFILES_BY_ID[character.id] ?? null;
}

export function getDossierRegCode(character: Character): string {
  const profile = getDossierProfile(character);
  if (profile) return profile.regCode;
  const suffix = character.id
    .replace(/[^a-z0-9]/gi, "")
    .slice(-4)
    .toUpperCase();
  return `PJ-${suffix || "CUST"}`;
}

export function formatMod(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function formatDamageTypeShortEs(damageType: string): string {
  const key = damageType.trim().toLowerCase();
  return DAMAGE_SHORT_ES[key] ?? damageType;
}

export function formatAttackRangeEs(attack: CombatantAttack): string {
  if (attack.rangeFeet && attack.rangeFeet > 0) {
    if (attack.longRangeFeet && attack.longRangeFeet > attack.rangeFeet) {
      return `${formatFeetAsMeters(attack.rangeFeet)} / ${formatFeetAsMeters(attack.longRangeFeet)}`;
    }
    return formatFeetAsMeters(attack.rangeFeet);
  }
  if (attack.reachFeet && attack.reachFeet > 0) {
    return formatFeetAsMeters(attack.reachFeet);
  }
  return "1,5 m";
}

export function getPrimaryAbilitiesForCharacter(
  character: Character,
): readonly Ability[] {
  if (character.classId && character.classId in CLASS_PROGRESSION_SPECS) {
    return CLASS_PROGRESSION_SPECS[character.classId].primaryAbilities;
  }
  return [];
}

export function getAttackMasteryMeta(
  character: Character,
  attack: CombatantAttack,
): { labelEs: string; descriptionEs?: string; active: boolean } | null {
  const rawId = attack.id.replace(/^atk_/, "").trim().toLowerCase();
  const property = getWeaponMasteryProperty(rawId);
  if (!property) return null;
  const mastered = new Set(
    (character.weaponMasteries ?? []).map((w) => w.trim().toLowerCase()),
  );
  const active = mastered.has(rawId);
  return {
    labelEs: WEAPON_MASTERY_LABELS_ES[property],
    descriptionEs: WEAPON_MASTERY_DESCRIPTIONS_ES[property],
    active,
  };
}

export function getFeatureResourcePool(
  character: Character,
  feature: CharacterFeature,
): FeatureUsePool | null {
  const poolKey = feature.id.split(":")[0] ?? feature.id;
  return (
    character.featureUses?.[feature.id] ??
    character.featureUses?.[poolKey] ??
    null
  );
}

export function getFeatureResourceLabelEs(
  character: Character,
  key: string,
): string {
  const matching = (character.features ?? []).find((f) => {
    const base = f.id.split(":")[0] ?? f.id;
    return f.id === key || base === key;
  });
  if (matching) return matching.nameEs;
  return RESOURCE_FALLBACK_LABELS_ES[key] ?? key.replace(/_/g, " ");
}

export function getArmorSummaryEs(character: Character): string {
  const equippedArmorId = resolveEquippedArmorId(character);
  const shieldEquipped = resolveShieldEquipped(character);
  const parts: string[] = [];

  if (equippedArmorId && isStandardArmorId(equippedArmorId)) {
    const spec = STANDARD_ARMORS[equippedArmorId];
    parts.push(spec.nameEs);
  } else {
    parts.push(
      character.classId === "monk" || character.classId === "barbarian"
        ? "Defensa sin armadura"
        : "Sin armadura",
    );
  }
  if (shieldEquipped) {
    parts.push("Escudo (+2 CA)");
  }
  return parts.join(" · ");
}

export interface DossierEquipSlots {
  mainHand: string | null;
  offHand: string | null;
  armor: string | null;
  head: string | null;
  ring: string | null;
  pack: string | null;
}

const KNOWN_WEAPON_IDS = new Set([
  "shortbow",
  "shortsword",
  "longsword",
  "dagger",
  "longbow",
  "rapier",
  "greatsword",
  "greataxe",
  "battleaxe",
  "handaxe",
  "mace",
  "quarterstaff",
  "spear",
  "warhammer",
  "light-crossbow",
  "torch",
]);

/** Deriva las 6 ranuras visuales del diagrama de equipo desde el inventario real. */
export function deriveEquipSlots(character: Character): DossierEquipSlots {
  const equippedArmorId = resolveEquippedArmorId(character);
  const shieldEquipped = resolveShieldEquipped(character);

  const equippedWeapons = character.inventory.filter(
    (item) =>
      item.quantity > 0 &&
      item.equipped !== false &&
      KNOWN_WEAPON_IDS.has(item.itemId.trim().toLowerCase()),
  );
  const mainWeapon = equippedWeapons[0] ?? null;
  const secondWeapon = equippedWeapons[1] ?? null;

  const armorSpec =
    equippedArmorId && isStandardArmorId(equippedArmorId)
      ? STANDARD_ARMORS[equippedArmorId]
      : null;

  const headOrFocus = character.inventory.find(
    (item) =>
      item.quantity > 0 &&
      /s[ií]mbolo|foco|amuleto|medall[oó]n|capucha|diadema|yelmo|ocular|grimorio/i.test(
        item.name,
      ),
  );
  const ringOrRelic = character.inventory.find(
    (item) =>
      item.quantity > 0 &&
      item !== headOrFocus &&
      /anillo|sello|rosario|broche|reliquia|herramientas/i.test(item.name),
  );

  const usedIds = new Set<string>();
  if (mainWeapon) usedIds.add(mainWeapon.itemId);
  if (!shieldEquipped && secondWeapon) usedIds.add(secondWeapon.itemId);
  if (equippedArmorId) usedIds.add(equippedArmorId);
  if (shieldEquipped) usedIds.add("shield");
  if (headOrFocus) usedIds.add(headOrFocus.itemId);
  if (ringOrRelic) usedIds.add(ringOrRelic.itemId);

  const packItems = character.inventory
    .filter((item) => item.quantity > 0 && !usedIds.has(item.itemId))
    .slice(0, 2)
    .map((item) =>
      item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name,
    );

  return {
    mainHand: mainWeapon
      ? mainWeapon.quantity > 1
        ? `${mainWeapon.name} ×${mainWeapon.quantity}`
        : mainWeapon.name
      : character.classId === "monk"
        ? "Golpe sin armas"
        : null,
    offHand: shieldEquipped
      ? "Escudo (+2 CA)"
      : secondWeapon
        ? secondWeapon.name
        : character.spellcastingAbility
          ? "Foco / mano libre"
          : null,
    armor: armorSpec
      ? armorSpec.nameEs
      : character.classId === "monk" || character.classId === "barbarian"
        ? `Sin armadura (CA ${character.ac})`
        : "Ropa / sin armadura",
    head: headOrFocus?.name ?? null,
    ring: ringOrRelic?.name ?? null,
    pack: packItems.length > 0 ? packItems.join(" · ") : null,
  };
}

export function getSpeciesTraitsSummary(character: Character): {
  speedMeters: string;
  sizeEs: string | null;
  summaryEs: string | null;
} {
  const speciesSpec =
    character.speciesId && character.speciesId in SPECIES_SPECS
      ? SPECIES_SPECS[character.speciesId]
      : null;
  return {
    speedMeters: formatFeetAsMeters(character.speed),
    sizeEs: speciesSpec?.sizeEs ?? null,
    summaryEs: speciesSpec?.summaryEs ?? null,
  };
}

// ---------- Notas locales por campaña + personaje (no mutan reglas) ----------

const noteListeners = new Set<() => void>();
const noteCache = new Map<string, string>();

function buildNoteStorageKey(
  campaignId: string | null | undefined,
  characterId: string,
): string {
  return `dungeons:hero-notes:${campaignId ?? "global"}:${characterId}`;
}

export function subscribeHeroNote(listener: () => void): () => void {
  noteListeners.add(listener);
  return () => {
    noteListeners.delete(listener);
  };
}

export function readHeroNoteSnapshot(
  campaignId: string | null | undefined,
  characterId: string,
): string {
  if (typeof window === "undefined") return "";
  const key = buildNoteStorageKey(campaignId, characterId);
  if (noteCache.has(key)) return noteCache.get(key)!;
  try {
    const raw = window.localStorage.getItem(key) ?? "";
    noteCache.set(key, raw);
    return raw;
  } catch {
    return "";
  }
}

export function writeHeroNote(
  campaignId: string | null | undefined,
  characterId: string,
  value: string,
): void {
  const key = buildNoteStorageKey(campaignId, characterId);
  noteCache.set(key, value);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignora cuota llena o modo privado
    }
  }
  noteListeners.forEach((fn) => fn());
}

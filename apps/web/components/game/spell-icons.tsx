import { CORE_SPELLS_521 } from "@dungeons/rules";
import { getSpell } from "@dungeons/srd";
import type { SVGProps } from "react";

import { cn } from "@/lib/utils";

export type SpellSchool =
  | "abjuration"
  | "conjuration"
  | "divination"
  | "enchantment"
  | "evocation"
  | "illusion"
  | "necromancy"
  | "transmutation";

export const SPELL_SCHOOLS: readonly SpellSchool[] = [
  "abjuration",
  "conjuration",
  "divination",
  "enchantment",
  "evocation",
  "illusion",
  "necromancy",
  "transmutation",
];

export type SpellEffectType =
  | "fire"
  | "cold"
  | "lightning"
  | "thunder"
  | "acid"
  | "poison"
  | "necrotic"
  | "radiant"
  | "force"
  | "psychic"
  | "heal"
  | "buff"
  | "debuff"
  | "utility";

export const SPELL_EFFECT_TYPES: readonly SpellEffectType[] = [
  "fire",
  "cold",
  "lightning",
  "thunder",
  "acid",
  "poison",
  "necrotic",
  "radiant",
  "force",
  "psychic",
  "heal",
  "buff",
  "debuff",
  "utility",
];

interface GlyphPaths {
  primary: string;
  secondary?: string;
}

const SCHOOL_PATHS: Record<SpellSchool, GlyphPaths> = {
  abjuration: {
    primary: "M12 2.5L20 6V14L12 21.5L4 14V6Z",
    secondary: "M12 6.5V17.5M8 10.5H16",
  },
  conjuration: {
    primary: "M12 2.5L21.5 12L12 21.5L2.5 12Z",
    secondary: "M8 8H16V16H8ZM12 10V14M10 12H14",
  },
  divination: {
    primary: "M2.5 12L8.5 6.5H15.5L21.5 12L15.5 17.5H8.5Z",
    secondary: "M12 8.5L15.5 12L12 15.5L8.5 12ZM12 11V13",
  },
  enchantment: {
    primary: "M12 8L15.5 12L12 16L8.5 12Z",
    secondary:
      "M6 6.5L3 12L6 17.5M18 6.5L21 12L18 17.5M12 3V5.5M12 18.5V21",
  },
  evocation: {
    primary:
      "M12 2L14.2 9.2L21.5 7.5L15.5 12L21.5 16.5L14.2 14.8L12 22L9.8 14.8L2.5 16.5L8.5 12L2.5 7.5L9.8 9.2Z",
  },
  illusion: {
    primary: "M3.5 5.5H14.5V16.5H3.5Z",
    secondary: "M9.5 7.5H20.5V18.5H9.5Z",
  },
  necromancy: {
    primary: "M7 15V10L10 4H14L17 10V15L15 17V20H9V17Z",
    secondary: "M9.5 11H11M13 11H14.5M11 17V20M13 17V20",
  },
  transmutation: {
    primary: "M5 4H19L12 12L19 20H5L12 12Z",
    secondary: "M8 12H16",
  },
};

const EFFECT_PATHS: Record<SpellEffectType, GlyphPaths> = {
  fire: {
    primary: "M12 2.5L17.5 9.5L16 12L19 14.5L16.5 20.5H7.5L5 14.5L8 12L6.5 9.5Z",
    secondary: "M12 11.5L14 15.5L12 18.5L10 15.5Z",
  },
  cold: {
    primary: "M12 2.5V21.5M3.8 7.2L20.2 16.8M20.2 7.2L3.8 16.8",
    secondary: "M9.5 5L12 7L14.5 5M9.5 19L12 17L14.5 19",
  },
  lightning: {
    primary: "M13.5 2.5L5.5 13H11.5L10.5 21.5L18.5 11H12.5Z",
  },
  thunder: {
    primary: "M4 9V15H8L13 19V5L8 9Z",
    secondary: "M16 8.5L18.5 12L16 15.5M19 6L21.5 12L19 18",
  },
  acid: {
    primary: "M12 3L18 11.5V16.5L12 21L6 16.5V11.5Z",
    secondary: "M9.5 14.5H14.5M11 11.5H13",
  },
  poison: {
    primary: "M9 3.5H15M10.5 3.5V8L5 16.5V20.5H19V16.5L13.5 8V3.5",
    secondary: "M8 15.5H16",
  },
  necrotic: {
    primary: "M15.5 3.5L9.5 7.5L8 12L9.5 16.5L15.5 20.5L12.5 15.5V8.5Z",
    secondary: "M15 9.5L19 12L15 14.5",
  },
  radiant: {
    primary: "M12 8.5L15.5 12L12 15.5L8.5 12Z",
    secondary:
      "M12 2.5V6.5M12 17.5V21.5M2.5 12H6.5M17.5 12H21.5M5.3 5.3L8.2 8.2M15.8 15.8L18.7 18.7M18.7 5.3L15.8 8.2M8.2 15.8L5.3 18.7",
  },
  force: {
    primary: "M4 12H16M12 8L16 12L12 16",
    secondary: "M18.5 6.5V17.5M21 9V15",
  },
  psychic: {
    primary: "M12 3.5L19.5 8.5V15.5L12 20.5L4.5 15.5V8.5Z",
    secondary: "M8 12L10.5 9.5L13.5 14.5L16 12",
  },
  heal: {
    primary: "M9.5 3.5H14.5V9.5H20.5V14.5H14.5V20.5H9.5V14.5H3.5V9.5H9.5Z",
  },
  buff: {
    primary: "M12 3.5L19 10.5H14.5V16.5H9.5V10.5H5Z",
    secondary: "M7.5 20H16.5",
  },
  debuff: {
    primary: "M12 20.5L19 13.5H14.5V7.5H9.5V13.5H5Z",
    secondary: "M7.5 4H16.5",
  },
  utility: {
    primary:
      "M12 2.5L14.5 9.5L21.5 12L14.5 14.5L12 21.5L9.5 14.5L2.5 12L9.5 9.5Z",
  },
};

function SpellGlyph({
  paths,
  className,
  ...props
}: SVGProps<SVGSVGElement> & { paths: GlyphPaths }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
      {...props}
    >
      <path d={paths.primary} />
      {paths.secondary && <path d={paths.secondary} strokeOpacity={0.65} />}
    </svg>
  );
}

export interface SpellSchoolIconProps extends SVGProps<SVGSVGElement> {
  school: SpellSchool;
}

/**
 * Icono SVG geométrico minimalista por escuela de conjuro (SRD 5.2.1).
 */
export function SpellSchoolIcon({ school, ...props }: SpellSchoolIconProps) {
  return <SpellGlyph paths={SCHOOL_PATHS[school]} {...props} />;
}

export interface SpellEffectIconProps extends SVGProps<SVGSVGElement> {
  effect: SpellEffectType;
}

export const SPELL_SCHOOL_LABELS_ES: Record<SpellSchool, string> = {
  abjuration: "Abjuración",
  conjuration: "Conjuración",
  divination: "Adivinación",
  enchantment: "Encantamiento",
  evocation: "Evocación",
  illusion: "Ilusión",
  necromancy: "Nigromancia",
  transmutation: "Transmutación",
};

const VALID_SCHOOLS = new Set<string>(SPELL_SCHOOLS);
const VALID_EFFECTS = new Set<string>(SPELL_EFFECT_TYPES);

const BUFF_SPELL_SLUGS = new Set([
  "aid",
  "barkskin",
  "beacon-of-hope",
  "bless",
  "blur",
  "death-ward",
  "enhance-ability",
  "false-life",
  "fly",
  "freedom-of-movement",
  "guidance",
  "haste",
  "heroism",
  "invisibility",
  "longstrider",
  "mage-armor",
  "mirror-image",
  "pass-without-trace",
  "protection-from-energy",
  "protection-from-evil-and-good",
  "resistance",
  "sanctuary",
  "shield",
  "shield-of-faith",
  "stoneskin",
  "true-strike",
]);

const HEAL_KEYWORD_RE =
  /\b(cure|heal|healing|restoration|revivify|regenerate|spare the dying|prayer of healing|mass healing)\b/i;

export interface ResolvedSpellIconMeta {
  school: SpellSchool;
  effect: SpellEffectType;
  schoolLabelEs: string;
}

/**
 * Resolves a deterministic school + effect icon pair for any spell slug in
 * CORE_SPELLS_521 or the SRD catalog, with safe fallbacks so no asset is missing.
 */
export function resolveSpellIconMeta(slug: string): ResolvedSpellIconMeta {
  const normalized = slug.trim().toLowerCase();
  const spec = CORE_SPELLS_521[normalized];
  const srd = getSpell(normalized);

  const rawSchool = srd?.school?.trim().toLowerCase();
  let school: SpellSchool;
  if (rawSchool && VALID_SCHOOLS.has(rawSchool)) {
    school = rawSchool as SpellSchool;
  } else if (spec?.kind === "utility") {
    school = "transmutation";
  } else {
    school = "evocation";
  }

  const rawDamage = (spec?.damageType ?? srd?.damageType ?? "")
    .trim()
    .toLowerCase();
  let effect: SpellEffectType;
  if (rawDamage && VALID_EFFECTS.has(rawDamage)) {
    effect = rawDamage as SpellEffectType;
  } else if (
    spec?.kind === "heal" ||
    (srd && HEAL_KEYWORD_RE.test(srd.name))
  ) {
    effect = "heal";
  } else if (spec?.appliedConditionOnFail) {
    effect = "debuff";
  } else if (BUFF_SPELL_SLUGS.has(normalized) || school === "abjuration") {
    effect = "buff";
  } else if (school === "enchantment" || school === "necromancy") {
    effect = "debuff";
  } else {
    effect = "utility";
  }

  return {
    school,
    effect,
    schoolLabelEs: SPELL_SCHOOL_LABELS_ES[school],
  };
}

export interface SpellIconProps extends SVGProps<SVGSVGElement> {
  slug?: string;
  school?: SpellSchool;
  effect?: SpellEffectType;
  variant?: "school" | "effect";
}

/**
 * Resolves and renders a spell glyph from either an explicit school/effect or a spell slug.
 */
export function SpellIcon({
  slug,
  school,
  effect,
  variant = "school",
  ...props
}: SpellIconProps) {
  const resolved = slug ? resolveSpellIconMeta(slug) : null;
  if (variant === "effect") {
    return (
      <SpellEffectIcon
        effect={effect ?? resolved?.effect ?? "utility"}
        {...props}
      />
    );
  }
  return (
    <SpellSchoolIcon
      school={school ?? resolved?.school ?? "evocation"}
      {...props}
    />
  );
}

/**
 * Icono SVG geométrico minimalista por tipo de efecto o daño del conjuro.
 */
export function SpellEffectIcon({ effect, ...props }: SpellEffectIconProps) {
  return <SpellGlyph paths={EFFECT_PATHS[effect]} {...props} />;
}

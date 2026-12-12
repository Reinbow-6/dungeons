import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

/**
 * Iconos temáticos de datos de juego (Elderberry Inn `dnd5e-icons`, MIT —
 * Anais Lalovi; ver ATTRIBUTION.md). Se sirven desde
 * `/public/icons/elderberry` y se recolorean con `currentColor` vía CSS mask:
 * son siluetas SVG sin fill propio, así que heredan el token del contenedor.
 *
 * Regla de iconografía de la app (DESIGN.md + auditoría 2026-12-05):
 * - lucide-react → chrome de UI (pestañas, botones, herramientas).
 * - Estos iconos → datos de juego: condiciones, tipos de daño, niveles de
 *   conjuro, tipos de acción, clases y conjuros con ilustración propia.
 * - Dados → `DieIcon` geométrico propio; nada los reemplaza.
 *
 * Si un nombre no existe (p. ej. un conjuro sin ilustración), el componente
 * devuelve `null` y el caller debe mostrar su glifo geométrico de fallback
 * (`SpellSchoolIcon` / `SpellEffectIcon`).
 */

const FIXED_ICON_URLS = {
  // Condiciones de estado (SRD 5.2.1)
  blinded: "conditions/blinded.svg",
  charmed: "conditions/charmed.svg",
  deafened: "conditions/deafened.svg",
  "exhaustion-1": "conditions/exhaustion-1.svg",
  "exhaustion-2": "conditions/exhaustion-2.svg",
  "exhaustion-3": "conditions/exhaustion-3.svg",
  "exhaustion-4": "conditions/exhaustion-4.svg",
  "exhaustion-5": "conditions/exhaustion-5.svg",
  "exhaustion-6": "conditions/exhaustion-6.svg",
  frightened: "conditions/frightened.svg",
  grappled: "conditions/grappled.svg",
  incapacitated: "conditions/incapacitated.svg",
  invisible: "conditions/invisible.svg",
  paralyzed: "conditions/paralyzed.svg",
  petrified: "conditions/petrified.svg",
  poisoned: "conditions/poisoned.svg",
  prone: "conditions/prone.svg",
  restrained: "conditions/restrained.svg",
  stunned: "conditions/stunned.svg",
  unconscious: "conditions/unconscious.svg",
  // Tipos de daño (ids SRD)
  acid: "damage/acid.svg",
  bludgeoning: "damage/bludgeoning.svg",
  cold: "damage/cold.svg",
  fire: "damage/fire.svg",
  force: "damage/force.svg",
  lightning: "damage/lightning.svg",
  necrotic: "damage/necrotic.svg",
  piercing: "damage/piercing.svg",
  poison: "damage/poison.svg",
  psychic: "damage/psychic.svg",
  radiant: "damage/radiant.svg",
  slashing: "damage/slashing.svg",
  thunder: "damage/thunder.svg",
  // Niveles de conjuro (0 = truco)
  "level-0": "spell-levels/level-0.svg",
  "level-1": "spell-levels/level-1.svg",
  "level-2": "spell-levels/level-2.svg",
  "level-3": "spell-levels/level-3.svg",
  "level-4": "spell-levels/level-4.svg",
  "level-5": "spell-levels/level-5.svg",
  "level-6": "spell-levels/level-6.svg",
  "level-7": "spell-levels/level-7.svg",
  "level-8": "spell-levels/level-8.svg",
  "level-9": "spell-levels/level-9.svg",
  // Tipos de acción
  action: "actions/action.svg",
  "bonus-action": "actions/bonus-action.svg",
  movement: "actions/movement.svg",
  reaction: "actions/reaction.svg",
  // Clases
  barbarian: "classes/barbarian.svg",
  bard: "classes/bard.svg",
  cleric: "classes/cleric.svg",
  druid: "classes/druid.svg",
  fighter: "classes/fighter.svg",
  monk: "classes/monk.svg",
  paladin: "classes/paladin.svg",
  ranger: "classes/ranger.svg",
  rogue: "classes/rogue.svg",
  sorcerer: "classes/sorcerer.svg",
  warlock: "classes/warlock.svg",
  wizard: "classes/wizard.svg",
} as const;

export type ElderberryIconName =
  | keyof typeof FIXED_ICON_URLS
  | (string & {});

/**
 * Conjuros del SRD con ilustración Elderberry vendored bajo
 * `/public/icons/elderberry/spells/<slug>.svg`. Cualquier otro slug del
 * catálogo debe caer al glifo escuela+efecto.
 */
const ELDERBERRY_SPELLS: ReadonlySet<string> = new Set([
  "burning-hands",
  "chill-touch",
  "cure-wounds",
  "detect-magic",
  "eldritch-blast",
  "faerie-fire",
  "guiding-bolt",
  "healing-word",
  "hellish-rebuke",
  "inflict-wounds",
  "magic-missile",
  "sacred-flame",
  "scorching-ray",
]);

/** Resuelve la URL pública del icono o `null` si no existe. */
export function elderberryIconUrl(name: string): string | null {
  const fixed = (FIXED_ICON_URLS as Record<string, string>)[name];
  if (fixed) {
    return `/icons/elderberry/${fixed}`;
  }
  if (ELDERBERRY_SPELLS.has(name)) {
    return `/icons/elderberry/spells/${name}.svg`;
  }
  return null;
}

export function hasElderberrySpellIcon(slug: string): boolean {
  return ELDERBERRY_SPELLS.has(slug);
}

export interface ElderberryIconProps {
  /** Nombre canónico (id de condición/daño, `level-N`, clase EN, slug de conjuro). */
  name: ElderberryIconName;
  className?: string;
  style?: CSSProperties;
}

/**
 * Silueta Elderberry recoloreada con `currentColor`. Devuelve `null` si el
 * nombre no tiene asset: renderizala junto a un fallback que ya exista.
 */
export function ElderberryIcon({ name, className, style }: ElderberryIconProps) {
  const url = elderberryIconUrl(name);
  if (!url) return null;

  const maskStyle: CSSProperties = {
    maskImage: `url("${url}")`,
    maskSize: "contain",
    maskRepeat: "no-repeat",
    maskPosition: "center",
    WebkitMaskImage: `url("${url}")`,
    WebkitMaskSize: "contain",
    WebkitMaskRepeat: "no-repeat",
    WebkitMaskPosition: "center",
    ...style,
  };

  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-4 shrink-0 bg-current", className)}
      style={maskStyle}
    />
  );
}

const CLASS_ICON_BY_NAME_ES: ReadonlyArray<readonly [string, string]> = [
  ["barbaro", "barbarian"],
  ["barbara", "barbarian"],
  ["bardo", "bard"],
  ["barda", "bard"],
  ["clerigo", "cleric"],
  ["cleriga", "cleric"],
  ["druida", "druid"],
  ["guerrero", "fighter"],
  ["guerrera", "fighter"],
  ["monje", "monk"],
  ["monja", "monk"],
  ["paladin", "paladin"],
  ["explorador", "ranger"],
  ["exploradora", "ranger"],
  ["picaro", "rogue"],
  ["picara", "rogue"],
  ["hechicero", "sorcerer"],
  ["hechicera", "sorcerer"],
  ["brujo", "warlock"],
  ["bruja", "warlock"],
  ["mago", "wizard"],
];

function stripAccents(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

/**
 * Icono de clase a partir del nombre ES de `CharacterPreset.className`
 * ("Guerrera" → "fighter"). `null` si no mapea.
 */
export function elderberryClassIcon(classNameEs: string): string | null {
  const key = stripAccents(classNameEs);
  for (const [es, icon] of CLASS_ICON_BY_NAME_ES) {
    if (key === es) return icon;
  }
  return null;
}

/**
 * Icono de condición a partir del id crudo del SRD ("poisoned" → "poisoned").
 * Devuelve `null` para ids desconocidos; el agotamiento se resuelve aparte
 * con `elderberryExhaustionIcon(level)`.
 */
export function elderberryConditionIcon(conditionId: string): string | null {
  if (conditionId === "exhaustion") return null;
  return elderberryIconUrl(conditionId) ? conditionId : null;
}

/** Icono de agotamiento por nivel (1–6, clamp defensivo). */
export function elderberryExhaustionIcon(level: number): string {
  const clamped = Math.min(6, Math.max(1, Math.round(level)));
  return `exhaustion-${clamped}`;
}

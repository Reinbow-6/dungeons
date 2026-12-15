"use client";

import {
  CORE_SPELLS_521,
  type Ability,
  type CombatActionCost,
} from "@dungeons/rules";
import { getSpell, spellDisplayName } from "@dungeons/srd";
import * as React from "react";

import {
  ElderberryIcon,
  hasElderberrySpellIcon,
} from "@/components/game/elderberry-icon";
import {
  resolveSpellIconMeta,
  SpellSchoolIcon,
  type SpellSchool,
} from "@/components/game/spell-icons";
import { cn, formatFeetAsMeters } from "@/lib/utils";

const ABILITY_SHORT_ES: Record<Ability, string> = {
  str: "FUE",
  dex: "DES",
  con: "CON",
  int: "INT",
  wis: "SAB",
  cha: "CAR",
};

const DAMAGE_LABEL_ES: Record<string, string> = {
  acid: "ácido",
  bludgeoning: "contundente",
  cold: "frío",
  fire: "fuego",
  force: "fuerza",
  lightning: "relámpago",
  necrotic: "necrótico",
  piercing: "perforante",
  poison: "veneno",
  psychic: "psíquico",
  radiant: "radiante",
  slashing: "cortante",
  thunder: "trueno",
};

const ELDERBERRY_DAMAGE_ICONS = new Set([
  "acid",
  "bludgeoning",
  "cold",
  "fire",
  "force",
  "lightning",
  "necrotic",
  "piercing",
  "poison",
  "psychic",
  "radiant",
  "slashing",
  "thunder",
]);

export type SpellCastingCost = "action" | "bonus_action" | "reaction";

export interface SpellDisplayMeta {
  slug: string;
  nameEs: string;
  level: number;
  school: SpellSchool;
  schoolLabelEs: string;
  castingCost: SpellCastingCost;
  castingTimeLabelEs: string;
  castingActionIcon: "action" | "bonus-action" | "reaction" | null;
  rangeLabelEs: string;
  durationLabelEs: string;
  mechanicsEs: string | null;
  damageIcon: string | null;
  descriptionEs: string;
  upcastEs: string | null;
}

function formatCastingTime(
  rawCastingTime: string | undefined,
  coreCost: CombatActionCost | undefined,
): {
  cost: SpellCastingCost;
  labelEs: string;
  actionIcon: "action" | "bonus-action" | "reaction" | null;
} {
  const raw = (rawCastingTime ?? "").trim();
  const lower = raw.toLowerCase();

  if (coreCost === "bonus_action" || lower.startsWith("bonus action")) {
    return {
      cost: "bonus_action",
      labelEs: "1 adicional",
      actionIcon: "bonus-action",
    };
  }
  if (coreCost === "reaction" || lower.startsWith("reaction")) {
    return {
      cost: "reaction",
      labelEs: "1 reacción",
      actionIcon: "reaction",
    };
  }
  if (lower.startsWith("action") || !raw) {
    return {
      cost: "action",
      labelEs: "1 acción",
      actionIcon: "action",
    };
  }

  const normalized = raw
    .replace(/\bminutes?\b/gi, "min")
    .replace(/\bhours?\b/gi, "h");
  return {
    cost: "action",
    labelEs: normalized,
    actionIcon: null,
  };
}

function formatSpellRange(rawRange: string | undefined): string {
  const cleaned = (rawRange ?? "")
    .replace(/\s*Component:.*$/i, "")
    .trim();
  if (!cleaned) return "—";
  const lower = cleaned.toLowerCase();
  if (lower === "touch") return "Toque";
  if (lower === "self") return "Personal";
  if (lower === "sight") return "Vista";
  if (lower === "special") return "Especial";
  if (lower === "unlimited") return "Ilimitado";

  const feetMatch = /^(\d+)\s*feet$/i.exec(cleaned);
  if (feetMatch) {
    return formatFeetAsMeters(Number(feetMatch[1]));
  }
  const milesMatch = /^(\d+)\s*miles?$/i.exec(cleaned);
  if (milesMatch) {
    const miles = Number(milesMatch[1]);
    return `${miles} ${miles === 1 ? "milla" : "millas"}`;
  }
  return cleaned;
}

function formatSpellDuration(
  rawDuration: string | undefined,
  concentration: boolean,
): string {
  const raw = (rawDuration ?? "").trim();
  if (!raw) return concentration ? "Conc." : "Instantánea";
  const lower = raw.toLowerCase();
  let label = raw;
  if (lower === "instantaneous") {
    label = "Instantánea";
  } else if (lower === "until dispelled") {
    label = "Hasta disipar";
  } else if (lower === "until dispelled or triggered") {
    label = "Hasta activar";
  } else if (lower === "special") {
    label = "Especial";
  } else {
    label = raw
      .replace(/^up to\s+/i, "")
      .replace(/\brounds?\b/gi, (m) => (m.endsWith("s") ? "rondas" : "ronda"))
      .replace(/\bminutes?\b/gi, "min")
      .replace(/\bhours?\b/gi, "h")
      .replace(/\bdays?\b/gi, (m) => (m.endsWith("s") ? "días" : "día"));
  }
  return concentration ? `${label} · Conc.` : label;
}

function buildMechanicsSummary(slug: string): {
  mechanicsEs: string | null;
  damageIcon: string | null;
} {
  const core = CORE_SPELLS_521[slug];
  const srd = getSpell(slug);

  const rawDamageType = (core?.damageType ?? srd?.damageType ?? "")
    .trim()
    .toLowerCase();
  const dmgLabel = DAMAGE_LABEL_ES[rawDamageType] ?? rawDamageType;
  const damageIcon = ELDERBERRY_DAMAGE_ICONS.has(rawDamageType)
    ? rawDamageType
    : null;

  if (core) {
    const parts: string[] = [];
    if (core.kind === "attack") parts.push("Ataque");
    else if (core.kind === "save" && core.saveAbility) {
      parts.push(`Salv. ${ABILITY_SHORT_ES[core.saveAbility]}`);
    } else if (core.kind === "heal") {
      parts.push("Curación");
    }

    if (core.baseDice) {
      const proj =
        core.baseProjectiles && core.baseProjectiles > 1
          ? `${core.baseProjectiles}×${core.baseDice}`
          : core.baseDice;
      const modSuffix = core.addsSpellMod ? " + mod." : "";
      const dmgSuffix =
        core.kind !== "heal" && dmgLabel ? ` ${dmgLabel}` : "";
      parts.push(`${proj}${modSuffix}${dmgSuffix}`);
    } else if (core.flatBonus) {
      parts.push(`+${core.flatBonus} PG`);
    }

    return {
      mechanicsEs: parts.length > 0 ? parts.join(" · ") : null,
      damageIcon,
    };
  }

  if (srd) {
    const parts: string[] = [];
    if (srd.attackType) parts.push("Ataque");
    const baseLevelDice =
      srd.damageAtSlotLevel?.[String(srd.level)] ??
      (srd.damageAtSlotLevel ? Object.values(srd.damageAtSlotLevel)[0] : null);
    if (baseLevelDice) {
      parts.push(dmgLabel ? `${baseLevelDice} ${dmgLabel}` : baseLevelDice);
    } else if (dmgLabel) {
      parts.push(`Daño ${dmgLabel}`);
    }
    return {
      mechanicsEs: parts.length > 0 ? parts.join(" · ") : null,
      damageIcon,
    };
  }

  return { mechanicsEs: null, damageIcon: null };
}

function buildUpcastEs(slug: string): string | null {
  const core = CORE_SPELLS_521[slug];
  if (!core) return null;
  if (core.cantripScales) {
    return "El daño escala en niveles 5, 11 y 17.";
  }
  if (core.projectilesPerUpcast && core.baseDice) {
    return `+${core.projectilesPerUpcast} proyectil (${core.baseDice}) por cada nivel de espacio superior.`;
  }
  if (core.upcastDicePerLevel) {
    const dmg = core.damageType
      ? ` ${DAMAGE_LABEL_ES[core.damageType] ?? core.damageType}`
      : "";
    return `+${core.upcastDicePerLevel}${dmg} por cada nivel de espacio superior a ${core.level}.`;
  }
  return null;
}

export function getSpellDisplayMeta(slug: string): SpellDisplayMeta {
  const normalized = slug.trim().toLowerCase();
  const core = CORE_SPELLS_521[normalized];
  const srd = getSpell(normalized);
  const iconMeta = resolveSpellIconMeta(normalized);

  const level = core?.level ?? srd?.level ?? 0;
  const casting = formatCastingTime(srd?.castingTime, core?.castingAction);
  const concentration = core?.concentration ?? srd?.concentration ?? false;
  const { mechanicsEs, damageIcon } = buildMechanicsSummary(normalized);

  return {
    slug: normalized,
    nameEs: spellDisplayName(normalized),
    level,
    school: iconMeta.school,
    schoolLabelEs: iconMeta.schoolLabelEs,
    castingCost: casting.cost,
    castingTimeLabelEs: casting.labelEs,
    castingActionIcon: casting.actionIcon,
    rangeLabelEs: formatSpellRange(srd?.range),
    durationLabelEs: formatSpellDuration(srd?.duration, concentration),
    mechanicsEs,
    damageIcon,
    descriptionEs:
      core?.summaryEs ??
      srd?.descriptionEs ??
      "Conjuro sin descripción detallada.",
    upcastEs: buildUpcastEs(normalized),
  };
}

export interface SpellCardProps {
  slug: string;
  selected?: boolean;
  disabled?: boolean;
  className?: string;
  footer?: React.ReactNode;
}

/**
 * Tarjeta compacta de conjuro sin banner, con iconografía Elderberry / glifo de
 * escuela. Reutilizada en Paso 3 del creador, Ficha extendida y Popover lateral.
 */
export function SpellCard({
  slug,
  selected = false,
  disabled = false,
  className,
  footer,
}: SpellCardProps) {
  const meta = getSpellDisplayMeta(slug);
  const levelIconName = `level-${Math.min(9, Math.max(0, meta.level))}`;
  const hasOwnIcon = hasElderberrySpellIcon(meta.slug);

  return (
    <article
      className={cn(
        "flex w-full flex-col rounded-none border bg-popover text-popover-foreground",
        selected
          ? "border-dice/60 border-l-2 border-l-dice bg-dice/[0.06]"
          : "border-border",
        disabled && "opacity-60",
        className,
      )}
    >
      <div className="flex items-center gap-2.5 border-b border-border bg-secondary/50 px-2.5 py-2">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-none border border-dice/40 bg-dice/10 text-dice">
          {hasOwnIcon ? (
            <ElderberryIcon name={meta.slug} className="size-4" />
          ) : (
            <SpellSchoolIcon school={meta.school} className="size-4" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <ElderberryIcon
              name={levelIconName}
              className="size-3 text-dice"
            />
            <span>
              {meta.level === 0 ? "Truco" : `Nv. ${meta.level}`} ·{" "}
              {meta.schoolLabelEs}
            </span>
          </div>
          <h4 className="truncate font-serif text-sm font-semibold tracking-tight text-foreground">
            {meta.nameEs}
          </h4>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-2.5">
        <div className="grid grid-cols-3 border border-border bg-background">
          <div className="min-w-0 border-r border-border px-2 py-1">
            <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Lanzam.
            </div>
            <div className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-semibold text-foreground">
              {meta.castingActionIcon && (
                <ElderberryIcon
                  name={meta.castingActionIcon}
                  className="size-3 shrink-0 text-primary"
                />
              )}
              <span className="truncate">{meta.castingTimeLabelEs}</span>
            </div>
          </div>
          <div className="min-w-0 border-r border-border px-2 py-1">
            <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Alcance
            </div>
            <div className="mt-0.5 truncate text-[11px] font-semibold text-foreground">
              {meta.rangeLabelEs}
            </div>
          </div>
          <div className="min-w-0 px-2 py-1">
            <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Duración
            </div>
            <div className="mt-0.5 truncate text-[11px] font-semibold text-foreground">
              {meta.durationLabelEs}
            </div>
          </div>
        </div>

        {meta.mechanicsEs && (
          <div className="flex items-center justify-between gap-2 border border-dice/35 bg-dice/10 px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-foreground">
            <span className="truncate">{meta.mechanicsEs}</span>
            {meta.damageIcon && (
              <ElderberryIcon
                name={meta.damageIcon}
                className="size-3.5 shrink-0 text-dice"
              />
            )}
          </div>
        )}

        <p className="line-clamp-3 text-xs leading-snug text-foreground/90">
          {meta.descriptionEs}
        </p>

        {meta.upcastEs && (
          <div className="border-l-2 border-l-primary bg-background px-2 py-1 text-[11px] leading-snug text-muted-foreground">
            <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-foreground">
              A niveles superiores
            </span>
            {meta.upcastEs}
          </div>
        )}
      </div>

      {footer && (
        <div className="flex items-center justify-between gap-2 border-t border-border bg-background px-2.5 py-2">
          {footer}
        </div>
      )}
    </article>
  );
}

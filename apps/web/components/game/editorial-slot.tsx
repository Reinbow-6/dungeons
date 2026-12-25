import { UserIcon } from "lucide-react";
import type * as React from "react";

import {
  ElderberryIcon,
  elderberryClassIcon,
} from "@/components/game/elderberry-icon";
import { cn } from "@/lib/utils";

const EXTRA_CLASS_ICONS_EN: Readonly<Record<string, string>> = {
  barbarian: "barbarian",
  bard: "bard",
  cleric: "cleric",
  druid: "druid",
  fighter: "fighter",
  monk: "monk",
  paladin: "paladin",
  ranger: "ranger",
  rogue: "rogue",
  sorcerer: "sorcerer",
  warlock: "warlock",
  wizard: "wizard",
};

/** Resuelve el slug Elderberry para nombres de clase en ES o EN. */
export function resolveClassIconSlug(className?: string): string | null {
  if (!className) return null;
  const fromEs = elderberryClassIcon(className);
  if (fromEs) return fromEs;
  return EXTRA_CLASS_ICONS_EN[className.trim().toLowerCase()] ?? null;
}

/**
 * Placa editorial 16:10 reservada para futuro key art de portada.
 * No carga ningún asset de `apps/web/public/assets/`.
 */
export function EditorialHeroPlate({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "editorial-slot flex aspect-[16/10] flex-col justify-between border border-border p-5 sm:p-6 lg:aspect-auto lg:h-full lg:min-h-[360px]",
        className,
      )}
    >
      <svg
        viewBox="0 0 600 320"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full text-foreground opacity-[0.14]"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.9"
      >
        <circle cx="300" cy="150" r="118" strokeDasharray="3 5" />
        <circle cx="300" cy="150" r="82" />
        <path d="M120 265 Q300 120 480 265" strokeOpacity="0.7" />
        <path d="M225 270 L225 145 Q300 72 375 145 L375 270" />
        <line x1="60" y1="270" x2="540" y2="270" />
        <line
          x1="300"
          y1="18"
          x2="300"
          y2="270"
          strokeOpacity="0.4"
          strokeDasharray="2 6"
        />
        <path d="M292 48 L300 28 L308 48 Z" fill="currentColor" fillOpacity="0.35" />
        <polygon points="300,115 322,150 300,185 278,150" />
      </svg>

      <div className="relative z-10 flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          SRD 5.2.1 · Mesa de campaña
        </span>
      </div>

      <div className="relative z-10 max-w-md pt-6 text-left">
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Dungeons
        </h1>
        <p className="mt-2 font-serif text-base leading-relaxed text-muted-foreground">
          Crónicas de rol guiadas por un Dungeon Master con reglas deterministas.
          Explorá, combatí sobre grilla táctica y dejá rastro en tu diario.
        </p>
      </div>
    </div>
  );
}

/**
 * Marco editorial 4:5 provisional listo para recibir retratos definitivos.
 * Muestra la silueta Elderberry de la clase sin depender de `public/assets/`.
 */
export function EditorialPortraitSlot({
  className,
  characterClass,
  label,
  compact = false,
  level,
  rimColor,
}: {
  className?: string;
  characterClass?: string;
  label?: string;
  compact?: boolean;
  level?: number;
  rimColor?: string;
}) {
  const slug = resolveClassIconSlug(characterClass);
  const slotStyle = rimColor
    ? ({
        background: `radial-gradient(ellipse 85% 65% at 78% 18%, color-mix(in oklch, ${rimColor} 22%, transparent), transparent 68%), linear-gradient(165deg, var(--muted) 0%, var(--card) 58%, color-mix(in oklch, var(--primary) 10%, var(--card)) 100%)`,
      } as React.CSSProperties)
    : undefined;

  return (
    <div
      aria-hidden="true"
      style={slotStyle}
      className={cn(
        "editorial-slot flex aspect-[4/5] flex-col items-center justify-center border border-border text-primary/80",
        compact ? "w-14 shrink-0" : "w-full",
        className,
      )}
    >
      <div
        className={cn(
          "relative z-10 flex flex-col items-center gap-1.5 px-2 text-center",
          !compact && typeof level === "number" && "pb-3.5",
        )}
      >
        {slug ? (
          <ElderberryIcon
            name={slug}
            className={compact ? "size-7" : "size-10"}
          />
        ) : (
          <UserIcon className={compact ? "size-6" : "size-9"} strokeWidth={1.3} />
        )}
        {!compact && label && (
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            {label}
          </span>
        )}
      </div>
      {typeof level === "number" && (
        <span
          className={cn(
            "absolute right-0 bottom-0 z-10 border-t border-l border-border bg-background/95 font-mono font-bold text-primary tabular-nums",
            compact ? "px-1 py-0 text-[10px] leading-tight" : "px-1.5 py-0.5 text-[10px]",
          )}
        >
          NV.{level}
        </span>
      )}
    </div>
  );
}

"use client";

import { Popover } from "@base-ui/react/popover";
import { CORE_SPELLS_521, type Skill } from "@dungeons/rules";
import { getSpell, spellDisplayName } from "@dungeons/srd";
import * as React from "react";

import {
  ElderberryIcon,
  hasElderberrySpellIcon,
} from "@/components/game/elderberry-icon";
import { SpellCard } from "@/components/game/spell-card";
import {
  resolveSpellIconMeta,
  SpellSchoolIcon,
} from "@/components/game/spell-icons";
import { formatInlineSpellMarkdown } from "@/lib/game/chat-helpers";
import { cn } from "@/lib/utils";

export type DiarioSubTab = "diario" | "log";

export interface EconomyActionPayload {
  action: "buy" | "sell" | "equip" | "unequip" | "transfer";
  actorId: string;
  itemId?: string;
  itemName?: string;
  quantity?: number;
  unitPriceGold?: number;
  unitPrice?: number;
  merchantName?: string;
  targetActorId?: string;
  amount?: number;
  goldDelta?: number;
  reason?: string;
}

export const DISPLAY_SKILLS: Array<{ key: Skill; label: string }> = [
  { key: "perception", label: "Percepción" },
  { key: "investigation", label: "Investigación" },
  { key: "stealth", label: "Sigilo" },
  { key: "persuasion", label: "Persuasión" },
  { key: "deception", label: "Engaño" },
  { key: "intimidation", label: "Intimidación" },
  { key: "insight", label: "Perspicacia" },
  { key: "athletics", label: "Atletismo" },
  { key: "survival", label: "Supervivencia" },
  { key: "arcana", label: "Arcano" },
  { key: "medicine", label: "Medicina" },
];

export function getHpBarColor(current: number, max: number): string {
  if (current <= 0) return "bg-destructive";
  const ratio = max > 0 ? current / max : 0;
  if (ratio > 0.5) return "bg-success";
  if (ratio > 0.25) return "bg-primary";
  return "bg-destructive";
}

export function SidebarSpellTile({
  slug,
  actorName,
  disabled,
  canInsert,
  onInsert,
}: {
  slug: string;
  actorName: string;
  disabled: boolean;
  canInsert: boolean;
  onInsert: (inlineMarkdown: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const closeTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  React.useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => setOpen(false), 110);
  };

  const spec = CORE_SPELLS_521[slug];
  const srdSpell = getSpell(slug);
  const label = spellDisplayName(slug);
  const spellLvl = spec?.level ?? srdSpell?.level ?? 0;
  const isCantrip = spellLvl === 0;
  const iconMeta = resolveSpellIconMeta(slug);
  const inlineSpell = formatInlineSpellMarkdown(label);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div
        className="relative"
        onMouseEnter={() => {
          clearCloseTimer();
          setOpen(true);
        }}
        onMouseLeave={scheduleClose}
      >
        <Popover.Trigger
          nativeButton={false}
          render={
            <div className="relative flex w-full">
              <button
                type="button"
                disabled={disabled || !canInsert}
                onClick={(e) => {
                  e.stopPropagation();
                  onInsert(inlineSpell);
                }}
                title={
                  disabled
                    ? `${actorName} está inconsciente o muerto y no puede lanzar conjuros.`
                    : `${label} (${iconMeta.schoolLabelEs}) · Insertar en el chat`
                }
                className="relative flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-none border border-dice/30 bg-background/85 p-2 pt-3 text-center transition-colors hover:border-dice disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span className="absolute right-0 top-0 border-l border-b border-dice/30 bg-dice/10 px-1 font-mono text-[10px] tabular-nums text-dice">
                  {isCantrip ? "T" : `N${spellLvl}`}
                </span>
                {hasElderberrySpellIcon(slug) ? (
                  <ElderberryIcon name={slug} className="size-5 text-dice" />
                ) : (
                  <SpellSchoolIcon
                    school={iconMeta.school}
                    className="size-5 text-dice"
                  />
                )}
                <span className="line-clamp-2 text-[10px] leading-tight text-foreground">
                  {label}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Ver detalles de ${label}`}
                aria-expanded={open}
                onClick={(e) => {
                  e.stopPropagation();
                  clearCloseTimer();
                  setOpen((prev) => !prev);
                }}
                className={cn(
                  "absolute left-0 top-0 flex size-5 items-center justify-center border-r border-b border-dice/30 font-mono text-[10px] font-semibold transition-colors md:opacity-70 md:hover:opacity-100",
                  open
                    ? "bg-primary text-primary-foreground opacity-100"
                    : "bg-background/90 text-muted-foreground hover:text-foreground",
                )}
              >
                ?
              </button>
            </div>
          }
        />
      </div>

      <Popover.Portal>
        <Popover.Positioner
          side="left"
          align="center"
          sideOffset={8}
          className="isolate z-50"
        >
          <Popover.Popup
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleClose}
            className="w-72 origin-(--transform-origin) rounded-none shadow-lg outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
          >
            <SpellCard slug={slug} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

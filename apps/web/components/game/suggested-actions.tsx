"use client";

import {
  getCheckModifier,
  type Character,
  type RulesetProfile,
  type Skill,
} from "@dungeons/rules";
import * as React from "react";

import type { SuggestedActionItem } from "@/agent/types";
import { usePlaySound } from "@/components/ui/sensory-ui/config/use-play-sound";

const LABEL_TO_SKILL: Record<string, Skill> = {
  acrobacias: "acrobatics",
  "trato con animales": "animal_handling",
  arcano: "arcana",
  arcanos: "arcana",
  atletismo: "athletics",
  engano: "deception",
  historia: "history",
  perspicacia: "insight",
  intimidacion: "intimidation",
  investigacion: "investigation",
  medicina: "medicine",
  naturaleza: "nature",
  percepcion: "perception",
  interpretacion: "performance",
  persuasion: "persuasion",
  religion: "religion",
  "juego de manos": "sleight_of_hand",
  sigilo: "stealth",
  supervivencia: "survival",
};

function resolveSkillModifierText(
  label: string,
  char?: Character | null,
  ruleset: RulesetProfile = "5e-full",
): string | null {
  if (!char) return null;
  const norm = label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  const skillKey = LABEL_TO_SKILL[norm];
  if (!skillKey) return null;
  const mod = getCheckModifier(char, skillKey, ruleset).totalMod;
  return mod >= 0 ? `+${mod}` : String(mod);
}

export function SuggestedActions({
  actions,
  activeChar,
  ruleset = "5e-full",
  disabled = false,
  onSelect,
}: {
  actions: readonly SuggestedActionItem[];
  activeChar?: Character | null;
  ruleset?: RulesetProfile;
  disabled?: boolean;
  onSelect: (prompt: string) => void;
}) {
  const { play } = usePlaySound({ sound: "interaction.confirm" });
  const onSelectRef = React.useRef(onSelect);
  const playRef = React.useRef(play);
  const actionsRef = React.useRef(actions);
  const disabledRef = React.useRef(disabled);

  React.useEffect(() => {
    onSelectRef.current = onSelect;
    playRef.current = play;
    actionsRef.current = actions;
    disabledRef.current = disabled;
  }, [onSelect, play, actions, disabled]);

  React.useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (disabledRef.current) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const index = Number.parseInt(event.key, 10) - 1;
      if (
        Number.isInteger(index) &&
        index >= 0 &&
        index < actionsRef.current.length
      ) {
        const chosen = actionsRef.current[index];
        if (chosen) {
          event.preventDefault();
          playRef.current();
          onSelectRef.current(chosen.label);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  if (actions.length === 0) return null;

  return (
    <div
      className="mt-3 flex flex-col gap-1.5"
      aria-label="Acciones sugeridas para este turno"
    >
      {actions.map((action, idx) => {
        const modText = resolveSkillModifierText(
          action.skill,
          activeChar,
          ruleset,
        );
        return (
          <button
            key={`${idx}-${action.skill}-${action.label.slice(0, 24)}`}
            type="button"
            disabled={disabled}
            onClick={() => {
              play();
              onSelect(action.label);
            }}
            className="group flex min-h-10 w-full items-start gap-2.5 rounded-none border border-border border-l-2 border-l-border bg-card px-3 py-2 text-left transition-colors duration-150 hover:border-primary/40 hover:border-l-primary hover:bg-primary/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 dark:hover:bg-primary/[0.14]"
          >
            <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-none border border-border bg-background font-mono text-[10px] font-semibold tabular-nums text-muted-foreground transition-colors group-hover:border-primary/60 group-hover:text-primary">
              {idx + 1}
            </span>
            <span className="text-sm leading-snug">
              <span className="mr-2 font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                {action.skill}
                {modText ? (
                  <span className="ml-1 font-mono text-[11px] tabular-nums">
                    {modText}
                  </span>
                ) : null}
              </span>
              <span className="text-foreground">{action.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

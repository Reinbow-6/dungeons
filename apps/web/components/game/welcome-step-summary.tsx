"use client";

import { CLASS_PROGRESSION_SPECS, SPECIES_SPECS } from "@dungeons/rules";
import { ArrowLeftIcon, CompassIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { AdventurePackSummary } from "@/lib/game/adventure-packs";
import {
  isPresetPartyMember,
  type CharacterPresetInfo,
  type PartyMemberSpec,
} from "@/lib/game/presets";

export function WelcomeStepSummary({
  selectedPack,
  mode,
  validParty,
  presets,
  launching,
  disabled,
  onGoToStep,
  onLaunch,
}: {
  selectedPack?: AdventurePackSummary;
  mode: "digital" | "hybrid";
  validParty: readonly PartyMemberSpec[];
  presets: readonly CharacterPresetInfo[];
  launching: boolean;
  disabled: boolean;
  onGoToStep: (step: 1 | 2 | 3 | 4) => void;
  onLaunch: () => void;
}) {
  return (
    <section
      aria-label="Resumen y confirmación final"
      className="flex w-full max-w-2xl flex-col gap-4 rounded-none border border-border bg-card p-4 sm:p-5"
    >
      <div className="border-b border-border pb-3">
        <h2 className="font-serif text-lg font-semibold text-foreground">
          Resumen y confirmación final
        </h2>
        <p className="text-[11px] text-muted-foreground">
          Revisá tu configuración antes de abrir la primera escena.
        </p>
      </div>

      <div className="flex flex-col divide-y divide-border rounded-none border border-border bg-background/60">
        <div className="flex items-start justify-between gap-3 px-3 py-2.5">
          <div className="min-w-0">
            <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              Módulo de aventura
            </span>
            <span className="mt-0.5 block font-serif text-sm font-semibold text-foreground">
              {selectedPack?.titleEs ?? "Aventura seleccionada"}
            </span>
            {selectedPack?.subtitleEs && (
              <span className="mt-0.5 block text-[11px] text-muted-foreground">
                {selectedPack.subtitleEs}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onGoToStep(2)}
            className="shrink-0 text-[11px] font-medium text-primary underline underline-offset-2 hover:opacity-80"
          >
            Cambiar
          </button>
        </div>

        <div className="flex items-start justify-between gap-3 px-3 py-2.5">
          <div>
            <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              Modo de dados
            </span>
            <span className="mt-0.5 block text-xs font-medium text-foreground">
              {mode === "hybrid"
                ? "Manual (dados físicos en mesa)"
                : "Auto (tiradas automáticas en el motor)"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onGoToStep(2)}
            className="shrink-0 text-[11px] font-medium text-primary underline underline-offset-2 hover:opacity-80"
          >
            Cambiar
          </button>
        </div>

        <div className="flex items-start justify-between gap-3 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              Grupo ({validParty.length}{" "}
              {validParty.length === 1 ? "héroe" : "héroes"})
            </span>
            <ul className="mt-1 flex flex-col gap-1">
              {validParty.map((member, idx) => {
                if (isPresetPartyMember(member)) {
                  const preset = presets.find((p) => p.id === member.presetId);
                  return (
                    <li
                      key={member.presetId}
                      className="flex flex-wrap items-center gap-1.5 text-xs text-foreground"
                    >
                      <span className="rounded-none border border-primary/40 bg-primary/10 px-1 font-mono text-[10px] font-semibold text-primary">
                        J{idx + 1}
                      </span>
                      <span className="font-medium">
                        {preset?.name ?? member.presetId}
                      </span>
                      {preset?.className && (
                        <span className="text-[11px] text-muted-foreground">
                          · {preset.className}
                        </span>
                      )}
                      {member.playerName?.trim() && (
                        <span className="text-[11px] text-muted-foreground">
                          ({member.playerName.trim()})
                        </span>
                      )}
                    </li>
                  );
                }

                if ("character" in member) {
                  const ch = member.character;
                  const pName =
                    member.playerName?.trim() || ch.playerName?.trim();
                  return (
                    <li
                      key={`sum-lib-${ch.id}-${idx}`}
                      className="flex flex-wrap items-center gap-1.5 text-xs text-foreground"
                    >
                      <span className="rounded-none border border-primary/40 bg-primary/10 px-1 font-mono text-[10px] font-semibold text-primary">
                        J{idx + 1}
                      </span>
                      <span className="font-medium">{ch.name}</span>
                      <span className="text-[11px] text-muted-foreground">
                        · {ch.species} · {ch.className} Nv. {ch.level}
                      </span>
                      <span className="rounded-none border border-primary/35 bg-primary/10 px-1 py-0.5 font-mono text-[10px] text-primary">
                        Biblioteca
                      </span>
                      {pName && (
                        <span className="text-[11px] text-muted-foreground">
                          ({pName})
                        </span>
                      )}
                    </li>
                  );
                }

                const speciesName =
                  SPECIES_SPECS[member.custom.speciesId]?.nameEs ??
                  member.custom.speciesId;
                const className =
                  CLASS_PROGRESSION_SPECS[member.custom.classId]?.nameEs ??
                  member.custom.classId;
                const pName =
                  member.playerName?.trim() || member.custom.playerName?.trim();
                return (
                  <li
                    key={member.custom.id ?? `custom-${idx}`}
                    className="flex flex-wrap items-center gap-1.5 text-xs text-foreground"
                  >
                    <span className="rounded-none border border-primary/40 bg-primary/10 px-1 font-mono text-[10px] font-semibold text-primary">
                      J{idx + 1}
                    </span>
                    <span className="font-medium">{member.custom.name}</span>
                    <span className="text-[11px] text-muted-foreground">
                      · {speciesName} · {className}
                    </span>
                    <span className="rounded-none border border-primary/35 bg-primary/10 px-1 py-0.5 font-mono text-[10px] text-primary">
                      Propio
                    </span>
                    {pName && (
                      <span className="text-[11px] text-muted-foreground">
                        ({pName})
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
          <button
            type="button"
            onClick={() => onGoToStep(3)}
            className="shrink-0 text-[11px] font-medium text-primary underline underline-offset-2 hover:opacity-80"
          >
            Cambiar
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-none"
          disabled={launching || disabled}
          onClick={() => onGoToStep(3)}
        >
          <ArrowLeftIcon className="size-3.5" />
          Anterior
        </Button>
        <Button
          type="button"
          size="sm"
          className="rounded-none"
          disabled={launching || disabled || validParty.length === 0}
          onClick={onLaunch}
        >
          <CompassIcon className="size-3.5" />
          {launching ? "Abriendo crónica…" : "Comenzar campaña"}
        </Button>
      </div>
    </section>
  );
}

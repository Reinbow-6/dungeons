"use client";

import {
  ArrowLeftIcon,
  ArrowRightIcon,
  DicesIcon,
  LibraryIcon,
  UploadIcon,
} from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { AdventurePackSummary } from "@/lib/game/adventure-packs";
import { cn } from "@/lib/utils";

export function WelcomeStepAdventure({
  adventurePacks,
  effectiveAdventureId,
  mode,
  disabled,
  importingPack,
  importFeedback,
  hasImportPack,
  fileInputRef,
  onSelectAdventure,
  onOpenLibrary,
  onFileChange,
  onChangeMode,
  onBack,
  onNext,
}: {
  adventurePacks: readonly AdventurePackSummary[];
  effectiveAdventureId: string;
  mode: "digital" | "hybrid";
  disabled: boolean;
  importingPack: boolean;
  importFeedback: { ok: boolean; text: string } | null;
  hasImportPack: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onSelectAdventure?: (adventureId: string) => void;
  onOpenLibrary?: (tab?: "characters" | "packs") => void;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onChangeMode: (nextMode: "digital" | "hybrid") => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const { playSound } = useSensoryUI();

  return (
    <section
      aria-label="Selección de módulo y modo de mesa"
      className="flex w-full max-w-2xl flex-col gap-4 rounded-none border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h2 className="font-serif text-lg font-semibold text-foreground">
            Elegí tu aventura
          </h2>
          <p className="text-[11px] text-muted-foreground">
            Seleccioná un módulo disponible o importá tu propio archivo JSON.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenLibrary && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={() => {
                playSound("overlay.open");
                onOpenLibrary("packs");
              }}
              className="rounded-none"
            >
              <LibraryIcon className="size-3" />
              <span>Biblioteca</span>
            </Button>
          )}
          {hasImportPack && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={onFileChange}
              />
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={importingPack || disabled}
                onClick={() => {
                  playSound("interaction.subtle");
                  fileInputRef.current?.click();
                }}
                className="shrink-0 rounded-none"
              >
                <UploadIcon className="size-3" />
                <span>{importingPack ? "Importando…" : "Importar JSON"}</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {importFeedback && (
        <p
          className={cn(
            "rounded-none border px-2.5 py-1.5 text-[11px]",
            importFeedback.ok
              ? "border-success/35 bg-success/10 text-success"
              : "border-destructive/35 bg-destructive/10 text-destructive",
          )}
        >
          {importFeedback.text}
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        {adventurePacks.length === 0 ? (
          <p className="rounded-none border border-border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
            Cargando módulos de aventura…
          </p>
        ) : (
          adventurePacks.map((pack) => {
            const selected = pack.id === effectiveAdventureId;
            return (
              <button
                key={pack.id}
                type="button"
                onClick={() => {
                  playSound("interaction.tap");
                  onSelectAdventure?.(pack.id);
                }}
                className={cn(
                  "flex w-full items-start justify-between gap-3 rounded-none border px-3 py-2.5 text-left transition-colors",
                  selected
                    ? "border-primary/55 border-l-2 border-l-primary bg-primary/[0.08]"
                    : "border-border bg-background/60 hover:border-foreground/30",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-serif text-sm font-semibold text-foreground">
                      {pack.titleEs}
                    </span>
                    {!pack.builtin && (
                      <span className="rounded-none border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        Importado
                      </span>
                    )}
                  </div>
                  {pack.subtitleEs && (
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                      {pack.subtitleEs}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5 font-mono text-[10px] text-muted-foreground">
                  {pack.recommendedLevels && (
                    <span>
                      Nv. {pack.recommendedLevels.min}–
                      {pack.recommendedLevels.max}
                    </span>
                  )}
                  <span>{pack.sceneCount} escenas</span>
                </div>
              </button>
            );
          })
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <DicesIcon className="size-3.5 text-primary" />
          Modo de tiradas
        </span>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            aria-pressed={mode === "digital"}
            onClick={() => {
              playSound("interaction.toggle");
              onChangeMode("digital");
            }}
            className={cn(
              "flex flex-col items-start gap-0.5 rounded-none border px-3 py-2 text-left transition-colors",
              mode === "digital"
                ? "border-primary/55 border-l-2 border-l-primary bg-primary/[0.08]"
                : "border-border bg-background/60 hover:border-foreground/30",
            )}
          >
            <span className="text-xs font-semibold text-foreground">Auto</span>
            <span className="text-[11px] text-muted-foreground">
              El motor tira los dados automáticamente.
            </span>
          </button>
          <button
            type="button"
            aria-pressed={mode === "hybrid"}
            onClick={() => {
              playSound("interaction.toggle");
              onChangeMode("hybrid");
            }}
            className={cn(
              "flex flex-col items-start gap-0.5 rounded-none border px-3 py-2 text-left transition-colors",
              mode === "hybrid"
                ? "border-primary/55 border-l-2 border-l-primary bg-primary/[0.08]"
                : "border-border bg-background/60 hover:border-foreground/30",
            )}
          >
            <span className="text-xs font-semibold text-foreground">
              Manual
            </span>
            <span className="text-[11px] text-muted-foreground">
              Tirás dados físicos reales y cargás el resultado.
            </span>
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-none"
          onClick={onBack}
        >
          <ArrowLeftIcon className="size-3.5" />
          Anterior
        </Button>
        <Button
          type="button"
          size="sm"
          className="rounded-none"
          onClick={onNext}
        >
          Elegir personajes
          <ArrowRightIcon className="size-3.5" />
        </Button>
      </div>
    </section>
  );
}

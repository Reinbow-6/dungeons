"use client";

import {
  buildCustomCharacter,
  CLASS_PROGRESSION_SPECS,
  MAX_LOCAL_PARTY_SIZE,
  SPECIES_SPECS,
  type Character,
} from "@dungeons/rules";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  PencilIcon,
  SparklesIcon,
  Trash2Icon,
  UploadIcon,
  UsersIcon,
} from "lucide-react";
import * as React from "react";

import { EditorialPortraitSlot } from "@/components/game/editorial-slot";
import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import {
  isPresetPartyMember,
  type CharacterPresetId,
  type CharacterPresetInfo,
  type PartyMemberSpec,
} from "@/lib/game/presets";
import type { SavedCharacterItem } from "@/lib/game/store";
import { cn } from "@/lib/utils";

export function WelcomeStepParty({
  presets,
  validParty,
  selectedParty,
  savedCharacters,
  mode,
  disabled,
  selectedLibraryCharId,
  partyImportError,
  charImportInputRef,
  onTogglePreset,
  onUpdatePresetPlayerName,
  onUpdateCustomPlayerName,
  onRemoveCustomMember,
  onSelectLibraryCharId,
  onAddLibraryCharacter,
  onImportCharacterFile,
  onEditCustomMember,
  onCreateCustomMember,
  onBack,
  onNext,
}: {
  presets: readonly CharacterPresetInfo[];
  validParty: readonly PartyMemberSpec[];
  selectedParty: readonly PartyMemberSpec[];
  savedCharacters: readonly SavedCharacterItem[];
  mode: "digital" | "hybrid";
  disabled: boolean;
  selectedLibraryCharId: string;
  partyImportError: string | null;
  charImportInputRef: React.RefObject<HTMLInputElement | null>;
  onTogglePreset: (presetId: CharacterPresetId) => void;
  onUpdatePresetPlayerName: (presetId: CharacterPresetId, value: string) => void;
  onUpdateCustomPlayerName: (customIndex: number, value: string) => void;
  onRemoveCustomMember: (customIndex: number) => void;
  onSelectLibraryCharId: (id: string) => void;
  onAddLibraryCharacter: (character: Character) => void;
  onImportCharacterFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onEditCustomMember: (selectedIndexInState: number) => void;
  onCreateCustomMember: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const { playSound } = useSensoryUI();

  return (
    <section
      aria-label="Selección de personajes"
      className="flex w-full max-w-4xl flex-col gap-4 rounded-none border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h2 className="font-serif text-lg font-semibold tracking-tight text-foreground">
            Armá tu grupo
          </h2>
          <p className="text-[11px] text-muted-foreground">
            Elegí entre 1 y {MAX_LOCAL_PARTY_SIZE} héroes (presets o creados
            desde cero para mesa local o solitario).
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-none border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-primary">
          <UsersIcon className="size-3" />
          {validParty.length}/{MAX_LOCAL_PARTY_SIZE}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
        {presets.map((preset) => {
          const seatIndex = validParty.findIndex(
            (m) => isPresetPartyMember(m) && m.presetId === preset.id,
          );
          const isSelected = seatIndex >= 0;
          const member = isSelected ? validParty[seatIndex] : undefined;

          return (
            <div
              key={preset.id}
              className={cn(
                "flex flex-col rounded-none border transition-colors",
                isSelected
                  ? "border-primary/55 border-l-2 border-l-primary bg-primary/[0.06] dark:bg-primary/[0.14]"
                  : "border-border bg-background/60 hover:border-foreground/30",
              )}
            >
              <button
                type="button"
                onClick={() => onTogglePreset(preset.id)}
                className="flex flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <div className="relative w-full border-b border-border">
                  <EditorialPortraitSlot
                    characterClass={preset.className}
                    label="Slot 4:5"
                    className="border-0"
                  />
                  <span
                    className={cn(
                      "absolute top-2 right-2 inline-flex h-5 min-w-5 items-center justify-center rounded-none border px-1.5 font-mono text-[10px] font-semibold tabular-nums",
                      isSelected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background/90 text-muted-foreground",
                    )}
                  >
                    {isSelected ? (
                      `J${seatIndex + 1}`
                    ) : (
                      <CheckIcon className="size-2.5 opacity-45" />
                    )}
                  </span>
                  <span className="absolute bottom-2 left-2 rounded-none border border-border bg-background/90 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground">
                    {preset.className}
                  </span>
                </div>
                <div className="flex flex-1 flex-col gap-1 p-2.5">
                  <span className="truncate font-serif text-sm font-semibold tracking-tight text-foreground">
                    {preset.name}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {preset.species}
                  </span>
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                    {preset.summaryEs}
                  </p>
                </div>
              </button>

              {isSelected && (
                <div className="border-t border-border/70 p-2">
                  <input
                    type="text"
                    value={member?.playerName ?? ""}
                    maxLength={40}
                    onChange={(e) =>
                      onUpdatePresetPlayerName(preset.id, e.target.value)
                    }
                    placeholder={`Jugador ${seatIndex + 1} (opcional)`}
                    aria-label={`Nombre del jugador para ${preset.name}`}
                    className="h-8 w-full rounded-none border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
                  />
                </div>
              )}
            </div>
          );
        })}

        {/* Personajes personalizados o importados de biblioteca */}
        {validParty.map((member, seatIndex) => {
          if (isPresetPartyMember(member)) return null;
          const selectedIndexInState = selectedParty.indexOf(member);

          if ("character" in member) {
            const ch = member.character;
            return (
              <div
                key={`lib-${ch.id}-${seatIndex}`}
                className="flex flex-col gap-1.5 rounded-none border border-primary/55 border-l-2 border-l-primary bg-primary/[0.06] p-2.5 dark:bg-primary/[0.14]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-foreground">
                        {ch.name}
                      </span>
                      <span className="shrink-0 rounded-none border border-primary/40 bg-primary/15 px-1 py-0.5 font-mono text-[10px] font-medium text-primary">
                        Biblioteca
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {ch.species} · {ch.className} Nv. {ch.level} · PG{" "}
                      {ch.hp.max} · CA {ch.ac}
                    </p>
                  </div>
                  <span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-none border border-primary bg-primary px-1 font-mono text-[10px] font-semibold tabular-nums text-primary-foreground">
                    J{seatIndex + 1}
                  </span>
                </div>
                <input
                  type="text"
                  value={member.playerName ?? ""}
                  maxLength={40}
                  onChange={(e) => {
                    if (selectedIndexInState >= 0) {
                      onUpdateCustomPlayerName(
                        selectedIndexInState,
                        e.target.value,
                      );
                    }
                  }}
                  placeholder={`Jugador ${seatIndex + 1} (opcional)`}
                  aria-label={`Nombre del jugador para ${ch.name}`}
                  className="h-8 w-full rounded-none border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
                />
                <div className="mt-auto flex items-center justify-end">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={validParty.length <= 1}
                    onClick={() => {
                      if (selectedIndexInState >= 0) {
                        onRemoveCustomMember(selectedIndexInState);
                      }
                    }}
                    className="h-7 gap-1 rounded-none px-2 text-[11px] text-muted-foreground hover:text-destructive"
                  >
                    <Trash2Icon className="size-2.5" />
                    Quitar
                  </Button>
                </div>
              </div>
            );
          }

          const speciesName =
            SPECIES_SPECS[member.custom.speciesId]?.nameEs ??
            member.custom.speciesId;
          const className =
            CLASS_PROGRESSION_SPECS[member.custom.classId]?.nameEs ??
            member.custom.classId;
          const preview = buildCustomCharacter(member.custom, mode);

          return (
            <div
              key={member.custom.id ?? `custom-${seatIndex}`}
              className="flex flex-col gap-1.5 rounded-none border border-primary/55 border-l-2 border-l-primary bg-primary/[0.06] p-2.5 dark:bg-primary/[0.14]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {member.custom.name}
                    </span>
                    <span className="shrink-0 rounded-none border border-primary/40 bg-primary/15 px-1 py-0.5 font-mono text-[10px] font-medium text-primary">
                      Propio
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {speciesName} · {className} Nv. 1
                    {preview.ok
                      ? ` · PG ${preview.character.hp.max} · CA ${preview.character.ac} · ${preview.character.gold ?? 0} po`
                      : ""}
                  </p>
                </div>
                <span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-none border border-primary bg-primary px-1 font-mono text-[10px] font-semibold tabular-nums text-primary-foreground">
                  J{seatIndex + 1}
                </span>
              </div>

              <input
                type="text"
                value={member.playerName ?? member.custom.playerName ?? ""}
                maxLength={40}
                onChange={(e) => {
                  if (selectedIndexInState >= 0) {
                    onUpdateCustomPlayerName(
                      selectedIndexInState,
                      e.target.value,
                    );
                  }
                }}
                placeholder={`Jugador ${seatIndex + 1} (opcional)`}
                aria-label={`Nombre del jugador para ${member.custom.name}`}
                className="h-8 w-full rounded-none border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
              />

              <div className="mt-auto flex items-center justify-end gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    if (selectedIndexInState >= 0) {
                      playSound("overlay.open");
                      onEditCustomMember(selectedIndexInState);
                    }
                  }}
                  className="h-7 gap-1 rounded-none px-2 text-[11px]"
                >
                  <PencilIcon className="size-2.5" />
                  Editar
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={validParty.length <= 1}
                  onClick={() => {
                    if (selectedIndexInState >= 0) {
                      onRemoveCustomMember(selectedIndexInState);
                    }
                  }}
                  className="h-7 gap-1 rounded-none px-2 text-[11px] text-muted-foreground hover:text-destructive"
                >
                  <Trash2Icon className="size-2.5" />
                  Quitar
                </Button>
              </div>
            </div>
          );
        })}

        {/* Sumar desde biblioteca o JSON */}
        <div className="col-span-2 flex flex-col gap-1.5 rounded-none border border-border bg-background/60 p-3 md:col-span-3 lg:col-span-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Desde tu biblioteca o archivo JSON
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={selectedLibraryCharId}
              disabled={disabled || validParty.length >= MAX_LOCAL_PARTY_SIZE}
              onChange={(e) => onSelectLibraryCharId(e.target.value)}
              className="h-8 min-w-[160px] flex-1 rounded-none border border-border bg-background px-2 text-xs text-foreground"
            >
              <option value="">
                {savedCharacters.length > 0
                  ? "Elegí un personaje guardado…"
                  : "No hay personajes guardados todavía"}
              </option>
              {savedCharacters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name} — {ch.className} Nv. {ch.level}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={
                disabled ||
                !selectedLibraryCharId ||
                validParty.length >= MAX_LOCAL_PARTY_SIZE
              }
              className="h-8 rounded-none"
              onClick={() => {
                const found = savedCharacters.find(
                  (c) => c.id === selectedLibraryCharId,
                );
                if (found) {
                  onAddLibraryCharacter(found.sheet);
                  onSelectLibraryCharId("");
                }
              }}
            >
              Sumar guardado
            </Button>
            <input
              ref={charImportInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={onImportCharacterFile}
            />
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={disabled || validParty.length >= MAX_LOCAL_PARTY_SIZE}
              className="h-8 rounded-none"
              onClick={() => charImportInputRef.current?.click()}
            >
              <UploadIcon className="size-3" />
              <span>Importar JSON</span>
            </Button>
          </div>
          {partyImportError && (
            <p className="text-[11px] text-destructive">{partyImportError}</p>
          )}
        </div>

        {/* Botón interactivo para crear personaje desde cero */}
        <button
          type="button"
          disabled={disabled || validParty.length >= MAX_LOCAL_PARTY_SIZE}
          onClick={() => {
            playSound("overlay.open");
            onCreateCustomMember();
          }}
          className="col-span-2 flex flex-col justify-between gap-1.5 rounded-none border border-dashed border-primary/55 bg-primary/[0.04] p-3 text-left transition-colors hover:border-primary hover:bg-primary/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-55 md:col-span-3 lg:col-span-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <SparklesIcon className="size-3.5 text-primary" />
              Crear personaje propio
            </span>
            <span className="inline-flex items-center gap-1 rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-primary">
              {validParty.length >= MAX_LOCAL_PARTY_SIZE
                ? `Mesa llena (${MAX_LOCAL_PARTY_SIZE}/${MAX_LOCAL_PARTY_SIZE})`
                : "SRD 5.2.1 · Nv. 1"}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Personalizá especie, clase, trasfondo, atributos, habilidades y
            equipo inicial desde cero.
          </p>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            Mesa:
          </span>
          {validParty.map((member, idx) => {
            const shortName = isPresetPartyMember(member)
              ? (
                  presets.find((p) => p.id === member.presetId)?.name ??
                  member.presetId
                ).split(/\s+/)[0]
              : "character" in member
                ? member.character.name.split(/\s+/)[0]
                : member.custom.name.split(/\s+/)[0];
            return (
              <span
                key={`chip-${idx}-${shortName}`}
                className="inline-flex items-center gap-1 rounded-none border border-border bg-background px-2 py-0.5 text-[11px] text-foreground"
              >
                <span className="font-mono text-[10px] font-semibold tabular-nums text-primary">
                  J{idx + 1}
                </span>
                <span className="truncate">{shortName}</span>
              </span>
            );
          })}
        </div>
        <div className="flex shrink-0 items-center gap-2">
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
            Revisar resumen
            <ArrowRightIcon className="size-3.5" />
          </Button>
        </div>
      </div>
    </section>
  );
}

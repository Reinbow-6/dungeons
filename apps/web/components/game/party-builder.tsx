"use client";

import {
  buildCustomCharacter,
  CLASS_PROGRESSION_SPECS,
  SPECIES_SPECS,
  type CustomCharacterInput,
  type RulesetProfile,
} from "@dungeons/rules";
import {
  CheckIcon,
  PencilIcon,
  SparklesIcon,
  Trash2Icon,
  UsersIcon,
} from "lucide-react";
import * as React from "react";

import { CharacterCreatorDialog } from "@/components/game/character-creator-dialog";
import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { AdventurePackSummary } from "@/lib/game/adventure-packs";
import {
  isPresetPartyMember,
  type CharacterPresetId,
  type CharacterPresetInfo,
  type PartyMemberSpec,
} from "@/lib/game/presets";
import { cn } from "@/lib/utils";

const MAX_PARTY_MEMBERS = 5;

export function PartyBuilder({
  presets,
  initialParty,
  initialMode = "digital",
  initialRuleset = "5e-full",
  adventurePacks,
  selectedAdventureId,
  onAdventureChange,
  busy = false,
  submitLabel = "Crear campaña",
  compact = false,
  onSubmit,
}: {
  presets: readonly CharacterPresetInfo[];
  initialParty?: readonly PartyMemberSpec[];
  initialMode?: "digital" | "hybrid";
  initialRuleset?: RulesetProfile;
  adventurePacks?: readonly AdventurePackSummary[];
  selectedAdventureId?: string;
  onAdventureChange?: (adventureId: string) => void;
  busy?: boolean;
  submitLabel?: string;
  compact?: boolean;
  onSubmit: (
    party: PartyMemberSpec[],
    mode: "digital" | "hybrid",
    ruleset: RulesetProfile,
    adventureId?: string,
  ) => Promise<void>;
}) {
  const { playSound } = useSensoryUI();
  const [selectedParty, setSelectedParty] = React.useState<PartyMemberSpec[]>(
    () =>
      initialParty && initialParty.length > 0
        ? [...initialParty]
        : [{ presetId: "pc_kael" }],
  );
  const [mode, setMode] = React.useState<"digital" | "hybrid">(initialMode);
  const [ruleset, setRuleset] = React.useState<RulesetProfile>(initialRuleset);
  const [localAdventureId, setLocalAdventureId] = React.useState<string>(
    selectedAdventureId ?? adventurePacks?.[0]?.id ?? "aguas-quietas",
  );
  const [creatorOpen, setCreatorOpen] = React.useState(false);
  const [editingCustomIndex, setEditingCustomIndex] = React.useState<
    number | null
  >(null);
  const effectiveAdventureId = selectedAdventureId ?? localAdventureId;

  const editingCustomEntry =
    editingCustomIndex !== null &&
    selectedParty[editingCustomIndex] &&
    !isPresetPartyMember(selectedParty[editingCustomIndex]!)
      ? (selectedParty[editingCustomIndex] as {
          custom: CustomCharacterInput;
          playerName?: string;
        })
      : null;

  function togglePreset(presetId: CharacterPresetId) {
    setSelectedParty((prev) => {
      const exists = prev.some(
        (m) => isPresetPartyMember(m) && m.presetId === presetId,
      );
      if (exists) {
        if (prev.length <= 1) {
          playSound("notification.warning");
          return prev;
        }
        playSound("interaction.subtle");
        return prev.filter(
          (m) => !(isPresetPartyMember(m) && m.presetId === presetId),
        );
      }
      if (prev.length >= MAX_PARTY_MEMBERS) {
        playSound("notification.warning");
        return prev;
      }
      playSound("interaction.tap");
      return [...prev, { presetId }];
    });
  }

  function updatePresetPlayerName(presetId: CharacterPresetId, value: string) {
    setSelectedParty((prev) =>
      prev.map((m) =>
        isPresetPartyMember(m) && m.presetId === presetId
          ? { ...m, playerName: value.slice(0, 40) }
          : m,
      ),
    );
  }

  function updateCustomPlayerName(customIndex: number, value: string) {
    const sliced = value.slice(0, 40);
    setSelectedParty((prev) =>
      prev.map((m, idx) => {
        if (idx !== customIndex || isPresetPartyMember(m)) return m;
        const nextCustom: CustomCharacterInput = { ...m.custom };
        if (sliced.trim()) {
          nextCustom.playerName = sliced;
        } else {
          delete nextCustom.playerName;
        }
        return {
          custom: nextCustom,
          playerName: sliced,
        };
      }),
    );
  }

  function removeCustomMember(customIndex: number) {
    setSelectedParty((prev) => {
      if (prev.length <= 1) {
        playSound("notification.warning");
        return prev;
      }
      playSound("interaction.subtle");
      return prev.filter((_, idx) => idx !== customIndex);
    });
  }

  function handleConfirmCustomCharacter(
    customInput: CustomCharacterInput,
    playerName?: string,
  ) {
    const cleanPlayer = playerName?.trim().slice(0, 40) || undefined;
    setSelectedParty((prev) => {
      const editingTarget =
        editingCustomIndex !== null ? prev[editingCustomIndex] : undefined;
      const isUpdatingExisting =
        editingTarget !== undefined && !isPresetPartyMember(editingTarget);

      if (!isUpdatingExisting && prev.length >= MAX_PARTY_MEMBERS) {
        playSound("notification.warning");
        return prev;
      }

      const reservedIds = new Set<string>(presets.map((p) => p.id));
      prev.forEach((m, idx) => {
        if (isUpdatingExisting && idx === editingCustomIndex) return;
        if (isPresetPartyMember(m)) {
          reservedIds.add(m.presetId);
        } else {
          const builtOther = buildCustomCharacter(m.custom, mode);
          const otherId =
            m.custom.id ??
            (builtOther.ok ? builtOther.character.id : `pc_custom_${idx}`);
          reservedIds.add(otherId);
        }
      });

      const built = buildCustomCharacter(customInput, mode);
      const baseId =
        customInput.id ??
        (built.ok ? built.character.id : "pc_custom");
      let uniqueId = baseId;
      let suffix = 2;
      while (reservedIds.has(uniqueId)) {
        uniqueId = `${baseId}_${suffix}`;
        suffix += 1;
      }

      const normalizedCustom: CustomCharacterInput = {
        ...customInput,
        id: uniqueId,
        ...(cleanPlayer ? { playerName: cleanPlayer } : {}),
      };
      if (!cleanPlayer) {
        delete normalizedCustom.playerName;
      }

      const entry: PartyMemberSpec = {
        custom: normalizedCustom,
        ...(cleanPlayer ? { playerName: cleanPlayer } : {}),
      };

      playSound("interaction.confirm");
      if (isUpdatingExisting && editingCustomIndex !== null) {
        return prev.map((m, idx) => (idx === editingCustomIndex ? entry : m));
      }
      return [...prev, entry];
    });
    setEditingCustomIndex(null);
  }

  async function handleSubmit() {
    if (busy || selectedParty.length === 0 || selectedParty.length > MAX_PARTY_MEMBERS) {
      return;
    }
    const cleaned: PartyMemberSpec[] = selectedParty.map((m) => {
      const playerName = m.playerName?.trim();
      if (isPresetPartyMember(m)) {
        return {
          presetId: m.presetId,
          ...(playerName ? { playerName } : {}),
        };
      }
      const customCopy: CustomCharacterInput = { ...m.custom };
      if (playerName) {
        customCopy.playerName = playerName;
      } else {
        delete customCopy.playerName;
      }
      return {
        custom: customCopy,
        ...(playerName ? { playerName } : {}),
      };
    });
    await onSubmit(cleaned, mode, ruleset, effectiveAdventureId);
  }

  return (
    <div className="flex flex-col gap-2.5">
      {adventurePacks && adventurePacks.length > 0 && (
        <label className="flex flex-col gap-1 border-b border-border pb-2">
          <span className="text-[11px] text-muted-foreground">
            Módulo de aventura
          </span>
          <select
            className="h-8 rounded-none border border-border bg-background px-2 text-xs"
            value={effectiveAdventureId}
            onChange={(e) => {
              const nextId = e.target.value;
              setLocalAdventureId(nextId);
              onAdventureChange?.(nextId);
              const found = adventurePacks.find((p) => p.id === nextId);
              if (found) {
                setRuleset(found.recommendedRuleset);
              }
            }}
          >
            {adventurePacks.map((pack) => (
              <option key={pack.id} value={pack.id}>
                {pack.titleEs}
                {pack.recommendedLevels
                  ? ` (Nv. ${pack.recommendedLevels.min}–${pack.recommendedLevels.max})`
                  : ""}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="flex items-center justify-between gap-2 border-b border-border pb-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground/90">
          <UsersIcon className="size-3.5 text-primary" />
          Mesa local ({selectedParty.length}/{MAX_PARTY_MEMBERS} jugadores)
        </span>
        <span className="text-[10px] text-muted-foreground">
          Elegí 1 a {MAX_PARTY_MEMBERS} héroes
        </span>
      </div>

      <div
        className={cn(
          "grid gap-1.5",
          compact ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2",
        )}
      >
        {presets.map((preset) => {
          const seatIndex = selectedParty.findIndex(
            (m) => isPresetPartyMember(m) && m.presetId === preset.id,
          );
          const isSelected = seatIndex >= 0;
          const member = isSelected ? selectedParty[seatIndex] : undefined;

          return (
            <div
              key={preset.id}
              className={cn(
                "flex flex-col gap-1.5 rounded-none border p-2 transition-colors",
                isSelected
                  ? "border-primary/55 border-l-2 border-l-primary bg-primary/[0.08]"
                  : "border-border bg-background/60 hover:border-foreground/30",
              )}
            >
              <button
                type="button"
                onClick={() => togglePreset(preset.id)}
                className="flex items-start justify-between gap-2 rounded-none text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {preset.name}
                    </span>
                    <span className="shrink-0 rounded-none border border-border bg-muted px-1 py-0.5 text-[9.5px] font-medium text-muted-foreground">
                      {preset.className}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[10.5px] text-muted-foreground">
                    {preset.summaryEs}
                  </p>
                </div>

                <span
                  className={cn(
                    "mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-none border px-1 font-mono text-[10px] font-semibold",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground",
                  )}
                >
                  {isSelected ? `J${seatIndex + 1}` : <CheckIcon className="size-2.5 opacity-30" />}
                </span>
              </button>

              {isSelected && (
                <input
                  type="text"
                  value={member?.playerName ?? ""}
                  maxLength={40}
                  onChange={(e) =>
                    updatePresetPlayerName(preset.id, e.target.value)
                  }
                  placeholder={`Jugador ${seatIndex + 1} (nombre opcional)`}
                  aria-label={`Nombre del jugador para ${preset.name}`}
                  className="h-7 w-full rounded-none border border-border bg-background/85 px-2 text-[11px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
                />
              )}
            </div>
          );
        })}

        {selectedParty.map((member, seatIndex) => {
          if (isPresetPartyMember(member)) return null;
          const speciesName =
            SPECIES_SPECS[member.custom.speciesId]?.nameEs ??
            member.custom.speciesId;
          const className =
            CLASS_PROGRESSION_SPECS[member.custom.classId]?.nameEs ??
            member.custom.classId;
          return (
            <div
              key={member.custom.id ?? `custom-${seatIndex}`}
              className="flex flex-col gap-1.5 rounded-none border border-primary/55 border-l-2 border-l-primary bg-primary/[0.08] p-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {member.custom.name}
                    </span>
                    <span className="shrink-0 rounded-none border border-primary/40 bg-primary/15 px-1 py-0.5 text-[9.5px] font-medium text-primary">
                      Propio
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
                    {speciesName} · {className} Nv. 1
                  </p>
                </div>
                <span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-none border border-primary bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground">
                  J{seatIndex + 1}
                </span>
              </div>

              <input
                type="text"
                value={member.playerName ?? member.custom.playerName ?? ""}
                maxLength={40}
                onChange={(e) =>
                  updateCustomPlayerName(seatIndex, e.target.value)
                }
                placeholder={`Jugador ${seatIndex + 1} (nombre opcional)`}
                aria-label={`Nombre del jugador para ${member.custom.name}`}
                className="h-7 w-full rounded-none border border-border bg-background/85 px-2 text-[11px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
              />

              <div className="flex items-center justify-end gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    playSound("overlay.open");
                    setEditingCustomIndex(seatIndex);
                    setCreatorOpen(true);
                  }}
                  className="h-6 gap-1 rounded-none px-2 text-[10px]"
                >
                  <PencilIcon className="size-2.5" />
                  Editar
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={selectedParty.length <= 1}
                  onClick={() => removeCustomMember(seatIndex)}
                  className="h-6 gap-1 rounded-none px-2 text-[10px] text-muted-foreground hover:text-rose-500"
                >
                  <Trash2Icon className="size-2.5" />
                  Quitar
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy || selectedParty.length >= MAX_PARTY_MEMBERS}
        onClick={() => {
          playSound("overlay.open");
          setEditingCustomIndex(null);
          setCreatorOpen(true);
        }}
        className="h-8 w-full justify-center gap-1.5 rounded-none border-dashed border-primary/50 bg-primary/[0.04] text-[11px] hover:border-primary hover:bg-primary/[0.09]"
      >
        <SparklesIcon className="size-3.5 text-primary" />
        <span>
          {selectedParty.length >= MAX_PARTY_MEMBERS
            ? `Mesa llena (${MAX_PARTY_MEMBERS}/${MAX_PARTY_MEMBERS})`
            : "Crear personaje propio"}
        </span>
      </Button>

      <div className="grid grid-cols-2 gap-2 border-t border-border pt-2">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-muted-foreground">
            Modo de mesa
          </span>
          <select
            className="h-8 rounded-none border border-border bg-background px-2 text-xs"
            value={mode}
            onChange={(e) => setMode(e.target.value as "digital" | "hybrid")}
          >
            <option value="digital">Digital (dados IA)</option>
            <option value="hybrid">Híbrido (papel + dado)</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-muted-foreground">Reglas</span>
          <select
            className="h-8 rounded-none border border-border bg-background px-2 text-xs"
            value={ruleset}
            onChange={(e) => setRuleset(e.target.value as RulesetProfile)}
          >
            <option value="5e-full">5e-full (completo)</option>
            <option value="5e-lite">5e-lite (rápido)</option>
          </select>
        </label>
      </div>

      <Button
        type="button"
        size="sm"
        className="w-full rounded-none"
        onClick={() => void handleSubmit()}
        disabled={
          busy ||
          selectedParty.length === 0 ||
          selectedParty.length > MAX_PARTY_MEMBERS
        }
      >
        {busy
          ? "Creando campaña…"
          : selectedParty.length > 1
            ? `${submitLabel} (${selectedParty.length} jugadores)`
            : submitLabel}
      </Button>

      <CharacterCreatorDialog
        open={creatorOpen}
        onOpenChange={(nextOpen) => {
          setCreatorOpen(nextOpen);
          if (!nextOpen) {
            setEditingCustomIndex(null);
          }
        }}
        initialCustom={editingCustomEntry?.custom ?? null}
        initialPlayerName={
          editingCustomEntry?.playerName ??
          editingCustomEntry?.custom.playerName ??
          ""
        }
        mode={mode}
        onConfirm={handleConfirmCustomCharacter}
      />
    </div>
  );
}

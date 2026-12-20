"use client";

import {
  buildCustomCharacter,
  MAX_LOCAL_PARTY_SIZE,
  type Character,
  type CustomCharacterInput,
  type RulesetProfile,
} from "@dungeons/rules";
import * as React from "react";

import { CharacterCreatorDialog } from "@/components/game/character-creator-dialog";
import {
  ChangelogDialog,
  HowToPlayDialog,
} from "@/components/game/welcome-dialogs";
import { WelcomeStepAdventure } from "@/components/game/welcome-step-adventure";
import { WelcomeStepParty } from "@/components/game/welcome-step-party";
import { WelcomeStepStart } from "@/components/game/welcome-step-start";
import { WelcomeStepSummary } from "@/components/game/welcome-step-summary";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { AdventurePackSummary } from "@/lib/game/adventure-packs";
import { readJsonFile } from "@/lib/game/browser-files";
import { parseImportedCharacter } from "@/lib/game/character-exchange";
import {
  isPresetPartyMember,
  type CharacterPresetId,
  type CharacterPresetInfo,
  type PartyMemberSpec,
} from "@/lib/game/presets";
import type { CampaignSummary, SavedCharacterItem } from "@/lib/game/store";
import { cn } from "@/lib/utils";

type WelcomeStep = 1 | 2 | 3 | 4;

const MAX_PARTY_MEMBERS = MAX_LOCAL_PARTY_SIZE;

const STEP_META: ReadonlyArray<{
  step: WelcomeStep;
  label: string;
}> = [
  { step: 1, label: "Inicio" },
  { step: 2, label: "Campaña y mesa" },
  { step: 3, label: "Personajes" },
  { step: 4, label: "Resumen y confirmación final" },
];

export function WelcomeScreen({
  campaigns = [],
  presets = [],
  adventurePacks = [],
  savedCharacters = [],
  selectedAdventureId,
  onSelectAdventure,
  onImportPack,
  onOpenLibrary,
  onResumeCampaign,
  onOpenCampaignsDrawer,
  onOpenJoinRoom,
  onLaunchCampaign,
  disabled = false,
  errorMessage = null,
}: {
  campaigns?: readonly CampaignSummary[];
  presets?: readonly CharacterPresetInfo[];
  adventurePacks?: readonly AdventurePackSummary[];
  savedCharacters?: readonly SavedCharacterItem[];
  selectedAdventureId?: string;
  onSelectAdventure?: (adventureId: string) => void;
  onImportPack?: (
    rawPack: unknown,
  ) => Promise<{ ok: boolean; errorEs?: string }>;
  onOpenLibrary?: (tab?: "characters" | "packs") => void;
  onResumeCampaign?: (campaignId: string) => Promise<void>;
  onOpenCampaignsDrawer?: () => void;
  onOpenJoinRoom?: () => void;
  onLaunchCampaign: (
    party: PartyMemberSpec[],
    mode: "digital" | "hybrid",
    ruleset: RulesetProfile,
    adventureId?: string,
  ) => Promise<void>;
  disabled?: boolean;
  errorMessage?: string | null;
}) {
  const { playSound } = useSensoryUI();
  const [step, setStep] = React.useState<WelcomeStep>(1);
  const [mode, setMode] = React.useState<"digital" | "hybrid">("digital");
  const [selectedParty, setSelectedParty] = React.useState<PartyMemberSpec[]>(
    () => [{ presetId: presets[0]?.id ?? "pc_kael" }],
  );
  const [launching, setLaunching] = React.useState(false);
  const [resuming, setResuming] = React.useState(false);
  const [howToOpen, setHowToOpen] = React.useState(false);
  const [changelogOpen, setChangelogOpen] = React.useState(false);
  const [creatorOpen, setCreatorOpen] = React.useState(false);
  const [editingCustomIndex, setEditingCustomIndex] = React.useState<
    number | null
  >(null);
  const [importingPack, setImportingPack] = React.useState(false);
  const [importFeedback, setImportFeedback] = React.useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [selectedLibraryCharId, setSelectedLibraryCharId] = React.useState("");
  const [partyImportError, setPartyImportError] = React.useState<string | null>(
    null,
  );
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const charImportInputRef = React.useRef<HTMLInputElement | null>(null);

  const effectiveAdventureId =
    selectedAdventureId ?? adventurePacks[0]?.id ?? "aguas-quietas";
  const selectedPack =
    adventurePacks.find((p) => p.id === effectiveAdventureId) ??
    adventurePacks[0];
  const recommendedRuleset: RulesetProfile =
    selectedPack?.recommendedRuleset ?? "5e-full";
  const latestCampaign = campaigns[0];

  const validParty = React.useMemo(() => {
    if (presets.length === 0) return selectedParty;
    const presetIds = new Set(presets.map((p) => p.id));
    const filtered = selectedParty.filter((m) =>
      isPresetPartyMember(m) ? presetIds.has(m.presetId) : true,
    );
    return filtered.length > 0 ? filtered : [{ presetId: presets[0]!.id }];
  }, [presets, selectedParty]);

  const editingRawEntry =
    editingCustomIndex !== null ? selectedParty[editingCustomIndex] : undefined;
  const editingCustomEntry =
    editingRawEntry &&
    !isPresetPartyMember(editingRawEntry) &&
    "custom" in editingRawEntry
      ? editingRawEntry
      : null;

  function goToStep(nextStep: WelcomeStep) {
    playSound("navigation.tab");
    setStep(nextStep);
  }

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
        if ("character" in m) {
          return {
            character: m.character,
            playerName: sliced,
          };
        }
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

  function addLibraryCharacterToParty(character: Character) {
    setPartyImportError(null);
    setSelectedParty((prev) => {
      if (prev.length >= MAX_PARTY_MEMBERS) {
        playSound("notification.warning");
        setPartyImportError(
          `La mesa admite hasta ${MAX_PARTY_MEMBERS} personajes.`,
        );
        return prev;
      }
      playSound("interaction.tap");
      return [
        ...prev,
        {
          character,
          ...(character.playerName ? { playerName: character.playerName } : {}),
        },
      ];
    });
  }

  async function handleImportCharacterToParty(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPartyImportError(null);
    const parsedFile = await readJsonFile(file);
    if (!parsedFile.ok) {
      playSound("notification.warning");
      setPartyImportError(parsedFile.errorEs);
      return;
    }
    const parsedChar = parseImportedCharacter(parsedFile.data);
    if (!parsedChar.ok) {
      playSound("notification.warning");
      setPartyImportError(parsedChar.messageEs);
      return;
    }
    addLibraryCharacterToParty(parsedChar.character);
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
        } else if ("character" in m) {
          reservedIds.add(m.character.id);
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
        customInput.id ?? (built.ok ? built.character.id : "pc_custom");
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

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !onImportPack || importingPack) return;

    setImportingPack(true);
    setImportFeedback(null);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        playSound("notification.warning");
        setImportFeedback({
          ok: false,
          text: "El archivo seleccionado no es un JSON válido.",
        });
        return;
      }

      const result = await onImportPack(parsed);
      if (result.ok) {
        playSound("notification.success");
        setImportFeedback({
          ok: true,
          text: `Módulo "${file.name}" importado y seleccionado.`,
        });
      } else {
        playSound("notification.warning");
        setImportFeedback({
          ok: false,
          text: result.errorEs ?? "El módulo no superó la validación.",
        });
      }
    } finally {
      setImportingPack(false);
    }
  }

  async function handleLaunch() {
    if (disabled || launching) return;
    playSound("interaction.confirm");
    setLaunching(true);
    try {
      const cleaned: PartyMemberSpec[] = validParty.map((m) => {
        const playerName = m.playerName?.trim();
        if (isPresetPartyMember(m)) {
          return {
            presetId: m.presetId,
            ...(playerName ? { playerName } : {}),
          };
        }
        if ("character" in m) {
          return {
            character: m.character,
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
      await onLaunchCampaign(
        cleaned,
        mode,
        recommendedRuleset,
        effectiveAdventureId,
      );
    } finally {
      setLaunching(false);
    }
  }

  async function handleResumeLatest() {
    if (!latestCampaign || !onResumeCampaign || resuming || disabled) return;
    playSound("navigation.forward");
    setResuming(true);
    try {
      await onResumeCampaign(latestCampaign.campaignId);
    } finally {
      setResuming(false);
    }
  }

  const currentStepMeta = STEP_META.find((item) => item.step === step)!;

  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div
        className={cn(
          "m-auto flex w-full flex-col items-center gap-6",
          step === 1 || step === 3 ? "max-w-4xl" : "max-w-2xl",
        )}
      >
        <nav
          aria-label="Pasos para iniciar campaña"
          className="flex flex-col items-center gap-2"
        >
          <ol className="flex items-center">
            {STEP_META.map((item, idx) => {
              const isCurrent = item.step === step;
              const isCompleted = item.step < step;
              return (
                <React.Fragment key={item.step}>
                  {idx > 0 && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-px w-4 sm:w-6",
                        item.step <= step ? "bg-primary/50" : "bg-border",
                      )}
                    />
                  )}
                  <li>
                    <button
                      type="button"
                      onClick={() => goToStep(item.step)}
                      aria-current={isCurrent ? "step" : undefined}
                      aria-label={`Paso ${item.step}: ${item.label}`}
                      title={`${item.step}. ${item.label}`}
                      className={cn(
                        "inline-flex size-7 items-center justify-center rounded-none border font-mono text-xs tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isCurrent
                          ? "border-primary bg-primary/15 font-semibold text-foreground"
                          : isCompleted
                            ? "border-primary/45 bg-card text-foreground hover:border-primary"
                            : "border-border bg-transparent text-muted-foreground hover:border-foreground/40 hover:text-foreground",
                      )}
                    >
                      {item.step}
                    </button>
                  </li>
                </React.Fragment>
              );
            })}
          </ol>
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            {currentStepMeta.label}
          </span>
        </nav>

        {errorMessage && (
          <Alert variant="destructive" className="w-full max-w-lg rounded-none">
            <AlertTitle>No se pudo iniciar la campaña</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        {step === 1 && (
          <WelcomeStepStart
            campaigns={campaigns}
            latestCampaign={latestCampaign}
            resuming={resuming}
            disabled={disabled}
            onResumeLatest={
              latestCampaign && onResumeCampaign
                ? () => void handleResumeLatest()
                : undefined
            }
            onStartNew={() => goToStep(2)}
            onOpenCampaignsDrawer={
              onOpenCampaignsDrawer
                ? () => {
                    playSound("overlay.open");
                    onOpenCampaignsDrawer();
                  }
                : undefined
            }
            onOpenJoinRoom={
              onOpenJoinRoom
                ? () => {
                    playSound("overlay.open");
                    onOpenJoinRoom();
                  }
                : undefined
            }
            onOpenHowTo={() => setHowToOpen(true)}
            onOpenChangelog={() => setChangelogOpen(true)}
          />
        )}

        {step === 2 && (
          <WelcomeStepAdventure
            adventurePacks={adventurePacks}
            effectiveAdventureId={effectiveAdventureId}
            mode={mode}
            disabled={disabled}
            importingPack={importingPack}
            importFeedback={importFeedback}
            hasImportPack={Boolean(onImportPack)}
            fileInputRef={fileInputRef}
            onSelectAdventure={onSelectAdventure}
            onOpenLibrary={onOpenLibrary}
            onFileChange={(e) => void handleFileChange(e)}
            onChangeMode={setMode}
            onBack={() => goToStep(1)}
            onNext={() => goToStep(3)}
          />
        )}

        {step === 3 && (
          <WelcomeStepParty
            presets={presets}
            validParty={validParty}
            selectedParty={selectedParty}
            savedCharacters={savedCharacters}
            mode={mode}
            disabled={disabled}
            selectedLibraryCharId={selectedLibraryCharId}
            partyImportError={partyImportError}
            charImportInputRef={charImportInputRef}
            onTogglePreset={togglePreset}
            onUpdatePresetPlayerName={updatePresetPlayerName}
            onUpdateCustomPlayerName={updateCustomPlayerName}
            onRemoveCustomMember={removeCustomMember}
            onSelectLibraryCharId={setSelectedLibraryCharId}
            onAddLibraryCharacter={addLibraryCharacterToParty}
            onImportCharacterFile={(e) => void handleImportCharacterToParty(e)}
            onEditCustomMember={(idx) => {
              setEditingCustomIndex(idx);
              setCreatorOpen(true);
            }}
            onCreateCustomMember={() => {
              setEditingCustomIndex(null);
              setCreatorOpen(true);
            }}
            onBack={() => goToStep(2)}
            onNext={() => goToStep(4)}
          />
        )}

        {step === 4 && (
          <WelcomeStepSummary
            selectedPack={selectedPack}
            mode={mode}
            validParty={validParty}
            presets={presets}
            launching={launching}
            disabled={disabled}
            onGoToStep={goToStep}
            onLaunch={() => void handleLaunch()}
          />
        )}
      </div>

      <HowToPlayDialog open={howToOpen} onOpenChange={setHowToOpen} />
      <ChangelogDialog open={changelogOpen} onOpenChange={setChangelogOpen} />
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

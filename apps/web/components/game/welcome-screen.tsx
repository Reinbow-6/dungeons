"use client";

import {
  buildCustomCharacter,
  CLASS_PROGRESSION_SPECS,
  MAX_LOCAL_PARTY_SIZE,
  SPECIES_SPECS,
  type Character,
  type CustomCharacterInput,
  type RulesetProfile,
} from "@dungeons/rules";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookOpenIcon,
  CheckIcon,
  CompassIcon,
  DicesIcon,
  FolderOpenIcon,
  LibraryIcon,
  PencilIcon,
  ScrollTextIcon,
  SparklesIcon,
  Trash2Icon,
  UploadIcon,
  UsersIcon,
} from "lucide-react";
import * as React from "react";

import { CharacterCreatorDialog } from "@/components/game/character-creator-dialog";
import {
  ChangelogDialog,
  HowToPlayDialog,
} from "@/components/game/welcome-dialogs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
    return filtered.length > 0
      ? filtered
      : [{ presetId: presets[0]!.id }];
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
      <div className="m-auto flex w-full max-w-xl flex-col items-center gap-6">
        {/* Indicador multipaso [1] - [2] - [3] - [4] */}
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

        {/* PASO 1: Inicio */}
        {step === 1 && (
          <div className="flex w-full max-w-lg flex-col items-center gap-6 text-center">
            <div className="flex flex-col gap-2">
              <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                Dungeons
              </h1>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground">
                Viví campañas de rol guiadas por un Dungeon Master impulsado por
                IA. Explorá mundos, resolvé combates tácticos y forjá tu propia
                historia en solitario o en mesa local.
              </p>
            </div>

            <div className="w-full rounded-none border border-border bg-card text-left">
              <button
                type="button"
                disabled={disabled}
                onClick={() => goToStep(2)}
                className="group flex min-h-18 w-full items-center gap-4 rounded-none border-b border-border border-l-2 border-l-primary bg-primary/[0.06] px-4 py-4 text-left transition-colors hover:bg-primary/[0.11] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 dark:bg-primary/[0.14] dark:hover:bg-primary/[0.2] sm:px-5"
              >
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-none border border-primary/35 bg-background/90 text-primary transition-colors group-hover:border-primary/60">
                  <CompassIcon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-serif text-base font-semibold text-foreground">
                    Comenzar campaña
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Un viaje al corazón de la oscuridad
                  </span>
                </span>
                <ArrowRightIcon className="size-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" />
              </button>

              {campaigns.length > 0 && onOpenCampaignsDrawer && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    playSound("overlay.open");
                    onOpenCampaignsDrawer();
                  }}
                  className="group flex min-h-14 w-full items-center gap-3.5 rounded-none border-b border-border bg-background/40 px-4 py-3 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 sm:px-5"
                >
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-none border border-border bg-card text-foreground/85">
                    <FolderOpenIcon className="size-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-serif text-sm font-semibold text-foreground">
                      Cargar partida
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {latestCampaign
                        ? `Última: «${latestCampaign.title}» (${campaigns.length} ${campaigns.length === 1 ? "guardada" : "guardadas"})`
                        : `${campaigns.length} campañas guardadas`}
                    </span>
                  </span>
                  <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </button>
              )}

              {onOpenJoinRoom && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    playSound("overlay.open");
                    onOpenJoinRoom();
                  }}
                  className="group flex min-h-18 w-full items-center gap-4 rounded-none border-b border-border bg-transparent px-4 py-4 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 sm:px-5"
                >
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-none border border-border bg-card text-foreground/70">
                    <UsersIcon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-serif text-base font-semibold text-foreground">
                      Unirse con código de sala
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Mesa compartida en tiempo real
                    </span>
                  </span>
                  <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </button>
              )}

              <div className="grid grid-cols-2 gap-1 p-1">
                <button
                  type="button"
                  onClick={() => setHowToOpen(true)}
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-none bg-transparent px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <BookOpenIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>¿Cómo se juega?</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChangelogOpen(true)}
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-none bg-transparent px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <ScrollTextIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Changelog</span>
                </button>
              </div>
            </div>

            {latestCampaign && onResumeCampaign && (
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <button
                  type="button"
                  disabled={resuming || disabled}
                  onClick={() => void handleResumeLatest()}
                  className="underline underline-offset-4 transition-colors hover:text-foreground disabled:opacity-50"
                >
                  {resuming
                    ? "Abriendo partida…"
                    : `Retomar rápido «${latestCampaign.title}»`}
                </button>
              </div>
            )}
          </div>
        )}

        {/* PASO 2: Campaña y mesa */}
        {step === 2 && (
          <section
            aria-label="Selección de módulo y modo de mesa"
            className="flex w-full max-w-lg flex-col gap-4 rounded-none border border-border bg-card p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="font-serif text-lg font-semibold text-foreground">
                  Elegí tu aventura
                </h2>
                <p className="text-[11.5px] text-muted-foreground">
                  Seleccioná un módulo disponible o importá tu propio archivo
                  JSON.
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
                {onImportPack && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => void handleFileChange(e)}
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
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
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
                            <span className="rounded-none border border-border bg-muted px-1.5 py-0.5 font-mono text-[9.5px] text-muted-foreground">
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
                    setMode("digital");
                  }}
                  className={cn(
                    "flex flex-col items-start gap-0.5 rounded-none border px-3 py-2 text-left transition-colors",
                    mode === "digital"
                      ? "border-primary/55 border-l-2 border-l-primary bg-primary/[0.08]"
                      : "border-border bg-background/60 hover:border-foreground/30",
                  )}
                >
                  <span className="text-xs font-semibold text-foreground">
                    Auto
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    El motor tira los dados automáticamente.
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "hybrid"}
                  onClick={() => {
                    playSound("interaction.toggle");
                    setMode("hybrid");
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
                onClick={() => goToStep(1)}
              >
                <ArrowLeftIcon className="size-3.5" />
                Anterior
              </Button>
              <Button
                type="button"
                size="sm"
                className="rounded-none"
                onClick={() => goToStep(3)}
              >
                Elegir personajes
                <ArrowRightIcon className="size-3.5" />
              </Button>
            </div>
          </section>
        )}

        {/* PASO 3: Personajes */}
        {step === 3 && (
          <section
            aria-label="Selección de personajes"
            className="flex w-full max-w-lg flex-col gap-4 rounded-none border border-border bg-card p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="font-serif text-lg font-semibold text-foreground">
                  Armá tu grupo
                </h2>
                <p className="text-[11.5px] text-muted-foreground">
                  Elegí entre 1 y {MAX_PARTY_MEMBERS} héroes (presets o creados
                  desde cero para mesa local o solitario).
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-none border border-border bg-muted/60 px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-foreground">
                <UsersIcon className="size-3 text-primary" />
                {validParty.length}/{MAX_PARTY_MEMBERS}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
                      "flex flex-col gap-1.5 rounded-none border p-2.5 transition-colors",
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
                        <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-muted-foreground">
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
                        {isSelected ? (
                          `J${seatIndex + 1}`
                        ) : (
                          <CheckIcon className="size-2.5 opacity-35" />
                        )}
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

              {/* Personajes personalizados o importados de biblioteca */}
              {validParty.map((member, seatIndex) => {
                if (isPresetPartyMember(member)) return null;
                const selectedIndexInState = selectedParty.indexOf(member);

                if ("character" in member) {
                  const ch = member.character;
                  return (
                    <div
                      key={`lib-${ch.id}-${seatIndex}`}
                      className="flex flex-col gap-1.5 rounded-none border border-primary/55 border-l-2 border-l-primary bg-primary/[0.08] p-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-foreground">
                              {ch.name}
                            </span>
                            <span className="shrink-0 rounded-none border border-primary/40 bg-primary/15 px-1 py-0.5 text-[9.5px] font-medium text-primary">
                              Biblioteca
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                            {ch.species} · {ch.className} Nv. {ch.level} · PG{" "}
                            {ch.hp.max} · CA {ch.ac}
                          </p>
                        </div>
                        <span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-none border border-primary bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground">
                          J{seatIndex + 1}
                        </span>
                      </div>
                      <input
                        type="text"
                        value={member.playerName ?? ""}
                        maxLength={40}
                        onChange={(e) => {
                          if (selectedIndexInState >= 0) {
                            updateCustomPlayerName(
                              selectedIndexInState,
                              e.target.value,
                            );
                          }
                        }}
                        placeholder={`Jugador ${seatIndex + 1} (nombre opcional)`}
                        aria-label={`Nombre del jugador para ${ch.name}`}
                        className="h-7 w-full rounded-none border border-border bg-background/85 px-2 text-[11px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
                      />
                      <div className="flex items-center justify-end">
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          disabled={validParty.length <= 1}
                          onClick={() => {
                            if (selectedIndexInState >= 0) {
                              removeCustomMember(selectedIndexInState);
                            }
                          }}
                          className="h-6 gap-1 rounded-none px-2 text-[10.5px] text-muted-foreground hover:text-rose-500"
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
                    className="flex flex-col gap-1.5 rounded-none border border-primary/55 border-l-2 border-l-primary bg-primary/[0.08] p-2.5"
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
                        <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                          {speciesName} · {className} Nv. 1
                          {preview.ok
                            ? ` · PG ${preview.character.hp.max} · CA ${preview.character.ac} · ${preview.character.gold ?? 0} po`
                            : ""}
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
                      onChange={(e) => {
                        if (selectedIndexInState >= 0) {
                          updateCustomPlayerName(
                            selectedIndexInState,
                            e.target.value,
                          );
                        }
                      }}
                      placeholder={`Jugador ${seatIndex + 1} (nombre opcional)`}
                      aria-label={`Nombre del jugador para ${member.custom.name}`}
                      className="h-7 w-full rounded-none border border-border bg-background/85 px-2 text-[11px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
                    />

                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          if (selectedIndexInState >= 0) {
                            playSound("overlay.open");
                            setEditingCustomIndex(selectedIndexInState);
                            setCreatorOpen(true);
                          }
                        }}
                        className="h-6 gap-1 rounded-none px-2 text-[10.5px]"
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
                            removeCustomMember(selectedIndexInState);
                          }
                        }}
                        className="h-6 gap-1 rounded-none px-2 text-[10.5px] text-muted-foreground hover:text-rose-500"
                      >
                        <Trash2Icon className="size-2.5" />
                        Quitar
                      </Button>
                    </div>
                  </div>
                );
              })}

              {/* Sumar desde biblioteca o JSON */}
              <div className="flex flex-col gap-1.5 rounded-none border border-border bg-background/60 p-2.5 sm:col-span-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Desde tu biblioteca o archivo JSON
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={selectedLibraryCharId}
                    disabled={disabled || validParty.length >= MAX_PARTY_MEMBERS}
                    onChange={(e) => setSelectedLibraryCharId(e.target.value)}
                    className="h-8 min-w-[180px] flex-1 rounded-none border border-border bg-background px-2 text-[11px] text-foreground"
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
                      validParty.length >= MAX_PARTY_MEMBERS
                    }
                    className="h-8 rounded-none"
                    onClick={() => {
                      const found = savedCharacters.find(
                        (c) => c.id === selectedLibraryCharId,
                      );
                      if (found) {
                        addLibraryCharacterToParty(found.sheet);
                        setSelectedLibraryCharId("");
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
                    onChange={(e) => void handleImportCharacterToParty(e)}
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={disabled || validParty.length >= MAX_PARTY_MEMBERS}
                    className="h-8 rounded-none"
                    onClick={() => charImportInputRef.current?.click()}
                  >
                    <UploadIcon className="size-3" />
                    <span>Importar JSON</span>
                  </Button>
                </div>
                {partyImportError && (
                  <p className="text-[10.5px] text-destructive">
                    {partyImportError}
                  </p>
                )}
              </div>

              {/* Botón interactivo para crear personaje desde cero */}
              <button
                type="button"
                disabled={
                  disabled || validParty.length >= MAX_PARTY_MEMBERS
                }
                onClick={() => {
                  playSound("overlay.open");
                  setEditingCustomIndex(null);
                  setCreatorOpen(true);
                }}
                className="flex flex-col justify-between gap-1.5 rounded-none border border-dashed border-primary/55 bg-primary/[0.04] p-2.5 text-left transition-colors hover:border-primary hover:bg-primary/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-55 sm:col-span-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <SparklesIcon className="size-3.5 text-primary" />
                    Crear personaje propio
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-primary">
                    {validParty.length >= MAX_PARTY_MEMBERS
                      ? `Mesa llena (${MAX_PARTY_MEMBERS}/${MAX_PARTY_MEMBERS})`
                      : "SRD 5.2.1 · Nv. 1"}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Personalizá especie, clase, trasfondo, atributos, habilidades y
                  equipo inicial desde cero.
                </p>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-none"
                onClick={() => goToStep(2)}
              >
                <ArrowLeftIcon className="size-3.5" />
                Anterior
              </Button>
              <Button
                type="button"
                size="sm"
                className="rounded-none"
                onClick={() => goToStep(4)}
              >
                Revisar resumen
                <ArrowRightIcon className="size-3.5" />
              </Button>
            </div>
          </section>
        )}

        {/* PASO 4: Resumen y confirmación final */}
        {step === 4 && (
          <section
            aria-label="Resumen y confirmación final"
            className="flex w-full max-w-lg flex-col gap-4 rounded-none border border-border bg-card p-4 sm:p-5"
          >
            <div className="border-b border-border pb-3">
              <h2 className="font-serif text-lg font-semibold text-foreground">
                Resumen y confirmación final
              </h2>
              <p className="text-[11.5px] text-muted-foreground">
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
                  onClick={() => goToStep(2)}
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
                  onClick={() => goToStep(2)}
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
                        const preset = presets.find(
                          (p) => p.id === member.presetId,
                        );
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
                            <span className="rounded-none border border-primary/35 bg-primary/10 px-1 py-0.5 font-mono text-[9.5px] text-primary">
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
                        member.playerName?.trim() ||
                        member.custom.playerName?.trim();
                      return (
                        <li
                          key={member.custom.id ?? `custom-${idx}`}
                          className="flex flex-wrap items-center gap-1.5 text-xs text-foreground"
                        >
                          <span className="rounded-none border border-primary/40 bg-primary/10 px-1 font-mono text-[10px] font-semibold text-primary">
                            J{idx + 1}
                          </span>
                          <span className="font-medium">
                            {member.custom.name}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            · {speciesName} · {className}
                          </span>
                          <span className="rounded-none border border-primary/35 bg-primary/10 px-1 py-0.5 font-mono text-[9.5px] text-primary">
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
                  onClick={() => goToStep(3)}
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
                onClick={() => goToStep(3)}
              >
                <ArrowLeftIcon className="size-3.5" />
                Anterior
              </Button>
              <Button
                type="button"
                size="sm"
                className="rounded-none"
                disabled={launching || disabled || validParty.length === 0}
                onClick={() => void handleLaunch()}
              >
                <CompassIcon className="size-3.5" />
                {launching ? "Abriendo crónica…" : "Comenzar campaña"}
              </Button>
            </div>
          </section>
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

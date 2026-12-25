"use client";

import {
  MAX_LOCAL_PARTY_SIZE,
  STANDARD_ARMORS,
  XP_THRESHOLDS_BY_LEVEL,
  canCharacterLevelUp,
  deriveCharacterAttacks,
  getAbilityModifier,
  getCheckModifier,
  getEffectiveAc,
  getEffectiveSpeed,
  getProficiencyBonus,
  getSavingThrowModifier,
  getSpellcastingStats,
  getXpForNextLevel,
  isStandardArmorId,
  resolveEquippedArmorId,
  resolveShieldEquipped,
  type Character,
  type CustomCharacterInput,
  type GameState,
} from "@dungeons/rules";
import { getCondition } from "@dungeons/srd";
import {
  ArrowUpCircleIcon,
  BookmarkPlusIcon,
  CoinsIcon,
  DownloadIcon,
  Maximize2Icon,
  MoonIcon,
  ShieldIcon,
  SkullIcon,
  SparklesIcon,
  StoreIcon,
  UploadIcon,
  UserPlusIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import * as React from "react";

import { Avatar } from "@/components/game/avatar";
import { DieIcon, parseDieType } from "@/components/game/die-icon";
import { EditorialPortraitSlot } from "@/components/game/editorial-slot";
import {
  ElderberryIcon,
  elderberryClassIcon,
  elderberryConditionIcon,
  elderberryExhaustionIcon,
} from "@/components/game/elderberry-icon";
import {
  DISPLAY_SKILLS,
  SidebarSpellTile,
  getHpBarColor,
  type EconomyActionPayload,
} from "@/components/game/game-sidebar-spell-tile";
import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import {
  ABILITY_META,
  ABILITY_ORDER,
  formatAttackRangeEs,
  formatDamageTypeShortEs,
  formatMod,
  getAttackMasteryMeta,
  getDossierProfile,
  getFeatureResourceLabelEs,
  getPrimaryAbilitiesForCharacter,
} from "@/lib/game/character-dossier";
import { downloadJsonFile, slugifyFilename } from "@/lib/game/browser-files";
import { serializeCharacterExport } from "@/lib/game/character-exchange";
import { getActorOwnerMember, type RoomState } from "@/lib/game/permissions";
import type { CharacterPresetId, CharacterPresetInfo } from "@/lib/game/presets";
import type { SavedCharacterItem } from "@/lib/game/store";
import { cn, formatFeetAsMeters } from "@/lib/utils";

const ABILITY_SHORT_ES: Record<string, string> = {
  str: "FUE",
  dex: "DES",
  con: "CON",
  int: "INT",
  wis: "SAB",
  cha: "CAR",
};

export function GameSidebarFicha({
  state,
  activeChar,
  partyChars,
  unusedPresets,
  savedCharacters,
  isGroup,
  isHost,
  isRemoteRoom,
  roomState,
  onlineMemberIds,
  typingActorIds,
  combatActive,
  showDevEventLog,
  fichaTab,
  onFichaTabChange,
  merchantContext,
  showAddMember,
  onSetShowAddMember,
  addMode,
  onSetAddMode,
  addPresetId,
  onSetAddPresetId,
  addSavedId,
  onSetAddSavedId,
  addImportedChar,
  onClearAddImportedChar,
  addLibError,
  onClearAddLibError,
  addCharFileRef,
  addPlayerName,
  onSetAddPlayerName,
  partyBusy,
  economyBusy,
  onSelectActor,
  onAddPartyMember,
  onAddCustomPartyMember,
  onAddSavedPartyMember,
  onSaveCharacterToLibrary,
  onRemovePartyMember,
  onLevelUp,
  onEconomyAction,
  onToggleMode,
  onAppendDraft,
  onQuickAction,
  onOpenSheetModal,
  onOpenLevelUp,
  onOpenShop,
  onOpenCreator,
  onHandleAddMember,
  onHandleImportMemberFile,
  onHandleAddLibraryMember,
  onHandleQuickEquipToggle,
  onHandleRemoveMember,
}: {
  state: GameState;
  activeChar: Character;
  partyChars: Character[];
  unusedPresets: CharacterPresetInfo[];
  savedCharacters: readonly SavedCharacterItem[];
  isGroup: boolean;
  isHost: boolean;
  isRemoteRoom: boolean;
  roomState: RoomState | null;
  onlineMemberIds?: ReadonlySet<string>;
  typingActorIds?: ReadonlySet<string>;
  combatActive: boolean;
  showDevEventLog: boolean;
  fichaTab: "combate" | "habilidades" | "magia" | "equipo" | "todo";
  onFichaTabChange: (
    tab: "combate" | "habilidades" | "magia" | "equipo" | "todo",
  ) => void;
  merchantContext: { available: boolean; reasonEs?: string };
  showAddMember: boolean;
  onSetShowAddMember: React.Dispatch<React.SetStateAction<boolean>>;
  addMode: "preset" | "custom" | "library";
  onSetAddMode: (mode: "preset" | "custom" | "library") => void;
  addPresetId: CharacterPresetId;
  onSetAddPresetId: (id: CharacterPresetId) => void;
  addSavedId: string;
  onSetAddSavedId: (id: string) => void;
  addImportedChar: Character | null;
  onClearAddImportedChar: () => void;
  addLibError: string | null;
  onClearAddLibError: () => void;
  addCharFileRef: React.RefObject<HTMLInputElement | null>;
  addPlayerName: string;
  onSetAddPlayerName: (value: string) => void;
  partyBusy: boolean;
  economyBusy: boolean;
  onSelectActor?: (actorId: string) => void;
  onAddPartyMember?: (
    presetId: CharacterPresetId,
    playerName?: string,
  ) => Promise<void>;
  onAddCustomPartyMember?: (
    custom: CustomCharacterInput,
    playerName?: string,
  ) => Promise<void>;
  onAddSavedPartyMember?: (
    payload: { savedCharacterId?: string; character?: Character },
    playerName?: string,
  ) => Promise<void>;
  onSaveCharacterToLibrary?: (character: Character) => Promise<void>;
  onRemovePartyMember?: (actorId: string) => Promise<void>;
  onLevelUp?: boolean;
  onEconomyAction?: (payload: EconomyActionPayload) => Promise<void>;
  onToggleMode: (mode: "digital" | "hybrid") => Promise<void>;
  onAppendDraft?: (snippet: string) => void;
  onQuickAction?: (prompt: string) => void;
  onOpenSheetModal: () => void;
  onOpenLevelUp: () => void;
  onOpenShop: () => void;
  onOpenCreator: () => void;
  onHandleAddMember: () => Promise<void>;
  onHandleImportMemberFile: (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => Promise<void>;
  onHandleAddLibraryMember: () => Promise<void>;
  onHandleQuickEquipToggle: (itemId: string, equipped: boolean) => Promise<void>;
  onHandleRemoveMember: (actorId: string) => Promise<void>;
}) {
  const { playSound } = useSensoryUI();
  const spellStats = getSpellcastingStats(activeChar);
  const activeClassIcon = elderberryClassIcon(activeChar.className);
  const slotLevels = Object.entries(activeChar.spellSlots).sort(
    ([a], [b]) => Number(a) - Number(b),
  );
  const hpPct =
    activeChar.hp.max > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round((activeChar.hp.current / activeChar.hp.max) * 100),
          ),
        )
      : 0;
  const activeEffAc = getEffectiveAc(activeChar);
  const activeEffSpeed = getEffectiveSpeed(activeChar);
  const pb = getProficiencyBonus(activeChar.level);
  const initiativeMod = getAbilityModifier(activeChar.abilities.dex);
  const profile = getDossierProfile(activeChar);
  const primaryAbilities = new Set(getPrimaryAbilitiesForCharacter(activeChar));
  const attacks = deriveCharacterAttacks(activeChar);
  const featureUseEntries = Object.entries(activeChar.featureUses ?? {});
  const passivePerception =
    10 + getCheckModifier(activeChar, "perception", state.ruleset).totalMod;
  const heroRimStyle = profile
    ? ({
        backgroundImage: `linear-gradient(115deg, var(--card) 0%, color-mix(in oklch, ${profile.rimOklch} 8%, var(--card)) 100%)`,
      } as React.CSSProperties)
    : undefined;

  return (
    <>
      {/* IDENTIDAD: avatar + nombre + especie/clase + cita + modo de tiradas */}
      <section
        aria-label="Identidad del personaje activo"
        style={heroRimStyle}
        className="flex flex-col gap-2 px-2.5 py-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Ficha del personaje
            {activeChar.playerName ? ` · ${activeChar.playerName}` : ""}
          </p>
          <div className="flex shrink-0 items-center gap-1">
            {onSaveCharacterToLibrary && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  playSound("interaction.tap");
                  void onSaveCharacterToLibrary(activeChar);
                }}
                className="h-6 shrink-0 rounded-none px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                title="Guardar personaje en tu biblioteca"
                aria-label="Guardar personaje en biblioteca"
              >
                <BookmarkPlusIcon className="size-3" />
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                playSound("interaction.tap");
                downloadJsonFile(
                  `${slugifyFilename(activeChar.name)}.character.json`,
                  serializeCharacterExport(activeChar),
                );
              }}
              className="h-6 shrink-0 rounded-none px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
              title="Exportar ficha a JSON"
              aria-label="Exportar ficha a JSON"
            >
              <DownloadIcon className="size-3" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                playSound("interaction.tap");
                onOpenSheetModal();
              }}
              className="h-6 shrink-0 rounded-none px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
              title="Abrir dossier completo de personaje (combate, habilidades, grimorio y perfil)"
            >
              <Maximize2Icon className="size-3" />
              Dossier
            </Button>
          </div>
        </div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <EditorialPortraitSlot
              compact
              characterClass={activeChar.className}
              level={activeChar.level}
              rimColor={profile?.rimOklch}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate font-serif text-base font-semibold tracking-tight text-primary">
                  {activeChar.name}
                </h3>
                {activeClassIcon && (
                  <span
                    title={activeChar.className}
                    className="shrink-0 text-primary/80"
                  >
                    <ElderberryIcon name={activeClassIcon} className="size-4" />
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-muted-foreground">
                {activeChar.species} · {activeChar.className} Nv.{" "}
                {activeChar.level}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <span className="rounded-none border border-border bg-background/85 px-1 py-0 font-mono text-[10px] font-medium tabular-nums text-muted-foreground">
                  Comp. +{pb}
                </span>
                <span className="rounded-none border border-border bg-background/85 px-1 py-0 font-mono text-[10px] font-medium tabular-nums text-muted-foreground">
                  Inic. {formatMod(initiativeMod)}
                </span>
              </div>
            </div>
          </div>

          <div
            role="group"
            aria-label={
              isGroup
                ? "Modo de tiradas de la mesa"
                : "Modo de tiradas del personaje"
            }
            title={
              isGroup
                ? "Aplica a todos los personajes de la mesa"
                : "Modo de tiradas"
            }
            className="inline-flex shrink-0 rounded-none border border-border bg-muted/60 p-0.5 text-[11px]"
          >
            <button
              type="button"
              disabled={!isHost}
              aria-pressed={activeChar.rollAuthority !== "player-declared"}
              title={
                !isHost
                  ? "Solo el anfitrión puede cambiar el modo de la mesa"
                  : undefined
              }
              onClick={() => {
                if (isHost && activeChar.rollAuthority === "player-declared") {
                  playSound("interaction.toggle");
                  void onToggleMode("digital");
                }
              }}
              className={cn(
                "min-h-7 rounded-none px-2 py-0.5 font-medium transition-colors disabled:opacity-60",
                activeChar.rollAuthority !== "player-declared"
                  ? "bg-background text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Auto
            </button>
            <button
              type="button"
              disabled={!isHost}
              aria-pressed={activeChar.rollAuthority === "player-declared"}
              title={
                !isHost
                  ? "Solo el anfitrión puede cambiar el modo de la mesa"
                  : undefined
              }
              onClick={() => {
                if (isHost && activeChar.rollAuthority !== "player-declared") {
                  playSound("interaction.toggle");
                  void onToggleMode("hybrid");
                }
              }}
              className={cn(
                "min-h-7 rounded-none px-2 py-0.5 font-medium transition-colors disabled:opacity-60",
                activeChar.rollAuthority === "player-declared"
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Manual
            </button>
          </div>
        </div>
        {profile && (
          <blockquote className="border-l-2 border-l-primary/70 pl-2 font-serif text-xs italic leading-snug text-foreground/90">
            {profile.mottoEs}
          </blockquote>
        )}
      </section>

      {/* Barra de integrantes de la mesa local + botón + Sumar PJ */}
      <section
        aria-label="Integrantes de la mesa"
        className="flex flex-col gap-1.5 px-2.5 py-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
            <UsersIcon className="size-3 text-primary" />
            {isRemoteRoom ? "Mesa remota" : "Mesa local"} ({partyChars.length}/
            {MAX_LOCAL_PARTY_SIZE})
          </span>
          {(onAddPartyMember ||
            onAddCustomPartyMember ||
            onAddSavedPartyMember) &&
            partyChars.length < MAX_LOCAL_PARTY_SIZE &&
            !combatActive && (
              <button
                type="button"
                onClick={() => {
                  playSound("interaction.subtle");
                  if (unusedPresets.length > 0) {
                    onSetAddPresetId(unusedPresets[0]!.id);
                  } else if (onAddSavedPartyMember) {
                    onSetAddMode("library");
                  } else {
                    onSetAddMode("custom");
                  }
                  onSetShowAddMember((prev) => !prev);
                }}
                className="inline-flex items-center gap-1 rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20"
              >
                <UserPlusIcon className="size-2.5" />
                Sumar PJ
              </button>
            )}
        </div>

        {partyChars.length > 1 && (
          <div className="flex flex-wrap gap-1">
            {partyChars.map((ch) => {
              const selected = ch.id === activeChar.id;
              const first = ch.name.trim().split(/\s+/)[0] ?? ch.name;
              const isTyping = typingActorIds?.has(ch.id) ?? false;
              const owner = isRemoteRoom
                ? getActorOwnerMember(roomState, ch.id)
                : undefined;
              const isOnline = owner
                ? Boolean(owner.isSelf || onlineMemberIds?.has(owner.memberId))
                : false;
              return (
                <div
                  key={ch.id}
                  className={cn(
                    "inline-flex items-center rounded-none border text-[11px] transition-colors",
                    selected
                      ? "border-l-2 border-primary/40 border-l-primary bg-primary/[0.06] font-semibold text-foreground dark:bg-primary/[0.14]"
                      : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      playSound("interaction.subtle");
                      onSelectActor?.(ch.id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-none px-1.5 py-0.5 text-left"
                  >
                    <Avatar
                      id={ch.id}
                      name={ch.name}
                      size="xs"
                      active={selected}
                    />
                    {owner && (
                      <span
                        title={
                          owner.displayName ||
                          (owner.role === "owner" ? "Anfitrión" : "Jugador")
                        }
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          isOnline ? "bg-success" : "bg-muted-foreground/45",
                        )}
                      />
                    )}
                    <span>{first}</span>
                    {ch.playerName ? (
                      <span className="font-normal opacity-75">
                        ({ch.playerName})
                      </span>
                    ) : null}
                    <span className="font-mono text-[10px] tabular-nums opacity-80">
                      {ch.hp.current}/{ch.hp.max}
                    </span>
                    {isTyping && (
                      <span
                        title={`${first} está escribiendo…`}
                        className="inline-flex items-center gap-1 font-normal text-primary"
                      >
                        <span className="size-1.5 animate-pulse rounded-full bg-primary" />
                        <span className="text-[10px]">escribiendo…</span>
                      </span>
                    )}
                  </button>
                  {onRemovePartyMember && !combatActive && (
                    <button
                      type="button"
                      disabled={partyBusy}
                      aria-label={`Retirar a ${ch.name}`}
                      title={`Retirar a ${ch.name} de la mesa`}
                      onClick={() => void onHandleRemoveMember(ch.id)}
                      className="rounded-none border-l border-border/60 px-1 py-0.5 text-muted-foreground hover:text-destructive disabled:opacity-40"
                    >
                      <XIcon className="size-2.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {showAddMember && (
          <div className="flex flex-col gap-1.5 rounded-none border border-border bg-background/80 p-2">
            <div
              role="group"
              aria-label="Tipo de personaje a sumar"
              className="grid grid-cols-3 rounded-none border border-border bg-muted/60 p-0.5 text-[11px]"
            >
              <button
                type="button"
                disabled={!onAddPartyMember || unusedPresets.length === 0}
                onClick={() => {
                  playSound("interaction.toggle");
                  onSetAddMode("preset");
                }}
                className={cn(
                  "rounded-none px-1.5 py-1 font-medium transition-colors disabled:opacity-45",
                  addMode === "preset" && unusedPresets.length > 0
                    ? "bg-background text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Preset
              </button>
              <button
                type="button"
                disabled={!onAddSavedPartyMember}
                onClick={() => {
                  playSound("interaction.toggle");
                  onSetAddMode("library");
                }}
                className={cn(
                  "rounded-none px-1.5 py-1 font-medium transition-colors disabled:opacity-45",
                  addMode === "library"
                    ? "bg-background text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Biblioteca
              </button>
              <button
                type="button"
                disabled={!onAddCustomPartyMember}
                onClick={() => {
                  playSound("interaction.toggle");
                  onSetAddMode("custom");
                }}
                className={cn(
                  "rounded-none px-1.5 py-1 font-medium transition-colors disabled:opacity-45",
                  addMode === "custom"
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Crear
              </button>
            </div>

            {addMode === "preset" && unusedPresets.length > 0 ? (
              <>
                <select
                  className="h-7 rounded-none border border-border bg-background px-2 text-[11px]"
                  value={addPresetId}
                  onChange={(e) =>
                    onSetAddPresetId(e.target.value as CharacterPresetId)
                  }
                >
                  {unusedPresets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {p.className}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  maxLength={40}
                  value={addPlayerName}
                  onChange={(e) => onSetAddPlayerName(e.target.value)}
                  placeholder="Nombre del jugador (opcional)"
                  className="h-7 rounded-none border border-border bg-background px-2 text-[11px]"
                />
                <div className="flex justify-end gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 rounded-none px-2 text-[11px]"
                    onClick={() => onSetShowAddMember(false)}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={partyBusy}
                    className="h-6 rounded-none px-2.5 text-[11px]"
                    onClick={() => void onHandleAddMember()}
                  >
                    {partyBusy ? "Sumando…" : "Agregar a la mesa"}
                  </Button>
                </div>
              </>
            ) : addMode === "library" ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5">
                  <select
                    className="h-7 min-w-0 flex-1 rounded-none border border-border bg-background px-2 text-[11px]"
                    value={addSavedId}
                    onChange={(e) => {
                      onSetAddSavedId(e.target.value);
                      if (e.target.value) onClearAddImportedChar();
                      onClearAddLibError();
                    }}
                  >
                    <option value="">
                      {savedCharacters.length > 0
                        ? "Elegir de tu biblioteca…"
                        : "Sin personajes guardados"}
                    </option>
                    {savedCharacters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name} — {ch.className} Nv. {ch.level}
                      </option>
                    ))}
                  </select>
                  <input
                    ref={addCharFileRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => void onHandleImportMemberFile(e)}
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-7 rounded-none"
                    onClick={() => addCharFileRef.current?.click()}
                  >
                    <UploadIcon className="size-3" />
                    <span>JSON</span>
                  </Button>
                </div>
                {addImportedChar && (
                  <p className="text-[10px] text-primary">
                    Importado: {addImportedChar.name} (
                    {addImportedChar.className} Nv. {addImportedChar.level})
                  </p>
                )}
                {addLibError && (
                  <p className="text-[10px] text-destructive">{addLibError}</p>
                )}
                <input
                  type="text"
                  maxLength={40}
                  value={addPlayerName}
                  onChange={(e) => onSetAddPlayerName(e.target.value)}
                  placeholder="Nombre del jugador (opcional)"
                  className="h-7 rounded-none border border-border bg-background px-2 text-[11px]"
                />
                <div className="flex justify-end gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 rounded-none px-2 text-[11px]"
                    onClick={() => onSetShowAddMember(false)}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={partyBusy || (!addSavedId && !addImportedChar)}
                    className="h-6 rounded-none px-2.5 text-[11px]"
                    onClick={() => void onHandleAddLibraryMember()}
                  >
                    {partyBusy ? "Sumando…" : "Agregar a la mesa"}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Creá un aventurero SRD 5.2.1 de nivel 1 con especie, clase,
                  trasfondo y equipo propio.
                </p>
                <div className="flex justify-end gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 rounded-none px-2 text-[11px]"
                    onClick={() => onSetShowAddMember(false)}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={partyBusy || !onAddCustomPartyMember}
                    className="h-6 gap-1 rounded-none px-2.5 text-[11px]"
                    onClick={() => {
                      playSound("overlay.open");
                      onOpenCreator();
                    }}
                  >
                    <SparklesIcon className="size-3" />
                    <span>Crear personaje propio</span>
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* VITALES: PG con barra + CA + VEL + DG */}
      <div className="grid grid-cols-4 divide-x divide-border border-x border-b border-border">
        <div className="flex flex-col justify-between gap-1 p-2">
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              PG
            </span>
            <span className="inline-flex items-baseline gap-1 font-mono text-xs font-semibold tabular-nums">
              <span>
                {activeChar.hp.current}/{activeChar.hp.max}
              </span>
              {activeChar.hp.temp > 0 && (
                <span className="text-[10px] text-dice">
                  +{activeChar.hp.temp}
                </span>
              )}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-none bg-muted">
            <div
              className={cn(
                "h-full rounded-none transition-all",
                getHpBarColor(activeChar.hp.current, activeChar.hp.max),
              )}
              style={{ width: `${hpPct}%` }}
            />
          </div>
        </div>

        <div
          className="flex flex-col items-center justify-center gap-0.5 p-2"
          title={
            activeEffAc.effectiveAc !== activeChar.ac
              ? activeEffAc.breakdown
                  .filter((b) => !b.ignored)
                  .map(
                    (b) =>
                      `${b.labelEs} ${b.value >= 0 ? `+${b.value}` : b.value}`,
                  )
                  .join(" · ")
              : `Clase de Armadura ${activeChar.ac}`
          }
        >
          <span className="flex items-center gap-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <ShieldIcon className="size-2.5" />
            CA
          </span>
          <span
            className={cn(
              "font-mono text-sm font-semibold tabular-nums",
              activeEffAc.effectiveAc !== activeChar.ac && "text-dice",
            )}
          >
            {activeEffAc.effectiveAc}
          </span>
        </div>

        <div
          className="flex flex-col items-center justify-center gap-0.5 p-2"
          title={
            activeEffSpeed.effectiveSpeed !== activeChar.speed
              ? `Base ${activeChar.speed} · ${activeEffSpeed.breakdown
                  .filter((b) => !b.ignored && b.slug !== "speed:base")
                  .map(
                    (b) =>
                      `${b.labelEs} ${b.value >= 0 ? `+${b.value}` : b.value}`,
                  )
                  .join(" · ")}`
              : `Velocidad ${formatFeetAsMeters(activeChar.speed)}`
          }
        >
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            VEL
          </span>
          <span
            className={cn(
              "font-mono text-sm font-semibold tabular-nums",
              activeEffSpeed.effectiveSpeed !== activeChar.speed &&
                (activeEffSpeed.effectiveSpeed < activeChar.speed
                  ? "text-primary"
                  : "text-dice"),
            )}
          >
            {activeEffSpeed.effectiveSpeed}
          </span>
        </div>

        <div className="flex flex-col items-center justify-center gap-0.5 p-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            DG
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-sm font-semibold tabular-nums">
            {activeChar.hitDice
              ? `${activeChar.hitDice.current}/${activeChar.hitDice.max}`
              : "1/1"}
            <DieIcon
              die={parseDieType(activeChar.hitDice?.die ?? "d8")}
              className="size-3 text-dice"
            />
          </span>
        </div>
      </div>

      {/* SALVACIONES DE MUERTE */}
      {activeChar.hp.current <= 0 && (
        <div className="px-2.5 py-2">
          {(() => {
            const isDead = (activeChar.deathSaves?.failures ?? 0) >= 3;
            const isStable = Boolean(activeChar.deathSaves?.stable) && !isDead;
            return (
              <div
                className={cn(
                  "flex flex-col gap-1.5 rounded-none border border-l-2 p-2.5",
                  isStable
                    ? "border-primary/40 border-l-primary bg-primary/10"
                    : "border-destructive/45 border-l-destructive bg-destructive/10",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "flex items-center gap-1.5 font-semibold",
                      isStable ? "text-primary" : "text-destructive",
                    )}
                  >
                    <SkullIcon className="size-3.5" />
                    {isDead
                      ? "Estado vital"
                      : isStable
                        ? "Estable (0 PG)"
                        : "Salvaciones de muerte"}
                  </span>
                  <span
                    className={cn(
                      "rounded-none border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                      isStable
                        ? "border-primary/35 bg-primary/15 text-primary"
                        : "border-destructive/35 bg-destructive/15 text-destructive",
                    )}
                  >
                    {isDead
                      ? "MUERTO"
                      : isStable
                        ? "ESTABLE · INCONSCIENTE"
                        : "MORIBUNDO"}
                  </span>
                </div>
                {isStable ? (
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    Ya no tira salvaciones contra la muerte; sigue inconsciente
                    hasta recuperar 1+ PG.
                  </p>
                ) : (
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span
                      className="inline-flex items-center gap-1.5 text-success"
                      aria-label={`Éxitos: ${activeChar.deathSaves?.successes ?? 0} de 3`}
                    >
                      <span>Éxitos</span>
                      <span className="inline-flex items-center gap-1">
                        {[0, 1, 2].map((idx) => {
                          const filled =
                            idx < (activeChar.deathSaves?.successes ?? 0);
                          return (
                            <span
                              key={idx}
                              aria-hidden
                              className={cn(
                                "inline-block size-2 rounded-none border",
                                filled
                                  ? "border-success bg-success"
                                  : "border-success/40 bg-transparent",
                              )}
                            />
                          );
                        })}
                      </span>
                    </span>
                    <span
                      className="inline-flex items-center gap-1.5 text-destructive"
                      aria-label={`Fallos: ${activeChar.deathSaves?.failures ?? 0} de 3`}
                    >
                      <span>Fallos</span>
                      <span className="inline-flex items-center gap-1">
                        {[0, 1, 2].map((idx) => {
                          const filled =
                            idx < (activeChar.deathSaves?.failures ?? 0);
                          return (
                            <span
                              key={idx}
                              aria-hidden
                              className={cn(
                                "inline-block size-2 rounded-none border",
                                filled
                                  ? "border-destructive bg-destructive"
                                  : "border-destructive/40 bg-transparent",
                              )}
                            />
                          );
                        })}
                      </span>
                    </span>
                  </div>
                )}
                {onQuickAction && !isStable && !isDead && (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    className="mt-0.5 h-7 w-full rounded-none text-[11px]"
                    onClick={() =>
                      onQuickAction(
                        `Tiro mi salvación contra la muerte para ${activeChar.name}.`,
                      )
                    }
                  >
                    Tirar salvación contra la muerte
                  </Button>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* ESTADO */}
      {(activeChar.conditions.length > 0 ||
        activeChar.exhaustionLevel > 0 ||
        activeChar.concentratingOn ||
        (activeChar.activeEffects && activeChar.activeEffects.length > 0)) && (
        <section
          aria-label="Estado del personaje"
          className="flex flex-wrap gap-1 px-2.5 py-2"
        >
          {activeChar.activeEffects?.map((ef) => (
            <span
              key={ef.id}
              className="inline-flex items-center gap-1 rounded-none border border-dice/35 bg-dice/10 px-1.5 py-0.5 text-[10px] text-dice"
              title={
                ef.concentrationSpell
                  ? `Concentración: ${ef.concentrationSpell}`
                  : ef.labelEs
              }
            >
              {ef.labelEs}
              {ef.remainingRounds !== null ? ` (${ef.remainingRounds}r)` : ""}
            </span>
          ))}
          {activeChar.conditions.map((cond) => {
            const srdCond = getCondition(cond);
            const condIcon = elderberryConditionIcon(cond);
            return (
              <span
                key={cond}
                className="inline-flex items-center gap-1 rounded-none border border-destructive/35 bg-destructive/10 px-1.5 py-0.5 text-[10px] text-destructive"
                title={srdCond?.descriptionEs}
              >
                {condIcon && (
                  <ElderberryIcon name={condIcon} className="size-3" />
                )}
                {srdCond?.nameEs ?? cond}
              </span>
            );
          })}
          {activeChar.exhaustionLevel > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-none border border-primary/35 bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary tabular-nums"
              title={getCondition("exhaustion")?.descriptionEs}
            >
              <ElderberryIcon
                name={elderberryExhaustionIcon(activeChar.exhaustionLevel)}
                className="size-3"
              />
              Agotamiento {activeChar.exhaustionLevel}
            </span>
          )}
          {activeChar.concentratingOn && (
            <span className="inline-flex items-center gap-1 rounded-none border border-dice/35 bg-dice/10 px-1.5 py-0.5 text-[10px] text-dice">
              Concentración · {activeChar.concentratingOn}
            </span>
          )}
        </section>
      )}

      {/* Sub-tabs compactas de Ficha */}
      <div
        role="tablist"
        aria-label="Secciones de la ficha"
        className="grid grid-cols-5 bg-background/80"
      >
        {(
          [
            { id: "combate" as const, label: "Comb." },
            { id: "habilidades" as const, label: "Habil." },
            {
              id: "magia" as const,
              label: "Magia",
              count: activeChar.knownSpells?.length ?? 0,
            },
            {
              id: "equipo" as const,
              label: "Equipo",
              count: activeChar.inventory.length,
            },
            { id: "todo" as const, label: "Todo" },
          ] as ReadonlyArray<{
            id: "combate" | "habilidades" | "magia" | "equipo" | "todo";
            label: string;
            count?: number;
          }>
        ).map((tab) => {
          const selected = fichaTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                playSound("navigation.tab");
                onFichaTabChange(tab.id);
              }}
              className={cn(
                "flex min-h-8 items-center justify-center gap-1 rounded-none border-b-2 px-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                selected
                  ? "border-b-primary bg-primary/[0.06] text-foreground dark:bg-primary/[0.14]"
                  : "border-b-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <span>{tab.label}</span>
              {typeof tab.count === "number" && tab.count > 0 && (
                <span className="font-mono text-[10px] tabular-nums opacity-75">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* COMBATE: ataques rápidos + recursos de clase */}
      {(fichaTab === "combate" || fichaTab === "todo") && (
        <section
          aria-label="Combate y recursos"
          className="flex flex-col gap-2 px-2.5 py-2.5"
        >
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <span className="text-primary" aria-hidden="true">
              —
            </span>
            Ataques rápidos
          </span>
          <div className="flex flex-col gap-1.5">
            {attacks.map((atk) => {
              const mastery = getAttackMasteryMeta(activeChar, atk);
              return (
                <div
                  key={atk.id}
                  className="flex items-center justify-between gap-2 border border-border bg-background/70 px-2 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-foreground">
                      {atk.nameEs}
                    </div>
                    <div className="truncate font-mono text-[10px] text-muted-foreground">
                      {formatAttackRangeEs(atk)}
                      {mastery?.active ? ` · ${mastery.labelEs}` : ""}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-primary">
                      {formatMod(atk.attackBonus)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums text-foreground">
                      <DieIcon
                        die={parseDieType(atk.damageDice)}
                        className="size-3 text-dice"
                      />
                      {atk.damageDice}{" "}
                      <span className="font-normal text-muted-foreground">
                        {formatDamageTypeShortEs(atk.damageType)}
                      </span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {featureUseEntries.length > 0 && (
            <div className="mt-1 flex flex-col gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                <span className="text-primary" aria-hidden="true">
                  —
                </span>
                Recursos de clase
              </span>
              {featureUseEntries.map(([key, pool]) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 border border-border bg-background/70 px-2 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-medium text-foreground">
                      {getFeatureResourceLabelEs(activeChar, key)}
                    </div>
                    <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                      {pool.recharge === "short" ? "Corto" : "Largo"}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="inline-flex items-center gap-0.5">
                      {Array.from({ length: pool.max }, (_, idx) => (
                        <span
                          key={idx}
                          aria-hidden="true"
                          className={cn(
                            "inline-block size-2 border border-primary/60",
                            idx < pool.current
                              ? "bg-primary"
                              : "bg-transparent",
                          )}
                        />
                      ))}
                    </span>
                    <span className="font-mono text-[11px] font-bold tabular-nums text-foreground">
                      {pool.current}/{pool.max}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* MAGIA */}
      {spellStats && (fichaTab === "magia" || fichaTab === "todo") && (
        <section
          aria-label="Magia"
          className="flex flex-col gap-2 px-2.5 py-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-[11px] font-semibold text-dice">
              <SparklesIcon className="size-3" />
              Magia ({ABILITY_SHORT_ES[spellStats.ability] ?? spellStats.ability.toUpperCase()})
            </span>
            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
              CD {spellStats.spellSaveDc} · Atq +{spellStats.spellAttackBonus}
            </span>
          </div>

          {slotLevels.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {slotLevels.map(([lvl, pool]) => (
                <div
                  key={lvl}
                  className="inline-flex items-center gap-1.5 rounded-none border border-dice/30 bg-dice/10 px-2 py-1 font-mono text-[10px] tabular-nums"
                  title={`Espacios de conjuro de nivel ${lvl}`}
                >
                  <ElderberryIcon
                    name={`level-${lvl}`}
                    className="size-3.5 text-dice"
                  />
                  <span className="text-muted-foreground">Nv.{lvl}</span>
                  <span className="inline-flex items-center gap-0.5">
                    {Array.from({ length: pool.max }, (_, idx) => {
                      const filled = idx < pool.current;
                      return (
                        <span
                          key={idx}
                          aria-hidden
                          className={cn(
                            "inline-block size-2 rounded-none border",
                            filled
                              ? "border-dice bg-dice"
                              : "border-dice/55 bg-transparent",
                          )}
                        />
                      );
                    })}
                  </span>
                  <span className="text-foreground/80">
                    {pool.current}/{pool.max}
                  </span>
                </div>
              ))}
            </div>
          )}

          {activeChar.knownSpells && activeChar.knownSpells.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-1.5">
              {activeChar.knownSpells.map((slug) => {
                const insertSpell = onAppendDraft ?? onQuickAction;
                return (
                  <SidebarSpellTile
                    key={slug}
                    slug={slug}
                    actorName={activeChar.name}
                    disabled={activeChar.hp.current <= 0}
                    canInsert={Boolean(insertSpell)}
                    onInsert={(inlineSpell) => insertSpell?.(inlineSpell)}
                  />
                );
              })}
            </div>
          )}
        </section>
      )}

      {!spellStats && fichaTab === "magia" && (
        <section
          aria-label="Sin conjuros"
          className="px-2.5 py-4 text-center text-[11px] text-muted-foreground"
        >
          Este personaje no tiene aptitud mágica.
        </section>
      )}

      {/* PROGRESION: PX / Nivel + Oro / Mercado */}
      <section
        aria-label="Progresión"
        className="flex flex-col gap-2 px-2.5 py-2.5"
      >
        {(() => {
          const xp = activeChar.xp ?? 0;
          const nextXp = getXpForNextLevel(activeChar.level);
          const baseXp = XP_THRESHOLDS_BY_LEVEL[activeChar.level] ?? 0;
          const xpSpan = nextXp !== null ? Math.max(1, nextXp - baseXp) : 1;
          const xpPct =
            nextXp === null
              ? 100
              : Math.max(
                  0,
                  Math.min(100, Math.round(((xp - baseXp) / xpSpan) * 100)),
                );
          const canLevel = canCharacterLevelUp(activeChar);
          const goldPo = activeChar.gold ?? 0;

          return (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono text-[11px] font-semibold text-foreground">
                    Nv. {activeChar.level}
                  </span>
                  <span className="ml-1.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                    {nextXp !== null
                      ? `${xp.toLocaleString("es-AR")} / ${nextXp.toLocaleString("es-AR")} PX`
                      : `${xp.toLocaleString("es-AR")} PX (Máx.)`}
                  </span>
                </div>
                {canLevel && onLevelUp ? (
                  <Button
                    type="button"
                    size="xs"
                    onClick={() => {
                      playSound("interaction.tap");
                      onOpenLevelUp();
                    }}
                    className="h-6 gap-1 rounded-none px-2 text-[11px]"
                  >
                    <ArrowUpCircleIcon className="size-3" />
                    <span>Subir a Nv. {activeChar.level + 1}</span>
                  </Button>
                ) : (
                  showDevEventLog &&
                  (isHost || !isRemoteRoom) &&
                  onLevelUp &&
                  activeChar.level < 20 && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      title="Subir de nivel por hito narrativo (modo desarrollador)"
                      onClick={() => {
                        playSound("interaction.tap");
                        onOpenLevelUp();
                      }}
                      className="h-6 gap-1 rounded-none px-1.5 font-mono text-[10px] text-muted-foreground hover:text-foreground"
                    >
                      <ArrowUpCircleIcon className="size-3" />
                      <span>Hito</span>
                    </Button>
                  )
                )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-none bg-muted">
                <div
                  className={cn(
                    "h-full rounded-none transition-all",
                    canLevel ? "bg-success" : "bg-primary",
                  )}
                  style={{ width: `${xpPct}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                  <CoinsIcon className="size-3.5 text-primary" />
                  <span className="text-muted-foreground">Oro:</span>
                  <span className="font-mono font-semibold text-primary tabular-nums dark:text-primary">
                    {goldPo.toLocaleString("es-AR")} po
                  </span>
                </span>
                {onEconomyAction && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!merchantContext.available}
                    aria-disabled={!merchantContext.available}
                    title={merchantContext.reasonEs}
                    onClick={() => {
                      if (!merchantContext.available) return;
                      playSound("overlay.open");
                      onOpenShop();
                    }}
                    className="h-6 gap-1 rounded-none px-2 text-[11px]"
                  >
                    <StoreIcon className="size-3" />
                    <span>Mercado</span>
                  </Button>
                )}
              </div>
            </div>
          );
        })()}
      </section>

      {/* HABILIDADES */}
      {(fichaTab === "habilidades" || fichaTab === "todo") && (
        <section
          aria-label="Habilidades"
          className="flex flex-col gap-2 px-2.5 py-2.5"
        >
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Habilidades
          </span>
          <div className="grid grid-cols-6 gap-px rounded-none border border-border bg-border text-center font-mono tabular-nums">
            {ABILITY_ORDER.map((ab) => {
              const score = activeChar.abilities[ab];
              const mod = getAbilityModifier(score);
              const isPrimary = primaryAbilities.has(ab);
              const isSaveProf =
                activeChar.savingThrowProficiencies.includes(ab);
              const saveBreakdown = getSavingThrowModifier(
                activeChar,
                ab,
                state.ruleset,
              );
              return (
                <div
                  key={ab}
                  title={
                    isSaveProf
                      ? `Competente en salvación de ${ABILITY_META[ab].nameEs} (${formatMod(saveBreakdown.totalMod)})`
                      : `Salvación de ${ABILITY_META[ab].nameEs} (${formatMod(saveBreakdown.totalMod)})`
                  }
                  className={cn(
                    "relative rounded-none py-1",
                    isPrimary
                      ? "border-t-2 border-t-primary bg-primary/[0.06] dark:bg-primary/[0.14]"
                      : "bg-background/85",
                  )}
                >
                  {isSaveProf && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1 right-1 size-1.5 rounded-full bg-primary"
                    />
                  )}
                  <div
                    className={cn(
                      "font-sans text-[10px] font-medium",
                      isPrimary ? "text-primary" : "text-muted-foreground",
                    )}
                  >
                    {ABILITY_META[ab].shortEs}
                  </div>
                  <div className="text-xs font-semibold">
                    {formatMod(mod)}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    {score}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-1">
            {DISPLAY_SKILLS.map((sk) => {
              const m = getCheckModifier(
                activeChar,
                sk.key,
                state.ruleset,
              ).totalMod;
              return (
                <span
                  key={sk.key}
                  className="rounded-none border border-border bg-background/70 px-1.5 py-0.5 font-mono text-[11px] tabular-nums"
                >
                  <span className="font-sans text-muted-foreground">
                    {sk.label}
                  </span>{" "}
                  {m >= 0 ? `+${m}` : m}
                </span>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
            <div className="flex items-center justify-between border border-border bg-background/70 px-2 py-1 text-[11px]">
              <span className="text-muted-foreground">Perc. pasiva</span>
              <span className="font-mono font-bold tabular-nums text-foreground">
                {passivePerception}
              </span>
            </div>
            <div className="flex items-center justify-between border border-border bg-background/70 px-2 py-1 text-[11px]">
              <span className="text-muted-foreground">Iniciativa</span>
              <span className="font-mono font-bold tabular-nums text-foreground">
                {formatMod(initiativeMod)}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* INVENTARIO */}
      {(fichaTab === "equipo" || fichaTab === "todo") && (
        <section
          aria-label="Inventario"
          className="flex flex-col gap-2 px-2.5 py-2.5"
        >
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Inventario
          </span>
          {(() => {
            const equippedArmorId = resolveEquippedArmorId(activeChar);
            const shieldEquipped = resolveShieldEquipped(activeChar);
            return (
              <ul className="flex flex-col divide-y divide-border/70 border border-border text-foreground/90">
                {activeChar.inventory.map((item) => {
                  const normalizedId = item.itemId.trim().toLowerCase();
                  const isEquippableArmor = isStandardArmorId(normalizedId);
                  const armorSpec = isEquippableArmor
                    ? STANDARD_ARMORS[normalizedId]
                    : null;
                  const equipped =
                    item.quantity > 0 &&
                    (normalizedId === "shield"
                      ? shieldEquipped
                      : isEquippableArmor
                        ? equippedArmorId === normalizedId
                        : Boolean(item.equipped));

                  return (
                    <li
                      key={item.itemId}
                      className="flex items-center justify-between gap-2 rounded-none bg-background/60 px-2 py-1"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="truncate">{item.name}</span>
                        {equipped && (
                          <span className="shrink-0 rounded-none border border-success/40 bg-success/15 px-1 py-0.5 font-mono text-[10px] font-medium text-success">
                            [Equipado]
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          ×{item.quantity}
                        </span>
                        {isEquippableArmor &&
                          item.quantity > 0 &&
                          onEconomyAction && (
                            <Button
                              type="button"
                              size="xs"
                              variant={equipped ? "outline" : "secondary"}
                              disabled={economyBusy}
                              title={
                                armorSpec
                                  ? `${armorSpec.nameEs} · CA ${armorSpec.category === "shield" ? "+2" : armorSpec.baseAc}`
                                  : undefined
                              }
                              onClick={() =>
                                void onHandleQuickEquipToggle(
                                  item.itemId,
                                  equipped,
                                )
                              }
                              className="h-5 rounded-none px-1.5 text-[10px]"
                            >
                              {equipped ? "Quitar" : "Equipar"}
                            </Button>
                          )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            );
          })()}
        </section>
      )}

      {/* PERFIL (compacto dentro de Todo) */}
      {profile && fichaTab === "todo" && (
        <section
          aria-label="Perfil del personaje"
          className="flex flex-col gap-2 px-2.5 py-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              <span className="text-primary" aria-hidden="true">
                —
              </span>
              Perfil
            </span>
            <button
              type="button"
              onClick={() => {
                playSound("interaction.tap");
                onOpenSheetModal();
              }}
              className="font-mono text-[10px] text-primary underline underline-offset-2 hover:opacity-80"
            >
              Abrir dossier completo
            </button>
          </div>
          <div className="flex flex-col gap-1 border border-border bg-background/70 px-2.5 py-2 text-[11px]">
            <p className="text-foreground">
              <strong className="font-medium text-muted-foreground">
                Carácter:
              </strong>{" "}
              {profile.personalityEs}
            </p>
            <p className="text-muted-foreground">
              <strong className="font-medium text-foreground">
                Bajo presión:
              </strong>{" "}
              {profile.underPressureEs}
            </p>
          </div>
        </section>
      )}

      {/* DESCANSOS */}
      {!state.combat?.active &&
        onQuickAction &&
        (fichaTab === "combate" ||
          fichaTab === "equipo" ||
          fichaTab === "habilidades" ||
          fichaTab === "todo") && (
          <section
            aria-label="Descansos"
            className="grid grid-cols-2 gap-1.5 px-2.5 py-2.5"
          >
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={
                activeChar.hp.current <= 0 &&
                (activeChar.deathSaves?.failures ?? 0) >= 3
              }
              className="min-h-8 rounded-none text-[11px]"
              onClick={() => onQuickAction("/descanso corto")}
              title="Escribe /descanso corto en el chat"
            >
              <MoonIcon className="size-3 text-success" />
              {isGroup ? "Descanso corto (grupo)" : "Descanso corto"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={
                activeChar.hp.current <= 0 &&
                (activeChar.deathSaves?.failures ?? 0) >= 3
              }
              className="min-h-8 rounded-none text-[11px]"
              onClick={() => onQuickAction("/descanso largo")}
              title="Escribe /descanso largo en el chat"
            >
              <MoonIcon className="size-3 text-dice" />
              {isGroup ? "Descanso largo (grupo)" : "Descanso largo"}
            </Button>
          </section>
        )}
    </>
  );
}

"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Switch } from "@base-ui/react/switch";
import {
  BotIcon,
  CheckIcon,
  Code2Icon,
  KeyboardIcon,
  LockIcon,
  LogOutIcon,
  PaletteIcon,
  RotateCcwIcon,
  SearchIcon,
  SparklesIcon,
  UserIcon,
  Volume2Icon,
  XIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import * as React from "react";

import { AUTH_CHANGED_EVENT, useAuthAccess } from "@/components/auth-dialog";
import { Avatar } from "@/components/game/avatar";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import { MODELS, type ReasoningEffort } from "@/lib/models";
import { NARRATIVE_STYLES } from "@/lib/ai/narrative-style";
import {
  type StreamSpeed,
  useAppSettings,
} from "@/lib/settings/app-settings";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  DEFAULT_FISH_NARRATOR_VOICE_ID,
  TTS_MODELS,
  VOICE_ARCHETYPES,
  type TtsModelId,
} from "@/lib/tts-models";
import { cn } from "@/lib/utils";

export type SettingsCategoryId =
  | "cuenta"
  | "apariencia"
  | "motor"
  | "voz"
  | "atajos"
  | "dev";

const SETTINGS_CATEGORIES: ReadonlyArray<{
  id: SettingsCategoryId;
  label: string;
  icon: typeof UserIcon;
}> = [
  { id: "cuenta", label: "Cuenta y acceso", icon: UserIcon },
  { id: "apariencia", label: "Apariencia y sonido", icon: PaletteIcon },
  { id: "motor", label: "Motor DM e IA", icon: BotIcon },
  { id: "voz", label: "Voz y narración", icon: Volume2Icon },
  { id: "atajos", label: "Atajos de teclado", icon: KeyboardIcon },
  { id: "dev", label: "Desarrollador", icon: Code2Icon },
];

const STREAM_SPEED_OPTIONS: ReadonlyArray<{
  value: StreamSpeed;
  label: string;
}> = [
  { value: "slow", label: "Lenta" },
  { value: "normal", label: "Normal" },
  { value: "fast", label: "Rápida" },
  { value: "instant", label: "Sin pausa" },
];

const REASONING_OPTIONS: ReadonlyArray<{
  value: ReasoningEffort;
  label: string;
  hint: string;
}> = [
  {
    value: "none",
    label: "Apagado",
    hint: "Respuesta directa y latencia mínima; menor consumo.",
  },
  {
    value: "low",
    label: "Bajo",
    hint: "Razonamiento breve para reglas y transiciones ágiles.",
  },
  {
    value: "medium",
    label: "Medio",
    hint: "Balance entre táctica, memoria y tiempo de respuesta.",
  },
  {
    value: "high",
    label: "Alto",
    hint: "Máxima profundidad narrativa; mayor espera y créditos.",
  },
];

const TTS_SPEED_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0.9, label: "0.9x" },
  { value: 1.0, label: "1.0x" },
  { value: 1.15, label: "1.15x" },
];

function SettingSwitchRow({
  label,
  description,
  checked,
  disabled = false,
  onCheckedChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = React.useId();

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 px-3 py-2.5 transition-opacity",
        disabled && "opacity-55",
      )}
    >
      <label
        htmlFor={id}
        className={cn(
          "flex min-w-0 flex-1 flex-col gap-0.5",
          disabled ? "cursor-not-allowed" : "cursor-pointer",
        )}
      >
        <span className="text-xs font-medium text-foreground">{label}</span>
        {description && (
          <span className="text-[11px] leading-snug text-muted-foreground">
            {description}
          </span>
        )}
      </label>
      <Switch.Root
        id={id}
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onCheckedChange={onCheckedChange}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-none border p-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
          checked ? "border-primary/60 bg-primary" : "border-border bg-muted",
        )}
      >
        <Switch.Thumb
          className={cn(
            "pointer-events-none block size-3.5 rounded-none bg-background transition-transform",
            checked ? "translate-x-4" : "translate-x-0",
          )}
        />
      </Switch.Root>
    </div>
  );
}

function SettingGroup({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {title}
      </span>
      <div className="divide-y divide-border/70 rounded-none border border-border bg-background">
        {children}
      </div>
    </div>
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT")
  );
}

export function SettingsPanel() {
  const [open, setOpen] = React.useState(false);
  const [activeCat, setActiveCat] =
    React.useState<SettingsCategoryId>("cuenta");
  const [searchQuery, setSearchQuery] = React.useState("");
  const { playSound, muted, setMuted } = useSensoryUI();
  const { theme, setTheme } = useTheme();
  const { settings, updateSettings, resetSettings } = useAppSettings();
  const { tier, authenticated, email, loading: authLoading, refresh } =
    useAuthAccess();

  const isGuest = tier === "guest";
  const allDevHidden =
    !settings.showDevContextMeter &&
    !settings.showDevTensionMeter &&
    !settings.showDevLatencyTimer &&
    !settings.showDevReasoningView &&
    !settings.showDevEventLog;

  const effectiveTextModelId = React.useMemo(() => {
    const selected = MODELS.find((m) => m.id === settings.textModel);
    if (isGuest) {
      if (selected && selected.accessTier === "free") {
        return selected.id;
      }
      return (
        MODELS.find((m) => m.accessTier === "free")?.id ?? settings.textModel
      );
    }
    return selected?.id ?? MODELS[0]?.id ?? settings.textModel;
  }, [isGuest, settings.textModel]);

  const selectedTextModelOption =
    MODELS.find((m) => m.id === effectiveTextModelId) ?? MODELS[0];
  const selectedModelSupportsReasoning =
    selectedTextModelOption?.supportsReasoning !== false;

  const activeReasoningOption =
    REASONING_OPTIONS.find((opt) => opt.value === settings.reasoningEffort) ??
    REASONING_OPTIONS[0]!;
  const activeNarrativeStyle =
    NARRATIVE_STYLES.find((opt) => opt.id === settings.narrativeStyle) ??
    NARRATIVE_STYLES[0]!;

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (nextOpen === open) {
        return;
      }
      setOpen(nextOpen);
      if (!nextOpen) {
        setSearchQuery("");
      }
      void playSound(nextOpen ? "overlay.open" : "overlay.close");
    },
    [open, playSound],
  );

  // Global shortcuts: `P` opens/closes settings, `D` mutes/unmutes sound
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTypingTarget(event.target)
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === "p") {
        handleOpenChange(!open);
      } else if (key === "d") {
        setMuted(!muted);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleOpenChange, muted, open, setMuted]);

  React.useEffect(() => {
    function onOpenSettings(event: Event) {
      const detail = (
        event as CustomEvent<{ category?: SettingsCategoryId } | undefined>
      ).detail;
      if (detail?.category) {
        setActiveCat(detail.category);
      }
      setSearchQuery("");
      handleOpenChange(true);
    }
    window.addEventListener("dungeons:open-settings", onOpenSettings);
    return () =>
      window.removeEventListener("dungeons:open-settings", onOpenSettings);
  }, [handleOpenChange]);

  function handleOpenAuth() {
    void playSound("overlay.open");
    setOpen(false);
    window.dispatchEvent(new Event("dungeons:open-auth"));
  }

  function handleToggleSound() {
    void playSound("interaction.toggle");
  }

  async function handleSignOut() {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    await refresh();
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
    void playSound("notification.success");
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchesQuery = React.useCallback(
    (...terms: string[]) => {
      if (!normalizedQuery) return true;
      return terms.join(" ").toLowerCase().includes(normalizedQuery);
    },
    [normalizedQuery],
  );

  const showCuenta =
    normalizedQuery.length > 0
      ? matchesQuery(
          "cuenta acceso sesion whitelist invitado email perfil cerrar",
        )
      : activeCat === "cuenta";

  const showApariencia =
    normalizedQuery.length > 0
      ? matchesQuery(
          "apariencia tema claro oscuro sistema sonido efectos sensory velocidad texto streaming",
        )
      : activeCat === "apariencia";

  const showMotor =
    normalizedQuery.length > 0
      ? matchesQuery(
          "motor modelo ia dm whale dice razonamiento thinking latencia creditos",
        )
      : activeCat === "motor";

  const showVoz =
    normalizedQuery.length > 0
      ? matchesQuery(
          "voz narracion tts fish drama heygen velocidad auto reproducir casting speaker arquetipo",
        )
      : activeCat === "voz";

  const showAtajos =
    normalizedQuery.length > 0
      ? matchesQuery(
          "atajos teclado shortcut ctrl alt ficha diario tablero dictado microfono sonido tema",
        )
      : activeCat === "atajos";

  const showDev =
    normalizedQuery.length > 0
      ? matchesQuery(
          "desarrollador dev contexto tokens tension cronometro razonamiento log seq ruleset",
        )
      : activeCat === "dev";

  const activeCategoryMeta =
    SETTINGS_CATEGORIES.find((c) => c.id === activeCat) ??
    SETTINGS_CATEGORIES[0]!;

  const noSearchMatches =
    normalizedQuery.length > 0 &&
    !showCuenta &&
    !showApariencia &&
    !showMotor &&
    !showVoz &&
    !showAtajos &&
    !showDev;

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 overscroll-contain bg-black/55 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          role="dialog"
          aria-modal="true"
          className="fixed top-1/2 left-1/2 z-50 flex h-[min(88svh,600px)] w-[min(95vw,780px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-none border border-border bg-card text-xs text-card-foreground shadow-xl outline-none overscroll-contain transition-[opacity,transform] duration-150 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0 md:flex-row"
        >
          {/* Columna izquierda: buscador + 6 categorías */}
          <nav
            aria-label="Categorías de ajustes"
            className="flex shrink-0 flex-col gap-2.5 border-b border-border bg-sidebar p-2.5 md:w-[212px] md:border-r md:border-b-0 md:p-3"
          >
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar ajuste…"
                aria-label="Buscar ajuste"
                className="h-8 w-full rounded-none border border-border bg-background pr-2.5 pl-8 text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring"
              />
            </div>

            <div
              role="tablist"
              aria-label="Secciones de configuración"
              className="flex gap-1 overflow-x-auto md:flex-1 md:flex-col md:overflow-y-auto"
            >
              {SETTINGS_CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                const selected = !normalizedQuery && activeCat === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      handleToggleSound();
                      setSearchQuery("");
                      setActiveCat(cat.id);
                    }}
                    className={cn(
                      "flex h-8 shrink-0 items-center gap-2 rounded-none border-b-2 px-2.5 text-left text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9 md:w-full md:border-b-0 md:border-l-2",
                      selected
                        ? "border-primary bg-primary/[0.06] text-foreground dark:bg-primary/[0.14]"
                        : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" />
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Columna derecha: contenido */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border/70 px-4">
              <div className="min-w-0">
                <Dialog.Title className="truncate font-serif text-base font-semibold tracking-tight text-foreground">
                  {normalizedQuery
                    ? `Resultados para «${searchQuery.trim()}»`
                    : activeCategoryMeta.label}
                </Dialog.Title>
                <Dialog.Description className="sr-only">
                  Configurá tu cuenta, apariencia, modelo del DM, voz TTS,
                  atajos y herramientas de desarrollador.
                </Dialog.Description>
              </div>
              <Dialog.Close
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Cerrar ajustes"
                    className="shrink-0 rounded-none text-muted-foreground hover:text-foreground"
                  >
                    <XIcon className="size-4" />
                  </Button>
                }
              />
            </div>

            <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
              {noSearchMatches && (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No encontramos ajustes que coincidan con «{searchQuery.trim()}
                  ».
                </p>
              )}

              {/* 1. Cuenta y acceso */}
              {showCuenta && (
                <SettingGroup title="Perfil y acceso">
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar
                        id={email ?? "guest"}
                        name={email ?? "Invitado"}
                        size="md"
                        active={!isGuest}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-foreground">
                          {email ?? "Sesión local de invitado"}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {authLoading
                            ? "Verificando estado de acceso…"
                            : isGuest
                              ? authenticated
                                ? "Cuenta autenticada sin whitelist"
                                : "Iniciá sesión para desbloquear modelos pagos y voz TTS"
                              : "Acceso completo · Modelos avanzados, Dice v2 y TTS"}
                        </div>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-none border px-2 py-0.5 font-mono text-[10px] font-medium",
                        isGuest
                          ? "border-border bg-muted text-muted-foreground"
                          : "border-success/40 bg-success/10 text-success",
                      )}
                    >
                      {authLoading
                        ? "…"
                        : isGuest
                          ? authenticated
                            ? "Sin whitelist"
                            : "Invitado"
                          : "Autorizado"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-foreground">
                        {authenticated ? "Gestionar sesión" : "Iniciar sesión"}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {authenticated
                          ? "Podés cambiar de cuenta o cerrar sesión en este navegador."
                          : "Autenticación con cuenta autorizada (Supabase)."}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={handleOpenAuth}
                        className="h-7 rounded-none text-[11px]"
                      >
                        {authenticated ? "Ver cuenta" : "Iniciar sesión"}
                      </Button>
                      {authenticated && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => void handleSignOut()}
                          className="h-7 rounded-none text-[11px] text-muted-foreground hover:text-destructive"
                        >
                          <LogOutIcon className="size-3" />
                          <span>Salir</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </SettingGroup>
              )}

              {/* 2. Apariencia y sonido */}
              {showApariencia && (
                <>
                  <SettingGroup title="Interfaz y audio">
                    <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-foreground">
                          Tema visual
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          Papel cálido claro u obsidiana nocturna (atajo{" "}
                          <span className="font-mono">N</span>).
                        </div>
                      </div>
                      <div
                        role="radiogroup"
                        aria-label="Tema visual"
                        className="inline-flex shrink-0 rounded-none border border-border bg-muted p-0.5"
                      >
                        {(
                          [
                            { id: "dark", label: "Oscuro" },
                            { id: "light", label: "Claro" },
                            { id: "system", label: "Sistema" },
                          ] as const
                        ).map((opt) => {
                          const active = (theme ?? "dark") === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => {
                                handleToggleSound();
                                setTheme(opt.id);
                              }}
                              className={cn(
                                "h-6 rounded-none px-2 text-[11px] font-medium transition-colors",
                                active
                                  ? "border border-primary/40 bg-card text-foreground"
                                  : "text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <SettingSwitchRow
                      label="Efectos de sonido (Sensory UI)"
                      description="Feedback táctil sutil en dados, turnos y paneles (atajo D)."
                      checked={!muted}
                      onCheckedChange={(enabled) => {
                        setMuted(!enabled);
                        if (enabled) {
                          void playSound("interaction.toggle");
                        }
                      }}
                    />
                  </SettingGroup>

                  <SettingGroup title="Lectura narrativa">
                    <div className="flex flex-col gap-2 px-3 py-2.5">
                      <div>
                        <div className="text-xs font-medium text-foreground">
                          Velocidad del texto
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          Cadencia del streaming mientras narra el Dungeon
                          Master.
                        </div>
                      </div>
                      <div
                        role="radiogroup"
                        aria-label="Velocidad del streaming de texto"
                        className="grid grid-cols-4 gap-1 rounded-none border border-border bg-muted p-1"
                      >
                        {STREAM_SPEED_OPTIONS.map((opt) => {
                          const active = settings.streamSpeed === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => {
                                if (settings.streamSpeed !== opt.value) {
                                  handleToggleSound();
                                  updateSettings({ streamSpeed: opt.value });
                                }
                              }}
                              className={cn(
                                "min-h-7 rounded-none px-1.5 py-1 text-[11px] font-medium transition-colors",
                                active
                                  ? "border border-primary/40 bg-card text-foreground"
                                  : "text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </SettingGroup>
                </>
              )}

              {/* 3. Motor DM e IA */}
              {showMotor && (
                <>
                  <SettingGroup title="Modelo de Texto (DM)">
                    <div className="flex flex-col gap-2.5 p-3">
                      <div
                        role="radiogroup"
                        aria-label="Modelo de texto del Dungeon Master"
                        className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
                      >
                        {MODELS.map((model) => {
                          const locked =
                            model.accessTier === "whitelisted" && isGuest;
                          const selected =
                            effectiveTextModelId === model.id && !locked;

                          return (
                            <button
                              key={model.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={locked}
                              onClick={() => {
                                if (locked) return;
                                handleToggleSound();
                                updateSettings({ textModel: model.id });
                              }}
                              className={cn(
                                "flex min-h-10 items-center justify-between gap-2 rounded-none border px-3 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                locked
                                  ? "cursor-not-allowed border-border/60 bg-muted/40 opacity-60"
                                  : selected
                                    ? "border-primary/50 bg-primary/[0.08] text-foreground dark:bg-primary/[0.15]"
                                    : "border-border bg-card text-foreground/90 hover:bg-muted/50",
                              )}
                            >
                              <span className="truncate text-xs font-medium">
                                {model.name}
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                {model.badge && !locked && (
                                  <span className="inline-flex items-center rounded-none border border-primary/40 bg-primary/10 px-1 py-0.5 font-mono text-[10px] font-medium text-primary">
                                    {model.badge}
                                  </span>
                                )}
                                {locked ? (
                                  <LockIcon
                                    className="size-3 text-muted-foreground"
                                    aria-label="Solo Whitelist"
                                  />
                                ) : selected ? (
                                  <span className="inline-flex size-4 items-center justify-center rounded-none bg-primary/20 text-primary">
                                    <CheckIcon className="size-2.5" />
                                  </span>
                                ) : null}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {selectedTextModelOption?.engine === "v2" && !isGuest && (
                        <p className="rounded-none border border-primary/30 bg-primary/[0.06] px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground">
                          Motor en 2 pasadas fijado por el servidor (Pass 1
                          mecánicas + Pass 2 narración sin spoilers en{" "}
                          <span className="font-mono text-foreground">
                            deepseek-v4.1-flash-1214
                          </span>
                          ).
                        </p>
                      )}

                      {isGuest && (
                        <div className="flex items-center justify-between gap-2 rounded-none border border-border bg-muted/40 px-2.5 py-2 text-[11px]">
                          <span className="text-muted-foreground">
                            {authenticated
                              ? "Tu cuenta aún no está en la whitelist."
                              : "Desbloqueá Whale y Dice v2 iniciando sesión."}
                          </span>
                          <button
                            type="button"
                            onClick={handleOpenAuth}
                            className="shrink-0 font-medium text-primary underline underline-offset-2 hover:opacity-80"
                          >
                            {authenticated ? "Ver cuenta" : "Iniciar sesión"}
                          </button>
                        </div>
                      )}
                    </div>
                  </SettingGroup>

                  <SettingGroup title="Razonamiento (Thinking)">
                    <div className="flex flex-col gap-2 p-3">
                      <div
                        role="radiogroup"
                        aria-label="Nivel de razonamiento del modelo"
                        className="grid grid-cols-4 gap-1 rounded-none border border-border bg-muted p-1"
                      >
                        {REASONING_OPTIONS.map((option) => {
                          const active =
                            settings.reasoningEffort === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => {
                                if (settings.reasoningEffort !== option.value) {
                                  handleToggleSound();
                                  updateSettings({
                                    reasoningEffort: option.value,
                                  });
                                }
                              }}
                              className={cn(
                                "min-h-8 rounded-none px-2 py-1 text-[11px] font-medium transition-colors",
                                active
                                  ? "border border-primary/40 bg-card text-foreground"
                                  : "text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>

                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {activeReasoningOption.label}:
                        </span>{" "}
                        {activeReasoningOption.hint} Aumentar el esfuerzo mejora
                        la consistencia del DM, pero incrementa la latencia y el
                        consumo de créditos.
                      </p>

                      {!selectedModelSupportsReasoning && (
                        <p className="rounded-none border border-border bg-card px-2.5 py-1.5 text-[11px] text-muted-foreground">
                          {selectedTextModelOption?.name ?? "Este modelo"} no usa
                          razonamiento extendido; este ajuste se aplica al
                          volver a Whale.
                        </p>
                      )}
                    </div>
                  </SettingGroup>

                  <SettingGroup title="Estilo de narración">
                    <div className="flex flex-col gap-2 p-3">
                      <div
                        role="radiogroup"
                        aria-label="Estilo de narración del DM"
                        className="grid grid-cols-2 gap-1 rounded-none border border-border bg-muted p-1"
                      >
                        {NARRATIVE_STYLES.map((option) => {
                          const active =
                            settings.narrativeStyle === option.id;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => {
                                if (settings.narrativeStyle !== option.id) {
                                  handleToggleSound();
                                  updateSettings({
                                    narrativeStyle: option.id,
                                  });
                                }
                              }}
                              className={cn(
                                "min-h-8 rounded-none px-2 py-1 text-[11px] font-medium transition-colors",
                                active
                                  ? "border border-primary/40 bg-card text-foreground"
                                  : "text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>

                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {activeNarrativeStyle.label}:
                        </span>{" "}
                        {activeNarrativeStyle.hint} Aplica a Whale y a Dice v2
                        (solo al narrador; no cambia las reglas).
                      </p>
                    </div>
                  </SettingGroup>
                </>
              )}

              {/* 4. Voz y narración (TTS) */}
              {showVoz && (
                <SettingGroup title="Voz del Dungeon Master (TTS)">
                  {isGuest ? (
                    <div className="flex flex-col gap-2.5 p-3">
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        {authenticated
                          ? "Tu cuenta está autenticada, pero la voz con HeyGen y Fish requiere estar en la whitelist."
                          : "Iniciá sesión con una cuenta autorizada para escuchar al Dungeon Master con HeyGen o Fish."}
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleOpenAuth}
                        className="w-full rounded-none border-primary/45 text-primary hover:bg-primary/10"
                      >
                        <LockIcon className="size-3.5" />
                        {authenticated
                          ? "Revisar estado de acceso"
                          : "Iniciar sesión para habilitar voz"}
                      </Button>
                    </div>
                  ) : (
                    <>
                      <SettingSwitchRow
                        label="Activar voz del Dungeon Master"
                        description="Habilita los controles de audio en cada respuesta del DM."
                        checked={settings.ttsEnabled}
                        onCheckedChange={(checked) => {
                          handleToggleSound();
                          updateSettings({ ttsEnabled: checked });
                        }}
                      />

                      <div
                        className={cn(
                          "flex flex-col gap-2 p-3 transition-opacity",
                          !settings.ttsEnabled &&
                            "pointer-events-none opacity-50",
                        )}
                      >
                        <span className="text-xs font-medium text-foreground">
                          Motor de voz
                        </span>
                        <div
                          role="radiogroup"
                          aria-label="Selector de modelo de voz TTS"
                          className="grid grid-cols-1 gap-1.5 sm:grid-cols-3"
                        >
                          {TTS_MODELS.map((ttsModel) => {
                            const active = settings.ttsModel === ttsModel.id;
                            return (
                              <button
                                key={ttsModel.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                disabled={!settings.ttsEnabled}
                                onClick={() => {
                                  handleToggleSound();
                                  updateSettings({
                                    ttsModel: ttsModel.id as TtsModelId,
                                  });
                                }}
                                className={cn(
                                  "flex min-h-9 items-center justify-between gap-2 rounded-none border px-2.5 py-1.5 text-left transition-colors",
                                  active
                                    ? "border-success/45 bg-success/10 text-foreground"
                                    : "border-border bg-card text-foreground/90 hover:bg-muted/50",
                                )}
                              >
                                <span className="truncate text-xs font-medium">
                                  {ttsModel.name}
                                </span>
                                {active && (
                                  <CheckIcon className="size-3 shrink-0 text-success" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] leading-snug text-muted-foreground">
                          {
                            (
                              TTS_MODELS.find(
                                (m) => m.id === settings.ttsModel,
                              ) ?? TTS_MODELS[0]
                            )?.description
                          }
                        </p>
                      </div>

                      <div
                        className={cn(
                          "flex items-center justify-between gap-2 px-3 py-2.5 transition-opacity",
                          !settings.ttsEnabled &&
                            "pointer-events-none opacity-50",
                        )}
                      >
                        <span className="text-xs font-medium text-foreground">
                          Velocidad de voz
                        </span>
                        <div
                          role="radiogroup"
                          aria-label="Velocidad de reproducción TTS"
                          className="inline-flex rounded-none border border-border bg-muted p-0.5"
                        >
                          {TTS_SPEED_OPTIONS.map((opt) => {
                            const active =
                              Math.abs(settings.ttsSpeed - opt.value) < 0.01;
                            return (
                              <button
                                key={opt.label}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                disabled={!settings.ttsEnabled}
                                onClick={() => {
                                  handleToggleSound();
                                  updateSettings({ ttsSpeed: opt.value });
                                }}
                                className={cn(
                                  "min-h-6 rounded-none px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums transition-colors",
                                  active
                                    ? "bg-card text-foreground"
                                    : "text-muted-foreground hover:text-foreground",
                                )}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <SettingSwitchRow
                        label="Auto-reproducir narración al terminar turno"
                        description="Lee automáticamente en voz alta la respuesta nueva del DM."
                        checked={settings.ttsAutoPlay}
                        disabled={!settings.ttsEnabled}
                        onCheckedChange={(checked) => {
                          handleToggleSound();
                          updateSettings({ ttsAutoPlay: checked });
                        }}
                      />

                      <details
                        className={cn(
                          "hud-accordion group transition-opacity",
                          !settings.ttsEnabled &&
                            "pointer-events-none opacity-50",
                        )}
                      >
                        <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-xs font-medium text-foreground select-none hover:bg-muted/40">
                          <span>Casting multi-voz (Fish / Drama 3)</span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {"<|speaker:0..N|>"}
                          </span>
                        </summary>
                        <div className="flex flex-col gap-2 border-t border-border/70 p-3">
                          <p className="text-[11px] leading-snug text-muted-foreground">
                            Narrador principal (speaker 0) y voces de respaldo
                            por arquetipo de NPC. Los IDs por personaje se
                            editan en{" "}
                            <span className="font-medium text-foreground">
                              Diario → PNJs
                            </span>
                            .
                          </p>
                          <label className="flex flex-col gap-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] text-muted-foreground">
                                Narrador (speaker 0)
                              </span>
                              <button
                                type="button"
                                disabled={!settings.ttsEnabled}
                                onClick={() =>
                                  updateSettings({
                                    ttsVoiceCast: {
                                      ...settings.ttsVoiceCast,
                                      narrator: DEFAULT_FISH_NARRATOR_VOICE_ID,
                                    },
                                  })
                                }
                                className="font-mono text-[10px] text-primary hover:underline"
                              >
                                Restaurar por defecto
                              </button>
                            </div>
                            <input
                              type="text"
                              value={settings.ttsVoiceCast.narrator}
                              disabled={!settings.ttsEnabled}
                              onChange={(e) =>
                                updateSettings({
                                  ttsVoiceCast: {
                                    ...settings.ttsVoiceCast,
                                    narrator: e.target.value,
                                  },
                                })
                              }
                              placeholder={DEFAULT_FISH_NARRATOR_VOICE_ID}
                              className="h-8 w-full rounded-none border border-border bg-card px-2 font-mono text-[11px] text-foreground outline-none focus-visible:border-ring"
                            />
                          </label>

                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {VOICE_ARCHETYPES.map((arch) => (
                              <label
                                key={arch.id}
                                className="flex flex-col gap-0.5"
                                title={arch.hintEs}
                              >
                                <span className="truncate text-[10px] font-medium text-muted-foreground">
                                  {arch.labelEs}
                                </span>
                                <input
                                  type="text"
                                  value={
                                    settings.ttsVoiceCast.archetypes[arch.id]
                                  }
                                  disabled={!settings.ttsEnabled}
                                  onChange={(e) =>
                                    updateSettings({
                                      ttsVoiceCast: {
                                        ...settings.ttsVoiceCast,
                                        archetypes: {
                                          ...settings.ttsVoiceCast.archetypes,
                                          [arch.id]: e.target.value,
                                        },
                                      },
                                    })
                                  }
                                  placeholder="ID Fish Audio (opcional)"
                                  className="h-7 w-full rounded-none border border-border bg-card px-2 font-mono text-[10px] text-foreground outline-none focus-visible:border-ring"
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      </details>
                    </>
                  )}
                </SettingGroup>
              )}

              {/* 5. Atajos de teclado */}
              {showAtajos && (
                <>
                  <SettingGroup title="Navegación y mesa">
                    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-muted-foreground">
                      <span className="text-foreground">
                        Colapsar o expandir barra izquierda
                      </span>
                      <KbdGroup>
                        <Kbd>Ctrl</Kbd>
                        <span>+</span>
                        <Kbd>B</Kbd>
                      </KbdGroup>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-muted-foreground">
                      <span className="text-foreground">
                        Abrir o cambiar a Ficha / Diario / Tablero
                      </span>
                      <KbdGroup>
                        <Kbd>Alt</Kbd>
                        <span>+</span>
                        <Kbd>1</Kbd>
                        <Kbd>2</Kbd>
                        <Kbd>3</Kbd>
                      </KbdGroup>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-muted-foreground">
                      <span className="text-foreground">
                        Abrir o cerrar ajustes
                      </span>
                      <Kbd>P</Kbd>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-muted-foreground">
                      <span className="text-foreground">
                        Iniciar o terminar dictado (STT)
                      </span>
                      <KbdGroup>
                        <Kbd>Alt</Kbd>
                        <span>+</span>
                        <Kbd>M</Kbd>
                      </KbdGroup>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-muted-foreground">
                      <span className="text-foreground">
                        Silenciar o activar sonido
                      </span>
                      <Kbd>D</Kbd>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-muted-foreground">
                      <span className="text-foreground">Cambiar tema</span>
                      <Kbd>N</Kbd>
                    </div>
                  </SettingGroup>

                  <SettingGroup title="Tablero táctico">
                    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-muted-foreground">
                      <span className="text-foreground">
                        Herramientas Mover / Medir / Tiza
                      </span>
                      <KbdGroup>
                        <Kbd>V</Kbd>
                        <Kbd>M</Kbd>
                        <Kbd>T</Kbd>
                      </KbdGroup>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-muted-foreground">
                      <span className="text-foreground">
                        Mover ficha seleccionada
                      </span>
                      <Kbd>↑ ↓ ← →</Kbd>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-muted-foreground">
                      <span className="text-foreground">
                        Zoom y ajustar grilla
                      </span>
                      <KbdGroup>
                        <Kbd>+</Kbd>
                        <Kbd>-</Kbd>
                        <Kbd>0</Kbd>
                      </KbdGroup>
                    </div>
                  </SettingGroup>
                </>
              )}

              {/* 6. Desarrollador */}
              {showDev && (
                <SettingGroup title="Instrumentación técnica">
                  <SettingSwitchRow
                    label="Ocultar componentes de desarrollador"
                    description="Apaga o enciende todos los indicadores técnicos de una sola vez."
                    checked={allDevHidden}
                    onCheckedChange={(hideAll) => {
                      handleToggleSound();
                      const show = !hideAll;
                      updateSettings({
                        showDevContextMeter: show,
                        showDevTensionMeter: show,
                        showDevLatencyTimer: show,
                        showDevReasoningView: show,
                        showDevEventLog: show,
                      });
                    }}
                  />
                  <SettingSwitchRow
                    label="Medidor de contexto LLM"
                    description="Tokens estimados y ventana de mensajes sobre el input."
                    checked={settings.showDevContextMeter}
                    onCheckedChange={(checked) => {
                      handleToggleSound();
                      updateSettings({ showDevContextMeter: checked });
                    }}
                  />
                  <SettingSwitchRow
                    label="Termómetro de tensión (HUD)"
                    description="Indicador de tensión narrativa 0–100, fase de turno y acto macro."
                    checked={settings.showDevTensionMeter}
                    onCheckedChange={(checked) => {
                      handleToggleSound();
                      updateSettings({ showDevTensionMeter: checked });
                    }}
                  />
                  <SettingSwitchRow
                    label="Velocidad / cronómetro de respuesta"
                    description="Temporizador en vivo mientras el DM resuelve y narra."
                    checked={settings.showDevLatencyTimer}
                    onCheckedChange={(checked) => {
                      handleToggleSound();
                      updateSettings({ showDevLatencyTimer: checked });
                    }}
                  />
                  <SettingSwitchRow
                    label="Vista de razonamiento en mensajes"
                    description="Bloques de pensamiento interno dentro de la traza del turno."
                    checked={settings.showDevReasoningView}
                    onCheckedChange={(checked) => {
                      handleToggleSound();
                      updateSettings({ showDevReasoningView: checked });
                    }}
                  />
                  <SettingSwitchRow
                    label="Historial técnico de eventos (Log y seq)"
                    description="Muestra la sub-pestaña Log, los números de secuencia y el ruleset en Diario."
                    checked={settings.showDevEventLog}
                    onCheckedChange={(checked) => {
                      handleToggleSound();
                      updateSettings({ showDevEventLog: checked });
                    }}
                  />
                </SettingGroup>
              )}
            </div>

            {/* Pie */}
            <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-t border-border/70 px-4">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <SparklesIcon className="size-3 text-primary" />
                <span>Esc · P para abrir o cerrar</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="rounded-none"
                onClick={() => {
                  void playSound("interaction.tap");
                  resetSettings();
                }}
              >
                <RotateCcwIcon className="size-3" />
                Restablecer
              </Button>
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

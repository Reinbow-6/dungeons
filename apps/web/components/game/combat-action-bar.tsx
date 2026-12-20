"use client";

import { Popover } from "@base-ui/react/popover";
import {
  CORE_SPELLS_521,
  FEATURE_DISPLAY_NAMES_ES,
  deriveCharacterAttacks,
  type Character,
  type CombatState,
  type UseFeatureId,
} from "@dungeons/rules";
import * as React from "react";

import {
  ElderberryIcon,
  hasElderberrySpellIcon,
} from "@/components/game/elderberry-icon";
import {
  getSpellDisplayMeta,
  type SpellDisplayMeta,
} from "@/components/game/spell-card";
import { SpellSchoolIcon } from "@/components/game/spell-icons";
import { usePlaySound } from "@/components/ui/sensory-ui/config/use-play-sound";
import { cn, formatFeetAsMeters } from "@/lib/utils";

interface ActionItem {
  id: string;
  label: string;
  meta: string;
  command: string;
  icon: React.ReactNode;
  disabled?: boolean;
}

const BONUS_FEATURES = new Set<UseFeatureId>([
  "second_wind",
  "rage",
  "bardic_inspiration",
  "innate_sorcery",
  "steady_aim",
  "wild_shape",
]);

const ACTION_FEATURES = new Set<UseFeatureId>([
  "breath_weapon",
  "lay_on_hands",
  "channel_divinity",
  "lands_aid",
]);

const FEATURE_META_ES: Record<UseFeatureId, string> = {
  second_wind: "Recuperá 1d10 + nivel PG",
  rage: "+2 daño c/c y resistencia física",
  bardic_inspiration: "Otorgá 1d6 extra a un aliado",
  innate_sorcery: "+1 CD conjuros y ventaja",
  breath_weapon: "Cono o línea elemental (salv. DES)",
  lay_on_hands: "Curá PG o neutralizá veneno",
  arcane_recovery: "Solo en descanso corto",
  action_surge: "Recuperá tu Acción en este turno",
  tactical_mind: "+1d10 a una prueba fallida (gasta Tomar aliento)",
  steady_aim: "Vel. 0 este turno, ventaja al próximo ataque",
  uncanny_dodge: "Reacción: mitad de daño recibido",
  reckless_attack: "Ventaja FUE c/c; ventaja contra vos",
  channel_divinity: "Chispa divina, Expulsar o rasgo de subclase",
  monks_focus: "Ráfaga, Defensa paciente, Paso del viento o Aturdir",
  uncanny_metabolism: "Recuperá Concentración y 1d6 + nivel PG",
  deflect_attacks: "Reacción: reducí 1d10 + DES + nivel daño",
  wild_shape: "Adoptá forma de Lobo, Oso, Gato o Halcón",
  font_of_magic: "Convertí puntos/slots o activá Metamagia",
  magical_cunning: "Recuperá espacios de Magia de Pacto",
  lucky: "Ventaja en d20 o desventaja al atacante",
  cutting_words: "Reacción: penalizá tirada enemiga",
  lands_aid: "2d6 daño necrótico o curación (gasta Forma salvaje)",
};

const FEATURE_COMMAND_ES: Record<UseFeatureId, string> = {
  second_wind: "Uso mi acción adicional para Tomar aliento.",
  rage: "Uso mi acción adicional para entrar en Furia.",
  bardic_inspiration:
    "Uso mi acción adicional para dar Inspiración bárdica a @",
  innate_sorcery: "Uso mi acción adicional para activar Hechicería innata.",
  breath_weapon: "Uso mi acción para desatar mi Arma de aliento sobre ",
  lay_on_hands: "Uso mi acción para curar con Imposición de manos a @",
  arcane_recovery: "",
  action_surge: "Uso Oleada de acción para recuperar mi Acción este turno.",
  tactical_mind: "Uso Mente táctica (+1d10 en la prueba).",
  steady_aim: "Uso mi acción adicional para Puntería firme.",
  uncanny_dodge: "Uso mi reacción para Esquiva asombrosa.",
  reckless_attack: "Activo Ataque temerario en este turno.",
  channel_divinity: "Uso mi acción para Canalizar divinidad: ",
  monks_focus: "Gasto 1 punto de Concentración monástica en ",
  uncanny_metabolism: "Activo Metabolismo asombroso.",
  deflect_attacks: "Uso mi reacción para Desviar ataques.",
  wild_shape: "Uso mi acción adicional para Forma salvaje (",
  font_of_magic: "Uso Fuente de magia: ",
  magical_cunning: "Uso Astucia mágica para recuperar espacios de pacto.",
  lucky: "Gasto 1 punto de Afortunado para tener ventaja en mi próxima tirada.",
  cutting_words: "Uso mi reacción para Palabras cortantes sobre @",
  lands_aid: "Uso mi acción para Ayuda de la tierra sobre @",
};

const POTION_IDS = new Set([
  "healing-potion",
  "potion-of-healing",
  "greater-healing-potion",
  "superior-healing-potion",
  "supreme-healing-potion",
]);

function isOffensiveSpell(slug: string, meta: SpellDisplayMeta): boolean {
  const core = CORE_SPELLS_521[slug];
  if (core) {
    return (
      core.kind === "attack" ||
      core.kind === "save" ||
      core.kind === "auto_hit"
    );
  }
  return Boolean(meta.damageIcon);
}

function renderSpellIcon(meta: SpellDisplayMeta) {
  if (hasElderberrySpellIcon(meta.slug)) {
    return <ElderberryIcon name={meta.slug} className="size-3.5 text-dice" />;
  }
  return <SpellSchoolIcon school={meta.school} className="size-3.5 text-dice" />;
}

function buildSpellCommand(
  meta: SpellDisplayMeta,
  targetHandle: string | null | undefined,
  upcastLevel?: number,
): string {
  const offensive = isOffensiveSpell(meta.slug, meta);
  const targetSuffix = offensive && targetHandle ? ` @${targetHandle}` : "";
  if (upcastLevel && upcastLevel > meta.level) {
    return `Lanzo ${meta.nameEs} usando un espacio de nivel ${upcastLevel}${targetSuffix ? ` sobre @${targetHandle}` : ""}.`;
  }
  return `/hechizo ${meta.nameEs}${targetSuffix}`;
}

export interface CombatActionBarProps {
  combat: CombatState;
  character: Character;
  selectedTargetHandle?: string | null;
  disabled?: boolean;
  onSelectAction: (draftText: string) => void;
}

export function CombatActionBar({
  combat,
  character,
  selectedTargetHandle = null,
  disabled = false,
  onSelectAction,
}: CombatActionBarProps) {
  const { play } = usePlaySound({ sound: "interaction.subtle" });
  const [openKey, setOpenKey] = React.useState<string | null>(null);

  const combatant = React.useMemo(
    () =>
      combat.combatants.find(
        (c) => c.actorId === character.id || c.id === character.id,
      ) ?? null,
    [character.id, combat.combatants],
  );

  const actionUsed = Boolean(combatant?.actionUsed);
  const bonusUsed = Boolean(combatant?.bonusActionUsed);
  const reactionUsed = Boolean(combatant?.reactionUsed);
  const movementFeet =
    combatant?.movementRemaining ?? combatant?.speed ?? character.speed;
  const actorDefeated = Boolean(combatant?.defeated) || character.hp.current <= 0;
  const interactionLocked = disabled || actorDefeated;

  const targetMention = selectedTargetHandle ? `@${selectedTargetHandle}` : "@";
  const targetSuffix = selectedTargetHandle ? ` @${selectedTargetHandle}` : "";

  const knownSpellMetas = React.useMemo(
    () => (character.knownSpells ?? []).map((slug) => getSpellDisplayMeta(slug)),
    [character.knownSpells],
  );

  const cantrips = React.useMemo(
    () => knownSpellMetas.filter((m) => m.level === 0),
    [knownSpellMetas],
  );

  const slotLevels = React.useMemo(
    () =>
      Object.entries(character.spellSlots ?? {})
        .map(([k, pool]) => ({ level: Number(k), pool }))
        .filter(
          (entry) =>
            Number.isInteger(entry.level) &&
            entry.level >= 1 &&
            entry.level <= 9 &&
            entry.pool.max > 0,
        )
        .sort((a, b) => a.level - b.level),
    [character.spellSlots],
  );

  const hasAvailableSlot = React.useCallback(
    (spellLevel: number) => {
      if (spellLevel === 0) return true;
      return slotLevels.some(
        (s) => s.level >= spellLevel && s.pool.current > 0,
      );
    },
    [slotLevels],
  );

  const attacks = React.useMemo(
    () => deriveCharacterAttacks(character),
    [character],
  );

  const actionItems = React.useMemo((): ActionItem[] => {
    const list: ActionItem[] = [];

    for (const atk of attacks) {
      const sign = atk.attackBonus >= 0 ? "+" : "";
      list.push({
        id: `atk-${atk.id}`,
        label: `Atacar · ${atk.nameEs}`,
        meta: `${sign}${atk.attackBonus} · ${atk.damageDice}`,
        command: `/atacar ${targetMention}`.trim(),
        icon: (
          <ElderberryIcon
            name={character.classId ?? "fighter"}
            className="size-3.5 text-primary"
          />
        ),
        disabled: actionUsed,
      });
    }

    for (const [key, pool] of Object.entries(character.featureUses ?? {})) {
      const featureId = key as UseFeatureId;
      if (!ACTION_FEATURES.has(featureId) || pool.current <= 0) continue;
      list.push({
        id: `feat-${featureId}`,
        label: FEATURE_DISPLAY_NAMES_ES[featureId] ?? featureId,
        meta: `${pool.current}/${pool.max} · ${FEATURE_META_ES[featureId] ?? ""}`,
        command: `${FEATURE_COMMAND_ES[featureId]}${selectedTargetHandle ? `@${selectedTargetHandle}` : ""}`.trim(),
        icon: <ElderberryIcon name="action" className="size-3.5 text-primary" />,
        disabled: actionUsed,
      });
    }

    for (const meta of knownSpellMetas) {
      if (meta.castingCost !== "action") continue;
      const canCast = hasAvailableSlot(meta.level);
      list.push({
        id: `act-spell-${meta.slug}`,
        label: meta.nameEs,
        meta: `${meta.level === 0 ? "Truco" : `Nv.${meta.level}`}${meta.mechanicsEs ? ` · ${meta.mechanicsEs}` : ""}`,
        command: buildSpellCommand(meta, selectedTargetHandle),
        icon: renderSpellIcon(meta),
        disabled: actionUsed || !canCast,
      });
    }

    const standardActions: Array<{
      id: string;
      label: string;
      meta: string;
      command: string;
    }> = [
      {
        id: "std-dodge",
        label: "Esquivar",
        meta: "Desventaja a ataques contra vos",
        command: "Uso mi acción para Esquivar hasta mi próximo turno.",
      },
      {
        id: "std-dash",
        label: "Correr",
        meta: `+${formatFeetAsMeters(character.speed)} de movimiento`,
        command: "Uso mi acción para Correr y reposicionarme.",
      },
      {
        id: "std-disengage",
        label: "Destrabarse",
        meta: "Sin ataques de oportunidad",
        command: "Me destrabo y me retiro sin provocar ataques de oportunidad.",
      },
      {
        id: "std-help",
        label: "Ayudar",
        meta: "Ventaja a un aliado",
        command: `Uso mi acción para Ayudar a un aliado${targetSuffix}.`,
      },
      {
        id: "std-hide",
        label: "Esconderse",
        meta: "Prueba de Sigilo",
        command: "Uso mi acción para intentar Esconderme del enemigo.",
      },
    ];

    for (const std of standardActions) {
      list.push({
        ...std,
        icon: (
          <ElderberryIcon
            name="action"
            className="size-3.5 text-muted-foreground"
          />
        ),
        disabled: actionUsed,
      });
    }

    return list;
  }, [
    actionUsed,
    attacks,
    character.classId,
    character.featureUses,
    character.speed,
    hasAvailableSlot,
    knownSpellMetas,
    selectedTargetHandle,
    targetMention,
    targetSuffix,
  ]);

  const bonusItems = React.useMemo((): ActionItem[] => {
    const list: ActionItem[] = [];

    for (const [key, pool] of Object.entries(character.featureUses ?? {})) {
      const featureId = key as UseFeatureId;
      if (!BONUS_FEATURES.has(featureId) || pool.current <= 0) continue;
      list.push({
        id: `bonus-feat-${featureId}`,
        label: FEATURE_DISPLAY_NAMES_ES[featureId] ?? featureId,
        meta: `${pool.current}/${pool.max} · ${FEATURE_META_ES[featureId] ?? ""}`,
        command: FEATURE_COMMAND_ES[featureId],
        icon: (
          <ElderberryIcon
            name="bonus-action"
            className="size-3.5 text-primary"
          />
        ),
        disabled: bonusUsed,
      });
    }

    if (character.classId === "monk") {
      list.push({
        id: "bonus-monk-unarmed",
        label: "Golpe desarmado (Artes marciales)",
        meta: "Acción adicional",
        command: `Uso mi acción adicional para lanzar un golpe desarmado a ${targetMention}.`,
        icon: <ElderberryIcon name="monk" className="size-3.5 text-primary" />,
        disabled: bonusUsed,
      });
    }

    for (const item of character.inventory) {
      if (item.quantity <= 0) continue;
      const norm = item.itemId.trim().toLowerCase();
      if (!POTION_IDS.has(norm) && !item.name.toLowerCase().includes("poción")) {
        continue;
      }
      list.push({
        id: `bonus-pot-${item.itemId}`,
        label: `Beber ${item.name}`,
        meta: `${item.quantity} en mochila`,
        command: "/curar",
        icon: (
          <ElderberryIcon name="cure-wounds" className="size-3.5 text-success" />
        ),
        disabled: bonusUsed,
      });
    }

    for (const meta of knownSpellMetas) {
      if (meta.castingCost !== "bonus_action") continue;
      const canCast = hasAvailableSlot(meta.level);
      list.push({
        id: `bonus-spell-${meta.slug}`,
        label: meta.nameEs,
        meta: `${meta.level === 0 ? "Truco" : `Nv.${meta.level}`}${meta.mechanicsEs ? ` · ${meta.mechanicsEs}` : ""}`,
        command: buildSpellCommand(meta, selectedTargetHandle),
        icon: renderSpellIcon(meta),
        disabled: bonusUsed || !canCast,
      });
    }

    return list;
  }, [
    bonusUsed,
    character.classId,
    character.featureUses,
    character.inventory,
    hasAvailableSlot,
    knownSpellMetas,
    selectedTargetHandle,
    targetMention,
  ]);

  const reactionItems = React.useMemo((): ActionItem[] => {
    const list: ActionItem[] = [
      {
        id: "react-aoo",
        label: "Ataque de oportunidad",
        meta: "Si un enemigo sale de tu alcance",
        command:
          "Si un enemigo sale de mi alcance, uso mi reacción para un Ataque de oportunidad.",
        icon: (
          <ElderberryIcon name="reaction" className="size-3.5 text-dice" />
        ),
        disabled: reactionUsed,
      },
    ];

    for (const meta of knownSpellMetas) {
      if (meta.castingCost !== "reaction") continue;
      const canCast = hasAvailableSlot(meta.level);
      list.push({
        id: `react-spell-${meta.slug}`,
        label: meta.nameEs,
        meta: `${meta.level === 0 ? "Truco" : `Nv.${meta.level}`}${meta.mechanicsEs ? ` · ${meta.mechanicsEs}` : ""}`,
        command: buildSpellCommand(meta, selectedTargetHandle),
        icon: renderSpellIcon(meta),
        disabled: reactionUsed || !canCast,
      });
    }

    list.push({
      id: "react-ready",
      label: "Preparar reacción",
      meta: "Definir disparador de turno",
      command: "Quedo atento para usar mi reacción si ocurre: ",
      icon: (
        <ElderberryIcon
          name="reaction"
          className="size-3.5 text-muted-foreground"
        />
      ),
      disabled: reactionUsed,
    });

    return list;
  }, [hasAvailableSlot, knownSpellMetas, reactionUsed, selectedTargetHandle]);

  function handlePick(item: ActionItem) {
    if (interactionLocked || item.disabled) return;
    play();
    onSelectAction(item.command);
    setOpenKey(null);
  }

  function renderPopupContent(
    title: string,
    items: ActionItem[],
    emptyText: string,
    extraSection?: { title: string; items: ActionItem[] } | null,
  ) {
    return (
      <div className="divide-y divide-border/70">
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            {title}
          </span>
          <span className="font-mono text-[10px] text-muted-foreground">
            {character.name}
          </span>
        </div>
        <div className="max-h-64 overflow-y-auto p-1.5">
          {items.length === 0 && (!extraSection || extraSection.items.length === 0) ? (
            <p className="px-2 py-3 text-center text-[11px] text-muted-foreground">
              {emptyText}
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={interactionLocked || item.disabled}
                  onClick={() => handlePick(item)}
                  className="flex w-full items-center justify-between gap-2 rounded-none border border-border/70 bg-background/80 px-2.5 py-1.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/[0.06] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0">{item.icon}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-foreground">
                        {item.label}
                      </span>
                      <span className="block truncate font-mono text-[10px] tabular-nums text-muted-foreground">
                        {item.meta}
                      </span>
                    </span>
                  </span>
                </button>
              ))}
              {extraSection && extraSection.items.length > 0 && (
                <div className="mt-1 border-t border-border/60 pt-1.5">
                  <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    {extraSection.title}
                  </div>
                  <div className="flex flex-col gap-1">
                    {extraSection.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={interactionLocked || item.disabled}
                        onClick={() => handlePick(item)}
                        className="flex w-full items-center justify-between gap-2 rounded-none border border-border/70 bg-background/80 px-2.5 py-1.5 text-left transition-colors hover:border-dice/50 hover:bg-dice/[0.06] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0">{item.icon}</span>
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-medium text-foreground">
                              {item.label}
                            </span>
                            <span className="block truncate font-mono text-[10px] tabular-nums text-muted-foreground">
                              {item.meta}
                            </span>
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      aria-label="Barra de recursos y acciones en combate"
      className="flex flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap"
    >
      {/* Acción */}
      <Popover.Root
        open={openKey === "action"}
        onOpenChange={(next) => setOpenKey(next ? "action" : null)}
      >
        <Popover.Trigger
          render={
            <button
              type="button"
              onClick={() => play()}
              aria-label="Acciones disponibles"
              className={cn(
                "inline-flex h-6 items-center gap-1 rounded-none border border-border/70 bg-background/70 px-1.5 text-[11px] font-medium transition-colors hover:bg-muted/70 aria-expanded:border-primary/60 aria-expanded:bg-card",
                actionUsed && "opacity-55",
              )}
            />
          }
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 shrink-0 border border-success",
              !actionUsed && "bg-success",
            )}
          />
          <ElderberryIcon name="action" className="size-3.5 text-success" />
          <span className={cn(actionUsed && "line-through text-muted-foreground")}>
            Acción
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            side="top"
            align="start"
            sideOffset={8}
            className="isolate z-50"
          >
            <Popover.Popup className="w-80 origin-(--transform-origin) overflow-hidden rounded-none border border-border bg-popover text-popover-foreground shadow-lg outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
              {renderPopupContent(
                actionUsed ? "Acción (usada este turno)" : "Acciones",
                actionItems,
                "Sin acciones disponibles.",
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>

      {/* Adicional */}
      <Popover.Root
        open={openKey === "bonus"}
        onOpenChange={(next) => setOpenKey(next ? "bonus" : null)}
      >
        <Popover.Trigger
          render={
            <button
              type="button"
              onClick={() => play()}
              aria-label="Acciones adicionales disponibles"
              className={cn(
                "inline-flex h-6 items-center gap-1 rounded-none border border-border/70 bg-background/70 px-1.5 text-[11px] font-medium transition-colors hover:bg-muted/70 aria-expanded:border-primary/60 aria-expanded:bg-card",
                bonusUsed && "opacity-55",
              )}
            />
          }
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 shrink-0 border border-primary",
              !bonusUsed && "bg-primary",
            )}
          />
          <ElderberryIcon name="bonus-action" className="size-3.5 text-primary" />
          <span className={cn(bonusUsed && "line-through text-muted-foreground")}>
            Adicional
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            side="top"
            align="start"
            sideOffset={8}
            className="isolate z-50"
          >
            <Popover.Popup className="w-80 origin-(--transform-origin) overflow-hidden rounded-none border border-border bg-popover text-popover-foreground shadow-lg outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
              {renderPopupContent(
                bonusUsed
                  ? "Acción adicional (usada)"
                  : "Acciones adicionales",
                bonusItems,
                "Sin acciones adicionales preparadas.",
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>

      {/* Reacción */}
      <Popover.Root
        open={openKey === "reaction"}
        onOpenChange={(next) => setOpenKey(next ? "reaction" : null)}
      >
        <Popover.Trigger
          render={
            <button
              type="button"
              onClick={() => play()}
              aria-label="Reacciones disponibles"
              className={cn(
                "inline-flex h-6 items-center gap-1 rounded-none border border-border/70 bg-background/70 px-1.5 text-[11px] font-medium transition-colors hover:bg-muted/70 aria-expanded:border-primary/60 aria-expanded:bg-card",
                reactionUsed && "opacity-55",
              )}
            />
          }
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 shrink-0 border border-dice",
              !reactionUsed && "bg-dice",
            )}
          />
          <ElderberryIcon name="reaction" className="size-3.5 text-dice" />
          <span
            className={cn(reactionUsed && "line-through text-muted-foreground")}
          >
            Reacción
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            side="top"
            align="start"
            sideOffset={8}
            className="isolate z-50"
          >
            <Popover.Popup className="w-80 origin-(--transform-origin) overflow-hidden rounded-none border border-border bg-popover text-popover-foreground shadow-lg outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
              {renderPopupContent(
                reactionUsed ? "Reacción (usada esta ronda)" : "Reacciones",
                reactionItems,
                "Sin reacciones disponibles.",
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>

      {/* Trucos (Nivel 0) */}
      {cantrips.length > 0 && (
        <Popover.Root
          open={openKey === "cantrip"}
          onOpenChange={(next) => setOpenKey(next ? "cantrip" : null)}
        >
          <Popover.Trigger
            render={
              <button
                type="button"
                onClick={() => play()}
                aria-label="Trucos conocidos"
                className="inline-flex h-6 items-center gap-1 rounded-none border border-dice/35 bg-dice/10 px-1.5 text-[11px] font-medium text-foreground transition-colors hover:border-dice aria-expanded:border-dice aria-expanded:bg-card"
              />
            }
          >
            <ElderberryIcon name="level-0" className="size-3.5 text-dice" />
            <span>Trucos</span>
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {cantrips.length}
            </span>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner
              side="top"
              align="start"
              sideOffset={8}
              className="isolate z-50"
            >
              <Popover.Popup className="w-80 origin-(--transform-origin) overflow-hidden rounded-none border border-border bg-popover text-popover-foreground shadow-lg outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
                {renderPopupContent(
                  "Trucos (uso libre)",
                  cantrips.map((m) => {
                    const costBlocked =
                      (m.castingCost === "action" && actionUsed) ||
                      (m.castingCost === "bonus_action" && bonusUsed) ||
                      (m.castingCost === "reaction" && reactionUsed);
                    return {
                      id: `cantrip-${m.slug}`,
                      label: m.nameEs,
                      meta: `${m.castingTimeLabelEs}${m.mechanicsEs ? ` · ${m.mechanicsEs}` : ""}`,
                      command: buildSpellCommand(m, selectedTargetHandle),
                      icon: renderSpellIcon(m),
                      disabled: costBlocked,
                    };
                  }),
                  "Sin trucos conocidos.",
                )}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}

      {/* Espacios de conjuro por nivel (1..9) */}
      {slotLevels.map(({ level, pool }) => {
        const key = `slot-${level}`;
        const depleted = pool.current <= 0;
        const exactSpells = knownSpellMetas.filter((m) => m.level === level);
        const upcastSpells = knownSpellMetas.filter(
          (m) => m.level >= 1 && m.level < level,
        );

        const toSlotItem = (m: SpellDisplayMeta, upcast?: number): ActionItem => {
          const costBlocked =
            (m.castingCost === "action" && actionUsed) ||
            (m.castingCost === "bonus_action" && bonusUsed) ||
            (m.castingCost === "reaction" && reactionUsed);
          return {
            id: `slot-${level}-${m.slug}`,
            label: m.nameEs,
            meta: `${m.castingTimeLabelEs}${m.mechanicsEs ? ` · ${m.mechanicsEs}` : ""}`,
            command: buildSpellCommand(m, selectedTargetHandle, upcast),
            icon: renderSpellIcon(m),
            disabled: depleted || costBlocked,
          };
        };

        return (
          <Popover.Root
            key={key}
            open={openKey === key}
            onOpenChange={(next) => setOpenKey(next ? key : null)}
          >
            <Popover.Trigger
              render={
                <button
                  type="button"
                  onClick={() => play()}
                  aria-label={`Conjuros de nivel ${level} (${pool.current}/${pool.max} espacios)`}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-none border border-dice/35 bg-dice/10 px-1.5 text-[11px] font-medium text-foreground transition-colors hover:border-dice aria-expanded:border-dice aria-expanded:bg-card",
                    depleted && "opacity-50",
                  )}
                />
              }
            >
              <ElderberryIcon
                name={`level-${level}`}
                className="size-3.5 text-dice"
              />
              <span className="font-mono text-[10.5px] tabular-nums">
                Nv.{level}
              </span>
              <span className="hidden items-center gap-0.5 sm:inline-flex">
                {Array.from({ length: Math.min(4, pool.max) }, (_, i) => (
                  <span
                    key={i}
                    aria-hidden="true"
                    className={cn(
                      "size-1.5 border border-dice",
                      i < pool.current && "bg-dice",
                    )}
                  />
                ))}
              </span>
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                {pool.current}/{pool.max}
              </span>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner
                side="top"
                align="start"
                sideOffset={8}
                className="isolate z-50"
              >
                <Popover.Popup className="w-80 origin-(--transform-origin) overflow-hidden rounded-none border border-border bg-popover text-popover-foreground shadow-lg outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
                  {renderPopupContent(
                    `Conjuros Nv.${level} (${pool.current}/${pool.max} espacios)`,
                    exactSpells.map((m) => toSlotItem(m)),
                    `Sin conjuros preparados de nivel ${level}.`,
                    upcastSpells.length > 0
                      ? {
                          title: `Potenciar a nivel ${level}`,
                          items: upcastSpells.map((m) => toSlotItem(m, level)),
                        }
                      : null,
                  )}
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        );
      })}

      {/* Movimiento restante */}
      <span
        title={`Movimiento restante: ${formatFeetAsMeters(movementFeet)}`}
        className="ml-auto inline-flex h-6 items-center gap-1 rounded-none border border-border/70 bg-background/70 px-1.5 font-mono text-[10.5px] tabular-nums text-muted-foreground"
      >
        <ElderberryIcon name="movement" className="size-3.5" />
        <span>{formatFeetAsMeters(movementFeet)}</span>
      </span>
    </div>
  );
}

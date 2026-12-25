"use client";

import {
  STANDARD_ARMORS,
  WEAPON_MASTERY_BY_WEAPON,
  getCharacterAttacksPerAction,
  isStandardArmorId,
  resolveEquippedArmorId,
  resolveShieldEquipped,
  type Character,
  type CombatantAttack,
  type GameEvent,
  type getSpellcastingStats,
} from "@dungeons/rules";
import { spellDisplayName } from "@dungeons/srd";
import { BookOpenIcon, ShieldIcon, SwordsIcon } from "lucide-react";
import * as React from "react";

import { DieIcon, parseDieType } from "@/components/game/die-icon";
import { resolveClassIconSlug } from "@/components/game/editorial-slot";
import { ElderberryIcon } from "@/components/game/elderberry-icon";
import { SpellCard } from "@/components/game/spell-card";
import { Button } from "@/components/ui/button";
import {
  ABILITY_META,
  FEATURE_SOURCE_LABEL_ES,
  deriveEquipSlots,
  formatAttackRangeEs,
  formatDamageTypeShortEs,
  formatMod,
  getAttackMasteryMeta,
  getDossierProfile,
  getFeatureResourcePool,
  getSpeciesTraitsSummary,
  readHeroNoteSnapshot,
  subscribeHeroNote,
  writeHeroNote,
} from "@/lib/game/character-dossier";
import type { StoredMemoryFact } from "@/lib/game/store";
import { cn } from "@/lib/utils";

const STANDARD_COMBAT_ACTIONS = [
  "Atacar",
  "Correr",
  "Destrabarse",
  "Esquivar",
  "Ayudar",
  "Esconderse",
  "Preparar",
  "Usar objeto",
] as const;

export function DossierCombateTab({
  character,
  attacks,
  spellStats,
}: {
  character: Character;
  attacks: CombatantAttack[];
  spellStats: ReturnType<typeof getSpellcastingStats>;
}) {
  const attacksPerAction = getCharacterAttacksPerAction(character);
  const castableCantrips = (character.knownSpells ?? []).slice(0, 3);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          <span className="text-primary" aria-hidden="true">
            —
          </span>
          Acciones de combate y ataques
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground tabular-nums">
          Ataques por acción: {attacksPerAction}
        </span>
      </div>

      <div className="overflow-x-auto border border-border bg-background">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-border bg-sidebar">
              <th className="px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Acción
              </th>
              <th className="px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Alcance
              </th>
              <th className="px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Impacto
              </th>
              <th className="px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Daño
              </th>
              <th className="hidden px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground sm:table-cell">
                Maestría / Nota
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {attacks.map((atk) => {
              const mastery = getAttackMasteryMeta(character, atk);
              return (
                <tr
                  key={atk.id}
                  className="transition-colors hover:bg-primary/[0.06]"
                >
                  <td className="px-2.5 py-2 align-top">
                    <div className="font-medium text-foreground">
                      {atk.nameEs}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {atk.kind === "ranged" ? "Distancia" : "Cuerpo a cuerpo"}
                    </div>
                  </td>
                  <td className="px-2.5 py-2 align-top font-mono text-[11px] tabular-nums text-muted-foreground whitespace-nowrap">
                    {formatAttackRangeEs(atk)}
                  </td>
                  <td className="px-2.5 py-2 align-top">
                    <span className="inline-flex rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-primary">
                      {formatMod(atk.attackBonus)}
                    </span>
                  </td>
                  <td className="px-2.5 py-2 align-top">
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums text-foreground whitespace-nowrap">
                      <DieIcon
                        die={parseDieType(atk.damageDice)}
                        className="size-3.5 text-dice"
                      />
                      <span>{atk.damageDice}</span>
                      <span className="font-normal text-muted-foreground">
                        {formatDamageTypeShortEs(atk.damageType)}
                      </span>
                    </span>
                  </td>
                  <td className="hidden px-2.5 py-2 align-top text-[11px] text-muted-foreground sm:table-cell">
                    {mastery ? (
                      <span
                        title={mastery.descriptionEs}
                        className={cn(
                          mastery.active ? "font-medium text-foreground" : "",
                        )}
                      >
                        {mastery.active
                          ? `Maestría: ${mastery.labelEs}`
                          : mastery.labelEs}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {spellStats && castableCantrips.length > 0 && (
        <div className="flex flex-col gap-1.5 border border-border bg-background p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-dice">
              Aptitud mágica · {ABILITY_META[spellStats.ability].shortEs}
            </span>
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
              CD {spellStats.spellSaveDc} · Atq{" "}
              {formatMod(spellStats.spellAttackBonus)}
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {castableCantrips.map((slug) => (
              <span
                key={slug}
                className="rounded-none border border-dice/35 bg-dice/10 px-2 py-0.5 text-[11px] text-dice"
              >
                {spellDisplayName(slug)}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2 border border-border bg-background p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <span className="text-primary" aria-hidden="true">
              —
            </span>
            Acciones estándar en turno
          </span>
          <span className="rounded-none border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            SRD 5.2.1
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STANDARD_COMBAT_ACTIONS.map((action) => (
            <span
              key={action}
              className="rounded-none border border-border bg-card px-2 py-0.5 text-[11px] text-muted-foreground"
            >
              {action}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DossierMagiaTab({
  character,
  spellStats,
}: {
  character: Character;
  spellStats: ReturnType<typeof getSpellcastingStats>;
}) {
  const slotEntries = Object.entries(character.spellSlots).sort(
    ([a], [b]) => Number(a) - Number(b),
  );
  const spells = character.knownSpells ?? [];

  if (!spellStats && slotEntries.length === 0 && spells.length === 0) {
    return (
      <div className="border border-border bg-background p-6 text-center">
        <SwordsIcon className="mx-auto size-5 text-muted-foreground" />
        <p className="mt-2 font-serif text-base font-semibold text-foreground">
          Sin aptitud mágica
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {character.name} confía en acero, disciplina y reflejos.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {spellStats && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-none border border-dice/40 bg-dice/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-dice">
              Aptitud {ABILITY_META[spellStats.ability].shortEs}
            </span>
            <span className="rounded-none border border-border bg-background px-2 py-0.5 font-mono text-[11px] tabular-nums text-foreground">
              CD {spellStats.spellSaveDc}
            </span>
            <span className="rounded-none border border-border bg-background px-2 py-0.5 font-mono text-[11px] tabular-nums text-foreground">
              Ataque {formatMod(spellStats.spellAttackBonus)}
            </span>
          </div>
        )}
        {slotEntries.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {slotEntries.map(([lvl, pool]) => (
              <div
                key={lvl}
                className="inline-flex items-center gap-1.5 border border-dice/35 bg-dice/10 px-2 py-1"
                title={`Espacios de conjuro de nivel ${lvl}`}
              >
                <span className="font-mono text-[10px] font-semibold uppercase text-dice">
                  Nv.{lvl}
                </span>
                <span className="inline-flex items-center gap-0.5">
                  {Array.from({ length: pool.max }, (_, idx) => (
                    <span
                      key={idx}
                      aria-hidden="true"
                      className={cn(
                        "inline-block size-2.5 border border-dice",
                        idx < pool.current ? "bg-dice" : "bg-transparent",
                      )}
                    />
                  ))}
                </span>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-foreground">
                  {pool.current}/{pool.max}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {spells.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {spells.map((slug) => (
            <SpellCard key={slug} slug={slug} />
          ))}
        </div>
      ) : (
        <p className="border border-border bg-background p-4 text-center text-xs text-muted-foreground">
          Sin conjuros registrados en el grimorio.
        </p>
      )}
    </div>
  );
}

function EquipSlotBox({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  return (
    <div
      className={cn(
        "flex min-h-13 flex-col justify-center gap-0.5 border px-2.5 py-1.5",
        value
          ? "border-border border-l-2 border-l-primary bg-primary/[0.06] dark:bg-primary/[0.14]"
          : "border-border bg-background",
      )}
    >
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "truncate text-xs",
          value ? "font-semibold text-foreground" : "text-muted-foreground",
        )}
        title={value ?? undefined}
      >
        {value ?? "Vacío"}
      </span>
    </div>
  );
}

export function DossierEquipoTab({
  character,
  effectiveAc,
  goldPo,
  economyBusy = false,
  onQuickEquipToggle,
}: {
  character: Character;
  effectiveAc: number;
  goldPo: number;
  economyBusy?: boolean;
  onQuickEquipToggle?: (itemId: string, equipped: boolean) => Promise<void>;
}) {
  const slots = deriveEquipSlots(character);
  const classIcon = resolveClassIconSlug(character.className);
  const equippedArmorId = resolveEquippedArmorId(character);
  const shieldEquipped = resolveShieldEquipped(character);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          <span className="text-primary" aria-hidden="true">
            —
          </span>
          Ranuras de equipo activo
        </span>
        <span className="rounded-none border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-primary">
          Oro: {goldPo.toLocaleString("es-AR")} po
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_104px_1fr]">
        <div className="flex flex-col gap-2">
          <EquipSlotBox label="Mano principal" value={slots.mainHand} />
          <EquipSlotBox label="Armadura" value={slots.armor} />
          <EquipSlotBox label="Anillo / Reliquia" value={slots.ring} />
        </div>

        <div className="hidden flex-col items-center justify-center gap-1.5 border border-dashed border-border bg-background p-2 text-center sm:flex">
          {classIcon ? (
            <ElderberryIcon
              name={classIcon}
              className="size-10 text-primary/80"
            />
          ) : (
            <ShieldIcon className="size-9 text-primary/70" />
          )}
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground tabular-nums">
            CA {effectiveAc}
          </span>
          <span className="truncate font-mono text-[10px] text-muted-foreground">
            {character.className}
          </span>
        </div>

        <div className="flex flex-col gap-2">
          <EquipSlotBox label="Mano secundaria" value={slots.offHand} />
          <EquipSlotBox label="Cabeza / Foco" value={slots.head} />
          <EquipSlotBox label="Mochila rápida" value={slots.pack} />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <span className="text-primary" aria-hidden="true">
              —
            </span>
            Bolsa e inventario ({character.inventory.length})
          </span>
        </div>

        {character.inventory.length === 0 ? (
          <p className="border border-border bg-background p-4 text-center text-xs text-muted-foreground">
            Mochila vacía.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border/70 border border-border bg-background">
            {character.inventory.map((item) => {
              const normalizedId = item.itemId.trim().toLowerCase();
              const isArmorOrShield = isStandardArmorId(normalizedId);
              const armorSpec = isArmorOrShield
                ? STANDARD_ARMORS[normalizedId]
                : null;
              const isEquipped =
                item.quantity > 0 &&
                (normalizedId === "shield"
                  ? shieldEquipped
                  : isArmorOrShield
                    ? equippedArmorId === normalizedId
                    : Boolean(item.equipped));
              return (
                <li
                  key={item.itemId}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium text-foreground">
                      {item.name}
                    </span>
                    {isEquipped && (
                      <span className="shrink-0 rounded-none border border-success/40 bg-success/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-success">
                        Equipado
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      ×{item.quantity}
                    </span>
                    {isArmorOrShield &&
                      item.quantity > 0 &&
                      onQuickEquipToggle && (
                        <Button
                          type="button"
                          size="xs"
                          variant={isEquipped ? "outline" : "secondary"}
                          disabled={economyBusy}
                          title={
                            armorSpec
                              ? `${armorSpec.nameEs} · CA ${armorSpec.category === "shield" ? "+2" : armorSpec.baseAc}`
                              : undefined
                          }
                          onClick={() =>
                            void onQuickEquipToggle(item.itemId, isEquipped)
                          }
                          className="h-6 rounded-none px-2 text-[10px]"
                        >
                          {isEquipped ? "Quitar" : "Equipar"}
                        </Button>
                      )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export function DossierRasgosTab({ character }: { character: Character }) {
  const features = character.features ?? [];
  const masteries = character.weaponMasteries ?? [];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          <span className="text-primary" aria-hidden="true">
            —
          </span>
          Rasgos de clase, especie y dotes
        </span>
        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
          {features.length} activos
        </span>
      </div>

      {features.length === 0 ? (
        <p className="border border-border bg-background p-4 text-center text-xs text-muted-foreground">
          No hay rasgos registrados en esta ficha.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {features.map((feat) => {
            const pool = getFeatureResourcePool(character, feat);
            const borderTone =
              feat.source === "species"
                ? "border-l-dice"
                : feat.source === "feat"
                  ? "border-l-success"
                  : "border-l-primary";
            const badgeTone =
              feat.source === "species"
                ? "border-dice/40 bg-dice/10 text-dice"
                : feat.source === "feat"
                  ? "border-success/40 bg-success/10 text-success"
                  : "border-primary/40 bg-primary/10 text-primary";
            return (
              <article
                key={`${feat.source}:${feat.id}:${feat.level}`}
                className={cn(
                  "flex flex-col gap-1 border border-l-2 border-border bg-background px-3 py-2.5",
                  borderTone,
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-serif text-sm font-semibold tracking-tight text-foreground">
                    {feat.nameEs}
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {pool && (
                      <span className="rounded-none border border-dice/35 bg-dice/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-dice">
                        {pool.current}/{pool.max} ·{" "}
                        {pool.recharge === "short" ? "corto" : "largo"}
                      </span>
                    )}
                    <span
                      className={cn(
                        "rounded-none border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase",
                        badgeTone,
                      )}
                    >
                      {FEATURE_SOURCE_LABEL_ES[feat.source]} · Nv.{feat.level}
                    </span>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {feat.descriptionEs}
                </p>
              </article>
            );
          })}
        </div>
      )}

      {masteries.length > 0 && (
        <div className="flex flex-col gap-1.5 border border-border bg-background p-3">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <span className="mr-1 text-primary" aria-hidden="true">
              —
            </span>
            Maestrías con armas (SRD 5.2.1)
          </span>
          <div className="flex flex-wrap gap-1.5">
            {masteries.map((weaponId) => {
              const label =
                WEAPON_MASTERY_BY_WEAPON[
                  weaponId as keyof typeof WEAPON_MASTERY_BY_WEAPON
                ];
              return (
                <span
                  key={weaponId}
                  className="rounded-none border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-foreground"
                >
                  {weaponId}
                  {label ? ` · ${label}` : ""}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function HeroNotebook({
  campaignId,
  characterId,
}: {
  campaignId?: string | null;
  characterId: string;
}) {
  const value = React.useSyncExternalStore(
    subscribeHeroNote,
    () => readHeroNoteSnapshot(campaignId, characterId),
    () => "",
  );

  return (
    <textarea
      aria-label="Notas de bitácora del personaje"
      value={value}
      onChange={(e) => writeHeroNote(campaignId, characterId, e.target.value)}
      placeholder="Anotá acá pistas personales, deudas, pactos o detalles de interpretación para tu próxima escena…"
      rows={4}
      className="min-h-26 w-full resize-y rounded-none border border-border bg-background px-3 py-2 font-serif text-sm leading-6 text-foreground placeholder:text-muted-foreground/65 focus:border-primary focus:outline-none"
      style={{
        backgroundImage:
          "repeating-linear-gradient(to bottom, transparent 0px, transparent 23px, color-mix(in oklch, var(--border) 65%, transparent) 23px, color-mix(in oklch, var(--border) 65%, transparent) 24px)",
        backgroundAttachment: "local",
      }}
    />
  );
}

export function DossierPerfilTab({
  character,
  campaignId,
  events = [],
  memoryFacts = [],
}: {
  character: Character;
  campaignId?: string | null;
  events?: readonly GameEvent[];
  memoryFacts?: readonly StoredMemoryFact[];
}) {
  const profile = getDossierProfile(character);
  const speciesSummary = getSpeciesTraitsSummary(character);
  const actorEvents = React.useMemo(
    () =>
      events
        .filter(
          (ev) =>
            ev.revertedByEventId === null &&
            ev.type !== "ROLLBACK" &&
            (ev.actor === character.id || ev.actor === character.name),
        )
        .slice(-5)
        .reverse(),
    [character.id, character.name, events],
  );
  const relatedFacts = React.useMemo(() => {
    const first = character.name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
    const exact = memoryFacts.filter((f) => {
      const lower = f.content.toLowerCase();
      return (
        lower.includes(character.name.toLowerCase()) ||
        (first.length >= 3 && lower.includes(first))
      );
    });
    return (exact.length > 0 ? exact : memoryFacts).slice(0, 4);
  }, [character.name, memoryFacts]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          <span className="text-primary" aria-hidden="true">
            —
          </span>
          Personalidad e identidad
        </span>
        {character.backgroundEs && (
          <span className="rounded-none border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-[10px] text-primary">
            {character.backgroundEs}
          </span>
        )}
      </div>

      {profile ? (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1 border border-border bg-background p-3">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Carácter central
              </span>
              <p className="text-xs leading-relaxed text-foreground">
                {profile.personalityEs}
              </p>
            </div>
            <div className="flex flex-col gap-1 border border-border bg-background p-3">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Bajo presión
              </span>
              <p className="text-xs leading-relaxed text-foreground">
                {profile.underPressureEs}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-1 border border-border bg-background p-3">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Firma visual y detalle emblemático
            </span>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {profile.signatureEs}
            </p>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-1 border border-border bg-background p-3">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Resumen del aventurero
          </span>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {character.species} · {character.className} Nv. {character.level}
            {speciesSummary.summaryEs ? ` — ${speciesSummary.summaryEs}` : "."}
          </p>
        </div>
      )}

      <div className="flex flex-col gap-2 border border-border bg-background p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <BookOpenIcon className="size-3 text-primary" />
            Crónica del héroe
          </span>
          <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
            {relatedFacts.length + actorEvents.length} registros
          </span>
        </div>

        {relatedFacts.length === 0 && actorEvents.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aún no hay hazañas ni hechos registrados para {character.name}.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground">
            {relatedFacts.map((fact) => (
              <li
                key={fact.id}
                className="border-l-2 border-l-primary/50 pl-2.5 text-foreground/90"
              >
                <span className="mr-1.5 font-mono text-[10px] uppercase text-muted-foreground">
                  [{fact.category}]
                </span>
                {fact.content}
              </li>
            ))}
            {actorEvents.map((ev) => (
              <li key={ev.id} className="pl-2.5 font-mono text-[11px]">
                #{ev.seq} {ev.type}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <span className="mr-1 text-primary" aria-hidden="true">
              —
            </span>
            Notas de bitácora
          </span>
          <span className="font-mono text-[10px] text-muted-foreground">
            Guardado local
          </span>
        </div>
        <HeroNotebook campaignId={campaignId} characterId={character.id} />
      </div>
    </div>
  );
}

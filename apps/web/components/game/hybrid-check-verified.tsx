"use client";

import { ArrowRightIcon, CheckIcon, LoaderCircleIcon, XIcon } from "lucide-react";

import type { VerifiedCheck } from "@/components/game/hybrid-check-helpers";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function HybridCheckVerifiedView({
  verifiedCheck,
  spellLabel,
  needsTwoDice,
  effectiveMode,
  queuePosition,
  continuing,
  onContinue,
}: {
  verifiedCheck: VerifiedCheck;
  spellLabel: string;
  needsTwoDice: boolean;
  effectiveMode: "normal" | "advantage" | "disadvantage";
  queuePosition?: { current: number; total: number };
  continuing: boolean;
  onContinue: () => void;
}) {
  return (
    <div
      aria-live="polite"
      className="flex flex-col gap-4 p-4 motion-reduce:animate-none sm:p-5"
    >
      <div
        className={`rounded-none border border-l-2 p-4 ${
          verifiedCheck.result.success
            ? "border-success/35 border-l-success bg-success/[0.07]"
            : "border-destructive/35 border-l-destructive bg-destructive/[0.06]"
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p
              className={`text-xs font-semibold tracking-[0.12em] uppercase ${
                verifiedCheck.result.success
                  ? "text-success"
                  : "text-destructive"
              }`}
            >
              Resultado verificado
            </p>
            <h3 className="mt-1 font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
              {verifiedCheck.result.success
                ? "Lo lograste"
                : "No alcanzó esta vez"}
            </h3>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Total
            </p>
            <p className="font-mono text-3xl font-bold text-foreground tabular-nums">
              {verifiedCheck.result.declaredTotal}
            </p>
          </div>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {verifiedCheck.result.purpose === "attack"
            ? verifiedCheck.result.hit
              ? `Impacto${verifiedCheck.result.isCritical ? " CRÍTICO" : ""} contra ${verifiedCheck.result.targetName ?? "objetivo"}: ${verifiedCheck.result.damageApplied ?? 0} de daño (${verifiedCheck.result.damageType ?? ""}).${verifiedCheck.result.targetDefeated ? " ¡Derrotado!" : ` (${verifiedCheck.result.targetHpAfter ?? "?"} PG restantes)`}${verifiedCheck.result.nextActiveCombatantName ? ` · Siguiente turno: ${verifiedCheck.result.nextActiveCombatantName}.` : ""}`
              : `El ataque no superó la CA ${verifiedCheck.result.dc}.${verifiedCheck.result.nextActiveCombatantName ? ` Siguiente turno: ${verifiedCheck.result.nextActiveCombatantName}.` : ""}`
            : verifiedCheck.result.purpose === "spell"
              ? verifiedCheck.result.hit === false
                ? `${verifiedCheck.result.spellNameEs ?? spellLabel} no superó la CA ${verifiedCheck.result.dc}.`
                : verifiedCheck.result.damageApplied !== undefined
                  ? `${verifiedCheck.result.spellNameEs ?? spellLabel}${verifiedCheck.result.isCritical ? " ¡CRÍTICO!" : ""}: ${verifiedCheck.result.damageApplied} de daño${verifiedCheck.result.damageType ? ` (${verifiedCheck.result.damageType})` : ""}${verifiedCheck.result.targetName ? ` a ${verifiedCheck.result.targetName}` : ""}.`
                  : verifiedCheck.result.healingApplied !== undefined
                    ? `${verifiedCheck.result.spellNameEs ?? spellLabel}: +${verifiedCheck.result.healingApplied} PG${verifiedCheck.result.targetName ? ` para ${verifiedCheck.result.targetName}` : ""}.`
                    : (verifiedCheck.result.messageEs ??
                      `${verifiedCheck.result.spellNameEs ?? spellLabel} resuelto.`)
              : verifiedCheck.result.purpose === "initiative"
                ? `Iniciativa fijada en ${verifiedCheck.result.declaredTotal}.`
                : verifiedCheck.result.purpose === "damage"
                  ? `Daño aplicado: ${verifiedCheck.result.damageApplied ?? verifiedCheck.result.declaredTotal}.`
                  : verifiedCheck.result.margin >= 0
                    ? `Superaste la CD por ${verifiedCheck.result.margin}.`
                    : `Te faltó ${Math.abs(verifiedCheck.result.margin)} para alcanzar la CD.`}
        </p>
        {verifiedCheck.result.unlockedClues &&
          verifiedCheck.result.unlockedClues.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-success/20 pt-2.5">
              {verifiedCheck.result.unlockedClues.map((clue) => (
                <span
                  key={clue.id}
                  className="rounded-none border border-success/30 bg-success/10 px-2 py-0.5 text-xs font-medium text-success"
                >
                  Pista: {clue.titleEs}
                </span>
              ))}
            </div>
          )}
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          Desglose de la tirada
        </p>
        <div className="grid grid-cols-3 divide-x divide-border border border-border bg-muted/20">
          {verifiedCheck.result.purpose === "spell" &&
          verifiedCheck.result.hit === undefined ? (
            <>
              <div className="p-3">
                <p className="text-[10px] text-muted-foreground">
                  Dados físicos
                </p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                  {verifiedCheck.result.dieResults.join(", ") || "—"}
                </p>
              </div>
              <div className="p-3">
                <p className="text-[10px] text-muted-foreground">Modificador</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                  {verifiedCheck.result.expectedModifier > 0 ? "+" : ""}
                  {verifiedCheck.result.expectedModifier}
                </p>
              </div>
              <div className="p-3">
                <p className="text-[10px] text-muted-foreground">
                  {verifiedCheck.result.dc > 0 ? "CD salvación" : "Efecto"}
                </p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                  {verifiedCheck.result.dc > 0
                    ? verifiedCheck.result.dc
                    : verifiedCheck.result.healingApplied !== undefined
                      ? `+${verifiedCheck.result.healingApplied}`
                      : verifiedCheck.result.declaredTotal}
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="p-3">
                <p className="text-[10px] text-muted-foreground">
                  Dado{needsTwoDice ? " elegido" : " físico"}
                </p>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="font-mono text-xl font-bold tabular-nums">
                    {verifiedCheck.result.naturalRoll}
                  </span>
                  <span className="text-[10px] text-muted-foreground">d20</span>
                </div>
              </div>
              <div className="p-3">
                <p className="text-[10px] text-muted-foreground">Modificador</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                  {verifiedCheck.result.expectedModifier > 0 ? "+" : ""}
                  {verifiedCheck.result.expectedModifier}
                </p>
              </div>
              <div className="p-3">
                <p className="text-[10px] text-muted-foreground">
                  {verifiedCheck.result.purpose === "attack"
                    ? "CA objetivo"
                    : "Clase de dificultad"}
                </p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                  {verifiedCheck.result.dc}
                </p>
              </div>
            </>
          )}
        </div>
        {verifiedCheck.result.breakdown &&
          verifiedCheck.result.breakdown.length > 0 && (
            <div className="flex flex-wrap gap-1 border border-border bg-muted/15 px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
              {verifiedCheck.result.breakdown.map((item, idx) => (
                <span
                  key={`${item.slug}-${idx}`}
                  className={cn(
                    "rounded-none border px-1.5 py-0.5",
                    item.ignored
                      ? "border-border/60 bg-muted/40 text-muted-foreground line-through opacity-60"
                      : item.value >= 0
                        ? "border-border bg-background/80 text-foreground"
                        : "border-destructive/30 bg-destructive/10 text-destructive",
                  )}
                  title={
                    item.ignored
                      ? `Anulado por apilamiento (${item.type})`
                      : `${item.labelEs} (${item.type})`
                  }
                >
                  {item.labelEs}{" "}
                  {item.value >= 0 ? `+${item.value}` : item.value}
                  {item.diceExpression ? ` (${item.diceExpression})` : ""}
                </span>
              ))}
            </div>
          )}
      </div>

      {needsTwoDice && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            {effectiveMode === "advantage" ? "Ventaja" : "Desventaja"}:
          </span>
          {verifiedCheck.result.dieResults.map((roll, index) => {
            const keptIndex = verifiedCheck.result.dieResults.reduce(
              (bestIndex, value, candidateIndex, rolls) => {
                const isBetter =
                  effectiveMode === "advantage"
                    ? value > rolls[bestIndex]
                    : value < rolls[bestIndex];
                return isBetter ? candidateIndex : bestIndex;
              },
              0,
            );
            const kept = index === keptIndex;

            return (
              <span
                key={`${roll}-${index}`}
                aria-label={`${roll}, ${kept ? "dado considerado" : "dado descartado"}`}
                className={`inline-flex items-center gap-1 rounded-none border px-2 py-1 font-mono tabular-nums ${
                  kept
                    ? "border-primary/40 bg-primary/10 font-semibold text-foreground"
                    : "border-border bg-muted/30 text-muted-foreground line-through"
                }`}
              >
                {kept ? (
                  <CheckIcon className="size-3" aria-hidden="true" />
                ) : (
                  <XIcon className="size-3" aria-hidden="true" />
                )}
                {roll}
              </span>
            );
          })}
        </div>
      )}

      <div className="flex justify-end border-t border-border pt-3">
        <Button
          type="button"
          className="rounded-none"
          disabled={continuing}
          onClick={onContinue}
        >
          {continuing ? (
            <>
              <LoaderCircleIcon
                className="animate-spin"
                data-icon="inline-start"
              />
              Enviando al DM…
            </>
          ) : (
            <>
              {queuePosition && queuePosition.current < queuePosition.total
                ? "Siguiente tirada"
                : "Continuar narración"}
              <ArrowRightIcon data-icon="inline-end" />
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

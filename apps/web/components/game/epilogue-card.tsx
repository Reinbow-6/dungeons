"use client";

import {
  AGUAS_QUIETAS_PACK,
  type AdventurePack,
  type GameEvent,
  type GameState,
} from "@dungeons/rules";
import {
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FlagIcon,
  PlusIcon,
  SparklesIcon,
} from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import {
  buildCampaignEpilogueSummary,
  type ChronicleDecisionItem,
  type ChroniclePartyMemberStatus,
} from "@/lib/game/chronicle";
import type { StoredMemoryFact } from "@/lib/game/store";
import { cn } from "@/lib/utils";

const DECISION_KIND_LABEL: Record<ChronicleDecisionItem["kind"], string> = {
  route: "Ruta",
  combat: "Combate",
  memory: "Hito",
};

const PARTY_STATUS_BADGE: Record<
  Exclude<ChroniclePartyMemberStatus["status"], "vivo">,
  { label: string; className: string }
> = {
  estable: {
    label: "ESTABLE",
    className:
      "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  moribundo: {
    label: "MORIBUNDO",
    className:
      "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
  muerto: {
    label: "MUERTO",
    className:
      "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
};

export function EpilogueCard({
  state,
  adventurePack,
  campaignTitle,
  events,
  memoryFacts,
  onExportMarkdown,
  onCopyMarkdown,
  onStartNewCampaign,
}: {
  state: GameState;
  adventurePack?: AdventurePack | null;
  campaignTitle?: string | null;
  events?: readonly GameEvent[];
  memoryFacts?: readonly StoredMemoryFact[];
  onExportMarkdown?: () => void;
  onCopyMarkdown?: () => Promise<boolean> | boolean | void;
  onStartNewCampaign?: () => void;
}) {
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timeout);
  }, [copied]);

  const pack = adventurePack ?? AGUAS_QUIETAS_PACK;
  if (!pack.epilogueSceneIds.includes(state.sceneId)) {
    return null;
  }

  const summary = buildCampaignEpilogueSummary({
    state,
    adventurePack: pack,
    events,
    memoryFacts,
  });
  const { progress, route, keyDecisions, discoveredClues, partyStatus, stats } =
    summary;
  const currentSceneTitle =
    state.scenes[state.sceneId]?.shortLabelEs ??
    state.scenes[state.sceneId]?.titleEs ??
    "Epílogo";
  const displayCampaignTitle =
    campaignTitle && campaignTitle.trim() !== pack.titleEs
      ? `${campaignTitle.trim()} · ${pack.titleEs}`
      : pack.titleEs;
  const standardEnding = progress.endings.find((e) => e.isStandard);
  const altEndings = progress.unlockedAlternativeEndings;
  const showJourneySummary =
    route.length > 1 || keyDecisions.length > 0 || partyStatus.length > 0;

  async function handleCopy() {
    if (!onCopyMarkdown) return;
    const ok = await onCopyMarkdown();
    if (ok !== false) {
      setCopied(true);
    }
  }

  return (
    <section
      aria-label="Epílogo de campaña"
      className="my-2 flex flex-col gap-3 rounded-none border border-border border-l-2 border-l-primary bg-card p-5"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
            Crónica completada
          </p>
          <h3 className="mt-0.5 font-serif text-xl font-semibold text-foreground">
            {currentSceneTitle} · {displayCampaignTitle}
          </h3>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-none border border-primary/35 bg-primary/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-primary tabular-nums">
          <FlagIcon className="size-3" />
          {progress.discoveredCount}/{progress.totalClues} pistas
        </span>
      </div>

      {/* Cinta de estadísticas de campaña */}
      <div className="grid grid-cols-2 gap-px rounded-none border border-border bg-border sm:grid-cols-4">
        {(
          [
            ["Escenas", `${stats.scenesVisited}`],
            ["Pistas", `${progress.discoveredCount}/${progress.totalClues}`],
            ["Pruebas", `${stats.checksResolved}`],
            ["Combates", `${stats.combatsCount}`],
          ] as const
        ).map(([label, value]) => (
          <div
            key={label}
            className="flex flex-col gap-0.5 rounded-none bg-background/80 px-3 py-2"
          >
            <span className="font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">
              {label}
            </span>
            <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
              {value}
            </span>
          </div>
        ))}
      </div>

      {standardEnding && altEndings.length === 0 && (
        <div className="rounded-none border border-border border-l-2 border-l-border bg-background/60 p-3">
          <p className="text-xs font-semibold text-foreground">
            Final: {standardEnding.titleEs}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {standardEnding.summaryEs}
          </p>
        </div>
      )}

      {altEndings.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-primary">
            <SparklesIcon className="size-3" />
            Finales secretos desbloqueados ({altEndings.length})
          </p>
          {altEndings.map((ending) => (
            <div
              key={ending.id}
              className="rounded-none border border-primary/30 border-l-2 border-l-primary bg-primary/[0.05] p-3"
            >
              <p className="text-xs font-semibold text-foreground">
                {ending.titleEs}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {ending.summaryEs}
              </p>
            </div>
          ))}
        </div>
      )}

      {showJourneySummary && (
        <div className="flex flex-col gap-2.5 border-t border-border pt-3">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Resumen de la travesía
          </p>

          {route.length > 1 && (
            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Ruta:
              </span>
              {route.map((step, idx) => (
                <React.Fragment key={`${step.sceneId}-${idx}`}>
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-muted-foreground">
                      →
                    </span>
                  )}
                  <span
                    title={step.reason ?? step.titleEs}
                    className="rounded-none border border-border bg-background/70 px-1.5 py-0.5 text-foreground"
                  >
                    {step.shortLabelEs}
                  </span>
                </React.Fragment>
              ))}
            </div>
          )}

          {keyDecisions.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {keyDecisions.slice(0, 8).map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col gap-0.5 rounded-none border border-border bg-background/60 px-2.5 py-1.5 text-xs"
                >
                  <div className="flex items-baseline gap-2">
                    <span className="shrink-0 rounded-none border border-border bg-muted/60 px-1 py-0.2 font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">
                      {DECISION_KIND_LABEL[item.kind]}
                    </span>
                    <span className="font-medium text-foreground">
                      {item.label}
                    </span>
                  </div>
                  {item.detail && (
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      {item.detail}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}

          {partyStatus.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {partyStatus.map((member) => {
                const statusBadge =
                  member.status !== "vivo"
                    ? PARTY_STATUS_BADGE[member.status]
                    : null;
                return (
                  <div
                    key={member.id}
                    className="inline-flex items-center gap-1.5 rounded-none border border-border bg-background/70 px-2 py-1 text-[11px]"
                  >
                    <span className="font-medium text-foreground">
                      {member.name}
                    </span>
                    <span className="text-muted-foreground">
                      {member.className} Nv.{member.level}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                      PG {member.hpCurrent}/{member.hpMax}
                    </span>
                    {statusBadge && (
                      <span
                        className={cn(
                          "rounded-none border px-1 py-0.2 font-mono text-[9.5px] font-semibold",
                          statusBadge.className,
                        )}
                      >
                        {statusBadge.label}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {discoveredClues.length > 0 && (
            <details className="group rounded-none border border-border bg-background/50">
              <summary className="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] font-medium text-foreground select-none hover:bg-muted/40">
                <span className="inline-flex items-center gap-1.5">
                  <ChevronRightIcon
                    className="size-3.5 text-muted-foreground transition-transform group-open:rotate-90"
                    aria-hidden="true"
                  />
                  Pistas reunidas ({discoveredClues.length})
                </span>
              </summary>
              <ul className="flex flex-col divide-y divide-border border-t border-border">
                {discoveredClues.map((clue) => (
                  <li
                    key={clue.id}
                    className="px-2.5 py-1.5 text-[11px] leading-snug"
                  >
                    <span className="font-medium text-foreground">
                      {clue.titleEs}
                    </span>{" "}
                    <span className="text-muted-foreground">
                      ({clue.sceneTitleEs}) — {clue.descriptionEs}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {(onExportMarkdown || onCopyMarkdown || onStartNewCampaign) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {onExportMarkdown && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-none"
                onClick={onExportMarkdown}
              >
                <DownloadIcon className="size-3.5" />
                Descargar .md
              </Button>
            )}
            {onCopyMarkdown && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="rounded-none"
                onClick={() => void handleCopy()}
              >
                {copied ? (
                  <CheckIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <CopyIcon className="size-3.5" />
                )}
                {copied ? "Copiado" : "Copiar Markdown"}
              </Button>
            )}
          </div>
          {onStartNewCampaign && (
            <Button
              type="button"
              size="sm"
              className="rounded-none"
              onClick={onStartNewCampaign}
            >
              <PlusIcon className="size-3.5" />
              Comenzar nueva campaña
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

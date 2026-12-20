"use client";

import {
  ArrowRightIcon,
  BookOpenIcon,
  CompassIcon,
  FolderOpenIcon,
  ScrollTextIcon,
  UsersIcon,
} from "lucide-react";

import { EditorialHeroPlate } from "@/components/game/editorial-slot";
import type { CampaignSummary } from "@/lib/game/store";

export function WelcomeStepStart({
  campaigns,
  latestCampaign,
  resuming,
  disabled,
  onResumeLatest,
  onStartNew,
  onOpenCampaignsDrawer,
  onOpenJoinRoom,
  onOpenHowTo,
  onOpenChangelog,
}: {
  campaigns: readonly CampaignSummary[];
  latestCampaign?: CampaignSummary;
  resuming: boolean;
  disabled: boolean;
  onResumeLatest?: () => void;
  onStartNew: () => void;
  onOpenCampaignsDrawer?: () => void;
  onOpenJoinRoom?: () => void;
  onOpenHowTo: () => void;
  onOpenChangelog: () => void;
}) {
  return (
    <div className="grid w-full grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
      <div className="lg:col-span-7">
        <EditorialHeroPlate />
      </div>

      <div className="flex flex-col justify-between gap-4 lg:col-span-5">
        <div className="w-full divide-y divide-border rounded-none border border-border bg-card text-left">
          {latestCampaign && onResumeLatest && (
            <button
              type="button"
              disabled={resuming || disabled}
              onClick={onResumeLatest}
              className="group flex min-h-18 w-full items-center justify-between gap-3 rounded-none bg-card px-4 py-3.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 sm:px-5"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Última partida
                </span>
                <span className="mt-0.5 block truncate font-serif text-base font-semibold text-foreground">
                  «{latestCampaign.title}»
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                  {latestCampaign.sceneTitleEs}
                </span>
              </span>
              <span className="shrink-0 rounded-none border border-border bg-background px-2.5 py-1 font-mono text-[11px] text-foreground transition-colors group-hover:border-primary/50">
                {resuming ? "Abriendo…" : "Retomar →"}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={onStartNew}
            className="group flex min-h-18 w-full items-center gap-4 rounded-none border-l-2 border-l-primary bg-primary/[0.06] px-4 py-4 text-left transition-colors hover:bg-primary/[0.11] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 dark:bg-primary/[0.14] dark:hover:bg-primary/[0.2] sm:px-5"
          >
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-none border border-primary/35 bg-background/90 text-primary transition-colors group-hover:border-primary/60">
              <CompassIcon className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-serif text-base font-semibold text-foreground">
                Comenzar campaña
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Elegí módulo, modo de dados y tu grupo
              </span>
            </span>
            <ArrowRightIcon className="size-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" />
          </button>

          {campaigns.length > 0 && onOpenCampaignsDrawer && (
            <button
              type="button"
              disabled={disabled}
              onClick={onOpenCampaignsDrawer}
              className="group flex min-h-14 w-full items-center gap-3.5 rounded-none bg-transparent px-4 py-3 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 sm:px-5"
            >
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-none border border-border bg-background text-foreground/85">
                <FolderOpenIcon className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-serif text-sm font-semibold text-foreground">
                  Cargar partida
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {campaigns.length}{" "}
                  {campaigns.length === 1
                    ? "campaña guardada"
                    : "campañas guardadas"}
                </span>
              </span>
              <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </button>
          )}

          {onOpenJoinRoom && (
            <button
              type="button"
              disabled={disabled}
              onClick={onOpenJoinRoom}
              className="group flex min-h-16 w-full items-center gap-4 rounded-none bg-transparent px-4 py-3.5 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 sm:px-5"
            >
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-none border border-border bg-background text-foreground/70">
                <UsersIcon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-serif text-sm font-semibold text-foreground">
                  Unirse con código de sala
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Mesa compartida en tiempo real
                </span>
              </span>
              <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-muted-foreground">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onOpenHowTo}
              className="inline-flex min-h-8 items-center gap-1.5 underline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BookOpenIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span>¿Cómo se juega?</span>
            </button>
            <button
              type="button"
              onClick={onOpenChangelog}
              className="inline-flex min-h-8 items-center gap-1.5 underline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ScrollTextIcon
                className="size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>Changelog</span>
            </button>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.12em]">
            SRD 5.2.1
          </span>
        </div>
      </div>
    </div>
  );
}

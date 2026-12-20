"use client";

import type { Character } from "@dungeons/rules";
import { PauseIcon, XIcon } from "lucide-react";

import { MessageScrollerItem } from "@/components/ui/message-scroller";

export interface PausedQueueDisplayEntry {
  id: string;
  actorId: string;
  text: string;
  displayName?: string | null;
  isMine?: boolean;
}

export function ChatPausedQueue({
  entries,
  characters,
  isHost,
  onRemove,
}: {
  entries: readonly PausedQueueDisplayEntry[];
  characters: Record<string, Character> | undefined;
  isHost: boolean;
  onRemove: (id: string) => void;
}) {
  return (
    <>
      {entries.map((entry) => {
        const speakerChar = characters?.[entry.actorId];
        const playerLabel = entry.displayName || speakerChar?.playerName;
        const canRemove = isHost || Boolean(entry.isMine);
        return (
          <MessageScrollerItem key={entry.id} messageId={`paused-${entry.id}`}>
            <div className="flex justify-end">
              <div className="w-full max-w-[88%] rounded-none border border-dashed border-primary/45 bg-primary/[0.04] px-3.5 py-2.5 sm:max-w-[78%]">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-primary">
                      {speakerChar?.name ?? entry.actorId}
                    </span>
                    {playerLabel && (
                      <span className="rounded-none bg-background/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {playerLabel}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-none border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                      <PauseIcon className="size-2.5" />
                      En pausa
                    </span>
                  </div>
                  {canRemove && (
                    <button
                      type="button"
                      aria-label="Quitar mensaje en pausa"
                      onClick={() => onRemove(entry.id)}
                      className="rounded-none p-0.5 text-muted-foreground hover:text-destructive"
                    >
                      <XIcon className="size-3.5" />
                    </button>
                  )}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                  {entry.text}
                </p>
              </div>
            </div>
          </MessageScrollerItem>
        );
      })}
    </>
  );
}

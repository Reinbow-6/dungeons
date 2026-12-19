"use client";

import type { Character, GameEvent, RulesetProfile } from "@dungeons/rules";
import {
  ChevronDownIcon,
  SparklesIcon,
  UsersIcon,
} from "lucide-react";
import * as React from "react";

import type { SuggestedActionItem } from "@/agent/types";
import { CombatStartBanner } from "@/components/game/combat-ribbon";
import {
  DiceRollCard,
  type ResolvedDiceRollToolPart,
  isDiceRollToolPart,
} from "@/components/game/dice-roll-card";
import { DieIcon } from "@/components/game/die-icon";
import { SuggestedActions } from "@/components/game/suggested-actions";
import {
  DmToolPartView,
  type TurnOutcomeSummary,
} from "@/components/game/tool-parts";
import { MessageActions } from "@/components/message-actions";
import { AskUserPart } from "@/components/parts/ask-user-part";
import { NarrativeText } from "@/components/parts/narrative-text";
import { ReasoningPart } from "@/components/parts/reasoning-part";
import { SourcesPart } from "@/components/parts/sources-part";
import { Button } from "@/components/ui/button";
import { Message, MessageContent } from "@/components/ui/message";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import { Trace } from "@/components/ui/trace";
import { stripModelControlTokens } from "@/lib/ai/sanitize-output";
import { parsePartyMessage } from "@/lib/game/party-messages";
import type { StreamSpeed } from "@/lib/settings/app-settings";
import { cn } from "@/lib/utils";
import {
  type ChatMessagePart,
  type ChatUIMessage,
  type DmToolPart,
  type SuggestActionsToolPart,
  type TextMessagePart,
} from "@/tools";

type StepPart = Extract<
  ChatMessagePart,
  {
    type:
      | "reasoning"
      | "tool-ask_user"
      | "tool-resolve_check"
      | "tool-resolve_save"
      | "tool-declare_check"
      | "tool-investigate"
      | "tool-transition_scene"
      | "tool-inventory"
      | "tool-rollback_to_event"
      | "tool-lookup_rules"
      | "tool-combat_start"
      | "tool-combat_attack"
      | "tool-combat_action"
      | "tool-combat_next_turn"
      | "tool-combat_end"
      | "tool-combat_disposition"
      | "tool-move_combatant"
      | "tool-apply_condition"
      | "tool-remember_fact"
      | "tool-update_npc"
      | "tool-cast_spell"
      | "tool-take_rest"
      | "tool-death_save"
      | "tool-heal"
      | "tool-award_xp"
      | "tool-economy_transaction"
      | "tool-use_feature";
  }
>;

function isDmToolPart(part: StepPart): part is DmToolPart {
  return (
    part.type === "tool-resolve_check" ||
    part.type === "tool-resolve_save" ||
    part.type === "tool-declare_check" ||
    part.type === "tool-investigate" ||
    part.type === "tool-transition_scene" ||
    part.type === "tool-inventory" ||
    part.type === "tool-rollback_to_event" ||
    part.type === "tool-lookup_rules" ||
    part.type === "tool-combat_start" ||
    part.type === "tool-combat_attack" ||
    part.type === "tool-combat_action" ||
    part.type === "tool-combat_next_turn" ||
    part.type === "tool-combat_end" ||
    part.type === "tool-combat_disposition" ||
    part.type === "tool-move_combatant" ||
    part.type === "tool-apply_condition" ||
    part.type === "tool-remember_fact" ||
    part.type === "tool-update_npc" ||
    part.type === "tool-cast_spell" ||
    part.type === "tool-take_rest" ||
    part.type === "tool-death_save" ||
    part.type === "tool-heal" ||
    part.type === "tool-award_xp" ||
    part.type === "tool-economy_transaction" ||
    part.type === "tool-use_feature"
  );
}

const OUTCOME_TONE_CLASS: Record<TurnOutcomeSummary["tone"], string> = {
  emerald: "text-emerald-600 dark:text-emerald-400",
  rose: "text-rose-600 dark:text-rose-400",
  amber: "text-amber-600 dark:text-amber-300",
  indigo: "text-indigo-600 dark:text-indigo-300",
  neutral: "text-muted-foreground",
};

function CollapsibleEngineTrace({
  block,
  isStreaming,
  reasoningParts,
  message,
  showReasoning = true,
}: {
  block: StepPart[];
  isStreaming: boolean;
  reasoningParts: ChatMessagePart[];
  message: ChatUIMessage;
  showReasoning?: boolean;
}) {
  const { playSound } = useSensoryUI();
  const [expanded, setExpanded] = React.useState(false);

  const filteredBlock = showReasoning
    ? block
    : block.filter((part) => part.type !== "reasoning");

  if (filteredBlock.length === 0) {
    return null;
  }

  const dmParts = filteredBlock.filter(isDmToolPart);
  const highestSeq = dmParts.reduce<number | null>((max, part) => {
    if (part.state !== "output-available") return max;
    const out = part.output as { seq?: number; eventSeq?: number };
    const s = out.seq ?? out.eventSeq;
    if (typeof s === "number" && (max === null || s > max)) {
      return s;
    }
    return max;
  }, null);

  const traceBody = (
    <Trace>
      {filteredBlock.map((part, partIndex) => {
        if (isDmToolPart(part)) {
          return (
            <DmToolPartView
              key={part.toolCallId}
              part={part}
              isStreaming={isStreaming}
            />
          );
        }
        switch (part.type) {
          case "reasoning":
            return (
              <ReasoningPart
                key={partIndex}
                part={part}
                isStreaming={isStreaming}
                duration={
                  message.metadata?.reasoningDurations?.[
                    reasoningParts.indexOf(part)
                  ]
                }
              />
            );
          case "tool-ask_user":
            return <AskUserPart key={part.toolCallId} part={part} />;
        }
      })}
    </Trace>
  );

  // While streaming, keep traces visible in real time; once finished, tuck behind a sleek editorial toggle.
  if (isStreaming) {
    return traceBody;
  }

  return (
    <div className="my-1">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          const next = !expanded;
          playSound(next ? "overlay.expand" : "overlay.collapse");
          setExpanded(next);
        }}
        className="inline-flex min-h-7 items-center gap-1.5 rounded-none border border-border/70 border-l-2 border-l-amber-500/70 bg-card/60 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <DieIcon die="d20" className="size-3.5 text-dice" />
        <span>
          {dmParts.length > 0
            ? `${dmParts.length} ${dmParts.length > 1 ? "resoluciones" : "resolución"} del motor`
            : `${filteredBlock.length} paso${filteredBlock.length > 1 ? "s" : ""}`}
        </span>
        {highestSeq !== null && (
          <span className="font-mono text-[10px] tabular-nums text-muted-foreground/80">
            · seq {highestSeq}
          </span>
        )}
        <ChevronDownIcon
          className={cn(
            "size-3 transition-transform",
            expanded && "rotate-180",
          )}
        />
      </button>
      {expanded && (
        <div className="mt-2 rounded-none border border-border border-l-2 border-l-border bg-card/50 p-2.5">
          {traceBody}
        </div>
      )}
    </div>
  );
}

export const ChatMessage = React.memo(function ChatMessage({
  message,
  isStreaming = false,
  streamSpeed = "normal",
  isLastAssistant = false,
  hideSuggestions = false,
  showReasoning = true,
  ttsAvailable = false,
  isSpeaking = false,
  isLoadingAudio = false,
  onSpeak,
  onStopAudio,
  checkpointSeq,
  isRollingBack = false,
  onRollback,
  characterName,
  charactersById,
  events,
  activeChar,
  ruleset,
  turnOutcome,
  sceneHeader,
  pcNames = [],
  npcNames = [],
  onSelectSuggestion,
  onRetry,
  onEditText,
}: {
  message: ChatUIMessage;
  isStreaming?: boolean;
  streamSpeed?: StreamSpeed;
  isLastAssistant?: boolean;
  hideSuggestions?: boolean;
  showReasoning?: boolean;
  ttsAvailable?: boolean;
  isSpeaking?: boolean;
  isLoadingAudio?: boolean;
  onSpeak?: () => void;
  onStopAudio?: () => void;
  checkpointSeq?: number | null;
  isRollingBack?: boolean;
  onRollback?: (seq: number) => void;
  characterName?: string;
  characterClassName?: string;
  charactersById?: Record<string, Character>;
  events?: readonly GameEvent[];
  activeChar?: Character | null;
  ruleset?: RulesetProfile;
  turnOutcome?: TurnOutcomeSummary | null;
  sceneHeader?: { microLabel: string; title: string } | null;
  pcNames?: readonly string[];
  npcNames?: readonly string[];
  onSelectSuggestion?: (prompt: string) => void;
  onRetry?: () => void;
  onEditText?: (newText: string) => Promise<void>;
}) {
  const [isEditing, setIsEditing] = React.useState(false);
  const [draftText, setDraftText] = React.useState("");
  const [isSavingEdit, setIsSavingEdit] = React.useState(false);
  const [editError, setEditError] = React.useState<string | null>(null);

  if (message.role === "user") {
    const userText = message.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("");
    const parsedParty = parsePartyMessage(userText);

    if (parsedParty.kind === "round") {
      return (
        <div className="flex justify-end">
          <div className="w-full max-w-[92%] rounded-none border border-border border-l-2 border-l-amber-500/80 bg-amber-500/[0.05] px-3.5 py-3 dark:bg-amber-950/20 sm:max-w-[82%]">
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-border/60 pb-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-amber-700 uppercase dark:text-amber-300">
                <UsersIcon className="size-3.5" />
                Escena grupal · {parsedParty.entries.length} acciones
              </span>
              {turnOutcome && (
                <span className="flex items-center gap-1 text-[11px] font-medium">
                  <span className="text-muted-foreground">
                    {turnOutcome.skillLabel}
                  </span>
                  <span className="text-muted-foreground/50">·</span>
                  <span className={OUTCOME_TONE_CLASS[turnOutcome.tone]}>
                    {turnOutcome.outcomeLabel}
                  </span>
                </span>
              )}
            </div>
            <ul className="flex flex-col divide-y divide-border/50">
              {parsedParty.entries.map((entry, idx) => {
                const ch = charactersById?.[entry.actorId];
                const speaker = ch?.name ?? entry.actorId;
                return (
                  <li
                    key={`${entry.actorId}-${idx}`}
                    className="py-2 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-amber-700 dark:text-amber-400">
                          {speaker}
                        </span>
                        {ch?.playerName && (
                          <span className="rounded-none border border-border/60 bg-background/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {ch.playerName}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/95">
                        {entry.text}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      );
    }

    const singleChar =
      parsedParty.kind === "single"
        ? charactersById?.[parsedParty.actorId]
        : undefined;
    const displayName = singleChar?.name ?? characterName ?? "Jugador";
    const displayText =
      parsedParty.kind === "single" ? parsedParty.text : parsedParty.text;

    return (
      <div className="flex justify-end">
        <div className="w-full max-w-[88%] rounded-none border border-border border-l-2 border-l-amber-500/80 bg-amber-500/[0.05] px-3.5 py-3 dark:bg-amber-950/20 sm:max-w-[78%]">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-xs font-semibold tracking-tight text-amber-700 dark:text-amber-400">
                  {displayName}
                </span>
                {singleChar?.playerName && (
                  <span className="rounded-none border border-border/60 bg-background/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {singleChar.playerName}
                  </span>
                )}
              </div>
              {turnOutcome && (
                <span className="flex items-center gap-1 text-[11px] font-medium">
                  <span className="text-muted-foreground">
                    {turnOutcome.skillLabel}
                  </span>
                  <span className="text-muted-foreground/50">·</span>
                  <span className={OUTCOME_TONE_CLASS[turnOutcome.tone]}>
                    {turnOutcome.outcomeLabel}
                  </span>
                </span>
              )}
            </div>
            <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground/95">
              {displayText}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const blocks = groupParts(message.parts);
  const reasoningParts = message.parts.filter(
    (part) => part.type === "reasoning",
  );
  const text = stripModelControlTokens(
    blocks.flatMap((block) => (Array.isArray(block) ? [] : block.text)).join("\n\n"),
  );

  const suggestPart = [...message.parts]
    .reverse()
    .find(
      (part): part is SuggestActionsToolPart =>
        part.type === "tool-suggest_actions" &&
        (part.state === "output-available" || part.state === "input-available"),
    );

  const suggestedActions: SuggestedActionItem[] =
    suggestPart?.state === "output-available"
      ? suggestPart.output.actions
      : suggestPart?.state === "input-available"
        ? (suggestPart.input?.actions ?? [])
        : [];

  const sceneLabelFromSuggest =
    suggestPart?.state === "output-available"
      ? suggestPart.output.sceneLabel
      : suggestPart?.state === "input-available"
        ? suggestPart.input?.sceneLabel
        : undefined;

  const resolvedSceneHeader = sceneHeader
    ? {
        microLabel: sceneLabelFromSuggest ?? sceneHeader.microLabel,
        title: sceneHeader.title,
      }
    : null;

  return (
    <Message align="start" className="w-full">
      <MessageContent className="w-full gap-3">
        {resolvedSceneHeader && (
          <div className="mb-1 border-b border-border pb-3">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              <span className="inline-flex size-5 items-center justify-center rounded-none border border-primary/35 bg-primary/10 text-primary">
                <SparklesIcon className="size-3" />
              </span>
              <span>Director de Juego</span>
            </div>
            <div className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
              {resolvedSceneHeader.microLabel}
            </div>
            <h2 className="mt-0.5 font-serif text-xl font-semibold tracking-tight text-foreground">
              {resolvedSceneHeader.title}
            </h2>
          </div>
        )}

        {(() => {
          const firstTextBlockIndex = blocks.findIndex((b) => !Array.isArray(b));
          const handleSaveEdit = async () => {
            const trimmed = draftText.trim();
            if (!trimmed) {
              setEditError("La narración no puede quedar vacía.");
              return;
            }
            if (!onEditText || isSavingEdit) return;
            setIsSavingEdit(true);
            setEditError(null);
            try {
              await onEditText(trimmed);
              setIsEditing(false);
            } catch (err) {
              setEditError(
                err instanceof Error
                  ? err.message
                  : "No se pudo guardar la edición.",
              );
            } finally {
              setIsSavingEdit(false);
            }
          };

          return blocks.map((block, index) => {
            if (Array.isArray(block)) {
              const combatStartParts = block.filter(
                (
                  part,
                ): part is Extract<
                  StepPart,
                  { type: "tool-combat_start"; state: "output-available" }
                > =>
                  part.type === "tool-combat_start" &&
                  part.state === "output-available" &&
                  part.output.ok,
              );
              const diceParts = block.filter(
                (part): part is ResolvedDiceRollToolPart =>
                  isDiceRollToolPart(part) && part.output?.ok !== false,
              );
              const traceParts = block.filter(
                (part) =>
                  !(isDiceRollToolPart(part) && part.output?.ok !== false) &&
                  !(
                    part.type === "tool-combat_start" &&
                    part.state === "output-available" &&
                    part.output.ok
                  ) &&
                  !(
                    part.state === "output-available" &&
                    "output" in part &&
                    part.output &&
                    typeof part.output === "object" &&
                    (part.output as { ok?: unknown; code?: unknown }).ok ===
                      false &&
                    (part.output as { code?: unknown }).code === "WRONG_MODE"
                  ),
              );
              return (
                <React.Fragment key={index}>
                  {combatStartParts.map((cp) => (
                    <CombatStartBanner
                      key={cp.toolCallId}
                      output={cp.output}
                      events={events}
                    />
                  ))}
                  {diceParts.map((dp) => (
                    <DiceRollCard key={dp.toolCallId} part={dp} />
                  ))}
                  {traceParts.length > 0 && (
                    <CollapsibleEngineTrace
                      block={traceParts}
                      isStreaming={isStreaming}
                      reasoningParts={reasoningParts}
                      message={message}
                      showReasoning={showReasoning}
                    />
                  )}
                </React.Fragment>
              );
            }

            if (isEditing) {
              if (index !== firstTextBlockIndex) return null;
              return (
                <div
                  key={index}
                  className="flex flex-col gap-2 rounded-none border border-border bg-background/80 p-3"
                >
                  <textarea
                    value={draftText}
                    onChange={(e) => {
                      setDraftText(e.target.value);
                      if (editError) setEditError(null);
                    }}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                        e.preventDefault();
                        void handleSaveEdit();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        setIsEditing(false);
                        setEditError(null);
                      }
                    }}
                    rows={6}
                    disabled={isSavingEdit}
                    aria-label="Editar narración del DM"
                    className="w-full resize-y rounded-none border border-border bg-background px-2.5 py-2 text-sm leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                  {editError && (
                    <p className="text-xs text-destructive">{editError}</p>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">
                      Ctrl+Enter para guardar · Esc para cancelar
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isSavingEdit}
                        onClick={() => {
                          setIsEditing(false);
                          setEditError(null);
                        }}
                        className="rounded-none"
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSavingEdit}
                        onClick={() => void handleSaveEdit()}
                        className="rounded-none"
                      >
                        {isSavingEdit ? "Guardando…" : "Guardar"}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <NarrativeText
                key={index}
                text={block.text}
                isStreaming={isStreaming}
                streamSpeed={streamSpeed}
                pcNames={pcNames}
                npcNames={npcNames}
              />
            );
          });
        })()}

        {isLastAssistant &&
          !isStreaming &&
          !isEditing &&
          !hideSuggestions &&
          suggestedActions.length > 0 &&
          onSelectSuggestion && (
            <SuggestedActions
              actions={suggestedActions}
              disabled={isStreaming}
              activeChar={activeChar}
              ruleset={ruleset}
              onSelect={onSelectSuggestion}
            />
          )}

        {!isStreaming && !isEditing && <SourcesPart parts={message.parts} />}
        {!isStreaming &&
          !isEditing &&
          (Boolean(text) || (checkpointSeq != null && Boolean(onRollback))) && (
            <MessageActions
              text={text}
              onRetry={onRetry}
              onEdit={
                onEditText && Boolean(text)
                  ? () => {
                      setDraftText(text);
                      setEditError(null);
                      setIsEditing(true);
                    }
                  : undefined
              }
              ttsAvailable={ttsAvailable && Boolean(text)}
              isSpeaking={isSpeaking}
              isLoadingAudio={isLoadingAudio}
              onSpeak={onSpeak}
              onStopAudio={onStopAudio}
              checkpointSeq={checkpointSeq}
              isRollingBack={isRollingBack}
              onRollback={onRollback}
            />
          )}
      </MessageContent>
    </Message>
  );
});

// Text splits the steps into runs, and each run of steps gets its own Trace.
function groupParts(parts: ChatMessagePart[]) {
  return mergeTextParts(parts).reduce<(TextMessagePart | StepPart[])[]>(
    (blocks, part) => {
      if (part.type === "text") {
        if (part.text.trim()) {
          blocks.push(part);
        }
        return blocks;
      }

      if (!isStepPart(part)) {
        return blocks;
      }

      const last = blocks.at(-1);
      if (Array.isArray(last)) {
        last.push(part);
      } else {
        blocks.push([part]);
      }
      return blocks;
    },
    [],
  );
}

function isStepPart(part: ChatMessagePart): part is StepPart {
  // Pending interactive tools show in sticky cards, not in Trace.
  if (part.type === "tool-ask_user" || part.type === "tool-declare_check") {
    return part.state === "output-available";
  }

  // `suggest_actions` renders as interactive numbered bars below the narrative, never in Trace.
  if (part.type === "tool-suggest_actions") {
    return false;
  }

  return (
    part.type === "reasoning" ||
    part.type === "tool-resolve_check" ||
    part.type === "tool-resolve_save" ||
    part.type === "tool-investigate" ||
    part.type === "tool-transition_scene" ||
    part.type === "tool-inventory" ||
    part.type === "tool-rollback_to_event" ||
    part.type === "tool-lookup_rules" ||
    part.type === "tool-combat_start" ||
    part.type === "tool-combat_attack" ||
    part.type === "tool-combat_action" ||
    part.type === "tool-combat_next_turn" ||
    part.type === "tool-combat_end" ||
    part.type === "tool-combat_disposition" ||
    part.type === "tool-move_combatant" ||
    part.type === "tool-apply_condition" ||
    part.type === "tool-remember_fact" ||
    part.type === "tool-update_npc" ||
    part.type === "tool-cast_spell" ||
    part.type === "tool-take_rest" ||
    part.type === "tool-death_save" ||
    part.type === "tool-heal" ||
    part.type === "tool-award_xp" ||
    part.type === "tool-economy_transaction" ||
    part.type === "tool-use_feature"
  );
}

function mergeTextParts(parts: ChatMessagePart[]) {
  return parts
    .filter((part) => part.type !== "source-url")
    .reduce<ChatMessagePart[]>((merged, part) => {
      const last = merged.at(-1);
      if (part.type === "text" && last?.type === "text") {
        merged[merged.length - 1] = { ...part, text: last.text + part.text };
        return merged;
      }
      merged.push(part);
      return merged;
    }, []);
}

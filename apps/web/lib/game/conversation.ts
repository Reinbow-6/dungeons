import { randomUUID } from "node:crypto";
import { z } from "zod";

import type {
  DeclareCheckToolOutput,
  DmChatMessagePart,
  DmChatUIMessage,
} from "@/agent/types";
import { stripControlTokensFromParts } from "@/lib/ai/sanitize-output";
import {
  buildCancelledDeclareCheckOutput,
  normalizeDeclareCheckPurpose,
} from "@/lib/game/chat-helpers";
import type { StoredMessage } from "@/lib/game/store";

const AskUserAnswerListSchema = z
  .array(
    z.object({
      question: z.string().max(1000),
      answer: z.string().max(2000),
    }),
  )
  .min(1)
  .max(20);

export interface AskUserToolPatch {
  toolCallId: string;
  output: Array<{ question: string; answer: string }>;
}

export interface StaleDeclareCheckPatch {
  toolCallId: string;
  output: DeclareCheckToolOutput;
}

export type CanonicalConversationResult =
  | {
      ok: true;
      messages: DmChatUIMessage[];
      shouldPersistLastUser: boolean;
      replaceAssistantId?: string;
      askUserPatches: AskUserToolPatch[];
      staleDeclareCheckPatches: StaleDeclareCheckPatch[];
    }
  | {
      ok: false;
      code: "INVALID_MESSAGES" | "STALE_ROOM_STATE";
      status: 400 | 409;
      messageEs: string;
    };

const STALE_ASK_USER_FALLBACK_ANSWER =
  "(Sin respuesta; el grupo continuó la escena)";

/**
 * Closes any pending `tool-declare_check` and `tool-ask_user` parts in historical
 * assistant messages when a new user turn starts so an abandoned check or another
 * member's open question never deadlocks the session (BUG-13, BUG-14).
 */
function closeStalePendingInteractiveTools(messages: DmChatUIMessage[]): {
  messages: DmChatUIMessage[];
  declareCheckPatches: StaleDeclareCheckPatch[];
  askUserPatches: AskUserToolPatch[];
} {
  const declareCheckPatches: StaleDeclareCheckPatch[] = [];
  const askUserPatches: AskUserToolPatch[] = [];
  const nextMessages = messages.map((msg) => {
    if (msg.role !== "assistant") return msg;
    let changed = false;
    const nextParts = msg.parts.map((part) => {
      const rec = part as unknown as Record<string, unknown>;
      if (
        rec.type === "tool-declare_check" &&
        rec.state !== "output-available" &&
        typeof rec.toolCallId === "string"
      ) {
        changed = true;
        const input = (rec.input && typeof rec.input === "object"
          ? rec.input
          : {}) as Record<string, unknown>;
        const output = buildCancelledDeclareCheckOutput({
          checkId: rec.toolCallId,
          skill: typeof input.skill === "string" ? input.skill : undefined,
          dc: typeof input.dc === "number" ? input.dc : undefined,
          purpose: normalizeDeclareCheckPurpose(input.purpose),
          reason: "timeout",
        });
        declareCheckPatches.push({ toolCallId: rec.toolCallId, output });
        return {
          ...part,
          state: "output-available",
          output,
        } as DmChatMessagePart;
      }
      if (
        rec.type === "tool-ask_user" &&
        rec.state !== "output-available" &&
        typeof rec.toolCallId === "string"
      ) {
        changed = true;
        const input = (rec.input && typeof rec.input === "object"
          ? rec.input
          : {}) as Record<string, unknown>;
        const rawQuestions = Array.isArray(input.questions) ? input.questions : [];
        const answers =
          rawQuestions.length > 0
            ? rawQuestions.map((q) => ({
                question:
                  q &&
                  typeof q === "object" &&
                  typeof (q as { question?: unknown }).question === "string"
                    ? (q as { question: string }).question
                    : "Pregunta del DM",
                answer: STALE_ASK_USER_FALLBACK_ANSWER,
              }))
            : [
                {
                  question: "Pregunta del DM",
                  answer: STALE_ASK_USER_FALLBACK_ANSWER,
                },
              ];
        askUserPatches.push({ toolCallId: rec.toolCallId, output: answers });
        return {
          ...part,
          state: "output-available",
          output: answers,
        } as DmChatMessagePart;
      }
      return part;
    });
    return changed ? { ...msg, parts: nextParts } : msg;
  });
  return { messages: nextMessages, declareCheckPatches, askUserPatches };
}

function extractPlainText(parts: readonly DmChatMessagePart[]): string {
  return parts
    .filter(
      (p): p is Extract<DmChatMessagePart, { type: "text" }> =>
        p.type === "text" && typeof p.text === "string",
    )
    .map((p) => p.text)
    .join("\n")
    .trim();
}

/**
 * Rebuilds conversation history strictly from persisted server messages (`storedMessages`)
 * rather than trusting prior assistant narration or tool results sent by the client.
 * Supports: (a) flushed remote queues, (b) legitimate regenerates at an existing user turn,
 * (c) normal new user prompts, (d) interactive `ask_user` / server-patched `declare_check`
 * continuations on the latest server assistant message, and (e) narration-only
 * continuations (`continueNarration`).
 */
export function resolveCanonicalConversationMessages(params: {
  storedMessages: readonly StoredMessage[];
  incomingMessages: readonly DmChatUIMessage[];
  flushRoomQueue: boolean;
  consolidatedQueueText?: string | null;
  isRemoteRoom?: boolean;
  continueNarration?: boolean;
}): CanonicalConversationResult {
  const {
    storedMessages,
    incomingMessages,
    flushRoomQueue,
    consolidatedQueueText,
    isRemoteRoom = false,
    continueNarration = false,
  } = params;

  const dbHistory: DmChatUIMessage[] = storedMessages.map((m) => ({
    id: m.id,
    role: m.role,
    // Higiene de historial: filas viejas pueden traer marcado DSML filtrado
    // como texto por el proveedor; no debe volver al prompt.
    parts: stripControlTokensFromParts(
      (Array.isArray(m.parts) ? m.parts : []) as DmChatMessagePart[],
    ),
  }));

  if (flushRoomQueue) {
    const cleanConsolidated = consolidatedQueueText?.trim() ?? "";
    if (!cleanConsolidated) {
      return {
        ok: false,
        code: "STALE_ROOM_STATE",
        status: 409,
        messageEs: "La cola grupal ya fue procesada o está vacía.",
      };
    }
    const closed = closeStalePendingInteractiveTools(dbHistory);
    return {
      ok: true,
      messages: [
        ...closed.messages,
        {
          id: randomUUID(),
          role: "user",
          parts: [{ type: "text", text: cleanConsolidated }],
        },
      ],
      shouldPersistLastUser: true,
      askUserPatches: closed.askUserPatches,
      staleDeclareCheckPatches: closed.declareCheckPatches,
    };
  }

  if (continueNarration) {
    const dbLast = dbHistory.at(-1);
    if (!dbLast) {
      return {
        ok: false,
        code: "INVALID_MESSAGES",
        status: 400,
        messageEs: "No hay una narración previa para continuar.",
      };
    }
    if (dbLast.role === "assistant") {
      const hasPendingInteractiveTool = dbLast.parts.some((part) => {
        const rec = part as unknown as Record<string, unknown>;
        return (
          (rec.type === "tool-declare_check" || rec.type === "tool-ask_user") &&
          rec.state !== "output-available"
        );
      });
      if (hasPendingInteractiveTool) {
        return {
          ok: false,
          code: "INVALID_MESSAGES",
          status: 400,
          messageEs:
            "Validá la tirada física o respondé la pregunta antes de continuar.",
        };
      }
    }
    const closed = closeStalePendingInteractiveTools(dbHistory.slice(0, -1));
    return {
      ok: true,
      messages: [...closed.messages, dbLast],
      shouldPersistLastUser: false,
      askUserPatches: closed.askUserPatches,
      staleDeclareCheckPatches: closed.declareCheckPatches,
    };
  }

  const lastIncoming = incomingMessages.at(-1);
  if (!lastIncoming) {
    return {
      ok: false,
      code: "INVALID_MESSAGES",
      status: 400,
      messageEs: "Se requiere al menos un mensaje para continuar.",
    };
  }

  if (lastIncoming.role === "user") {
    const incomingText = extractPlainText(lastIncoming.parts);
    if (!incomingText) {
      return {
        ok: false,
        code: "INVALID_MESSAGES",
        status: 400,
        messageEs: "El mensaje del jugador no puede estar vacío.",
      };
    }

    // Regenerate on an already-saved user turn slices DB history at that index.
    const regenerateIdx = incomingMessages.length - 1;
    if (regenerateIdx >= 0 && regenerateIdx < dbHistory.length) {
      const candidate = dbHistory[regenerateIdx];
      if (
        candidate &&
        candidate.role === "user" &&
        (candidate.id === lastIncoming.id ||
          extractPlainText(candidate.parts) === incomingText)
      ) {
        const sliced = closeStalePendingInteractiveTools(
          dbHistory.slice(0, regenerateIdx + 1),
        );
        const nextMsg = dbHistory[regenerateIdx + 1];
        return {
          ok: true,
          messages: sliced.messages,
          shouldPersistLastUser: false,
          ...(nextMsg?.role === "assistant"
            ? { replaceAssistantId: nextMsg.id }
            : {}),
          askUserPatches: sliced.askUserPatches,
          staleDeclareCheckPatches: sliced.declareCheckPatches,
        };
      }
    }

    const sanitizedParts: DmChatMessagePart[] = lastIncoming.parts
      .filter(
        (p): p is Extract<DmChatMessagePart, { type: "text" }> =>
          p.type === "text" &&
          typeof p.text === "string" &&
          p.text.trim().length > 0,
      )
      .map((p) => ({ type: "text" as const, text: p.text }));

    const closed = closeStalePendingInteractiveTools(dbHistory);
    return {
      ok: true,
      messages: [
        ...closed.messages,
        {
          id: lastIncoming.id || randomUUID(),
          role: "user",
          parts: sanitizedParts,
        },
      ],
      shouldPersistLastUser: true,
      askUserPatches: closed.askUserPatches,
      staleDeclareCheckPatches: closed.declareCheckPatches,
    };
  }

  if (lastIncoming.role === "assistant") {
    const dbLast = dbHistory.at(-1);
    if (!dbLast || dbLast.role !== "assistant") {
      return {
        ok: false,
        code: isRemoteRoom ? "STALE_ROOM_STATE" : "INVALID_MESSAGES",
        status: isRemoteRoom ? 409 : 400,
        messageEs:
          "El turno de herramientas ya no coincide con el historial del servidor.",
      };
    }

    const incomingToolParts = new Map<string, Record<string, unknown>>();
    for (const part of lastIncoming.parts) {
      if (part && typeof part === "object" && "toolCallId" in part) {
        const callId = (part as { toolCallId?: unknown }).toolCallId;
        if (typeof callId === "string" && callId.length > 0) {
          incomingToolParts.set(callId, part as Record<string, unknown>);
        }
      }
    }

    const askUserPatches: AskUserToolPatch[] = [];
    let hasResolvedInteractiveTool = false;
    let hasPendingInteractiveTool = false;
    let hasCompletedEngineTool = false;

    const mergedParts: DmChatMessagePart[] = dbLast.parts.map((dbPart) => {
      const rec = dbPart as unknown as Record<string, unknown>;
      if (rec.type === "tool-declare_check") {
        if (rec.state === "output-available") {
          hasResolvedInteractiveTool = true;
          return dbPart;
        }
        hasPendingInteractiveTool = true;
        return dbPart;
      }

      if (rec.type === "tool-ask_user") {
        if (rec.state === "output-available") {
          hasResolvedInteractiveTool = true;
          return dbPart;
        }
        const callId =
          typeof rec.toolCallId === "string" ? rec.toolCallId : undefined;
        const clientMatch = callId ? incomingToolParts.get(callId) : undefined;
        if (
          callId &&
          clientMatch &&
          clientMatch.type === "tool-ask_user" &&
          clientMatch.state === "output-available"
        ) {
          const parsedOutput = AskUserAnswerListSchema.safeParse(
            clientMatch.output,
          );
          if (parsedOutput.success) {
            hasResolvedInteractiveTool = true;
            askUserPatches.push({
              toolCallId: callId,
              output: parsedOutput.data,
            });
            return {
              ...dbPart,
              state: "output-available",
              output: parsedOutput.data,
            } as DmChatMessagePart;
          }
        }
        hasPendingInteractiveTool = true;
        return dbPart;
      }

      if (
        typeof rec.type === "string" &&
        rec.type.startsWith("tool-") &&
        rec.state === "output-available"
      ) {
        hasCompletedEngineTool = true;
      }

      // All other parts (text, reasoning, engine tool results) remain strictly from Postgres.
      return dbPart;
    });

    const hasPendingUnnarratedEngineTools =
      !hasPendingInteractiveTool &&
      hasCompletedEngineTool &&
      extractPlainText(mergedParts).length === 0;

    if (
      hasPendingInteractiveTool ||
      (!hasResolvedInteractiveTool && !hasPendingUnnarratedEngineTools)
    ) {
      return {
        ok: false,
        code: "INVALID_MESSAGES",
        status: 400,
        messageEs:
          "Validá la tirada física o respondé la pregunta antes de continuar.",
      };
    }

    return {
      ok: true,
      messages: [
        ...dbHistory.slice(0, -1),
        {
          ...dbLast,
          parts: mergedParts,
        },
      ],
      shouldPersistLastUser: false,
      askUserPatches,
      staleDeclareCheckPatches: [],
    };
  }

  return {
    ok: false,
    code: "INVALID_MESSAGES",
    status: 400,
    messageEs: "El último mensaje debe pertenecer al jugador o continuar una herramienta.",
  };
}

import { randomUUID } from "node:crypto";
import { z } from "zod";

import type {
  DeclareCheckToolOutput,
  DmChatMessagePart,
  DmChatUIMessage,
} from "@/agent/types";
import { stripControlTokensFromParts } from "@/lib/ai/sanitize-output";
import { buildCancelledDeclareCheckOutput } from "@/lib/game/chat-helpers";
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
      askUserPatches: AskUserToolPatch[];
      staleDeclareCheckPatches: StaleDeclareCheckPatch[];
    }
  | {
      ok: false;
      code: "INVALID_MESSAGES" | "STALE_ROOM_STATE";
      status: 400 | 409;
      messageEs: string;
    };

/**
 * Closes any pending `tool-declare_check` parts in historical assistant messages
 * when a new user turn starts so an abandoned check never deadlocks the session.
 */
function closeStalePendingDeclareChecks(messages: DmChatUIMessage[]): {
  messages: DmChatUIMessage[];
  patches: StaleDeclareCheckPatch[];
} {
  const patches: StaleDeclareCheckPatch[] = [];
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
          purpose:
            input.purpose === "check" ||
            input.purpose === "investigate" ||
            input.purpose === "save" ||
            input.purpose === "attack"
              ? input.purpose
              : undefined,
          reason: "timeout",
        });
        patches.push({ toolCallId: rec.toolCallId, output });
        return {
          ...part,
          state: "output-available",
          output,
        } as DmChatMessagePart;
      }
      return part;
    });
    return changed ? { ...msg, parts: nextParts } : msg;
  });
  return { messages: nextMessages, patches };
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
 * (c) normal new user prompts, and (d) interactive `ask_user` / server-patched `declare_check`
 * continuations on the latest server assistant message.
 */
export function resolveCanonicalConversationMessages(params: {
  storedMessages: readonly StoredMessage[];
  incomingMessages: readonly DmChatUIMessage[];
  flushRoomQueue: boolean;
  consolidatedQueueText?: string | null;
  isRemoteRoom?: boolean;
}): CanonicalConversationResult {
  const {
    storedMessages,
    incomingMessages,
    flushRoomQueue,
    consolidatedQueueText,
    isRemoteRoom = false,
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
    const closed = closeStalePendingDeclareChecks(dbHistory);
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
      askUserPatches: [],
      staleDeclareCheckPatches: closed.patches,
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
        const sliced = closeStalePendingDeclareChecks(
          dbHistory.slice(0, regenerateIdx + 1),
        );
        return {
          ok: true,
          messages: sliced.messages,
          shouldPersistLastUser: false,
          askUserPatches: [],
          staleDeclareCheckPatches: sliced.patches,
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

    const closed = closeStalePendingDeclareChecks(dbHistory);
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
      askUserPatches: [],
      staleDeclareCheckPatches: closed.patches,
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

    const mergedParts: DmChatMessagePart[] = dbLast.parts.map((dbPart) => {
      const rec = dbPart as unknown as Record<string, unknown>;
      if (rec.type === "tool-declare_check" && rec.state === "output-available") {
        hasResolvedInteractiveTool = true;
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
      }

      // All other parts (text, reasoning, engine tool results) remain strictly from Postgres.
      return dbPart;
    });

    if (!hasResolvedInteractiveTool) {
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

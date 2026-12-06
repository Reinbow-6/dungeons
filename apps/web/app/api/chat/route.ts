import { randomUUID } from "node:crypto";
import { createRng } from "@dungeons/rules";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
} from "ai";

import {
  buildDmPromptLayers,
  createDmTools,
  injectDynamicContextIntoMessages,
  selectActiveDmTools,
  type DmChatUIMessage,
  type DmToolRuntime,
} from "@/agent/agent";
import { extractDeterministicFactsFromEvent } from "@/agent/subagents/memory/agent";
import { compactConversationContext } from "@/lib/ai/context-window";
import {
  detectPromptInjectionSignals,
  wrapUserMessagesForModel,
} from "@/lib/ai/prompt-safety";
import {
  ProviderConfigError,
  resolveLanguageModel,
} from "@/lib/ai/provider";
import { pruneHistoricalToolOutputs } from "@/lib/ai/prune-tool-history";
import {
  createControlTokenTransform,
  stripControlTokensFromParts,
} from "@/lib/ai/sanitize-output";
import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { resolveRequestAccess } from "@/lib/auth/whitelist";
import {
  buildCancelledDeclareCheckOutput,
  hasFailedResolutionInParts,
} from "@/lib/game/chat-helpers";
import { resolveCanonicalConversationMessages } from "@/lib/game/conversation";
import { commitEventWithRetry, performRollback } from "@/lib/game/operations";
import {
  expandPartyMessageForDm,
  formatGroupRoundMessage,
} from "@/lib/game/party-messages";
import {
  assertHostPermission,
  canActInCombat,
  isRemoteRoomActive,
} from "@/lib/game/permissions";
import { getDefaultGameStore } from "@/lib/game/store";
import {
  checkRateLimitPersistent,
  extractClientIp,
} from "@/lib/guardrails/rate-limit";
import {
  chatSpendCap,
  checkSpendCapPersistent,
  recordSpendUsagePersistent,
} from "@/lib/guardrails/spend-cap";
import {
  createCorrelationId,
  jsonWithGuestCookie,
  serverErrorResponse,
} from "@/lib/http/errors";
import {
  DEFAULT_MODEL,
  findModelOption,
  GUEST_DEFAULT_MODEL,
  isModelAllowed,
  isModelAllowedForTier,
  normalizeReasoningEffort,
} from "@/lib/models";
import {
  hashGuestId,
  logServerEvent,
  recordModelUsage,
  recordProviderHealth,
  scheduleAfter,
} from "@/lib/observability/logger";
import {
  extractTurnUsageTelemetry,
  extractUsageTelemetry,
} from "@/lib/observability/usage";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const requestId = createCorrelationId();
  const startedAt = Date.now();

  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/chat",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
      correlationId: requestId,
    });
  }

  const guestIdHash = hashGuestId(guest.guestId);
  const clientIp = extractClientIp(req);

  let access;
  try {
    access = await resolveRequestAccess(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/chat",
      err,
      publicMessageEs: "Error interno al verificar permisos de acceso.",
      status: 500,
      errorCode: "ACCESS_CHECK_ERROR",
      setCookieHeader: guest.setCookieHeader,
      correlationId: requestId,
      guestIdHash,
    });
  }

  let rateCheck;
  try {
    rateCheck = await checkRateLimitPersistent(guest.guestId, clientIp);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/chat",
      err,
      publicMessageEs: "Error interno al verificar límite de frecuencia.",
      status: 500,
      errorCode: "RATE_LIMIT_ERROR",
      setCookieHeader: guest.setCookieHeader,
      correlationId: requestId,
      guestIdHash,
    });
  }
  if (!rateCheck.allowed) {
    logServerEvent({
      level: "warn",
      requestId,
      route: "/api/chat",
      event: "rate_limited",
      status: 429,
      errorCode: "RATE_LIMITED",
      guestIdHash,
    });
    return jsonWithGuestCookie(
      {
        error: `Demasiadas solicitudes. Esperá ${rateCheck.retryAfterSec} segundos antes de volver a intentar.`,
        code: "RATE_LIMITED",
      },
      429,
      guest.setCookieHeader,
      { "Retry-After": String(rateCheck.retryAfterSec) },
    );
  }

  // El límite diario de invitado aplica únicamente a visitantes sin whitelist.
  if (access.tier !== "whitelisted") {
    let capCheck;
    try {
      capCheck = await checkSpendCapPersistent(
        guest.guestId,
        undefined,
        undefined,
        clientIp,
      );
    } catch (err) {
      return serverErrorResponse({
        route: "/api/chat",
        err,
        publicMessageEs: "Error interno al validar el cupo de uso.",
        status: 500,
        errorCode: "USAGE_CHECK_ERROR",
        setCookieHeader: guest.setCookieHeader,
        correlationId: requestId,
        guestIdHash,
      });
    }

    if (!capCheck.allowed) {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/chat",
        event: "spend_cap_reached",
        status: 429,
        errorCode: "SPEND_CAP_REACHED",
        guestIdHash,
      });
      return jsonWithGuestCookie(
        {
          error:
            capCheck.reasonEs ??
            "Alcanzaste el límite diario de uso para esta sesión.",
          code: "SPEND_CAP_REACHED",
        },
        429,
        guest.setCookieHeader,
      );
    }
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonWithGuestCookie(
      { error: "Cuerpo JSON inválido.", code: "INVALID_JSON" },
      400,
      guest.setCookieHeader,
    );
  }

  const bodyRecord =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const rawModel = bodyRecord.model;
  const rawReasoningEffort = bodyRecord.reasoningEffort;
  const reasoningEffort = normalizeReasoningEffort(rawReasoningEffort);
  const defaultModel =
    access.tier === "whitelisted" ? DEFAULT_MODEL : GUEST_DEFAULT_MODEL;
  const requestedModelId =
    typeof rawModel === "string" && rawModel.trim().length > 0
      ? rawModel.trim()
      : defaultModel;

  if (!isModelAllowed(requestedModelId)) {
    return jsonWithGuestCookie(
      {
        error: `El modelo "${requestedModelId}" no está disponible.`,
        code: "MODEL_NOT_ALLOWED",
      },
      400,
      guest.setCookieHeader,
    );
  }

  if (!isModelAllowedForTier(requestedModelId, access.tier)) {
    const requestedOption = findModelOption(requestedModelId);
    logServerEvent({
      level: "warn",
      requestId,
      route: "/api/chat",
      event: "model_whitelist_required",
      modelId: requestedModelId,
      status: 403,
      errorCode: "AUTH_WHITELIST_REQUIRED",
      guestIdHash,
    });
    return jsonWithGuestCookie(
      {
        error: `Iniciá sesión con una cuenta autorizada (whitelist) para usar el modelo ${requestedOption?.name ?? "Whale"}.`,
        code: "AUTH_WHITELIST_REQUIRED",
      },
      403,
      guest.setCookieHeader,
    );
  }

  let resolved;
  try {
    resolved = resolveLanguageModel(requestedModelId, process.env, {
      reasoningEffort,
    });
  } catch (err) {
    if (err instanceof ProviderConfigError) {
      const status =
        err.code === "MISSING_API_KEY" || err.code === "PROVIDER_UNAVAILABLE"
          ? 503
          : 400;
      const [providerPart = "unknown", modelPart = requestedModelId] =
        requestedModelId.split(":");
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/chat",
        event: "provider_config_error",
        provider: providerPart,
        modelId: modelPart,
        status,
        errorCode: err.code,
        latencyMs: Date.now() - startedAt,
        guestIdHash,
      });
      scheduleAfter(() =>
        recordProviderHealth({
          provider: providerPart,
          modelId: modelPart,
          ok: false,
          latencyMs: Date.now() - startedAt,
          errorCode: err.code,
        }),
      );
      return jsonWithGuestCookie(
        { error: err.message, code: err.code },
        status,
        guest.setCookieHeader,
      );
    }
    return serverErrorResponse({
      route: "/api/chat",
      err,
      publicMessageEs: "Error interno al preparar el proveedor de IA.",
      status: 500,
      errorCode: "PROVIDER_INIT_ERROR",
      setCookieHeader: guest.setCookieHeader,
      correlationId: requestId,
      guestIdHash,
    });
  }

  let store;
  let loaded;
  try {
    store = getDefaultGameStore();
    const requestedCampaignId = (body as { campaignId?: unknown })?.campaignId;
    const hasExplicitCampaignId =
      typeof requestedCampaignId === "string" &&
      requestedCampaignId.trim().length > 0;
    loaded = hasExplicitCampaignId
      ? await store.loadCampaign(requestedCampaignId.trim(), guest.guestId)
      : await store.getLatestCampaignForGuest(guest.guestId);

    if (!loaded) {
      if (hasExplicitCampaignId) {
        return jsonWithGuestCookie(
          {
            error: "La campaña solicitada no existe o fue eliminada.",
            code: "CAMPAIGN_NOT_FOUND",
          },
          404,
          guest.setCookieHeader,
        );
      }
      loaded = await store.createCampaign({
        guestId: guest.guestId,
        presetId: "pc_kael",
        mode: "digital",
        ruleset: "5e-full",
      });
    }
  } catch (err) {
    return serverErrorResponse({
      route: "/api/chat",
      err,
      publicMessageEs: "Error interno al cargar el estado de la campaña.",
      status: 500,
      errorCode: "STORE_ERROR",
      setCookieHeader: guest.setCookieHeader,
      correlationId: requestId,
      guestIdHash,
    });
  }

  let currentState = loaded.state;
  let currentEvents = loaded.events;
  let currentLogHeadSeq = loaded.logHeadSeq;
  let currentMemoryFacts = loaded.memoryFacts;
  const campaignId = loaded.campaignId;
  const sessionId = loaded.sessionId;

  const toolRuntime: DmToolRuntime = {
    campaignId,
    sessionId,
    guestId: guest.guestId,
    adventurePack: loaded.adventurePack,
    getState: () => currentState,
    getInitialState: () => loaded.initialState,
    getEvents: () => currentEvents,
    getLogHeadSeq: () => currentLogHeadSeq,
    commitEvent: async (event, nextState, expectedSeq) => {
      const outcome = await commitEventWithRetry({
        store,
        campaignId,
        sessionId,
        guestId: guest.guestId,
        event,
        nextState,
        expectedSeq: expectedSeq ?? currentLogHeadSeq,
      });
      if (outcome.reloaded) {
        currentState = outcome.state;
        currentEvents = outcome.events;
        currentLogHeadSeq = outcome.logHeadSeq;
      } else {
        currentState = nextState;
        currentEvents = [...currentEvents, event];
        currentLogHeadSeq = outcome.logHeadSeq;
      }

      const derived = extractDeterministicFactsFromEvent(event, currentState);
      if (derived.length > 0) {
        try {
          const saved = await store.saveMemoryFacts(
            campaignId,
            sessionId,
            derived,
          );
          if (saved.length > 0) {
            currentMemoryFacts = [...saved, ...currentMemoryFacts];
          }
        } catch {
          // Non-fatal memory extraction
        }
      }
    },
    commitRollback: async (targetSeq, reason) => {
      const rb = await performRollback({
        campaignId,
        guestId: guest.guestId,
        targetSeq,
        reason,
        store,
      });
      if (rb.ok) {
        currentState = rb.state;
        currentEvents = rb.events;
        currentLogHeadSeq = rb.logHeadSeq;
        currentMemoryFacts = rb.memoryFacts;
      }
      return rb;
    },
    saveMemoryFact: async (fact) => {
      try {
        const saved = await store.saveMemoryFacts(campaignId, sessionId, [
          { ...fact, source: "dm-memory" },
        ]);
        if (saved.length > 0) {
          currentMemoryFacts = [...saved, ...currentMemoryFacts];
        }
      } catch {
        // Non-fatal memory write
      }
    },
    rng: createRng(randomUUID()),
    createId: () => randomUUID(),
    now: () => new Date().toISOString(),
  };

  const tools = createDmTools(toolRuntime);

  let incomingMessages: DmChatUIMessage[];
  try {
    incomingMessages = await validateUIMessages<DmChatUIMessage>({
      messages: (body as { messages?: unknown })?.messages,
      tools: tools as Parameters<typeof validateUIMessages>[0]["tools"],
    });
  } catch {
    return jsonWithGuestCookie(
      { error: "Formato de mensajes inválido.", code: "INVALID_MESSAGES" },
      400,
      guest.setCookieHeader,
    );
  }

  const lastIncoming = incomingMessages.at(-1);
  const requestedActiveActorId =
    typeof bodyRecord.activeActorId === "string"
      ? bodyRecord.activeActorId in currentState.characters
        ? bodyRecord.activeActorId
        : undefined
      : undefined;
  const clientStateVersion =
    typeof bodyRecord.clientStateVersion === "number" &&
    Number.isInteger(bodyRecord.clientStateVersion)
      ? bodyRecord.clientStateVersion
      : undefined;
  const flushRoomQueue = bodyRecord.flushRoomQueue === true;
  const hostOverride = bodyRecord.hostOverride === true;
  const isRemoteRoom = isRemoteRoomActive(loaded.room);

  let lockHeld = false;
  let lockReleased = false;
  const releaseLockOnce = async () => {
    if (!lockHeld || lockReleased) return;
    lockReleased = true;
    try {
      await store.releaseTurnLock(campaignId, guest.guestId);
    } catch {
      // Lock TTL (90s) guarantees recovery even if release fails
    }
  };

  if (isRemoteRoom) {
    if (flushRoomQueue) {
      const hostCheck = assertHostPermission(loaded.room);
      if (!hostCheck.ok) {
        return jsonWithGuestCookie(
          { error: hostCheck.messageEs, code: hostCheck.code },
          hostCheck.status,
          guest.setCookieHeader,
        );
      }
    } else if (lastIncoming?.role === "user") {
      if (loaded.room.paused && !currentState.combat?.active) {
        return jsonWithGuestCookie(
          {
            error:
              "La sala está en pausa grupal. Sumá tu acción a la cola compartida.",
            code: "ROOM_PAUSED",
          },
          409,
          guest.setCookieHeader,
        );
      }

      if (
        clientStateVersion !== undefined &&
        clientStateVersion < loaded.room.stateVersion
      ) {
        return jsonWithGuestCookie(
          {
            error:
              "La sala recibió cambios recientes. Sincronizando antes de enviar…",
            code: "STALE_ROOM_STATE",
            stateVersion: loaded.room.stateVersion,
          },
          409,
          guest.setCookieHeader,
        );
      }

      const actorForPerm =
        requestedActiveActorId ?? loaded.room.myActorId ?? undefined;
      const perm = canActInCombat(currentState, loaded.room, actorForPerm, {
        allowHostOverride: hostOverride,
      });
      if (!perm.allowed) {
        return jsonWithGuestCookie(
          {
            error:
              perm.messageEs ??
              "No tenés permiso para actuar con este personaje en este turno.",
            code: perm.code ?? "ACTOR_NOT_OWNED",
          },
          403,
          guest.setCookieHeader,
        );
      }
    }

    const lock = await store.acquireTurnLock(
      campaignId,
      guest.guestId,
      requestedActiveActorId ?? loaded.room.myActorId ?? null,
    );
    if (!lock.acquired) {
      return jsonWithGuestCookie(
        {
          error:
            "El DM está respondiendo otro turno en la sala. Esperá unos segundos.",
          code: "DM_BUSY",
          dmBusyActorId: lock.busyActorId,
        },
        409,
        guest.setCookieHeader,
      );
    }
    lockHeld = true;
    req.signal.addEventListener(
      "abort",
      () => {
        void releaseLockOnce();
      },
      { once: true },
    );
  }

  try {
    let consolidatedQueueText: string | null = null;
    if (isRemoteRoom && flushRoomQueue) {
      const consumed = await store.consumeRoomQueue(campaignId, guest.guestId);
      if (consumed && consumed.entries.length > 0) {
        consolidatedQueueText = formatGroupRoundMessage(
          consumed.entries.map((e) => ({ actorId: e.actorId, text: e.text })),
        );
      }
    }

    const canonical = resolveCanonicalConversationMessages({
      storedMessages: loaded.messages,
      incomingMessages,
      flushRoomQueue: isRemoteRoom && flushRoomQueue,
      consolidatedQueueText,
      isRemoteRoom,
    });
    if (!canonical.ok) {
      await releaseLockOnce();
      return jsonWithGuestCookie(
        { error: canonical.messageEs, code: canonical.code },
        canonical.status,
        guest.setCookieHeader,
      );
    }

    for (const patch of canonical.askUserPatches) {
      try {
        await store.patchAssistantToolOutput(
          campaignId,
          patch.toolCallId,
          patch.output,
        );
      } catch {
        // Non-fatal ask_user persistence
      }
    }

    for (const patch of canonical.staleDeclareCheckPatches) {
      try {
        await store.patchAssistantToolOutput(
          campaignId,
          patch.toolCallId,
          patch.output,
        );
      } catch {
        // Non-fatal expired declare_check cleanup
      }
    }

    const messages = canonical.messages;
    const effectiveLastIncoming = messages.at(-1);
    if (effectiveLastIncoming?.role === "user") {
      const rawUserText = effectiveLastIncoming.parts
        .filter(
          (p): p is Extract<typeof p, { type: "text" }> => p.type === "text",
        )
        .map((p) => p.text)
        .join("\n");
      const injectionCheck = detectPromptInjectionSignals(rawUserText);
      if (injectionCheck.flagged) {
        logServerEvent({
          level: "warn",
          requestId,
          route: "/api/chat",
          event: "prompt_injection_signal",
          guestIdHash,
          detail: injectionCheck.matchedPatterns.join(","),
        });
      }

      if (canonical.shouldPersistLastUser) {
        try {
          await store.saveMessages(
            campaignId,
            sessionId,
            [{ role: "user", parts: effectiveLastIncoming.parts }],
            currentState.lastSeq,
          );
        } catch {
          // Do not fail turn if message history logging hiccups
        }
      }
    }

    if (access.tier !== "whitelisted") {
      try {
        await recordSpendUsagePersistent(
          guest.guestId,
          {
            requests: 1,
            totalTokens: 0,
          },
          undefined,
          undefined,
          clientIp,
        );
      } catch {
        // Non-fatal usage counter hiccup; do not abort turn
      }
    }

    const charactersWithRoomAliases = { ...currentState.characters };
    for (const member of loaded.room.members) {
      if (
        member.actorId &&
        member.displayName &&
        charactersWithRoomAliases[member.actorId]
      ) {
        charactersWithRoomAliases[member.actorId] = {
          ...charactersWithRoomAliases[member.actorId]!,
          playerName: member.displayName,
        };
      }
    }

    const compacted = compactConversationContext({ messages });
    const expandedMessages = compacted.recentMessages.map((msg) => {
      if (msg.role !== "user") return msg;
      return {
        ...msg,
        parts: msg.parts.map((part) =>
          part.type === "text"
            ? {
                ...part,
                text: expandPartyMessageForDm(
                  part.text,
                  charactersWithRoomAliases,
                ),
              }
            : part,
        ),
      };
    });

    const recentConversationTexts = expandedMessages
      .slice(-4)
      .map((msg) =>
        msg.parts
          .filter((p): p is { type: "text"; text: string } => p.type === "text")
          .map((p) => p.text)
          .join(" ")
          .trim(),
      )
      .filter((text) => text.length > 0);

    const lastUserMessage = [...expandedMessages]
      .reverse()
      .find((m) => m.role === "user");
    const latestUserText = lastUserMessage
      ? lastUserMessage.parts
          .filter((p): p is { type: "text"; text: string } => p.type === "text")
          .map((p) => p.text)
          .join(" ")
      : "";
    const promptLayers = buildDmPromptLayers(
      currentState,
      currentEvents,
      {
        sessionNumber: loaded.sessionNumber,
        worldSummary: loaded.worldSummary,
        sessionSummaries: loaded.sessionSummaries,
        memoryFacts: currentMemoryFacts,
        olderTurnsDigest: compacted.olderTurnsDigest,
        latestUserText,
        recentConversationTexts,
        activeActorId: requestedActiveActorId,
      },
      loaded.adventurePack,
    );
    const prunedRecentMessages = pruneHistoricalToolOutputs(expandedMessages);
    const wrappedModelMessages = wrapUserMessagesForModel(
      await convertToModelMessages(prunedRecentMessages),
    );
    const hasUserMessage = wrappedModelMessages.some((m) => m.role === "user");
    const modelMessages = hasUserMessage
      ? injectDynamicContextIntoMessages(
          wrappedModelMessages,
          promptLayers.dynamicTurnContext,
        )
      : wrappedModelMessages;
    const effectiveSystemPrompt = hasUserMessage
      ? promptLayers.staticSystemPrompt
      : `${promptLayers.staticSystemPrompt}\n\n---\n\n${promptLayers.dynamicTurnContext}`;
    const activeTools = selectActiveDmTools(tools, currentState);

    const result = streamText({
      model: resolved.model,
      system: effectiveSystemPrompt,
      messages: modelMessages,
      tools: activeTools,
      prepareStep: ({ steps }) => {
        const hadFailedResolution = steps.some((step) =>
          step.toolResults.some((tr) => {
            if (tr.toolName === "declare_check") return false;
            const out = tr.output;
            return (
              Boolean(out) &&
              typeof out === "object" &&
              (out as { ok?: unknown }).ok === false
            );
          }),
        );
        if (!hadFailedResolution) return undefined;
        return {
          activeTools: Object.keys(activeTools).filter(
            (name) => name !== "declare_check",
          ) as Array<keyof typeof activeTools>,
        };
      },
      ...(resolved.providerOptions
        ? { providerOptions: resolved.providerOptions }
        : {}),
      stopWhen: [
        isStepCount(chatSpendCap.config.maxAgentSteps),
        ({ steps }) => {
          const last = steps.at(-1);
          return Boolean(
            last &&
              last.text.trim().length > 0 &&
              last.toolCalls.some((tc) => tc.toolName === "suggest_actions"),
          );
        },
      ],
      maxOutputTokens: chatSpendCap.config.maxOutputTokens,
      abortSignal: req.signal,
      // AI SDK 7.1: recuperar errores del proveedor a mitad de stream reejecutando
      // solo el step fallido, y cortar steps que abren stream sin emitir contenido.
      streamRetries: 2,
      timeout: { firstChunkMs: 20_000 },
      // Algunos modelos filtran su tool-calling como texto (<|DSML|...>):
      // se descarta en el stream para que nunca llegue al jugador.
      experimental_transform: createControlTokenTransform<typeof activeTools>(),
      onStepError: (event) => {
        const stepError = event.error;
        const detail =
          stepError instanceof Error
            ? `${stepError.name}: ${stepError.message}`
            : String(stepError);
        logServerEvent({
          level: "warn",
          requestId,
          route: "/api/chat",
          event: "chat_step_error",
          provider: resolved.provider,
          modelId: resolved.modelId,
          errorCode: "PROVIDER_STEP_ERROR",
          lastSeq: currentState.lastSeq,
          latencyMs: Date.now() - startedAt,
          guestIdHash,
          detail,
        });
      },
      onFinish: ({ totalUsage, steps }) => {
        const usageStats = extractTurnUsageTelemetry(
          totalUsage,
          steps.map((step) => step.usage),
        );
        const {
          promptTokens,
          completionTokens,
          cachedTokens,
          totalTokens,
          cacheHitRate,
        } = usageStats;
        const toolCalls = steps.flatMap((step) =>
          step.toolCalls.map((tc) => tc.toolName),
        );
        const latencyMs = Date.now() - startedAt;

        scheduleAfter(async () => {
          await Promise.allSettled([
            ...(access.tier !== "whitelisted"
              ? [
                  recordSpendUsagePersistent(
                    guest.guestId,
                    {
                      requests: 0,
                      totalTokens,
                    },
                    undefined,
                    undefined,
                    clientIp,
                  ),
                ]
              : []),
            recordModelUsage({
              guestId: guest.guestId,
              userId: access.userId,
              accessTier: access.tier,
              provider: resolved.provider,
              modelId: resolved.modelId,
              promptTokens,
              completionTokens,
              cachedTokens,
            }),
            recordProviderHealth({
              provider: resolved.provider,
              modelId: resolved.modelId,
              ok: true,
              latencyMs,
              promptTokens,
              completionTokens,
              cachedTokens,
            }),
          ]);
        });
        logServerEvent({
          level: "info",
          requestId,
          route: "/api/chat",
          event: "chat_completed",
          provider: resolved.provider,
          modelId: resolved.modelId,
          accessTier: access.tier,
          status: 200,
          promptTokens,
          completionTokens,
          cachedTokens,
          cacheHitRate,
          lorebookEntriesCount: promptLayers.lorebook.entries.length,
          lorebookTokensEst: promptLayers.lorebook.usedTokens,
          activeToolsCount: Object.keys(activeTools).length,
          toolCalls,
          lastSeq: currentState.lastSeq,
          latencyMs,
          guestIdHash,
        });
      },
    });

    const lastMessage = messages.at(-1);
    let reasoningCount =
      lastMessage?.role === "assistant"
        ? lastMessage.parts.filter((part) => part.type === "reasoning").length
        : 0;
    const reasoningStarts = new Map<string, { index: number; time: number }>();
    let lastStepInputTokens = 0;
    let stepCachedTokens = 0;
    const systemPromptTokensEst = Math.ceil(
      (effectiveSystemPrompt.length +
        (hasUserMessage ? promptLayers.dynamicTurnContext.length : 0)) /
        4,
    );
    const fallbackContextTokensEst = Math.ceil(
      (effectiveSystemPrompt.length +
        (hasUserMessage ? promptLayers.dynamicTurnContext.length : 0) +
        compacted.estimatedRecentChars) /
        4,
    );

    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }

    return createUIMessageStreamResponse({
      headers,
      stream: toUIMessageStream({
        stream: result.stream,
        originalMessages: messages,
        sendSources: true,
        messageMetadata: ({ part }) => {
          if (part.type === "reasoning-start") {
            reasoningStarts.set(part.id, {
              index: reasoningCount++,
              time: Date.now(),
            });
          }

          if (part.type === "reasoning-end") {
            const start = reasoningStarts.get(part.id);
            if (start) {
              return {
                reasoningDurations: { [start.index]: Date.now() - start.time },
              };
            }
            return undefined;
          }

          if (part.type === "finish-step") {
            const stepStats = extractUsageTelemetry(part.usage);
            if (stepStats.promptTokens > 0) {
              lastStepInputTokens = stepStats.promptTokens;
            }
            if (stepStats.cachedTokens > 0) {
              stepCachedTokens += stepStats.cachedTokens;
            }
            return undefined;
          }

          if (part.type === "finish") {
            const finishUsage = extractUsageTelemetry(part.totalUsage);
            const totalInput = finishUsage.promptTokens;
            const outputTokens = finishUsage.completionTokens;
            const cachedTokens =
              finishUsage.cachedTokens > 0
                ? finishUsage.cachedTokens
                : totalInput > 0
                  ? Math.min(stepCachedTokens, totalInput)
                  : stepCachedTokens;
            const cacheHitRate =
              totalInput > 0
                ? Math.round((cachedTokens / totalInput) * 1000) / 1000
                : 0;
            const reportedContext =
              lastStepInputTokens > 0 ? lastStepInputTokens : totalInput;
            const isExact = reportedContext > 0;
            const contextTokens = isExact
              ? reportedContext
              : fallbackContextTokensEst;
            const totalTurnTokens =
              finishUsage.totalTokens > 0
                ? finishUsage.totalTokens
                : contextTokens + outputTokens;

            return {
              contextUsage: {
                contextTokens,
                outputTokens,
                totalTurnTokens,
                cachedTokens,
                cacheHitRate,
                windowMessages: compacted.recentMessages.length,
                maxWindowMessages: compacted.maxRecentMessages,
                trimmedMessages: compacted.trimmedCount,
                systemPromptTokensEst,
                isExact,
              },
            };
          }

          return undefined;
        },
        onFinish: async ({ messages: finalMessages, isAborted }) => {
          try {
            if (isAborted) return;
            const assistantMsg = finalMessages.at(-1);
            if (assistantMsg && assistantMsg.role === "assistant") {
              const strippedParts = stripControlTokensFromParts(
                assistantMsg.parts ?? [],
              );
              const failedRes = hasFailedResolutionInParts(strippedParts);
              const finalParts = failedRes
                ? strippedParts.map((part) => {
                    const rec = part as unknown as Record<string, unknown>;
                    if (
                      rec.type === "tool-declare_check" &&
                      rec.state !== "output-available" &&
                      typeof rec.toolCallId === "string"
                    ) {
                      const inp = (
                        rec.input && typeof rec.input === "object"
                          ? rec.input
                          : {}
                      ) as Record<string, unknown>;
                      return {
                        ...part,
                        state: "output-available",
                        output: buildCancelledDeclareCheckOutput({
                          checkId: rec.toolCallId,
                          skill:
                            typeof inp.skill === "string"
                              ? inp.skill
                              : undefined,
                          dc: typeof inp.dc === "number" ? inp.dc : undefined,
                          purpose:
                            inp.purpose === "check" ||
                            inp.purpose === "investigate" ||
                            inp.purpose === "save" ||
                            inp.purpose === "attack"
                              ? inp.purpose
                              : undefined,
                          reason: "aborted_on_error",
                        }),
                      } as typeof part;
                    }
                    return part;
                  })
                : strippedParts;
              const hasText = finalParts.some(
                (part) => part.type === "text" && part.text.trim().length > 0,
              );
              const hasToolPart = finalParts.some((part) =>
                part.type.startsWith("tool-"),
              );
              if (!hasText && !hasToolPart) {
                // Turno huérfano (típico de modelos con reasoning que agotan
                // el presupuesto de tokens): no lo persistimos para no
                // envenenar el historial ni mostrar una respuesta vacía.
                logServerEvent({
                  level: "warn",
                  requestId,
                  route: "/api/chat",
                  event: "chat_empty_turn",
                  provider: resolved.provider,
                  modelId: resolved.modelId,
                  errorCode: "EMPTY_ASSISTANT_TURN",
                  lastSeq: currentState.lastSeq,
                  latencyMs: Date.now() - startedAt,
                  guestIdHash,
                  detail: finalParts.map((part) => part.type).join(","),
                });
                return;
              }
              try {
                await store.saveMessages(
                  campaignId,
                  sessionId,
                  [{ role: "assistant", parts: finalParts }],
                  currentState.lastSeq,
                );
              } catch {
                // Non-fatal
              }
            }
          } finally {
            await releaseLockOnce();
          }
        },
        onError: (err) => {
          const latencyMs = Date.now() - startedAt;
          const detail =
            err instanceof Error ? `${err.name}: ${err.message}` : String(err);
          logServerEvent({
            level: "error",
            requestId,
            route: "/api/chat",
            event: "chat_stream_error",
            provider: resolved.provider,
            modelId: resolved.modelId,
            errorCode: "PROVIDER_UNAVAILABLE",
            lastSeq: currentState.lastSeq,
            latencyMs,
            guestIdHash,
            detail,
          });
          scheduleAfter(async () => {
            await Promise.allSettled([
              releaseLockOnce(),
              recordProviderHealth({
                provider: resolved.provider,
                modelId: resolved.modelId,
                ok: false,
                latencyMs,
                errorCode: "PROVIDER_UNAVAILABLE",
              }),
            ]);
          });
          return "El proveedor de IA no pudo completar la respuesta. Intentá de nuevo o cambiá de modelo.";
        },
      }),
    });
  } catch (err) {
    await releaseLockOnce();
    return serverErrorResponse({
      route: "/api/chat",
      err,
      publicMessageEs: "Error interno al procesar la respuesta del Dungeon Master.",
      status: 500,
      errorCode: "CHAT_TURN_ERROR",
      setCookieHeader: guest.setCookieHeader,
      correlationId: requestId,
      guestIdHash,
    });
  }
}

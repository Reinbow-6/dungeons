import { randomUUID } from "node:crypto";
import { createRng } from "@dungeons/rules";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
} from "ai";

import {
  buildDmPromptLayers,
  createDmTools,
  injectDynamicContextIntoMessages,
  selectActiveDmToolNames,
  selectActiveDmTools,
  type DmChatUIMessage,
  type DmToolName,
  type DmToolRuntime,
  type DmToolSet,
} from "@/agent/agent";
import {
  buildDicePass1SystemPrompt,
  buildDicePass2SystemPrompt,
  buildPass15Validation,
  buildSpoilerFreeNarrativeContext,
  selectDicePass1Tools,
  selectDicePass2Tools,
  shouldNarrateDicePass2,
} from "@/agent/dice-engine";
import { extractDeterministicFactsFromEvent } from "@/agent/subagents/memory/agent";
import { compactConversationContext } from "@/lib/ai/context-window";
import {
  buildNarrativeStyleDirective,
  normalizeNarrativeStyle,
} from "@/lib/ai/narrative-style";
import {
  detectPromptInjectionSignals,
  wrapUserMessagesForModel,
} from "@/lib/ai/prompt-safety";
import {
  buildOpenRouterSessionId,
  ProviderConfigError,
  resolveDiceEngineModels,
  resolveLanguageModel,
  type ResolvedDiceEngineModels,
  type ResolvedLanguageModel,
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
  normalizeDeclareCheckPurpose,
} from "@/lib/game/chat-helpers";
import { resolveCanonicalConversationMessages } from "@/lib/game/conversation";
import { performRollback } from "@/lib/game/operations";
import {
  expandPartyMessageForDm,
  formatGroupRoundMessage,
} from "@/lib/game/party-messages";
import {
  assertHostPermission,
  canActInCombat,
  isCampaignHost,
  isRemoteRoomActive,
} from "@/lib/game/permissions";
import { getDefaultGameStore } from "@/lib/game/store";
import {
  chatRateLimiter,
  checkRateLimitPersistent,
  extractClientIp,
} from "@/lib/guardrails/rate-limit";
import {
  chatSpendCap,
  checkAndReserveSpendCapPersistent,
  recordSpendUsagePersistent,
} from "@/lib/guardrails/spend-cap";
import {
  createCorrelationId,
  jsonWithGuestCookie,
  serverErrorResponse,
} from "@/lib/http/errors";
import {
  DEFAULT_MODEL,
  DICE_ENGINE_MODEL_ID,
  findModelOption,
  GUEST_DEFAULT_MODEL,
  isDiceEngineModel,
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
    rateCheck = await checkRateLimitPersistent(guest.guestId, clientIp, {
      ...chatRateLimiter.config,
      scope: "chat",
    });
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
      capCheck = await checkAndReserveSpendCapPersistent(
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
  const rawEngine = bodyRecord.engine;
  const rawReasoningEffort = bodyRecord.reasoningEffort;
  const defaultModel =
    access.tier === "whitelisted" ? DEFAULT_MODEL : GUEST_DEFAULT_MODEL;
  const requestedExplicitV2 = rawEngine === "v2";
  const rawRequestedModelId = requestedExplicitV2
    ? DICE_ENGINE_MODEL_ID
    : typeof rawModel === "string" && rawModel.trim().length > 0
      ? rawModel.trim()
      : null;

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

    if (!loaded && hasExplicitCampaignId) {
      return jsonWithGuestCookie(
        {
          error: "La campaña solicitada no existe o fue eliminada.",
          code: "CAMPAIGN_NOT_FOUND",
        },
        404,
        guest.setCookieHeader,
      );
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

  const hostSharedRoomModelId =
    loaded &&
    isRemoteRoomActive(loaded.room) &&
    loaded.room.settings?.shareHostModel === true
      ? loaded.room.settings.modelId &&
        isModelAllowed(loaded.room.settings.modelId)
        ? loaded.room.settings.modelId
        : DEFAULT_MODEL
      : null;

  const requestedModelId =
    rawRequestedModelId ?? hostSharedRoomModelId ?? defaultModel;
  const useDiceEngine = isDiceEngineModel(requestedModelId);
  const reasoningEffort =
    rawReasoningEffort === undefined &&
    hostSharedRoomModelId !== null &&
    loaded?.room.settings?.reasoningEffort
      ? normalizeReasoningEffort(loaded.room.settings.reasoningEffort)
      : normalizeReasoningEffort(rawReasoningEffort);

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

  const allowedViaHostShare =
    hostSharedRoomModelId !== null &&
    requestedModelId === hostSharedRoomModelId;
  if (
    !isModelAllowedForTier(requestedModelId, access.tier) &&
    !allowedViaHostShare
  ) {
    const requestedOption = findModelOption(requestedModelId);
    logServerEvent({
      level: "warn",
      requestId,
      route: "/api/chat",
      event: "model_whitelist_required",
      modelId: requestedModelId,
      engine: useDiceEngine ? "v2" : "v1",
      status: 403,
      errorCode: "AUTH_WHITELIST_REQUIRED",
      guestIdHash,
    });
    return jsonWithGuestCookie(
      {
        error: `Iniciá sesión con una cuenta autorizada (whitelist) para usar ${requestedOption?.name ?? "este modelo"}.`,
        code: "AUTH_WHITELIST_REQUIRED",
      },
      403,
      guest.setCookieHeader,
    );
  }

  if (!loaded) {
    try {
      loaded = await store.createCampaign({
        guestId: guest.guestId,
        presetId: "pc_kael",
        mode: "digital",
        ruleset: "5e-full",
        engine: useDiceEngine ? "v2" : "v1",
      });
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
  }

  let currentState = loaded.state;
  let currentEvents = loaded.events;
  let currentLogHeadSeq = loaded.logHeadSeq;
  let currentMemoryFacts = loaded.memoryFacts;
  const campaignId = loaded.campaignId;
  const sessionId = loaded.sessionId;

  let resolved: ResolvedLanguageModel;
  let diceModels: ResolvedDiceEngineModels | null = null;
  try {
    if (useDiceEngine) {
      diceModels = resolveDiceEngineModels(
        { campaignId, sessionId, reasoningEffort },
        process.env,
      );
      resolved = diceModels.pass2;
    } else {
      resolved = resolveLanguageModel(requestedModelId, process.env, {
        reasoningEffort,
        sessionId: buildOpenRouterSessionId(campaignId, sessionId, "v1"),
      });
    }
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
        engine: useDiceEngine ? "v2" : "v1",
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

  if (useDiceEngine && loaded.engine !== "v2") {
    try {
      await store.setCampaignEngine(campaignId, guest.guestId, "v2");
    } catch {
      // Non-fatal: do not block turn if engine tag update hiccups
    }
  }

  const toolRuntime: DmToolRuntime = {
    campaignId,
    sessionId,
    guestId: guest.guestId,
    requestId,
    adventurePack: loaded.adventurePack,
    getState: () => currentState,
    getInitialState: () => loaded.initialState,
    getEvents: () => currentEvents,
    getLogHeadSeq: () => currentLogHeadSeq,
    commitEvent: async (event, nextState, expectedSeq) => {
      await store.appendEvent(
        campaignId,
        sessionId,
        event,
        nextState,
        expectedSeq ?? currentLogHeadSeq,
      );
      currentState = nextState;
      currentEvents = [...currentEvents, event];
      currentLogHeadSeq = event.seq;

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
      if (!isCampaignHost(loaded.room)) {
        return {
          ok: false,
          code: "FORBIDDEN",
          messageEs: "Solo el anfitrión de la sala puede revertir la campaña.",
        };
      }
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

  const continueNarration = bodyRecord.continueNarration === true;
  const narrativeStyle = normalizeNarrativeStyle(bodyRecord.narrativeStyle);
  const narrativeStyleDirective = buildNarrativeStyleDirective(narrativeStyle);

  let incomingMessages: DmChatUIMessage[];
  const rawIncomingList = (body as { messages?: unknown })?.messages;
  if (
    continueNarration &&
    (!Array.isArray(rawIncomingList) || rawIncomingList.length === 0)
  ) {
    incomingMessages = [];
  } else {
    try {
      incomingMessages = await validateUIMessages<DmChatUIMessage>({
        messages: rawIncomingList,
        tools: tools as Parameters<typeof validateUIMessages>[0]["tools"],
      });
    } catch {
      // Fallback 1: historical aborted/cancelled tool parts can fail strict tool schema validation
      // even though `resolveCanonicalConversationMessages` discards client history and reads Postgres.
      try {
        incomingMessages = await validateUIMessages<DmChatUIMessage>({
          messages: rawIncomingList,
        });
      } catch {
        // Fallback 2 (BUG-13): another member's pending interactive tool part in an earlier
        // client message must never block a valid new user message or continuation.
        if (Array.isArray(rawIncomingList) && rawIncomingList.length > 0) {
          const rawLast = rawIncomingList[rawIncomingList.length - 1];
          try {
            const validatedLast = await validateUIMessages<DmChatUIMessage>({
              messages: [rawLast],
            });
            const lastValid = validatedLast[0];
            if (!lastValid) {
              throw new Error("empty");
            }
            const prefix: DmChatUIMessage[] = rawIncomingList
              .slice(0, -1)
              .map((item, idx) => {
                const rec =
                  item && typeof item === "object"
                    ? (item as Record<string, unknown>)
                    : {};
                const role =
                  rec.role === "user" || rec.role === "system"
                    ? rec.role
                    : "assistant";
                return {
                  id:
                    typeof rec.id === "string" && rec.id.length > 0
                      ? rec.id
                      : `placeholder-${idx}`,
                  role,
                  parts: [],
                };
              });
            incomingMessages = [...prefix, lastValid];
          } catch {
            return jsonWithGuestCookie(
              { error: "Formato de mensajes inválido.", code: "INVALID_MESSAGES" },
              400,
              guest.setCookieHeader,
            );
          }
        } else {
          return jsonWithGuestCookie(
            { error: "Formato de mensajes inválido.", code: "INVALID_MESSAGES" },
            400,
            guest.setCookieHeader,
          );
        }
      }
    }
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
    } else if (continueNarration) {
      if (loaded.room.paused) {
        return jsonWithGuestCookie(
          {
            error:
              "La sala está en pausa grupal. Reanudá el DM para continuar la narración.",
            code: "ROOM_PAUSED",
          },
          409,
          guest.setCookieHeader,
        );
      }

      // Las continuaciones (continueNarration o mensajes assistant con el output
      // verificado de declare_check/ask_user) no traen una acción nueva del jugador:
      // el estado autoritativo se relee de la DB y las tools ya se validaron server-side.
      // No se exige clientStateVersion acá; si no, validar una tirada física en sala
      // remota siempre choca con 409 STALE_ROOM_STATE antes de narrar la consecuencia.

      if (!isCampaignHost(loaded.room) && !loaded.room.myActorId) {
        return jsonWithGuestCookie(
          {
            error:
              "Reclamá un personaje libre en el menú «Sala» para poder continuar la narración.",
            code: "ACTOR_NOT_OWNED",
          },
          403,
          guest.setCookieHeader,
        );
      }

      // Las continuaciones (continueNarration o mensajes assistant con el output
      // verificado de declare_check/ask_user) no traen una acción nueva del jugador:
      // el estado autoritativo se relee de la DB y las tools ya se validaron server-side.
      // Tampoco bloqueamos por turno de combate aquí: tras resolver la última tirada de
      // Iniciativa manual, el turno activo suele pasar a otro PJ y el auto-resume del
      // resultado recién validado devolvía 403.
    } else if (lastIncoming?.role === "user") {
      if (loaded.room.paused) {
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
    } else if (lastIncoming?.role === "assistant") {
      if (loaded.room.paused) {
        return jsonWithGuestCookie(
          {
            error:
              "La sala está en pausa grupal. Reanudá el DM para continuar la narración.",
            code: "ROOM_PAUSED",
          },
          409,
          guest.setCookieHeader,
        );
      }

      // Las continuaciones (continueNarration o mensajes assistant con el output
      // verificado de declare_check/ask_user) no traen una acción nueva del jugador:
      // el estado autoritativo se relee de la DB y las tools ya se validaron server-side.
      // No se exige clientStateVersion acá; si no, validar una tirada física en sala
      // remota siempre choca con 409 STALE_ROOM_STATE antes de narrar la consecuencia.

      if (!isCampaignHost(loaded.room) && !loaded.room.myActorId) {
        return jsonWithGuestCookie(
          {
            error:
              "Reclamá un personaje libre en el menú «Sala» para continuar la partida.",
            code: "ACTOR_NOT_OWNED",
          },
          403,
          guest.setCookieHeader,
        );
      }

      // Continuación de una tirada física/pregunta ya validada server-side: no se
      // bloquea por `canActInCombat` porque el turno activo pudo cambiar al resolverse
      // Iniciativa o el último ataque del turno.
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
      continueNarration,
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
          {
            fallbackTextIfEmpty:
              "La tirada física quedó sin resolver antes de continuar la escena.",
          },
        );
      } catch {
        // Non-fatal expired declare_check cleanup
      }
    }

    const messages = canonical.messages;
    const effectiveLastIncoming = messages.at(-1);
    const continuingAssistantId =
      effectiveLastIncoming?.role === "assistant"
        ? effectiveLastIncoming.id
        : undefined;
    const assistantMessageId =
      continuingAssistantId ?? canonical.replaceAssistantId ?? randomUUID();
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
        } catch (err) {
          logServerEvent({
            level: "warn",
            requestId,
            route: "/api/chat",
            event: "save_messages_failed",
            errorCode: "MESSAGE_PERSIST_FAILED",
            guestIdHash,
            detail: err instanceof Error ? err.message : String(err),
          });
        }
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
    const CONTINUE_NARRATION_USER_PROMPT =
      "[Continuar narración]: Continuá narrando la escena inmediatamente desde donde quedó el último relato, manteniendo el tono y la coherencia. Si faltaba narrar el resultado de una tirada o acción recién resuelta, narralo ahora. No repitas lo ya narrado ni inventes acciones, diálogos o decisiones por los PJs.";
    const needsEphemeralContinueUser =
      continueNarration && wrappedModelMessages.at(-1)?.role !== "user";
    const effectiveWrappedMessages = needsEphemeralContinueUser
      ? [
          ...wrappedModelMessages,
          { role: "user" as const, content: CONTINUE_NARRATION_USER_PROMPT },
        ]
      : wrappedModelMessages;
    const hasUserMessage = effectiveWrappedMessages.some(
      (m) => m.role === "user",
    );
    const v1DynamicContextBase =
      continueNarration && !needsEphemeralContinueUser
        ? `${promptLayers.dynamicTurnContext}\n\n[Continuar narración]: Respondé narrando únicamente la continuación de la escena sin invocar herramientas mecánicas ni inventar tiradas.`
        : promptLayers.dynamicTurnContext;
    const v1DynamicContext = narrativeStyleDirective
      ? `${narrativeStyleDirective}\n\n${v1DynamicContextBase}`
      : v1DynamicContextBase;
    const modelMessages = hasUserMessage
      ? injectDynamicContextIntoMessages(
          effectiveWrappedMessages,
          v1DynamicContext,
        )
      : effectiveWrappedMessages;
    const effectiveSystemPrompt = hasUserMessage
      ? promptLayers.staticSystemPrompt
      : `${promptLayers.staticSystemPrompt}\n\n---\n\n${v1DynamicContext}`;
    const isHost = isCampaignHost(loaded.room);
    const hasFailedNonDeclareResolution = (
      steps: ReadonlyArray<{
        toolResults: ReadonlyArray<{ toolName: string; output: unknown }>;
      }>,
    ) =>
      steps.some((step) =>
        step.toolResults.some((tr) => {
          if (tr.toolName === "declare_check") return false;
          const out = tr.output;
          if (!out || typeof out !== "object") return false;
          const rec = out as { ok?: unknown; code?: unknown };
          // WRONG_MODE intentionally redirects the model to call `declare_check` in Manual mode.
          if (rec.code === "WRONG_MODE") return false;
          return rec.ok === false;
        }),
      );
    const v1Tools: Record<string, DmToolSet[DmToolName]> = continueNarration
      ? tools.suggest_actions
        ? { suggest_actions: tools.suggest_actions }
        : {}
      : tools;

    const createMetadataCallback = (params: {
      systemPromptTokensEst: number;
      fallbackContextTokensEst: number;
      pass1Usage?: {
        promptTokens: number;
        completionTokens: number;
        cachedTokens: number;
      };
    }) => {
      const lastMessage = messages.at(-1);
      let reasoningCount =
        lastMessage?.role === "assistant"
          ? lastMessage.parts.filter((part) => part.type === "reasoning")
              .length
          : 0;
      const reasoningStarts = new Map<
        string,
        { index: number; time: number }
      >();
      let lastStepInputTokens = 0;
      let stepCachedTokens = 0;

      const callback = ({
        part,
      }: Parameters<
        NonNullable<Parameters<typeof toUIMessageStream>[0]["messageMetadata"]>
      >[0]) => {
        if (part.type === "reasoning-start") {
          reasoningStarts.set(part.id, {
            index: reasoningCount++,
            time: Date.now(),
          });
          return undefined;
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
          const p1 = params.pass1Usage;
          const totalInput = (p1?.promptTokens ?? 0) + finishUsage.promptTokens;
          const outputTokens =
            (p1?.completionTokens ?? 0) + finishUsage.completionTokens;
          const baseCached =
            finishUsage.cachedTokens > 0
              ? finishUsage.cachedTokens
              : p1
                ? stepCachedTokens
                : finishUsage.promptTokens > 0
                  ? Math.min(stepCachedTokens, finishUsage.promptTokens)
                  : stepCachedTokens;
          const cachedTokens = (p1?.cachedTokens ?? 0) + baseCached;
          const cacheHitRate =
            totalInput > 0
              ? Math.round((cachedTokens / totalInput) * 1000) / 1000
              : 0;
          const reportedContext =
            lastStepInputTokens > 0
              ? lastStepInputTokens
              : finishUsage.promptTokens;
          const isExact = reportedContext > 0;
          const contextTokens = isExact
            ? reportedContext
            : params.fallbackContextTokensEst;
          const totalTurnTokens = p1
            ? totalInput + outputTokens > 0
              ? totalInput + outputTokens
              : contextTokens + outputTokens
            : finishUsage.totalTokens > 0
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
              systemPromptTokensEst: params.systemPromptTokensEst,
              isExact,
            },
          };
        }
        return undefined;
      };
      return callback;
    };

    const createStreamErrorHandler =
      (params: {
        provider: string;
        modelId: string;
        engine?: "v2";
        userMessageEs: string;
      }) =>
      (err: unknown) => {
        const latencyMs = Date.now() - startedAt;
        const detail =
          err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        logServerEvent({
          level: "error",
          requestId,
          route: "/api/chat",
          event: "chat_stream_error",
          provider: params.provider,
          modelId: params.modelId,
          ...(params.engine ? { engine: params.engine } : {}),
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
              provider: params.provider,
              modelId: params.modelId,
              ok: false,
              latencyMs,
              errorCode: "PROVIDER_UNAVAILABLE",
            }),
          ]);
        });
        return params.userMessageEs;
      };

    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }

    if (useDiceEngine && diceModels) {
      const dicePass1System = buildDicePass1SystemPrompt(
        currentState,
        loaded.adventurePack,
      );
      const dicePass1AllTools = selectDicePass1Tools(tools);
      const dicePass1EffectiveSystem = hasUserMessage
        ? dicePass1System
        : `${dicePass1System}\n\n---\n\n${promptLayers.dynamicTurnContext}`;

      const diceStream = createUIMessageStream<DmChatUIMessage>({
        originalMessages: messages,
        generateId: () => assistantMessageId,
        execute: async ({ writer }) => {
          // Pass 1: Mechanics Arbiter (skipped in narration-only continuations)
          let pass1Usage = {
            promptTokens: 0,
            completionTokens: 0,
            cachedTokens: 0,
          };
          let pass15: ReturnType<typeof buildPass15Validation>;
          if (continueNarration) {
            pass15 = {
              executedTools: [],
              hasPendingDeclareCheck: false,
              hasPendingAskUser: false,
              hasBlockingInteraction: false,
              turnResolutionBlock:
                "<turn_resolution>\n- [CONTINUACIÓN] El jugador pidió continuar la narración de la escena sin nueva acción mecánica.\n</turn_resolution>",
            };
          } else {
            // Working Context trimming for Pass 1 (Mechanics Arbiter): keep only the
            // most recent user-aligned slice (max ~8 messages) so referee latency & token
            // cost stay bounded even in multi-hour sessions.
            const maxPass1Messages = 8;
            let pass1Start = Math.max(0, modelMessages.length - maxPass1Messages);
            if (pass1Start > 0) {
              const alignedUserIdx = modelMessages.findIndex(
                (m, idx) => idx >= pass1Start && idx < modelMessages.length - 1 && m.role === "user",
              );
              if (alignedUserIdx >= pass1Start) {
                pass1Start = alignedUserIdx;
              }
            }
            const pass1Messages =
              pass1Start > 0 ? modelMessages.slice(pass1Start) : modelMessages;

            const pass1Result = await generateText({
              model: diceModels.pass1.model,
              system: dicePass1EffectiveSystem,
              messages: pass1Messages,
              tools: dicePass1AllTools,
              // Las tools commitean eventos con expectedSeq optimista: si el SDK las
              // ejecuta en paralelo dentro del mismo step (use_feature + cast_spell,
              // move + attack), la segunda lee un logHeadSeq viejo y falla con
              // STALE_SEQ → el modelo reintenta y duplica la tool. En serie, cada
              // tool ve el estado/seq que dejó la anterior.
              toolCallConcurrency: 1,
              prepareStep: ({ steps }) => {
                const nextActive = selectActiveDmToolNames(
                  tools,
                  currentState,
                  { isHost },
                ).filter((name) => name !== "suggest_actions");
                return {
                  activeTools: hasFailedNonDeclareResolution(steps)
                    ? nextActive.filter((name) => name !== "declare_check")
                    : nextActive,
                };
              },
              stopWhen: isStepCount(
                Math.min(chatSpendCap.config.maxAgentSteps, 6),
              ),
              maxOutputTokens: 1024,
              abortSignal: req.signal,
            });
            pass15 = buildPass15Validation(pass1Result.steps, {
              isManualCheckResume: Boolean(continuingAssistantId),
            });
            pass1Usage = extractTurnUsageTelemetry(
              pass1Result.totalUsage,
              pass1Result.steps.map((s) => s.usage),
            );
          }

          writer.write({ type: "start", messageId: assistantMessageId });
          if (pass15.executedTools.length > 0) {
            writer.write({ type: "start-step" });
            for (const executed of pass15.executedTools) {
              writer.write({
                type: "tool-input-available",
                toolCallId: executed.toolCallId,
                toolName: executed.toolName,
                input: executed.input,
              });
              if (!executed.pending) {
                writer.write({
                  type: "tool-output-available",
                  toolCallId: executed.toolCallId,
                  output: executed.output,
                });
              }
            }
            writer.write({ type: "finish-step" });
          }

          if (!shouldNarrateDicePass2(pass15.hasBlockingInteraction)) {
            // Tirada física o pregunta pendiente: el turno termina en la tarjeta.
            // Pass 2 (Narrador) corre recién cuando el jugador valida la tirada y la
            // continuación trae el output verificado — mismo orden que Whale (v1):
            // primero se tira, después se narra la consecuencia.
            const blockLatencyMs = Date.now() - startedAt;
            logServerEvent({
              level: "info",
              requestId,
              route: "/api/chat",
              event: "dice_pass2_skipped_pending_interaction",
              provider: diceModels.pass1.provider,
              modelId: diceModels.pass1.modelId,
              engine: "v2",
              accessTier: access.tier,
              status: 200,
              promptTokens: pass1Usage.promptTokens,
              completionTokens: pass1Usage.completionTokens,
              cachedTokens: pass1Usage.cachedTokens,
              toolCalls: pass15.executedTools.map((t) => t.toolName),
              lastSeq: currentState.lastSeq,
              latencyMs: blockLatencyMs,
              guestIdHash,
            });
            scheduleAfter(async () => {
              await Promise.allSettled([
                ...(access.tier !== "whitelisted"
                  ? [
                      recordSpendUsagePersistent(
                        guest.guestId,
                        {
                          requests: 0,
                          totalTokens:
                            pass1Usage.promptTokens + pass1Usage.completionTokens,
                        },
                        undefined,
                        undefined,
                        clientIp,
                      ),
                    ]
                  : []),
                recordProviderHealth({
                  provider: diceModels.pass1.provider,
                  modelId: diceModels.pass1.modelId,
                  ok: true,
                  latencyMs: blockLatencyMs,
                  promptTokens: pass1Usage.promptTokens,
                  completionTokens: pass1Usage.completionTokens,
                  cachedTokens: pass1Usage.cachedTokens,
                }),
              ]);
            });
            return;
          }

          // Re-build dynamic context AFTER Pass 1 mutations, stripped of hidden clues/secrets
          const postPass1Context = buildSpoilerFreeNarrativeContext(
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
          const pass2StaticSystem = buildDicePass2SystemPrompt(
            currentState,
            loaded.adventurePack,
          );
          const pass2StyleBlock = narrativeStyleDirective
            ? `${narrativeStyleDirective}\n\n`
            : "";
          const pass2DynamicBlock = `${pass2StyleBlock}${postPass1Context.dynamicTurnContext}\n\n${pass15.turnResolutionBlock}`;
          const pass2ModelMessages = hasUserMessage
            ? injectDynamicContextIntoMessages(
                effectiveWrappedMessages,
                pass2DynamicBlock,
              )
            : effectiveWrappedMessages;
          const pass2EffectiveSystem = hasUserMessage
            ? pass2StaticSystem
            : `${pass2StaticSystem}\n\n---\n\n${pass2DynamicBlock}`;
          const postPass1ActiveTools = selectActiveDmTools(
            tools,
            currentState,
            { isHost },
          );
          const pass2Tools = selectDicePass2Tools(
            postPass1ActiveTools,
            pass15.hasBlockingInteraction,
          );

          const systemPromptTokensEst = Math.ceil(
            (pass2EffectiveSystem.length +
              (hasUserMessage ? pass2DynamicBlock.length : 0)) /
              4,
          );
          const fallbackContextTokensEst = Math.ceil(
            (pass2EffectiveSystem.length +
              (hasUserMessage ? pass2DynamicBlock.length : 0) +
              compacted.estimatedRecentChars) /
              4,
          );

          // Pass 2: Spoiler-Free Narrator (deepseek-v4.1-flash-1017, sticky dice-p2 cache)
          const pass2Result = streamText({
            model: diceModels.pass2.model,
            system: pass2EffectiveSystem,
            messages: pass2ModelMessages,
            ...(pass2Tools ? { tools: pass2Tools } : {}),
            stopWhen: [
              isStepCount(2),
              ({ steps }) => {
                const last = steps.at(-1);
                return Boolean(
                  last &&
                    last.text.trim().length > 0 &&
                    last.toolCalls.some(
                      (tc) => tc.toolName === "suggest_actions",
                    ),
                );
              },
            ],
            maxOutputTokens: chatSpendCap.config.maxOutputTokens,
            abortSignal: req.signal,
            streamRetries: 2,
            timeout: { firstChunkMs: 20_000 },
            experimental_transform: createControlTokenTransform(),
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
                provider: diceModels.pass2.provider,
                modelId: diceModels.pass2.modelId,
                engine: "v2",
                errorCode: "PROVIDER_STEP_ERROR",
                lastSeq: currentState.lastSeq,
                latencyMs: Date.now() - startedAt,
                guestIdHash,
                detail,
              });
            },
            onFinish: ({ totalUsage, steps }) => {
              const pass2Usage = extractTurnUsageTelemetry(
                totalUsage,
                steps.map((step) => step.usage),
              );
              const promptTokens =
                pass1Usage.promptTokens + pass2Usage.promptTokens;
              const completionTokens =
                pass1Usage.completionTokens + pass2Usage.completionTokens;
              const cachedTokens =
                pass1Usage.cachedTokens + pass2Usage.cachedTokens;
              const cacheHitRate =
                promptTokens > 0
                  ? Math.round((cachedTokens / promptTokens) * 1000) / 1000
                  : 0;
              const toolCalls = [
                ...pass15.executedTools.map((t) => t.toolName),
                ...steps.flatMap((step) =>
                  step.toolCalls.map((tc) => tc.toolName),
                ),
              ];
              const latencyMs = Date.now() - startedAt;

              scheduleAfter(async () => {
                await Promise.allSettled([
                  ...(access.tier !== "whitelisted"
                    ? [
                        recordSpendUsagePersistent(
                          guest.guestId,
                          {
                            requests: 0,
                            totalTokens: promptTokens + completionTokens,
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
                    provider: diceModels.pass2.provider,
                    modelId: diceModels.pass2.modelId,
                    promptTokens,
                    completionTokens,
                    cachedTokens,
                  }),
                  recordProviderHealth({
                    provider: diceModels.pass2.provider,
                    modelId: diceModels.pass2.modelId,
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
                provider: diceModels.pass2.provider,
                modelId: diceModels.pass2.modelId,
                engine: "v2",
                accessTier: access.tier,
                status: 200,
                promptTokens,
                completionTokens,
                cachedTokens,
                cacheHitRate,
                lorebookEntriesCount: postPass1Context.lorebook.entries.length,
                lorebookTokensEst: postPass1Context.lorebook.usedTokens,
                activeToolsCount: selectActiveDmToolNames(tools, currentState, {
                  isHost,
                }).filter((name) => name !== "suggest_actions").length,
                toolCalls,
                lastSeq: currentState.lastSeq,
                latencyMs,
                guestIdHash,
              });
            },
          });

          writer.merge(
            toUIMessageStream({
              stream: pass2Result.stream,
              sendStart: false,
              sendSources: true,
              messageMetadata: createMetadataCallback({
                systemPromptTokensEst,
                fallbackContextTokensEst,
                pass1Usage,
              }),
            }),
          );
        },
        onFinish: async ({ messages: finalMessages, isAborted }) => {
          try {
            if (isAborted) return;
            const assistantMsg = finalMessages.at(-1);
            if (assistantMsg && assistantMsg.role === "assistant") {
              const finalParts = stripControlTokensFromParts(
                assistantMsg.parts ?? [],
              );
              const hasText = finalParts.some(
                (part) => part.type === "text" && part.text.trim().length > 0,
              );
              const hasToolPart = finalParts.some((part) =>
                part.type.startsWith("tool-"),
              );
              if (!hasText && !hasToolPart) {
                logServerEvent({
                  level: "warn",
                  requestId,
                  route: "/api/chat",
                  event: "chat_empty_turn",
                  provider: diceModels.pass2.provider,
                  modelId: diceModels.pass2.modelId,
                  engine: "v2",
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
                  [
                    {
                      id: assistantMessageId,
                      role: "assistant",
                      parts: finalParts,
                    },
                  ],
                  currentState.lastSeq,
                );
              } catch (err) {
                logServerEvent({
                  level: "warn",
                  requestId,
                  route: "/api/chat",
                  event: "save_messages_failed",
                  engine: "v2",
                  errorCode: "MESSAGE_PERSIST_FAILED",
                  guestIdHash,
                  detail: err instanceof Error ? err.message : String(err),
                });
              }
            }
          } finally {
            await releaseLockOnce();
          }
        },
        onError: createStreamErrorHandler({
          provider: diceModels.pass2.provider,
          modelId: diceModels.pass2.modelId,
          engine: "v2",
          userMessageEs:
            "El motor Dice v2 no pudo completar la respuesta. Intentá de nuevo o cambiá de modelo.",
        }),
      });

      return createUIMessageStreamResponse({
        headers,
        stream: diceStream,
      });
    }

    const result = streamText({
      model: resolved.model,
      system: effectiveSystemPrompt,
      messages: modelMessages,
      tools: v1Tools,
      // Igual que Pass 1 de Dice v2: tool calls de un mismo step en serie para que
      // los commits con seq optimista no choquen entre sí (STALE_SEQ y reintentos).
      toolCallConcurrency: 1,
      prepareStep: ({ steps }) => {
        if (steps.length >= chatSpendCap.config.maxAgentSteps) {
          // Paso final reservado exclusivamente para redactar la narración sin nuevas tools (BUG-02).
          return { activeTools: [] };
        }
        if (continueNarration) {
          return {
            activeTools: tools.suggest_actions ? ["suggest_actions"] : [],
          };
        }
        const nextActive = selectActiveDmToolNames(tools, currentState, {
          isHost,
        });
        return {
          activeTools: hasFailedNonDeclareResolution(steps)
            ? nextActive.filter((name) => name !== "declare_check")
            : nextActive,
        };
      },
      ...(resolved.providerOptions
        ? { providerOptions: resolved.providerOptions }
        : {}),
      stopWhen: [
        isStepCount(chatSpendCap.config.maxAgentSteps + 1),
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
      experimental_transform: createControlTokenTransform<typeof v1Tools>(),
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
          activeToolsCount: selectActiveDmToolNames(tools, currentState, {
            isHost,
          }).length,
          toolCalls,
          lastSeq: currentState.lastSeq,
          latencyMs,
          guestIdHash,
        });
      },
    });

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

    return createUIMessageStreamResponse({
      headers,
      stream: toUIMessageStream({
        stream: result.stream,
        originalMessages: messages,
        generateMessageId: () => assistantMessageId,
        sendSources: true,
        messageMetadata: createMetadataCallback({
          systemPromptTokensEst,
          fallbackContextTokensEst,
        }),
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
                          purpose: normalizeDeclareCheckPurpose(inp.purpose),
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
                  [
                    {
                      id: assistantMessageId,
                      role: "assistant",
                      parts: finalParts,
                    },
                  ],
                  currentState.lastSeq,
                );
              } catch (err) {
                logServerEvent({
                  level: "warn",
                  requestId,
                  route: "/api/chat",
                  event: "save_messages_failed",
                  errorCode: "MESSAGE_PERSIST_FAILED",
                  guestIdHash,
                  detail: err instanceof Error ? err.message : String(err),
                });
              }
            }
          } finally {
            await releaseLockOnce();
          }
        },
        onError: createStreamErrorHandler({
          provider: resolved.provider,
          modelId: resolved.modelId,
          userMessageEs:
            "El proveedor de IA no pudo completar la respuesta. Intentá de nuevo o cambiá de modelo.",
        }),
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

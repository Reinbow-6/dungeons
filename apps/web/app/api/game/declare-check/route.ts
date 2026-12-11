import { randomInt, randomUUID } from "node:crypto";
import {
  CORE_SPELLS_521,
  advanceCombatTurn,
  declareCheck,
  resolveCastSpell,
  resolveCheck,
  resolveCombatAttack,
  resolveDamageRoll,
  resolveDeathSave,
  resolveInitiativeRoll,
  resolveInvestigate,
  resolveSave,
  resolveTakeRest,
} from "@dungeons/rules";
import { resolveSpellQuery, spellDisplayName } from "@dungeons/srd";
import { z } from "zod";

import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { extractDeterministicFactsFromEvent } from "@/agent/subagents/memory/agent";
import {
  buildCancelledDeclareCheckOutput,
  normalizeDeclareCheckPurpose,
} from "@/lib/game/chat-helpers";
import { commitEventWithRetry } from "@/lib/game/operations";
import { canControlActor, isCampaignHost } from "@/lib/game/permissions";
import {
  getDefaultGameStore,
  isStaleSeqError,
  type StoredMessage,
} from "@/lib/game/store";
import { serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const VALID_ABILITIES = new Set(["str", "dex", "con", "int", "wis", "cha"]);

const CancelCheckHttpSchema = z.object({
  action: z.literal("cancel"),
  campaignId: z.string().min(1),
  checkId: z.string().min(1),
  actorId: z.string().min(1).optional(),
  reason: z.enum(["cancelled", "timeout"]).default("cancelled"),
});

function findDeclareCheckPart(
  messages: readonly StoredMessage[],
  checkId: string,
): { state?: string; input?: Record<string, unknown> } | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.role !== "assistant" || !Array.isArray(msg.parts)) continue;
    for (const part of msg.parts) {
      if (!part || typeof part !== "object") continue;
      const rec = part as unknown as Record<string, unknown>;
      if (rec.type === "tool-declare_check" && rec.toolCallId === checkId) {
        return {
          state: typeof rec.state === "string" ? rec.state : undefined,
          input:
            rec.input && typeof rec.input === "object"
              ? (rec.input as Record<string, unknown>)
              : undefined,
        };
      }
    }
  }
  return null;
}

const DeclareCheckHttpSchema = z.object({
  campaignId: z.string().min(1),
  sceneId: z.string().min(1),
  actorId: z.string().min(1),
  skill: z.string().min(1).optional(),
  purpose: z
    .enum([
      "check",
      "investigate",
      "save",
      "attack",
      "initiative",
      "damage",
      "death_save",
      "spell",
      "short_rest",
    ])
    .optional(),
  targetId: z.string().min(1).optional(),
  attackId: z.string().min(1).optional(),
  spellId: z.string().min(1).optional(),
  slotLevel: z.number().int().min(0).max(9).optional(),
  hitDiceToSpend: z.number().int().min(1).max(20).optional(),
  diceExpression: z.string().min(1).optional(),
  damageType: z.string().min(1).optional(),
  actionCost: z.enum(["action", "bonus_action", "reaction", "free"]).optional(),
  dc: z.number().int().min(1).max(40).optional(),
  dcRef: z.string().min(1).optional(),
  declaredTotal: z.number().int().optional(),
  dieResults: z.array(z.number()).optional(),
  autoRoll: z.boolean().optional(),
  bonusDieRoll: z.number().int().min(1).max(12).optional(),
  damageDieResults: z.array(z.number().int().min(1).max(100)).optional(),
  deferDamage: z.boolean().optional(),
  effectDieResults: z.array(z.number().int().min(1).max(100)).optional(),
  deferEffect: z.boolean().optional(),
  mode: z.enum(["normal", "advantage", "disadvantage"]).optional(),
  checkId: z.string().min(1).optional(),
});

export async function POST(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/declare-check",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { ok: false, code: "INVALID_JSON", messageEs: "JSON inválido." },
      { status: 400 },
    );
  }

  const cancelParsed = CancelCheckHttpSchema.safeParse(body);
  if (cancelParsed.success) {
    const guestIdHash = hashGuestId(guest.guestId);
    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }
    try {
      const store = getDefaultGameStore();
      const loaded = await store.loadCampaign(
        cancelParsed.data.campaignId,
        guest.guestId,
      );
      if (!loaded) {
        return Response.json(
          {
            ok: false,
            code: "CAMPAIGN_NOT_FOUND",
            messageEs: "No se encontró la campaña para esta sesión.",
          },
          { status: 404, headers },
        );
      }

      const actorToCheck = cancelParsed.data.actorId;
      if (
        actorToCheck
          ? !canControlActor(loaded.room, actorToCheck, {
              allowHostOverride: true,
            })
          : !isCampaignHost(loaded.room)
      ) {
        return Response.json(
          {
            ok: false,
            code: "ACTOR_NOT_OWNED",
            messageEs:
              "Solo el dueño del personaje o el anfitrión puede cancelar esta tirada.",
          },
          { status: 403, headers },
        );
      }

      const part = findDeclareCheckPart(
        loaded.messages,
        cancelParsed.data.checkId,
      );
      if (!part || part.state === "output-available") {
        return Response.json(
          {
            ok: false,
            code: "CHECK_EXPIRED",
            messageEs: "Esa tirada pendiente ya se cerró o venció.",
          },
          { status: 409, headers },
        );
      }

      const inp = part.input ?? {};
      const cancelledPayload = buildCancelledDeclareCheckOutput({
        checkId: cancelParsed.data.checkId,
        skill: typeof inp.skill === "string" ? inp.skill : undefined,
        dc: typeof inp.dc === "number" ? inp.dc : undefined,
        purpose: normalizeDeclareCheckPurpose(inp.purpose),
        reason: cancelParsed.data.reason,
      });

      const fallbackTextIfEmpty =
        cancelParsed.data.reason === "timeout"
          ? "La tirada física quedó sin resolver tras vencer el tiempo de espera. Podés volver a declarar tu acción cuando estés listo."
          : "La tirada física fue cancelada antes de resolverse. Indicá cómo querés continuar la escena.";

      await store.patchAssistantToolOutput(
        loaded.campaignId,
        cancelParsed.data.checkId,
        cancelledPayload,
        { fallbackTextIfEmpty },
      );

      return Response.json(
        { ok: true, result: cancelledPayload },
        { status: 200, headers },
      );
    } catch (err) {
      return serverErrorResponse({
        route: "/api/game/declare-check",
        err,
        publicMessageEs: "Error interno al cancelar la tirada física.",
        status: 500,
        errorCode: "DECLARE_CHECK_CANCEL_ERROR",
        setCookieHeader: guest.setCookieHeader,
        guestIdHash,
      });
    }
  }

  const parsed = DeclareCheckHttpSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Faltan datos válidos para validar la tirada física.",
      },
      { status: 400 },
    );
  }

  const guestIdHash = hashGuestId(guest.guestId);
  try {
    const store = getDefaultGameStore();
    const loaded = await store.loadCampaign(
      parsed.data.campaignId,
      guest.guestId,
    );
    if (!loaded) {
      return Response.json(
        {
          ok: false,
          code: "CAMPAIGN_NOT_FOUND",
          messageEs: "No se encontró la campaña para esta sesión.",
        },
        { status: 404 },
      );
    }

    if (
      !canControlActor(loaded.room, parsed.data.actorId, {
        allowHostOverride: true,
      })
    ) {
      return Response.json(
        {
          ok: false,
          code: "ACTOR_NOT_OWNED",
          messageEs:
            "Solo el jugador dueño de este personaje (o el anfitrión) puede declarar su tirada física.",
        },
        { status: 403 },
      );
    }

    const actor = loaded.state.characters[parsed.data.actorId];
    const isAutoRoll = Boolean(parsed.data.autoRoll);
    if (actor?.rollAuthority === "engine-rolled" && !isAutoRoll) {
      return Response.json(
        {
          ok: false,
          code: "WRONG_MODE",
          messageEs:
            "Este personaje usa tiradas del motor: usá resolve_check en lugar de declare_check.",
        },
        { status: 422 },
      );
    }
    if (actor?.rollAuthority === "player-declared" && isAutoRoll) {
      return Response.json(
        {
          ok: false,
          code: "WRONG_MODE",
          messageEs:
            "Este personaje usa dados físicos (player-declared): ingresá los valores de los dados manualmente.",
        },
        { status: 422 },
      );
    }

    const {
      sceneId,
      actorId,
      skill: rawSkill,
      purpose,
      targetId,
      attackId,
      spellId,
      slotLevel,
      hitDiceToSpend,
      diceExpression,
      damageType,
      actionCost,
      dc,
      dcRef,
      declaredTotal,
      dieResults: rawDieResults,
      bonusDieRoll,
      damageDieResults,
      deferDamage,
      effectDieResults,
      deferEffect,
      mode,
      checkId,
    } = parsed.data;
    const dieResults = rawDieResults ?? [];
    if (
      !isAutoRoll &&
      dieResults.length === 0 &&
      (!effectDieResults || effectDieResults.length === 0)
    ) {
      return Response.json(
        {
          ok: false,
          code: "INVALID_INPUT",
          messageEs: "Debés ingresar al menos un resultado de dado.",
        },
        { status: 400 },
      );
    }
    const skill =
      rawSkill ??
      (purpose === "attack"
        ? "attack"
        : purpose === "initiative"
          ? "initiative"
          : purpose === "damage"
            ? "damage"
            : purpose === "spell"
              ? (spellId ?? "spell")
              : purpose === "death_save"
                ? "death_save"
                : purpose === "short_rest"
                  ? "short_rest"
                  : "");
    if (!skill) {
      return Response.json(
        {
          ok: false,
          code: "INVALID_INPUT",
          messageEs: "Falta indicar `skill` para validar la tirada.",
        },
        { status: 400 },
      );
    }

    if (checkId && loaded.messages.length > 0) {
      const pendingPart = findDeclareCheckPart(loaded.messages, checkId);
      if (!pendingPart || pendingPart.state === "output-available") {
        return Response.json(
          {
            ok: false,
            code: "CHECK_EXPIRED",
            messageEs:
              "Esa tirada pendiente ya venció o fue cancelada; el resultado se descartó.",
          },
          { status: 409 },
        );
      }
    }

    const resolverCtx = {
      rng: isAutoRoll
        ? {
            next: () => randomInt(0, 1_000_000) / 1_000_000,
            nextInt: (min: number, max: number) => randomInt(min, max + 1),
          }
        : {
            next: () => 0.5,
            nextInt: (min: number) => min,
          },
      createId: () => randomUUID(),
      now: () => new Date().toISOString(),
    };

    if (purpose === "initiative") {
      const initRes = resolveInitiativeRoll(
        loaded.state,
        {
          sceneId,
          actorId,
          ...(mode ? { mode } : {}),
          ...(!isAutoRoll
            ? {
                declared: {
                  dieResults,
                  ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
                },
              }
            : {}),
          ...(checkId ? { checkId } : {}),
        },
        resolverCtx,
      );

      if (!initRes.ok) {
        return Response.json(
          {
            ok: false,
            code: initRes.code,
            messageEs: initRes.messageEs,
          },
          { status: 422 },
        );
      }

      let authoritativeState = initRes.nextState;
      try {
        const outcome = await commitEventWithRetry({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: initRes.event,
          nextState: initRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });
        if (outcome.reloaded) {
          authoritativeState = outcome.state;
        }
      } catch (err) {
        if (isStaleSeqError(err)) {
          return Response.json(
            {
              ok: false,
              code: "STALE_SEQ",
              messageEs:
                "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
            },
            { status: 409 },
          );
        }
        throw err;
      }

      const initResultPayload = {
        ok: true,
        code: "OK",
        purpose: "initiative" as const,
        checkId: initRes.checkId,
        skill: "initiative",
        dc: 0,
        declaredTotal: initRes.total,
        dieResults: initRes.rolls,
        naturalRoll: initRes.naturalRoll,
        expectedModifier: initRes.modifier,
        ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
        success: true,
        margin: initRes.total,
      };
      if (checkId) {
        try {
          await store.patchAssistantToolOutput(
            loaded.campaignId,
            checkId,
            initResultPayload,
          );
        } catch {
          // Non-fatal shared message patch
        }
      }

      const headers = new Headers();
      if (guest.setCookieHeader) {
        headers.set("Set-Cookie", guest.setCookieHeader);
      }

      return Response.json(
        {
          ok: true,
          result: initResultPayload,
          state: authoritativeState,
          event: initRes.event,
        },
        { status: 200, headers },
      );
    }

    if (purpose === "damage") {
      const effectiveTargetId = targetId ?? actorId;
      if (!diceExpression) {
        return Response.json(
          {
            ok: false,
            code: "INVALID_INPUT",
            messageEs: "Falta indicar `diceExpression` (ej. '1d8+3') para la tirada de daño.",
          },
          { status: 400 },
        );
      }

      const dmgRes = resolveDamageRoll(
        loaded.state,
        {
          sceneId,
          sourceActorId: actorId,
          targetActorId: effectiveTargetId,
          diceExpression,
          ...(damageType ? { damageType } : {}),
          ...(!isAutoRoll ? { declared: { dieResults } } : {}),
        },
        resolverCtx,
      );

      if (!dmgRes.ok) {
        return Response.json(
          {
            ok: false,
            code: dmgRes.code,
            messageEs: dmgRes.messageEs,
          },
          { status: 422 },
        );
      }

      let authoritativeState = dmgRes.nextState;
      try {
        const outcome = await commitEventWithRetry({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: dmgRes.event,
          nextState: dmgRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });
        if (outcome.reloaded) {
          authoritativeState = outcome.state;
        }
      } catch (err) {
        if (isStaleSeqError(err)) {
          return Response.json(
            {
              ok: false,
              code: "STALE_SEQ",
              messageEs:
                "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
            },
            { status: 409 },
          );
        }
        throw err;
      }

      const targetChar = loaded.state.characters[effectiveTargetId];
      const dmgResultPayload = {
        ok: true,
        code: "OK",
        purpose: "damage" as const,
        checkId: checkId ?? dmgRes.event.id,
        skill: "damage",
        diceExpression,
        dc: 0,
        declaredTotal: dmgRes.damageRolled,
        dieResults: dmgRes.rolls,
        naturalRoll: dmgRes.rolls.reduce((a, b) => a + b, 0),
        expectedModifier: dmgRes.modifier,
        success: true,
        margin: dmgRes.damageApplied,
        targetId: effectiveTargetId,
        targetName: targetChar?.name ?? effectiveTargetId,
        damageApplied: dmgRes.damageApplied,
        damageType: damageType ?? undefined,
        damageRolls: dmgRes.rolls,
        targetHpAfter: dmgRes.hpAfter,
        targetDefeated: dmgRes.hpAfter <= 0,
      };
      if (checkId) {
        try {
          await store.patchAssistantToolOutput(
            loaded.campaignId,
            checkId,
            dmgResultPayload,
          );
        } catch {
          // Non-fatal shared message patch
        }
      }

      const headers = new Headers();
      if (guest.setCookieHeader) {
        headers.set("Set-Cookie", guest.setCookieHeader);
      }

      return Response.json(
        {
          ok: true,
          result: dmgResultPayload,
          state: authoritativeState,
          event: dmgRes.event,
        },
        { status: 200, headers },
      );
    }

    if (purpose === "death_save") {
      const dsRes = resolveDeathSave(
        loaded.state,
        {
          sceneId,
          actorId,
          ...(mode ? { mode } : {}),
          ...(!isAutoRoll ? { declared: { dieResults } } : {}),
        },
        resolverCtx,
      );
      if (!dsRes.ok) {
        return Response.json(
          { ok: false, code: dsRes.code, messageEs: dsRes.messageEs },
          { status: 422 },
        );
      }
      let authoritativeState = dsRes.nextState;
      try {
        const outcome = await commitEventWithRetry({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: dsRes.event,
          nextState: dsRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });
        if (outcome.reloaded) authoritativeState = outcome.state;
      } catch (err) {
        if (isStaleSeqError(err)) {
          return Response.json(
            {
              ok: false,
              code: "STALE_SEQ",
              messageEs:
                "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
            },
            { status: 409 },
          );
        }
        throw err;
      }
      const success =
        dsRes.outcome === "success" ||
        dsRes.outcome === "stabilized" ||
        dsRes.outcome === "critical_recovery";
      const dsPayload = {
        ok: true,
        code: "OK",
        purpose: "death_save" as const,
        checkId: checkId ?? dsRes.event.id,
        skill: "death_save",
        dc: 10,
        declaredTotal: dsRes.total,
        dieResults: dsRes.rolls,
        naturalRoll: dsRes.naturalRoll,
        expectedModifier: dsRes.modifier,
        success,
        margin: dsRes.total - 10,
        messageEs: `Salvación contra la muerte: ${dsRes.outcome} (Éxitos ${dsRes.deathSavesAfter.successes}/3, Fallos ${dsRes.deathSavesAfter.failures}/3, PG ${dsRes.hpAfter}).`,
      };
      if (checkId) {
        try {
          await store.patchAssistantToolOutput(loaded.campaignId, checkId, dsPayload);
        } catch {
          // Non-fatal
        }
      }
      const headers = new Headers();
      if (guest.setCookieHeader) headers.set("Set-Cookie", guest.setCookieHeader);
      return Response.json(
        { ok: true, result: dsPayload, state: authoritativeState, event: dsRes.event },
        { status: 200, headers },
      );
    }

    if (purpose === "short_rest") {
      const restRes = resolveTakeRest(
        loaded.state,
        {
          sceneId,
          actorId,
          restType: "short",
          ...(hitDiceToSpend !== undefined ? { hitDiceToSpend } : {}),
          ...(!isAutoRoll ? { declared: { hitDiceRolls: dieResults } } : {}),
        },
        resolverCtx,
      );
      if (!restRes.ok) {
        return Response.json(
          { ok: false, code: restRes.code, messageEs: restRes.messageEs },
          { status: 422 },
        );
      }
      let authoritativeState = restRes.nextState;
      try {
        const outcome = await commitEventWithRetry({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: restRes.event,
          nextState: restRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });
        if (outcome.reloaded) authoritativeState = outcome.state;
      } catch (err) {
        if (isStaleSeqError(err)) {
          return Response.json(
            {
              ok: false,
              code: "STALE_SEQ",
              messageEs:
                "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
            },
            { status: 409 },
          );
        }
        throw err;
      }
      const restPayload = {
        ok: true,
        code: "OK",
        purpose: "short_rest" as const,
        checkId: checkId ?? restRes.event.id,
        skill: "short_rest",
        dc: 0,
        declaredTotal: restRes.hpHealed,
        dieResults: restRes.hitDiceRolls,
        naturalRoll: restRes.hitDiceRolls.reduce((a, b) => a + b, 0),
        expectedModifier: 0,
        success: true,
        margin: restRes.hpHealed,
        messageEs: `Descanso corto: +${restRes.hpHealed} PG (${restRes.hpBefore} → ${restRes.hpAfter}). Dados de Golpe restantes: ${restRes.hitDiceAfter.current}/${restRes.hitDiceAfter.max}.`,
      };
      if (checkId) {
        try {
          await store.patchAssistantToolOutput(loaded.campaignId, checkId, restPayload);
        } catch {
          // Non-fatal
        }
      }
      const headers = new Headers();
      if (guest.setCookieHeader) headers.set("Set-Cookie", guest.setCookieHeader);
      return Response.json(
        { ok: true, result: restPayload, state: authoritativeState, event: restRes.event },
        { status: 200, headers },
      );
    }

    if (purpose === "spell") {
      if (!spellId) {
        return Response.json(
          { ok: false, code: "INVALID_INPUT", messageEs: "Falta indicar `spellId` para el conjuro." },
          { status: 400 },
        );
      }
      const resolvedSpell = resolveSpellQuery(spellId, actor?.knownSpells);
      const canonicalSpellId = resolvedSpell.ok ? resolvedSpell.spell.index : spellId;
      const srdFallback =
        resolvedSpell.ok && !CORE_SPELLS_521[canonicalSpellId]
          ? resolvedSpell.spell
          : undefined;
      const coreSpellSpec = CORE_SPELLS_521[canonicalSpellId];
      const canonicalSpellActionCost: "action" | "bonus_action" | "reaction" =
        coreSpellSpec
          ? coreSpellSpec.castingAction === "bonus_action" ||
            coreSpellSpec.castingAction === "reaction"
            ? coreSpellSpec.castingAction
            : "action"
          : srdFallback?.castingTime && /bonus/i.test(srdFallback.castingTime)
            ? "bonus_action"
            : srdFallback?.castingTime && /reaction/i.test(srdFallback.castingTime)
              ? "reaction"
              : actionCost && actionCost !== "free"
                ? actionCost
                : "action";
      const fallbackSpellDamage = srdFallback?.damageAtSlotLevel
        ? (srdFallback.damageAtSlotLevel[
            String(slotLevel ?? srdFallback.level)
          ] ?? Object.values(srdFallback.damageAtSlotLevel)[0])
        : undefined;

      const spellRes = resolveCastSpell(
        loaded.state,
        {
          sceneId,
          casterId: actorId,
          spellId: canonicalSpellId,
          ...(slotLevel !== undefined ? { slotLevel } : {}),
          ...(targetId ? { targetId } : {}),
          actionCost: canonicalSpellActionCost,
          ...(mode ? { mode } : {}),
          ...(srdFallback
            ? {
                spellMetaFallback: {
                  id: srdFallback.index,
                  nameEs: spellDisplayName(canonicalSpellId),
                  level: srdFallback.level,
                  concentration: srdFallback.concentration,
                  castingTime: srdFallback.castingTime,
                  attackType: srdFallback.attackType,
                  damageType: srdFallback.damageType,
                  damageDice: fallbackSpellDamage ?? null,
                },
              }
            : {}),
          ...(!isAutoRoll
            ? {
                declared: {
                  ...(dieResults.length > 0 && !effectDieResults
                    ? { attackDieResults: dieResults }
                    : {}),
                  ...(dieResults.length > 0 && effectDieResults
                    ? { attackDieResults: dieResults, effectDieResults }
                    : {}),
                  ...(dieResults.length === 0 && effectDieResults
                    ? { effectDieResults }
                    : {}),
                  ...(deferEffect ? { deferEffect: true } : {}),
                },
              }
            : {}),
        },
        resolverCtx,
      );
      if (!spellRes.ok) {
        return Response.json(
          { ok: false, code: spellRes.code, messageEs: spellRes.messageEs },
          { status: 422 },
        );
      }
      if (spellRes.effectPending) {
        const headers = new Headers();
        if (guest.setCookieHeader) headers.set("Set-Cookie", guest.setCookieHeader);
        return Response.json(
          {
            ok: true,
            effectPending: true,
            spellNameEs: spellRes.spellNameEs,
            attackRoll: spellRes.attackRoll,
            damageExpression: spellRes.damageDiceUsed ?? null,
            damageType: spellRes.damageType ?? null,
            targetName: spellRes.targetName ?? null,
          },
          { status: 200, headers },
        );
      }
      let authoritativeState = spellRes.nextState;
      try {
        const outcome = await commitEventWithRetry({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: spellRes.event,
          nextState: spellRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });
        if (outcome.reloaded) authoritativeState = outcome.state;
      } catch (err) {
        if (isStaleSeqError(err)) {
          return Response.json(
            {
              ok: false,
              code: "STALE_SEQ",
              messageEs:
                "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
            },
            { status: 409 },
          );
        }
        throw err;
      }
      const spellPayload = {
        ok: true,
        code: "OK",
        purpose: "spell" as const,
        checkId: checkId ?? spellRes.event.id,
        skill: spellRes.spellId,
        spellNameEs: spellRes.spellNameEs,
        attackNameEs: spellRes.spellNameEs,
        dc: spellRes.attackRoll?.targetAc ?? spellRes.spellSaveDc,
        declaredTotal:
          spellRes.attackRoll?.total ??
          spellRes.damageApplied ??
          spellRes.healingApplied ??
          0,
        dieResults:
          spellRes.attackRoll?.rolls ??
          spellRes.damageRolls ??
          spellRes.healingRolls ??
          dieResults,
        naturalRoll: spellRes.attackRoll?.naturalRoll ?? 0,
        expectedModifier: spellRes.spellAttackBonus,
        success: spellRes.attackRoll ? spellRes.attackRoll.hit : true,
        ...(spellRes.attackRoll
          ? {
              hit: spellRes.attackRoll.hit,
              isCritical: spellRes.attackRoll.isCritical,
            }
          : {}),
        margin: spellRes.attackRoll
          ? spellRes.attackRoll.total - spellRes.attackRoll.targetAc
          : (spellRes.damageApplied ?? spellRes.healingApplied ?? 0),
        targetId: spellRes.targetId,
        targetName: spellRes.targetName,
        damageApplied: spellRes.damageApplied,
        damageType: spellRes.damageType,
        damageRolls: spellRes.damageRolls,
        ...(spellRes.healingApplied !== undefined
          ? { healingApplied: spellRes.healingApplied }
          : {}),
        targetHpAfter: spellRes.targetHpAfter,
        messageEs: spellRes.summaryEs,
      };
      if (checkId) {
        try {
          await store.patchAssistantToolOutput(loaded.campaignId, checkId, spellPayload);
        } catch {
          // Non-fatal
        }
      }
      const headers = new Headers();
      if (guest.setCookieHeader) headers.set("Set-Cookie", guest.setCookieHeader);
      return Response.json(
        { ok: true, result: spellPayload, state: authoritativeState, event: spellRes.event },
        { status: 200, headers },
      );
    }

    if (purpose === "attack") {
      if (!targetId) {
        return Response.json(
          {
            ok: false,
            code: "INVALID_INPUT",
            messageEs: "Falta indicar el objetivo (`targetId`) para el ataque.",
          },
          { status: 400 },
        );
      }

      const attackerCombatant = loaded.state.combat?.combatants.find(
        (c) => c.id === actorId || c.actorId === actorId,
      );
      const attackerId = attackerCombatant?.id ?? actorId;
      const activeBefore = loaded.state.combat?.active
        ? loaded.state.combat.combatants[loaded.state.combat.turnIndex]
        : undefined;

      const atkRes = resolveCombatAttack(
        loaded.state,
        {
          sceneId,
          attackerId,
          targetId,
          ...(attackId ? { attackId } : {}),
          ...(actionCost ? { actionCost } : {}),
          ...(mode ? { mode } : {}),
          ...(!isAutoRoll
            ? {
                declared: {
                  attackDieResults: dieResults,
                  ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
                  ...(damageDieResults && damageDieResults.length > 0
                    ? { damageDieResults }
                    : {}),
                  ...(deferDamage ? { deferDamage: true } : {}),
                },
              }
            : {}),
        },
        resolverCtx,
      );

      if (!atkRes.ok) {
        return Response.json(
          {
            ok: false,
            code: atkRes.code,
            messageEs: atkRes.messageEs,
          },
          { status: 422 },
        );
      }

      if (atkRes.damagePending) {
        const headers = new Headers();
        if (guest.setCookieHeader) {
          headers.set("Set-Cookie", guest.setCookieHeader);
        }
        return Response.json(
          {
            ok: true,
            damagePending: true,
            hit: true,
            isCritical: atkRes.isCritical,
            attackTotal: atkRes.attackTotal,
            naturalRoll: atkRes.naturalRoll,
            attackBonus: atkRes.attackBonus,
            targetAc: atkRes.targetAc,
            targetName: atkRes.targetName,
            attackNameEs: atkRes.attackNameEs,
            damageExpression: atkRes.damageExpressionUsed,
            damageType: atkRes.damageType,
          },
          { status: 200, headers },
        );
      }

      let authoritativeState = atkRes.nextState;
      let expectedSeqAfterAttack = loaded.logHeadSeq + 1;
      try {
        const outcome = await commitEventWithRetry({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: atkRes.event,
          nextState: atkRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });
        if (outcome.reloaded) {
          authoritativeState = outcome.state;
        }
      } catch (err) {
        if (isStaleSeqError(err)) {
          return Response.json(
            {
              ok: false,
              code: "STALE_SEQ",
              messageEs:
                "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
            },
            { status: 409 },
          );
        }
        throw err;
      }

      let nextActiveCombatantName: string | undefined;
      if (
        (actionCost ?? "action") === "action" &&
        atkRes.combat.active &&
        !atkRes.allEnemiesDefeated &&
        !atkRes.allPcsDefeated &&
        activeBefore?.id === atkRes.attackerId
      ) {
        const turnRes = advanceCombatTurn(
          authoritativeState,
          { sceneId },
          resolverCtx,
        );
        if (turnRes.ok) {
          try {
            const turnOutcome = await commitEventWithRetry({
              store,
              campaignId: loaded.campaignId,
              sessionId: loaded.sessionId,
              guestId: guest.guestId,
              event: turnRes.event,
              nextState: turnRes.nextState,
              expectedSeq: expectedSeqAfterAttack,
            });
            authoritativeState = turnOutcome.reloaded
              ? turnOutcome.state
              : turnRes.nextState;
            expectedSeqAfterAttack += 1;
            nextActiveCombatantName = turnRes.activeCombatant.name;
          } catch {
            // Turn advance is non-fatal if another action already advanced
          }
        }
      }

      const attackResultPayload = {
        ok: true,
        code: "OK",
        purpose: "attack" as const,
        checkId: checkId ?? atkRes.event.id,
        skill: atkRes.attackNameEs,
        dc: atkRes.targetAc,
        declaredTotal: atkRes.attackTotal,
        dieResults: atkRes.event.dieResults ?? dieResults,
        naturalRoll: atkRes.naturalRoll,
        expectedModifier: atkRes.attackBonus,
        ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
        ...(atkRes.attackBreakdown ? { breakdown: atkRes.attackBreakdown } : {}),
        success: atkRes.hit,
        margin: atkRes.attackTotal - atkRes.targetAc,
        targetId: atkRes.targetId,
        targetName: atkRes.targetName,
        attackNameEs: atkRes.attackNameEs,
        hit: atkRes.hit,
        isCritical: atkRes.isCritical,
        damageApplied: atkRes.damageApplied,
        damageType: atkRes.damageType,
        damageRolls: atkRes.damageRolls,
        targetHpAfter: atkRes.targetHpAfter,
        targetDefeated: atkRes.targetDefeated,
        ...(nextActiveCombatantName ? { nextActiveCombatantName } : {}),
      };
      if (checkId) {
        try {
          await store.patchAssistantToolOutput(
            loaded.campaignId,
            checkId,
            attackResultPayload,
          );
        } catch {
          // Non-fatal shared message patch
        }
      }

      const headers = new Headers();
      if (guest.setCookieHeader) {
        headers.set("Set-Cookie", guest.setCookieHeader);
      }

      return Response.json(
        {
          ok: true,
          result: attackResultPayload,
          state: authoritativeState,
          event: atkRes.event,
        },
        { status: 200, headers },
      );
    }

    if (purpose === "save") {
      const normalizedAbility = skill.toLowerCase();
      if (!VALID_ABILITIES.has(normalizedAbility)) {
        return Response.json(
          {
            ok: false,
            code: "INVALID_INPUT",
            messageEs: `Característica inválida para salvación: "${skill}". Usá str, dex, con, int, wis o cha.`,
          },
          { status: 400 },
        );
      }

      const saveRes = resolveSave(
        loaded.state,
        {
          sceneId,
          actorId,
          ability: normalizedAbility,
          ...(dc !== undefined ? { dc } : {}),
          ...(dcRef ? { dcRef } : {}),
          ...(mode ? { mode } : {}),
          ...(!isAutoRoll
            ? {
                declared: {
                  dieResults,
                  ...(declaredTotal !== undefined ? { declaredTotal } : {}),
                  ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
                },
              }
            : {}),
          ...(checkId ? { checkId } : {}),
        },
        resolverCtx,
      );

      if (!saveRes.ok) {
        return Response.json(
          {
            ok: false,
            code: saveRes.code,
            messageEs: saveRes.messageEs,
            expectedRange: saveRes.expectedRange,
          },
          { status: 422 },
        );
      }

      let authoritativeState = saveRes.nextState;
      try {
        const outcome = await commitEventWithRetry({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: saveRes.event,
          nextState: saveRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });
        if (outcome.reloaded) {
          authoritativeState = outcome.state;
        }
      } catch (err) {
        if (isStaleSeqError(err)) {
          return Response.json(
            {
              ok: false,
              code: "STALE_SEQ",
              messageEs:
                "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
            },
            { status: 409 },
          );
        }
        throw err;
      }

      const saveResultPayload = {
        ok: true,
        code: "OK",
        purpose: "save" as const,
        checkId: saveRes.checkId,
        skill: normalizedAbility,
        dc: saveRes.dc,
        ...(dcRef ? { dcRef } : {}),
        declaredTotal: saveRes.total,
        dieResults,
        naturalRoll: saveRes.naturalRoll,
        expectedModifier: saveRes.modifier,
        ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
        ...(saveRes.breakdown ? { breakdown: saveRes.breakdown } : {}),
        success: saveRes.success,
        margin: saveRes.margin,
      };
      if (checkId) {
        try {
          await store.patchAssistantToolOutput(
            loaded.campaignId,
            checkId,
            saveResultPayload,
          );
        } catch {
          // Non-fatal shared message patch
        }
      }

      const headers = new Headers();
      if (guest.setCookieHeader) {
        headers.set("Set-Cookie", guest.setCookieHeader);
      }

      return Response.json(
        {
          ok: true,
          result: saveResultPayload,
          state: authoritativeState,
          event: saveRes.event,
        },
        { status: 200, headers },
      );
    }

    const sceneClues = loaded.state.scenes[sceneId]?.clues ?? [];
    const alreadyUnlocked = new Set(loaded.state.unlockedClues[sceneId] ?? []);
    const hasPendingClues = sceneClues.some((c) => !alreadyUnlocked.has(c.id));
    const isInvestigateSkill =
      skill === "investigation" || skill === "perception";
    const shouldInvestigate =
      isInvestigateSkill &&
      (purpose === "investigate" || (hasPendingClues && dc === undefined && !dcRef));

    if (shouldInvestigate) {
      const invRes = resolveInvestigate(
        loaded.state,
        {
          sceneId,
          actorId,
          skill,
          ...(mode ? { mode } : {}),
          ...(!isAutoRoll
            ? {
                declared: {
                  dieResults,
                  ...(declaredTotal !== undefined ? { declaredTotal } : {}),
                  ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
                },
              }
            : {}),
          ...(checkId ? { checkId } : {}),
        },
        resolverCtx,
      );

      if (!invRes.ok) {
        return Response.json(
          {
            ok: false,
            code: invRes.code,
            messageEs: invRes.messageEs,
            expectedRange: invRes.expectedRange,
          },
          { status: 422 },
        );
      }

      let authoritativeState = invRes.nextState;
      try {
        const outcome = await commitEventWithRetry({
          store,
          campaignId: loaded.campaignId,
          sessionId: loaded.sessionId,
          guestId: guest.guestId,
          event: invRes.event,
          nextState: invRes.nextState,
          expectedSeq: loaded.logHeadSeq,
        });
        if (outcome.reloaded) {
          authoritativeState = outcome.state;
        }
      } catch (err) {
        if (isStaleSeqError(err)) {
          return Response.json(
            {
              ok: false,
              code: "STALE_SEQ",
              messageEs:
                "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
            },
            { status: 409 },
          );
        }
        throw err;
      }

      const derivedFacts = extractDeterministicFactsFromEvent(
        invRes.event,
        authoritativeState,
      );
      if (derivedFacts.length > 0) {
        try {
          await store.saveMemoryFacts(
            loaded.campaignId,
            loaded.sessionId,
            derivedFacts,
          );
        } catch {
          // Non-fatal memory write
        }
      }

      const lowestPendingDc = sceneClues
        .filter((c) => !alreadyUnlocked.has(c.id))
        .reduce(
          (min, c) => (c.dc < min ? c.dc : min),
          sceneClues[0]?.dc ?? 12,
        );
      const success =
        invRes.unlockedClues.length > 0 || invRes.total >= lowestPendingDc;
      const margin = invRes.total - lowestPendingDc;

      const investigateResultPayload = {
        ok: true,
        code: "OK",
        purpose: "investigate" as const,
        checkId: invRes.checkId,
        skill,
        dc: lowestPendingDc,
        declaredTotal: invRes.total,
        dieResults: invRes.event.dieResults ?? dieResults,
        naturalRoll: invRes.naturalRoll,
        expectedModifier: invRes.modifier,
        ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
        ...(invRes.breakdown ? { breakdown: invRes.breakdown } : {}),
        success,
        margin,
        unlockedClues: invRes.unlockedClues.map((c) => ({
          id: c.id,
          dc: c.dc,
          titleEs: c.titleEs,
          descriptionEs: c.descriptionEs,
          tacticalEffectEs: c.tacticalEffectEs,
        })),
      };
      if (checkId) {
        try {
          await store.patchAssistantToolOutput(
            loaded.campaignId,
            checkId,
            investigateResultPayload,
          );
        } catch {
          // Non-fatal shared message patch
        }
      }

      const headers = new Headers();
      if (guest.setCookieHeader) {
        headers.set("Set-Cookie", guest.setCookieHeader);
      }

      return Response.json(
        {
          ok: true,
          result: investigateResultPayload,
          state: authoritativeState,
          event: invRes.event,
        },
        { status: 200, headers },
      );
    }

    const hasMatchingClue = Boolean(
      dcRef && loaded.state.scenes[sceneId]?.clues.some((c) => c.id === dcRef),
    );
    const effectiveDcRef = hasMatchingClue ? dcRef : undefined;
    const effectiveDc = hasMatchingClue ? dc : (dc ?? 12);
    const checkInput = {
      sceneId,
      actorId,
      skill,
      dc: effectiveDc,
      dcRef: effectiveDcRef,
      declaredTotal,
      dieResults,
      ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
      mode,
      checkId,
    };

    const result = isAutoRoll
      ? resolveCheck(
          loaded.state,
          {
            sceneId,
            actorId,
            skill,
            dc: effectiveDc,
            ...(effectiveDcRef ? { dcRef: effectiveDcRef } : {}),
            ...(mode ? { mode } : {}),
            ...(checkId ? { checkId } : {}),
          },
          resolverCtx,
        )
      : declareCheck(loaded.state, checkInput, resolverCtx);

    if (!result.ok) {
      return Response.json(
        {
          ok: false,
          code: result.code,
          messageEs: result.messageEs,
          ...("expectedRange" in result && result.expectedRange !== undefined
            ? { expectedRange: result.expectedRange }
            : {}),
        },
        { status: 422 },
      );
    }

    let authoritativeState = result.nextState;
    try {
      const outcome = await commitEventWithRetry({
        store,
        campaignId: loaded.campaignId,
        sessionId: loaded.sessionId,
        guestId: guest.guestId,
        event: result.event,
        nextState: result.nextState,
        expectedSeq: loaded.logHeadSeq,
      });
      if (outcome.reloaded) {
        authoritativeState = outcome.state;
      }
    } catch (err) {
      if (isStaleSeqError(err)) {
        return Response.json(
          {
            ok: false,
            code: "STALE_SEQ",
            messageEs:
              "La campaña cambió en paralelo. Recargá el estado e intentá nuevamente.",
          },
          { status: 409 },
        );
      }
      throw err;
    }

    const derivedFacts = extractDeterministicFactsFromEvent(
      result.event,
      authoritativeState,
    );
    if (derivedFacts.length > 0) {
      try {
        await store.saveMemoryFacts(
          loaded.campaignId,
          loaded.sessionId,
          derivedFacts,
        );
      } catch {
        // Non-fatal memory write
      }
    }

    const resolvedDice = "rolls" in result ? result.rolls : checkInput.dieResults;
    const resolvedMod =
      "modifier" in result ? result.modifier : result.expectedModifier;
    const checkResultPayload = {
      ok: true,
      code: "OK",
      checkId: result.checkId,
      skill: checkInput.skill,
      dc: result.dc,
      dcRef: checkInput.dcRef,
      declaredTotal: result.event.declaredTotal ?? result.total,
      dieResults: resolvedDice,
      naturalRoll: result.naturalRoll,
      expectedModifier: resolvedMod,
      ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
      ...(result.breakdown ? { breakdown: result.breakdown } : {}),
      success: result.success,
      margin: result.margin,
    };
    if (checkId) {
      try {
        await store.patchAssistantToolOutput(
          loaded.campaignId,
          checkId,
          checkResultPayload,
        );
      } catch {
        // Non-fatal shared message patch
      }
    }

    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }

    return Response.json(
      {
        ok: true,
        result: checkResultPayload,
        state: authoritativeState,
        event: result.event,
      },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/declare-check",
      err,
      publicMessageEs: "Error interno al validar la tirada física.",
      status: 500,
      errorCode: "DECLARE_CHECK_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

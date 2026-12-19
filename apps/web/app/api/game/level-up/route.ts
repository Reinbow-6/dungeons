import { randomUUID } from "node:crypto";
import { createRng, resolveLevelUp, type Ability } from "@dungeons/rules";
import { z } from "zod";

import { extractDeterministicFactsFromEvent } from "@/agent/subagents/memory/agent";
import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { canControlActor, isCampaignHost } from "@/lib/game/permissions";
import { getDefaultGameStore, isStaleSeqError } from "@/lib/game/store";
import { serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

const AbilityScoreKeySchema = z.enum([
  "str",
  "dex",
  "con",
  "int",
  "wis",
  "cha",
]);

const AsiRecordSchema = z
  .object({
    str: z.number().int().min(0).max(2).optional(),
    dex: z.number().int().min(0).max(2).optional(),
    con: z.number().int().min(0).max(2).optional(),
    int: z.number().int().min(0).max(2).optional(),
    wis: z.number().int().min(0).max(2).optional(),
    cha: z.number().int().min(0).max(2).optional(),
  })
  .strict();

const SkillKeySchema = z.enum([
  "acrobatics",
  "animal_handling",
  "arcana",
  "athletics",
  "deception",
  "history",
  "insight",
  "intimidation",
  "investigation",
  "medicine",
  "nature",
  "perception",
  "performance",
  "persuasion",
  "religion",
  "sleight_of_hand",
  "stealth",
  "survival",
]);

const LevelUpBodySchema = z.object({
  campaignId: z.string().min(1),
  actorId: z.string().min(1),
  hpMethod: z.enum(["average", "roll"]).default("average"),
  milestone: z.boolean().optional(),
  asi: AsiRecordSchema.optional(),
  asiIncreases: AsiRecordSchema.optional(),
  featId: z.string().trim().min(1).optional(),
  featAbilityIncrease: AbilityScoreKeySchema.optional(),
  subclassId: z.string().trim().min(1).optional(),
  fightingStyleId: z
    .enum(["defense", "dueling", "archery", "great_weapon_fighting"])
    .optional(),
  expertiseSkills: z.array(SkillKeySchema).optional(),
  bonusSkills: z.array(SkillKeySchema).optional(),
  invocations: z.array(z.string().trim().min(1)).optional(),
  metamagic: z.array(z.string().trim().min(1)).optional(),
  newSpells: z.array(z.string().min(1)).optional(),
  learnSpells: z.array(z.string().min(1)).optional(),
});

function sanitizeAsiInput(
  raw: Partial<Record<Ability, number>> | undefined,
): Partial<Record<Ability, number>> | undefined {
  if (!raw) return undefined;
  const filtered: Partial<Record<Ability, number>> = {};
  for (const [key, val] of Object.entries(raw) as Array<[Ability, number | undefined]>) {
    if (val !== undefined && val !== 0) {
      filtered[key] = val;
    }
  }
  return filtered;
}

export async function POST(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/level-up",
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

  const parsed = LevelUpBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "INVALID_INPUT",
        messageEs: "Parámetros inválidos para subir de nivel.",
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
          messageEs: "Campaña no encontrada para esta sesión.",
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
            "Solo el jugador dueño de este personaje (o el anfitrión) puede subirlo de nivel.",
        },
        { status: 403 },
      );
    }

    if (parsed.data.milestone === true && !isCampaignHost(loaded.room)) {
      return Response.json(
        {
          ok: false,
          code: "FORBIDDEN",
          messageEs:
            "Solo el anfitrión puede otorgar subidas de nivel por hito (milestone).",
        },
        { status: 403 },
      );
    }

    const rawAsi = parsed.data.asi ?? parsed.data.asiIncreases;
    const asi = sanitizeAsiInput(rawAsi);
    const newSpells = parsed.data.newSpells ?? parsed.data.learnSpells;

    const result = resolveLevelUp(
      loaded.state,
      {
        actorId: parsed.data.actorId,
        hpMethod: parsed.data.hpMethod,
        ...(parsed.data.milestone !== undefined
          ? { milestone: parsed.data.milestone }
          : {}),
        ...(asi !== undefined ? { asi } : {}),
        ...(parsed.data.featId ? { featId: parsed.data.featId } : {}),
        ...(parsed.data.featAbilityIncrease
          ? { featAbilityIncrease: parsed.data.featAbilityIncrease }
          : {}),
        ...(parsed.data.subclassId ? { subclassId: parsed.data.subclassId } : {}),
        ...(parsed.data.fightingStyleId
          ? { fightingStyleId: parsed.data.fightingStyleId }
          : {}),
        ...(parsed.data.expertiseSkills && parsed.data.expertiseSkills.length > 0
          ? { expertiseSkills: parsed.data.expertiseSkills }
          : {}),
        ...(parsed.data.bonusSkills && parsed.data.bonusSkills.length > 0
          ? { bonusSkills: parsed.data.bonusSkills }
          : {}),
        ...(parsed.data.invocations && parsed.data.invocations.length > 0
          ? { invocations: parsed.data.invocations }
          : {}),
        ...(parsed.data.metamagic && parsed.data.metamagic.length > 0
          ? { metamagic: parsed.data.metamagic }
          : {}),
        ...(newSpells && newSpells.length > 0 ? { newSpells } : {}),
      },
      {
        rng: createRng(randomUUID()),
        createId: () => randomUUID(),
        now: () => new Date().toISOString(),
      },
    );

    if (!result.ok) {
      return Response.json(
        { ok: false, code: result.code, messageEs: result.messageEs },
        { status: 422 },
      );
    }

    const authoritativeState = result.nextState;
    let logHeadSeq = loaded.logHeadSeq;
    try {
      await store.appendEvent(
        loaded.campaignId,
        loaded.sessionId,
        result.event,
        result.nextState,
        loaded.logHeadSeq,
      );
      logHeadSeq = result.event.seq;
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

    const headers = new Headers();
    if (guest.setCookieHeader) {
      headers.set("Set-Cookie", guest.setCookieHeader);
    }

    return Response.json(
      {
        ok: true,
        state: authoritativeState,
        event: result.event,
        logHeadSeq,
        levelBefore: result.levelBefore,
        levelAfter: result.levelAfter,
        hpMethod: result.hpMethod,
        hitDieRoll: result.hitDieRoll,
        hpGained: result.hpGained,
        hpMaxAfter: result.hpMaxAfter,
        gainedFeatures: result.gainedFeatures,
        featApplied: result.featApplied,
        subclassApplied: result.subclassApplied ?? null,
        asiApplied: result.asiApplied,
        newSpellsLearned: result.newSpellsLearned,
      },
      { status: 200, headers },
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/level-up",
      err,
      publicMessageEs: "Error interno al subir de nivel al personaje.",
      status: 500,
      errorCode: "LEVEL_UP_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}

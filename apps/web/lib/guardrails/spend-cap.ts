import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";

import { getDb, isDbConfigured } from "@/lib/db/client";
import { guestUsage } from "@/lib/db/schema";

const IP_DAILY_CAP_MULTIPLIER = 3;

export function buildIpUsageKey(clientIp?: string): string | null {
  const clean = clientIp?.trim();
  if (!clean || clean === "local" || clean === "unknown") {
    return null;
  }
  const digest = createHash("sha256").update(clean).digest("hex").slice(0, 24);
  return `ip:${digest}`;
}

function buildIpCapConfig(config: SpendCapConfig): SpendCapConfig {
  return {
    ...config,
    dailyRequestCapPerGuest:
      config.dailyRequestCapPerGuest * IP_DAILY_CAP_MULTIPLIER,
    dailyTokenCapPerGuest: config.dailyTokenCapPerGuest * IP_DAILY_CAP_MULTIPLIER,
    dailySpendCapUsd: config.dailySpendCapUsd * IP_DAILY_CAP_MULTIPLIER,
  };
}

export interface SpendCapConfig {
  dailyRequestCapPerGuest: number;
  dailyTokenCapPerGuest: number;
  dailySpendCapUsd: number;
  maxAgentSteps: number;
  maxOutputTokens: number;
  estimatedCostPer1MTokensUsd: number;
}

export interface UsageEntry {
  dayKey: string;
  requests: number;
  tokens: number;
  costUsd: number;
}

export interface SpendCapCheckResult {
  allowed: boolean;
  reasonEs?: string;
  usage: UsageEntry;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parsePositiveFloat(raw: string | undefined, fallback: number): number {
  const n = raw ? Number.parseFloat(raw) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function getSpendCapConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): SpendCapConfig {
  return {
    dailyRequestCapPerGuest: parsePositiveInt(
      env.DAILY_REQUEST_CAP_PER_GUEST,
      100,
    ),
    dailyTokenCapPerGuest: parsePositiveInt(
      env.DAILY_TOKEN_CAP_PER_GUEST,
      200_000,
    ),
    dailySpendCapUsd: parsePositiveFloat(env.DAILY_SPEND_CAP_USD, 1.0),
    maxAgentSteps: parsePositiveInt(env.MAX_AGENT_STEPS, 5),
    maxOutputTokens: parsePositiveInt(env.MAX_OUTPUT_TOKENS, 2048),
    estimatedCostPer1MTokensUsd: parsePositiveFloat(
      env.ESTIMATED_COST_PER_1M_TOKENS_USD,
      1.0,
    ),
  };
}

function utcDayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function evaluateLimits(
  usage: UsageEntry,
  config: SpendCapConfig,
): SpendCapCheckResult {
  if (usage.requests >= config.dailyRequestCapPerGuest) {
    return {
      allowed: false,
      reasonEs: `Límite diario de ${config.dailyRequestCapPerGuest} consultas alcanzado para esta sesión.`,
      usage: { ...usage },
    };
  }

  if (usage.tokens >= config.dailyTokenCapPerGuest) {
    return {
      allowed: false,
      reasonEs: `Límite diario de ${config.dailyTokenCapPerGuest} tokens alcanzado para esta sesión.`,
      usage: { ...usage },
    };
  }

  if (usage.costUsd >= config.dailySpendCapUsd) {
    return {
      allowed: false,
      reasonEs: `Límite diario de gasto ($${config.dailySpendCapUsd.toFixed(2)} USD) alcanzado.`,
      usage: { ...usage },
    };
  }

  return { allowed: true, usage: { ...usage } };
}

export function createSpendCapGuard(
  config: SpendCapConfig = getSpendCapConfigFromEnv(),
) {
  const usageByGuest = new Map<string, UsageEntry>();

  const getOrInit = (guestId: string, now: number): UsageEntry => {
    const dayKey = utcDayKey(now);
    const current = usageByGuest.get(guestId);
    if (!current || current.dayKey !== dayKey) {
      const fresh: UsageEntry = { dayKey, requests: 0, tokens: 0, costUsd: 0 };
      usageByGuest.set(guestId, fresh);
      return fresh;
    }
    return current;
  };

  const checkLimit = (
    guestId: string,
    now: number = Date.now(),
    customConfig: SpendCapConfig = config,
  ): SpendCapCheckResult => evaluateLimits(getOrInit(guestId, now), customConfig);

  const recordUsage = (
    guestId: string,
    delta: { requests?: number; totalTokens?: number },
    now: number = Date.now(),
  ): UsageEntry => {
    const entry = getOrInit(guestId, now);
    const reqInc = delta.requests ?? 1;
    const tokInc = Math.max(0, delta.totalTokens ?? 0);
    entry.requests += reqInc;
    entry.tokens += tokInc;
    entry.costUsd += (tokInc / 1_000_000) * config.estimatedCostPer1MTokensUsd;
    return { ...entry };
  };

  const reset = () => {
    usageByGuest.clear();
  };

  return { checkLimit, recordUsage, reset, config };
}

export const chatSpendCap = createSpendCapGuard();

/**
 * Checks daily spend cap against Postgres `guest_usage` when DB is configured,
 * falling back to in-memory `chatSpendCap` in test/local-no-DB environments.
 * Enforces both per-session (`guestId`) and per-IP caps so clearing cookies
 * cannot reset daily quotas.
 */
export async function checkSpendCapPersistent(
  guestId: string,
  config: SpendCapConfig = chatSpendCap.config,
  now: number = Date.now(),
  clientIp?: string,
): Promise<SpendCapCheckResult> {
  const ipKey = buildIpUsageKey(clientIp);
  const ipConfig = ipKey ? buildIpCapConfig(config) : null;

  if (!isDbConfigured()) {
    const guestResult = chatSpendCap.checkLimit(guestId, now, config);
    if (!guestResult.allowed || !ipKey || !ipConfig) {
      return guestResult;
    }
    const ipResult = chatSpendCap.checkLimit(ipKey, now, ipConfig);
    if (!ipResult.allowed) {
      return {
        ...ipResult,
        reasonEs: "Límite diario de uso alcanzado para esta red o dirección IP.",
      };
    }
    return guestResult;
  }

  const dayKey = utcDayKey(now);
  const keysToCheck = ipKey ? [guestId, ipKey] : [guestId];
  const db = getDb();
  const rows = await db
    .select()
    .from(guestUsage)
    .where(
      and(
        inArray(guestUsage.guestId, keysToCheck),
        eq(guestUsage.dayKey, dayKey),
      ),
    );

  const byKey = new Map(rows.map((r) => [r.guestId, r]));
  const toUsageEntry = (key: string): UsageEntry => {
    const row = byKey.get(key);
    return row
      ? {
          dayKey,
          requests: row.requestCount,
          tokens: row.estimatedTokens,
          costUsd: row.estimatedCostMicros / 1_000_000,
        }
      : { dayKey, requests: 0, tokens: 0, costUsd: 0 };
  };

  const guestResult = evaluateLimits(toUsageEntry(guestId), config);
  if (!guestResult.allowed || !ipKey || !ipConfig) {
    return guestResult;
  }

  const ipResult = evaluateLimits(toUsageEntry(ipKey), ipConfig);
  if (!ipResult.allowed) {
    return {
      ...ipResult,
      reasonEs: "Límite diario de uso alcanzado para esta red o dirección IP.",
    };
  }
  return guestResult;
}

/**
 * Atomically increments daily usage in `guest_usage` (Postgres) when configured,
 * tracking both session (`guestId`) and client IP bucket when present.
 */
export async function recordSpendUsagePersistent(
  guestId: string,
  delta: { requests?: number; totalTokens?: number },
  config: SpendCapConfig = chatSpendCap.config,
  now: number = Date.now(),
  clientIp?: string,
): Promise<void> {
  const ipKey = buildIpUsageKey(clientIp);
  const keys = ipKey ? [guestId, ipKey] : [guestId];

  if (!isDbConfigured()) {
    for (const key of keys) {
      chatSpendCap.recordUsage(key, delta, now);
    }
    return;
  }

  const dayKey = utcDayKey(now);
  const reqInc = Math.max(0, delta.requests ?? 0);
  const tokInc = Math.max(0, Math.round(delta.totalTokens ?? 0));
  const costMicrosInc = Math.round(
    tokInc * config.estimatedCostPer1MTokensUsd,
  );

  const db = getDb();
  try {
    await Promise.all(
      keys.map((key) =>
        db
          .insert(guestUsage)
          .values({
            guestId: key,
            dayKey,
            requestCount: reqInc,
            estimatedTokens: tokInc,
            estimatedCostMicros: costMicrosInc,
          })
          .onConflictDoUpdate({
            target: [guestUsage.guestId, guestUsage.dayKey],
            set: {
              requestCount: sql`${guestUsage.requestCount} + ${reqInc}`,
              estimatedTokens: sql`${guestUsage.estimatedTokens} + ${tokInc}`,
              estimatedCostMicros: sql`${guestUsage.estimatedCostMicros} + ${costMicrosInc}`,
              updatedAt: new Date(),
            },
          }),
      ),
    );
  } catch {
    // Non-fatal usage telemetry write
  }
}

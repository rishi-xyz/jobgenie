import "server-only";

import { encode } from "gpt-tokenizer";

import { env } from "@/env";
import type { AiFeature, AiProvider } from "@/generated/prisma/enums";
import { client } from "@/lib/prisma";
import { log } from "@/lib/logger";
import { QuotaExceededError } from "@/server/ai/errors";
import { FEATURE_CONFIG } from "@/server/ai/models";

const logger = log("quota");

/**
 * Per-user daily token quota.
 *
 * There is no billing in this product, so the quota *is* the business rule:
 * a shared free allowance, lifted by bringing your own key. Three properties
 * matter and each is load-bearing:
 *
 *  - **Atomic.** The reservation is a single `UPDATE ... RETURNING` guarded by
 *    a WHERE on the current value. A read-then-write would let two concurrent
 *    requests both observe "900 of 1000 used" and both proceed, overspending
 *    the allowance. With the guard, the loser's UPDATE matches zero rows.
 *  - **Reconciled.** The pre-flight number is an *estimate* from a tokenizer
 *    that is not the provider's. After the call, the real usage replaces it,
 *    so the estimate's inaccuracy does not accumulate.
 *  - **Uncapped for BYOK.** A user spending their own credits is metered for
 *    the usage ledger but never blocked.
 */

/** UTC midnight for the given instant. The reset boundary. */
export function utcDay(at: Date = new Date()): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}

/** Next UTC midnight: when the allowance resets. */
export function nextUtcMidnight(at: Date = new Date()): Date {
  const day = utcDay(at);
  return new Date(day.getTime() + 86_400_000);
}

/**
 * Estimates the tokens a call will cost.
 *
 * `gpt-tokenizer` implements OpenAI's BPE, which is not what Llama or Gemma
 * use, so this is an approximation — deliberately a conservative one. Output
 * is charged at its ceiling because the true length is unknowable up front,
 * and over-reserving then refunding is safe where under-reserving is not.
 */
export function estimateTokens(prompt: string, maxOutputTokens: number): number {
  let inputTokens: number;
  try {
    inputTokens = encode(prompt).length;
  } catch {
    // The tokenizer can reject exotic input; 4 chars/token is the usual
    // rule of thumb and only needs to be in the right order of magnitude.
    inputTokens = Math.ceil(prompt.length / 4);
  }
  return inputTokens + maxOutputTokens;
}

export type QuotaDecision = {
  /** Tokens reserved against the allowance. 0 for BYOK. */
  reserved: number;
  limit: number;
  used: number;
  resetsAt: Date;
  byok: boolean;
};

function dailyLimitFor(user: { dailyTokenLimitOverride: number | null }): number {
  return user.dailyTokenLimitOverride ?? env.DAILY_TOKEN_LIMIT;
}

/**
 * Reserves tokens, or throws QuotaExceededError.
 *
 * The reservation is optimistic: it debits the estimate now and `reconcile()`
 * corrects it afterwards. If the request dies before reconciling, the user is
 * over-charged for one call rather than the allowance being bypassed — the
 * safe direction to fail.
 */
export async function reserve(input: {
  userId: string;
  feature: AiFeature;
  estimatedTokens: number;
  byok: boolean;
}): Promise<QuotaDecision> {
  const day = utcDay();
  const resetsAt = nextUtcMidnight();

  // BYOK is metered, not capped: record the usage and skip every limit check.
  if (input.byok) {
    await bumpUsage(input.userId, day, 0);
    return { reserved: 0, limit: Infinity, used: 0, resetsAt, byok: true };
  }

  const user = await client.user.findUnique({
    where: { id: input.userId },
    select: { dailyTokenLimitOverride: true },
  });
  if (!user) throw new Error(`No such user: ${input.userId}`);

  const limit = dailyLimitFor(user);

  // Per-feature sub-limit, so one expensive feature cannot spend the whole day.
  const featureCap = Math.floor(limit * FEATURE_CONFIG[input.feature].dailyShare);

  // Ensure today's row exists so the guarded UPDATE below has something to hit.
  await client.dailyUsage.upsert({
    where: { userId_day: { userId: input.userId, day } },
    create: { userId: input.userId, day, tokensUsed: 0, requestCount: 0 },
    update: {},
  });

  const featureUsed = await featureUsageToday(input.userId, input.feature, day);
  if (featureUsed + input.estimatedTokens > featureCap) {
    throw new QuotaExceededError({
      used: featureUsed,
      limit: featureCap,
      requested: input.estimatedTokens,
      resetsAt,
      feature: input.feature,
    });
  }

  /**
   * The atomic bit. `tokens_used + $estimate <= $limit` is evaluated by
   * Postgres inside the same statement that performs the increment, so two
   * concurrent requests cannot both pass the check. The row-lock Postgres
   * takes for the UPDATE serialises them.
   */
  const updated = await client.$queryRaw<{ tokensUsed: number }[]>`
    UPDATE daily_usage
       SET "tokensUsed"   = "tokensUsed" + ${input.estimatedTokens},
           "requestCount" = "requestCount" + 1,
           "updatedAt"    = now()
     WHERE "userId" = ${input.userId}
       AND "day"    = ${day}::date
       AND "tokensUsed" + ${input.estimatedTokens} <= ${limit}
    RETURNING "tokensUsed"
  `;

  if (updated.length === 0) {
    // The guard failed, so nothing was debited. Read the current value only to
    // build an accurate error message.
    const current = await client.dailyUsage.findUnique({
      where: { userId_day: { userId: input.userId, day } },
      select: { tokensUsed: true },
    });
    throw new QuotaExceededError({
      used: current?.tokensUsed ?? limit,
      limit,
      requested: input.estimatedTokens,
      resetsAt,
    });
  }

  return {
    reserved: input.estimatedTokens,
    limit,
    used: Number(updated[0].tokensUsed),
    resetsAt,
    byok: false,
  };
}

/**
 * Replaces the reserved estimate with the provider's reported usage and
 * appends the call to the ledger.
 *
 * The delta can be negative — the usual case, since output is reserved at its
 * ceiling — which refunds the difference. `GREATEST(0, ...)` keeps a refund
 * from driving the counter below zero if a reservation was already corrected.
 */
export async function reconcile(input: {
  userId: string;
  feature: AiFeature;
  provider: AiProvider;
  model: string;
  byok: boolean;
  reserved: number;
  promptTokens: number;
  completionTokens: number;
}): Promise<void> {
  const day = utcDay();
  const actual = input.promptTokens + input.completionTokens;

  if (!input.byok) {
    const delta = actual - input.reserved;
    if (delta !== 0) {
      await client.$executeRaw`
        UPDATE daily_usage
           SET "tokensUsed" = GREATEST(0, "tokensUsed" + ${delta}),
               "updatedAt"  = now()
         WHERE "userId" = ${input.userId}
           AND "day"    = ${day}::date
      `;
    }
  } else {
    // BYOK reserved nothing, so the real usage is added for metering only.
    await bumpUsage(input.userId, day, actual);
  }

  await client.usageLedger.create({
    data: {
      userId: input.userId,
      day,
      provider: input.provider,
      model: input.model,
      feature: input.feature,
      promptTokens: input.promptTokens,
      completionTokens: input.completionTokens,
      totalTokens: actual,
      byok: input.byok,
    },
  });
}

/**
 * Returns the whole reservation when a call fails before reaching the provider
 * (a guardrail block, or every provider erroring). Without this, a failing
 * provider would silently burn the user's daily allowance.
 */
export async function refund(userId: string, amount: number): Promise<void> {
  if (amount <= 0) return;
  const day = utcDay();

  await client.$executeRaw`
    UPDATE daily_usage
       SET "tokensUsed"   = GREATEST(0, "tokensUsed" - ${amount}),
           "requestCount" = GREATEST(0, "requestCount" - 1),
           "updatedAt"    = now()
     WHERE "userId" = ${userId}
       AND "day"    = ${day}::date
  `;

  logger.debug({ userId, amount }, "quota refunded");
}

/**
 * Records usage that was never reserved.
 *
 * The indexer (task 4.2) embeds on write — saving a resume, ingesting a job —
 * and must not fail because a cover letter spent the day's allowance. The
 * honest handling is to meter it without a pre-flight reservation: the tokens
 * land on the counter and the ledger, so the usage is visible and billed
 * against the day, but an embedding is never the call that gets refused.
 * Corpus-wide indexing has no user to meter at all and passes no userId.
 */
export async function meterUsage(input: {
  userId: string;
  feature: AiFeature;
  provider: AiProvider;
  model: string;
  tokens: number;
  byok?: boolean;
}): Promise<void> {
  if (input.tokens <= 0) return;
  const day = utcDay();

  await bumpUsage(input.userId, day, input.tokens);
  await client.usageLedger.create({
    data: {
      userId: input.userId,
      day,
      provider: input.provider,
      model: input.model,
      feature: input.feature,
      promptTokens: input.tokens,
      completionTokens: 0,
      totalTokens: input.tokens,
      byok: input.byok ?? false,
    },
  });
}

/** Metering-only increment, used for BYOK. */
async function bumpUsage(userId: string, day: Date, tokens: number): Promise<void> {
  await client.dailyUsage.upsert({
    where: { userId_day: { userId, day } },
    create: { userId, day, tokensUsed: tokens, requestCount: 1 },
    update: { tokensUsed: { increment: tokens }, requestCount: { increment: 1 } },
  });
}

/** Tokens this feature has consumed today, from the ledger. */
async function featureUsageToday(userId: string, feature: AiFeature, day: Date): Promise<number> {
  const result = await client.usageLedger.aggregate({
    where: { userId, feature, day, byok: false },
    _sum: { totalTokens: true },
  });
  return result._sum.totalTokens ?? 0;
}

/** What the quota meter in the app shell renders (task 6.1). */
export type QuotaStatus = {
  used: number;
  limit: number;
  remaining: number;
  percentUsed: number;
  resetsAt: Date;
  /** True when the user has a key, so the cap does not apply. */
  unlimited: boolean;
};

export async function getQuotaStatus(userId: string): Promise<QuotaStatus> {
  const day = utcDay();

  const [user, usage, keyCount] = await Promise.all([
    client.user.findUnique({
      where: { id: userId },
      select: { dailyTokenLimitOverride: true },
    }),
    client.dailyUsage.findUnique({
      where: { userId_day: { userId, day } },
      select: { tokensUsed: true },
    }),
    client.userProviderKey.count({ where: { userId, status: "ACTIVE" } }),
  ]);

  const limit = dailyLimitFor(user ?? { dailyTokenLimitOverride: null });
  const used = usage?.tokensUsed ?? 0;
  const unlimited = keyCount > 0;

  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    percentUsed: limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0,
    resetsAt: nextUtcMidnight(),
    unlimited,
  };
}

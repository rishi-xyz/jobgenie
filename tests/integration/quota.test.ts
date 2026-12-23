import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { client } from "@/lib/prisma";
import { QuotaExceededError } from "@/server/ai/errors";
import { FEATURE_CONFIG } from "@/server/ai/models";
import { getQuotaStatus, reconcile, refund, reserve, utcDay } from "@/server/ai/quota";

/**
 * The quota reservation, against real Postgres.
 *
 * The whole point of the `UPDATE ... WHERE tokensUsed + n <= limit RETURNING`
 * shape is that Postgres evaluates the guard and performs the increment in one
 * statement, taking a row lock that serialises concurrent callers. A
 * read-then-write would let two requests both observe "900 of 1000 used" and
 * both proceed.
 *
 * That property only exists in a real database with real concurrent
 * transactions, so it is tested here rather than with a mocked client.
 *
 * Requires the Docker Postgres:  bun run db:up
 */

const USER_ID = "test-quota-user";
const DAY = utcDay();

/** env.DAILY_TOKEN_LIMIT's default; tests/setup/env.ts does not override it. */
const LIMIT = 50_000;

async function currentUsage() {
  const row = await client.dailyUsage.findUnique({
    where: { userId_day: { userId: USER_ID, day: DAY } },
    select: { tokensUsed: true, requestCount: true },
  });
  return row ?? { tokensUsed: 0, requestCount: 0 };
}

beforeEach(async () => {
  // A dedicated user, so a failed run cannot corrupt the seeded demo data.
  await client.user.upsert({
    where: { id: USER_ID },
    create: {
      id: USER_ID,
      name: "Quota Test",
      email: "quota-test@jobgenie.local",
      updatedAt: new Date(),
    },
    update: {},
  });
  await client.usageLedger.deleteMany({ where: { userId: USER_ID } });
  await client.dailyUsage.deleteMany({ where: { userId: USER_ID } });
});

afterAll(async () => {
  await client.usageLedger.deleteMany({ where: { userId: USER_ID } });
  await client.dailyUsage.deleteMany({ where: { userId: USER_ID } });
  await client.user.deleteMany({ where: { id: USER_ID } });
});

describe("reserve", () => {
  it("debits the estimate immediately", async () => {
    const decision = await reserve({
      userId: USER_ID,
      feature: "RESUME_ROAST",
      estimatedTokens: 1_000,
      byok: false,
    });

    expect(decision.reserved).toBe(1_000);
    expect(decision.byok).toBe(false);
    expect((await currentUsage()).tokensUsed).toBe(1_000);
  });

  it("reserves nothing for a BYOK call but still counts the request", async () => {
    const decision = await reserve({
      userId: USER_ID,
      feature: "RESUME_ROAST",
      estimatedTokens: 999_999_999,
      byok: true,
    });

    // Metered, never capped: a user spending their own credits is not blocked.
    expect(decision.reserved).toBe(0);
    expect(decision.byok).toBe(true);
    expect((await currentUsage()).requestCount).toBe(1);
  });

  it("throws QuotaExceededError when a single request exceeds the day", async () => {
    await expect(
      reserve({
        userId: USER_ID,
        feature: "CHAT",
        estimatedTokens: LIMIT + 1,
        byok: false,
      }),
    ).rejects.toThrow(QuotaExceededError);

    // The guard failed, so nothing was debited.
    expect((await currentUsage()).tokensUsed).toBe(0);
  });

  it("enforces the per-feature share before the daily total", async () => {
    const share = FEATURE_CONFIG.QUIZ_FEEDBACK.dailyShare;
    const featureCap = Math.floor(LIMIT * share);

    // Within the daily limit, but over this feature's slice of it — so one
    // cheap feature cannot quietly consume the whole allowance.
    await expect(
      reserve({
        userId: USER_ID,
        feature: "QUIZ_FEEDBACK",
        estimatedTokens: featureCap + 1_000,
        byok: false,
      }),
    ).rejects.toThrow(QuotaExceededError);
  });

  it("reports the reset time as the next UTC midnight", async () => {
    const decision = await reserve({
      userId: USER_ID,
      feature: "JOB_MATCH",
      estimatedTokens: 100,
      byok: false,
    });

    expect(decision.resetsAt.getUTCHours()).toBe(0);
    expect(decision.resetsAt.getTime()).toBeGreaterThan(Date.now());
  });
});

describe("concurrency", () => {
  it("never lets parallel reservations overspend the daily limit", async () => {
    // 20 simultaneous requests, each a tenth of the limit: at most 10 can be
    // granted. A read-modify-write would grant far more than that.
    const perRequest = LIMIT / 10;

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        reserve({
          userId: USER_ID,
          feature: "CHAT",
          estimatedTokens: perRequest,
          byok: false,
        }),
      ),
    );

    const granted = results.filter((r) => r.status === "fulfilled").length;
    const denied = results.filter(
      (r) => r.status === "rejected" && r.reason instanceof QuotaExceededError,
    ).length;
    const unexpected = results.filter(
      (r): r is PromiseRejectedResult =>
        r.status === "rejected" && !(r.reason instanceof QuotaExceededError),
    );

    expect(unexpected, JSON.stringify(unexpected.map((r) => String(r.reason)))).toHaveLength(0);
    expect(granted + denied).toBe(20);

    // The invariant that matters.
    const used = (await currentUsage()).tokensUsed;
    expect(used).toBeLessThanOrEqual(LIMIT);
    expect(used).toBe(granted * perRequest);
  });
});

describe("reconcile", () => {
  it("refunds the difference when the real usage is below the estimate", async () => {
    await reserve({
      userId: USER_ID,
      feature: "RESUME_ROAST",
      estimatedTokens: 1_000,
      byok: false,
    });

    // Output was reserved at its ceiling; the real call used far less.
    await reconcile({
      userId: USER_ID,
      feature: "RESUME_ROAST",
      provider: "WORKERS_AI",
      model: "@cf/test",
      byok: false,
      reserved: 1_000,
      promptTokens: 200,
      completionTokens: 120,
    });

    expect((await currentUsage()).tokensUsed).toBe(320);
  });

  it("charges the difference when the real usage exceeds the estimate", async () => {
    await reserve({
      userId: USER_ID,
      feature: "RESUME_ROAST",
      estimatedTokens: 500,
      byok: false,
    });

    await reconcile({
      userId: USER_ID,
      feature: "RESUME_ROAST",
      provider: "WORKERS_AI",
      model: "@cf/test",
      byok: false,
      reserved: 500,
      promptTokens: 700,
      completionTokens: 300,
    });

    expect((await currentUsage()).tokensUsed).toBe(1_000);
  });

  it("writes a ledger row for every call", async () => {
    await reserve({ userId: USER_ID, feature: "QUIZ_GENERATE", estimatedTokens: 100, byok: false });
    await reconcile({
      userId: USER_ID,
      feature: "QUIZ_GENERATE",
      provider: "OPENROUTER",
      model: "test:free",
      byok: false,
      reserved: 100,
      promptTokens: 60,
      completionTokens: 40,
    });

    const ledger = await client.usageLedger.findMany({ where: { userId: USER_ID } });
    expect(ledger).toHaveLength(1);
    expect(ledger[0].totalTokens).toBe(100);
    expect(ledger[0].provider).toBe("OPENROUTER");
    expect(ledger[0].byok).toBe(false);
  });

  it("meters a BYOK call without capping it", async () => {
    await reserve({ userId: USER_ID, feature: "CHAT", estimatedTokens: 5_000, byok: true });
    await reconcile({
      userId: USER_ID,
      feature: "CHAT",
      provider: "OPENROUTER",
      model: "anthropic/claude-sonnet-4.5",
      byok: true,
      reserved: 0,
      promptTokens: 4_000,
      completionTokens: 2_000,
    });

    const ledger = await client.usageLedger.findMany({ where: { userId: USER_ID } });
    expect(ledger[0].byok).toBe(true);
    expect(ledger[0].totalTokens).toBe(6_000);
    // Recorded for visibility even though no cap applied.
    expect((await currentUsage()).tokensUsed).toBe(6_000);
  });
});

describe("refund", () => {
  it("returns the whole reservation when a call never reaches a provider", async () => {
    await reserve({ userId: USER_ID, feature: "CHAT", estimatedTokens: 2_000, byok: false });
    await refund(USER_ID, 2_000);

    // Without this, a provider outage would silently burn the daily allowance.
    expect((await currentUsage()).tokensUsed).toBe(0);
  });

  it("never drives the counter below zero", async () => {
    await reserve({ userId: USER_ID, feature: "CHAT", estimatedTokens: 100, byok: false });
    await refund(USER_ID, 999_999);

    expect((await currentUsage()).tokensUsed).toBe(0);
  });
});

describe("getQuotaStatus", () => {
  it("reports usage against the limit", async () => {
    await reserve({ userId: USER_ID, feature: "CHAT", estimatedTokens: 5_000, byok: false });

    const status = await getQuotaStatus(USER_ID);
    expect(status.used).toBe(5_000);
    expect(status.limit).toBe(LIMIT);
    expect(status.remaining).toBe(LIMIT - 5_000);
    expect(status.percentUsed).toBe(10);
    expect(status.unlimited).toBe(false);
  });

  it("honours a per-user override", async () => {
    await client.user.update({
      where: { id: USER_ID },
      data: { dailyTokenLimitOverride: 1_000_000 },
    });

    const status = await getQuotaStatus(USER_ID);
    expect(status.limit).toBe(1_000_000);

    await client.user.update({
      where: { id: USER_ID },
      data: { dailyTokenLimitOverride: null },
    });
  });
});

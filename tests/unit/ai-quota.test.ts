import { describe, expect, it } from "vitest";

/**
 * Quota arithmetic.
 *
 * The database-dependent half (the guarded `UPDATE ... RETURNING` that makes
 * the reservation atomic) is covered by tests/integration/quota.test.ts,
 * because proving the race requires real concurrent transactions; the
 * refusal as a user meets it is in tests/e2e/signed-in.spec.ts. What is
 * tested here is the pure arithmetic around it, where an off-by-one silently
 * mis-bills every request.
 */
describe("UTC day boundaries", () => {
  it("truncates to midnight UTC, ignoring local time", async () => {
    const { utcDay } = await import("@/server/ai/quota");

    const day = utcDay(new Date("2026-03-15T23:59:59.999Z"));
    expect(day.toISOString()).toBe("2026-03-15T00:00:00.000Z");
  });

  it("puts an instant just after midnight UTC on the new day", async () => {
    const { utcDay } = await import("@/server/ai/quota");

    expect(utcDay(new Date("2026-03-16T00:00:00.000Z")).toISOString()).toBe(
      "2026-03-16T00:00:00.000Z",
    );
  });

  it("resets exactly 24h after the day started", async () => {
    const { nextUtcMidnight, utcDay } = await import("@/server/ai/quota");

    const at = new Date("2026-03-15T13:45:00.000Z");
    expect(nextUtcMidnight(at).toISOString()).toBe("2026-03-16T00:00:00.000Z");
    expect(nextUtcMidnight(at).getTime() - utcDay(at).getTime()).toBe(86_400_000);
  });

  it("crosses a month boundary correctly", async () => {
    const { nextUtcMidnight } = await import("@/server/ai/quota");

    expect(nextUtcMidnight(new Date("2026-01-31T12:00:00Z")).toISOString()).toBe(
      "2026-02-01T00:00:00.000Z",
    );
  });

  it("handles a leap day", async () => {
    const { nextUtcMidnight } = await import("@/server/ai/quota");

    expect(nextUtcMidnight(new Date("2028-02-28T12:00:00Z")).toISOString()).toBe(
      "2028-02-29T00:00:00.000Z",
    );
  });
});

describe("estimateTokens", () => {
  it("charges the output ceiling, not an optimistic guess", async () => {
    const { estimateTokens } = await import("@/server/ai/quota");

    // Over-reserving and refunding is safe; under-reserving lets a user
    // exceed the allowance, so the estimate must never be below the ceiling.
    const estimate = estimateTokens("hello world", 1_000);
    expect(estimate).toBeGreaterThan(1_000);
  });

  it("grows with the prompt", async () => {
    const { estimateTokens } = await import("@/server/ai/quota");

    const small = estimateTokens("short prompt", 100);
    const large = estimateTokens("word ".repeat(5_000), 100);
    expect(large).toBeGreaterThan(small);
  });

  it("does not throw on empty or exotic input", async () => {
    const { estimateTokens } = await import("@/server/ai/quota");

    expect(estimateTokens("", 10)).toBe(10);
    expect(() => estimateTokens("🙂🏳️‍🌈\u0000ü", 10)).not.toThrow();
  });
});

describe("per-feature daily shares", () => {
  it("never lets one feature claim the whole allowance", async () => {
    const { FEATURE_CONFIG } = await import("@/server/ai/models");

    // The point of the sub-limit: a single resume roast must not be able to
    // spend everything before a cover letter is written.
    for (const [feature, config] of Object.entries(FEATURE_CONFIG)) {
      expect(config.dailyShare, feature).toBeGreaterThan(0);
      expect(config.dailyShare, feature).toBeLessThanOrEqual(0.5);
    }
  });

  it("bounds every feature's output tokens", async () => {
    const { FEATURE_CONFIG } = await import("@/server/ai/models");

    /**
     * The old code set no output limit at all, so a runaway generation was
     * bounded only by the provider's default.
     *
     * Three features are exempt because they never generate text: embedding
     * returns a vector, transcription returns the words that were already
     * spoken, and synthesis returns audio. They appear in FEATURE_CONFIG for
     * their `dailyShare` alone.
     */
    const nonGenerating = new Set(["EMBEDDING", "TRANSCRIBE", "SPEAK"]);

    for (const [feature, config] of Object.entries(FEATURE_CONFIG)) {
      if (nonGenerating.has(feature)) {
        expect(config.maxOutputTokens, feature).toBe(0);
        continue;
      }
      expect(config.maxOutputTokens, feature).toBeGreaterThan(0);
      expect(config.maxOutputTokens, feature).toBeLessThanOrEqual(4_000);
    }
  });
});

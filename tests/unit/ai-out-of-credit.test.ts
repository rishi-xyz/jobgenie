import { APICallError, RetryError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { isKeyRejected, isOutOfCredit, ProviderError } from "@/server/ai/errors";
import type { ResolvedModel } from "@/server/ai/providers";
import { runStructured } from "@/server/ai/run";

/**
 * A key that is valid but has no credit.
 *
 * It passes validation when saved, so the first sign of trouble used to be
 * every AI feature failing with "try again shortly", which never helped. The
 * free models still answer on such a key, so the gateway now moves on to them,
 * and only then: they may keep what they are sent, so an ordinary failure on a
 * paid key must not reach them.
 */

const resolveModel = vi.hoisted(() => vi.fn());
vi.mock("@/server/ai/providers", () => ({ resolveModel }));
vi.mock("@/server/ai/quota", () => ({
  estimateTokens: () => 100,
  reserve: async () => ({ reserved: 0 }),
  reconcile: async () => undefined,
  refund: async () => undefined,
}));
vi.mock("@/server/ai/keys", () => ({ touchProviderKey: async () => undefined }));
vi.mock("@/lib/prisma", () => ({
  client: { aiRequestLog: { create: async () => undefined } },
}));

function apiError(statusCode: number, message: string, responseBody?: string) {
  return new APICallError({
    message,
    url: "https://provider.test",
    requestBodyValues: {},
    statusCode,
    responseBody,
    isRetryable: false,
  });
}

const KEY_LIMIT = apiError(403, "Key limit exceeded (total limit).");

function leg(modelId: string, reply: string | Error, extra: Partial<ResolvedModel> = {}) {
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      if (reply instanceof Error) throw reply;
      return {
        content: [{ type: "text", text: reply }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  return {
    model,
    modelId,
    provider: "OPENROUTER",
    byok: true,
    maxOutputTokens: 256,
    temperature: 0,
    ...extra,
  } as ResolvedModel & { model: MockLanguageModelV4 };
}

const run = () =>
  runStructured({
    userId: "u1",
    feature: "QUIZ_GENERATE",
    schema: z.object({ answer: z.string() }),
    system: "Reply with JSON.",
    prompt: "Go.",
  });

beforeEach(() => resolveModel.mockReset());

describe("isOutOfCredit", () => {
  it.each([
    ["an empty OpenRouter balance", apiError(402, "Insufficient credits"), true],
    ["an OpenRouter key at its own limit", KEY_LIMIT, true],
    ["an OpenAI account with no quota", apiError(429, "x", '{"code":"insufficient_quota"}'), true],
    ["ordinary rate limiting", apiError(429, "Rate limited"), false],
    ["any other refusal", apiError(403, "Model not allowed"), false],
    ["an outage", apiError(503, "Unavailable"), false],
    ["something that is not a provider error", new Error("Key limit exceeded"), false],
  ])("%s", (_name, error, expected) => {
    expect(isOutOfCredit(error)).toBe(expected);
  });

  it("looks inside the SDK's retry wrapper", () => {
    const quota = apiError(429, "x", '{"code":"insufficient_quota"}');
    const wrapped = new RetryError({
      message: "Failed after 2 attempts",
      reason: "maxRetriesExceeded",
      errors: [quota, quota],
    });
    expect(isOutOfCredit(wrapped)).toBe(true);
  });
});

describe("a key that expired or was revoked after it was saved", () => {
  it.each([
    ["OpenRouter and OpenAI", apiError(401, "API key expired."), true],
    ["a bad request", apiError(400, "Invalid schema"), false],
    ["a key with no credit", KEY_LIMIT, false],
  ])("is recognised: %s", (_name, error, expected) => {
    expect(isKeyRejected(error)).toBe(expected);
  });

  it("is reported as that, not as an outage", async () => {
    resolveModel.mockResolvedValue([leg("paid", apiError(401, "API key expired."))]);
    await expect(run()).rejects.toMatchObject({
      code: "KEY_REJECTED",
      userMessage: expect.stringMatching(/Replace it in Settings/),
    });
  });

  it("does not blame the user for the server's own key", async () => {
    resolveModel.mockResolvedValue([leg("shared", apiError(401, "x"), { byok: false })]);
    await expect(run()).rejects.toMatchObject({ code: "PROVIDER_ERROR" });
  });
});

describe("runStructured on a key with no credit", () => {
  it("answers from a free model on the same key", async () => {
    resolveModel.mockResolvedValue([
      leg("paid", KEY_LIMIT),
      leg("free", '{"answer":"hi"}', { onlyWithoutCredit: true }),
    ]);

    const result = await run();
    expect(result.object).toEqual({ answer: "hi" });
    expect(result.model).toBe("free");
    expect(result.byok).toBe(true);
  });

  it("never sends a paying user's prompt to a free model after an outage", async () => {
    const free = leg("free", '{"answer":"hi"}', { onlyWithoutCredit: true });
    resolveModel.mockResolvedValue([leg("paid", apiError(503, "Unavailable")), free]);

    await expect(run()).rejects.toMatchObject({ outOfCredit: false });
    expect(free.model.doGenerateCalls).toHaveLength(0);
  });

  it("says the free models are busy when they fail too", async () => {
    resolveModel.mockResolvedValue([
      leg("paid", KEY_LIMIT),
      leg("free", apiError(429, "Rate limited"), { onlyWithoutCredit: true }),
    ]);

    const error = await run().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).userMessage).toMatch(/no credit.*free models are busy/i);
  });

  it("asks for credit when there is no free model to try", async () => {
    resolveModel.mockResolvedValue([leg("paid", KEY_LIMIT)]);

    const error = await run().catch((e: unknown) => e);
    expect((error as ProviderError).userMessage).toMatch(/add credit/i);
    expect((error as ProviderError).userMessage).not.toMatch(/shortly/i);
  });
});

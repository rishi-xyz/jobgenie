import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { client } from "@/lib/prisma";
import { NoProviderError } from "@/server/ai/errors";
import { resolveModel } from "@/server/ai/providers";
import { aiResult } from "@/server/ai/result";
import { runStructured } from "@/server/ai/run";
import { z } from "zod";

/**
 * The gateway's behaviour when no provider is configured.
 *
 * tests/setup/env.ts sets no CLOUDFLARE_* or OPENROUTER_API_KEY, so this is
 * exactly the state of a fresh clone — and it is the path that used to be a
 * hard crash at import time, because each action file ran
 * `new GoogleGenerativeAI(env.GEMINI_API_KEY!)` at module scope.
 *
 * It now has to be a clean, typed, user-actionable failure instead. Nothing
 * here touches the network.
 *
 * Requires the Docker Postgres:  bun run db:test:up
 */

const USER_ID = "test-gateway-user";

beforeEach(async () => {
  await client.user.upsert({
    where: { id: USER_ID },
    create: {
      id: USER_ID,
      name: "Gateway Test",
      email: "gateway-test@jobgenie.local",
      updatedAt: new Date(),
    },
    update: {},
  });
  await client.aiRequestLog.deleteMany({ where: { userId: USER_ID } });
  await client.dailyUsage.deleteMany({ where: { userId: USER_ID } });
  await client.usageLedger.deleteMany({ where: { userId: USER_ID } });
});

afterAll(async () => {
  await client.aiRequestLog.deleteMany({ where: { userId: USER_ID } });
  await client.usageLedger.deleteMany({ where: { userId: USER_ID } });
  await client.dailyUsage.deleteMany({ where: { userId: USER_ID } });
  await client.user.deleteMany({ where: { id: USER_ID } });
});

const schema = z.object({ answer: z.string() });

describe("resolveModel with nothing configured", () => {
  it("returns an empty chain rather than throwing", async () => {
    // An empty chain is a legitimate state the gateway handles, not an error.
    const chain = await resolveModel(USER_ID, "COVER_LETTER");
    expect(chain).toEqual([]);
  });
});

describe("runStructured with nothing configured", () => {
  it("throws a typed NoProviderError", async () => {
    await expect(
      runStructured({
        userId: USER_ID,
        feature: "COVER_LETTER",
        schema,
        system: "You are a test.",
        prompt: "Say hello.",
      }),
    ).rejects.toThrow(NoProviderError);
  });

  it("spends none of the user's daily allowance", async () => {
    await runStructured({
      userId: USER_ID,
      feature: "COVER_LETTER",
      schema,
      system: "You are a test.",
      prompt: "Say hello.",
    }).catch(() => undefined);

    // The failure happens before the quota reservation, so there should be no
    // usage row at all. A provider outage must never burn the allowance.
    const usage = await client.dailyUsage.findFirst({ where: { userId: USER_ID } });
    expect(usage?.tokensUsed ?? 0).toBe(0);
  });

  it("records the failure in AiRequestLog", async () => {
    await runStructured({
      userId: USER_ID,
      feature: "QUIZ_GENERATE",
      schema,
      system: "You are a test.",
      prompt: "Generate questions.",
    }).catch(() => undefined);

    // There was previously no record of any AI call, successful or not.
    const logs = await client.aiRequestLog.findMany({ where: { userId: USER_ID } });
    expect(logs).toHaveLength(1);
    expect(logs[0].errorCode).toBe("NO_PROVIDER");
    expect(logs[0].feature).toBe("QUIZ_GENERATE");
  });
});

describe("aiResult", () => {
  it("converts NoProviderError into an actionable result", async () => {
    const result = await aiResult(() =>
      runStructured({
        userId: USER_ID,
        feature: "COVER_LETTER",
        schema,
        system: "You are a test.",
        prompt: "Say hello.",
      }),
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");

    expect(result.code).toBe("NO_PROVIDER");
    // The toast offers "Add a key" off the back of this flag.
    expect(result.byokWouldHelp).toBe(true);
    expect(result.message).toMatch(/your own API key/i);
  });

  it("does not leak an unexpected error's message to the client", async () => {
    const result = await aiResult(async () => {
      throw new Error("https://api.provider.test/v1?key=sk-secret-leak");
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");

    // A raw provider error can carry a key in a URL, so only AiErrors are
    // echoed verbatim.
    expect(result.code).toBeNull();
    expect(result.message).not.toContain("sk-secret-leak");
    expect(result.byokWouldHelp).toBe(false);
  });

  it("passes a success through unchanged", async () => {
    const result = await aiResult(async () => ({ answer: "ok" }));
    expect(result).toEqual({ ok: true, data: { answer: "ok" } });
  });
});

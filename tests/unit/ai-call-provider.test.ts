import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { InvalidOutputError } from "@/server/ai/errors";
import type { ResolvedModel } from "@/server/ai/providers";
import { callProvider } from "@/server/ai/run";

/**
 * One structured provider call: what the gateway does with the model's text.
 *
 * Free models are the shared tier, and small ones wrap JSON in markdown fences
 * or chat around it however they are prompted. The gateway repairs that rather
 * than failing the user's request, and turns output that cannot be repaired
 * into a typed error. These pin that behaviour, so it survives a change of SDK
 * call underneath.
 */

const schema = z.object({ title: z.string(), score: z.number() });

function modelReplying(text: string) {
  return new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: { total: 120, noCache: 120, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 30, text: 30, reasoning: undefined },
      },
      warnings: [],
    },
  });
}

function leg(model: MockLanguageModelV4): ResolvedModel {
  return {
    model,
    byok: false,
    provider: "OPENROUTER",
    modelId: "mock",
    maxOutputTokens: 256,
    temperature: 0,
  } as unknown as ResolvedModel;
}

const call = (text: string) =>
  callProvider(leg(modelReplying(text)), {
    userId: "u1",
    feature: "QUIZ_GENERATE",
    schema,
    system: "Reply with JSON.",
    prompt: "Go.",
  });

describe("callProvider", () => {
  it("returns clean JSON as the schema's object, with its usage", async () => {
    const result = await call('{"title":"A","score":3}');
    expect(result.object).toEqual({ title: "A", score: 3 });
    expect(result.usage.inputTokens).toBe(120);
    expect(result.usage.outputTokens).toBe(30);
  });

  it("repairs JSON wrapped in a markdown fence", async () => {
    const result = await call('```json\n{"title":"B","score":4}\n```');
    expect(result.object).toEqual({ title: "B", score: 4 });
  });

  it("repairs JSON with prose either side of it", async () => {
    const result = await call('Sure! Here it is: {"title":"C","score":5} Hope that helps.');
    expect(result.object).toEqual({ title: "C", score: 5 });
  });

  it("keeps the usage of a call it had to repair", async () => {
    const result = await call('```\n{"title":"D","score":6}\n```');
    expect(result.usage.inputTokens).toBe(120);
  });

  it("turns output that does not match the schema into InvalidOutputError", async () => {
    await expect(call('{"title":"E","score":"high"}')).rejects.toBeInstanceOf(InvalidOutputError);
  });

  it("turns output with no JSON at all into InvalidOutputError", async () => {
    await expect(call("I cannot help with that.")).rejects.toBeInstanceOf(InvalidOutputError);
  });

  it("does not repair a fenced object that still fails the schema", async () => {
    await expect(call('```json\n{"title":"F"}\n```')).rejects.toBeInstanceOf(InvalidOutputError);
  });
});

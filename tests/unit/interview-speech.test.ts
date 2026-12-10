import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What audio costs, and what it is allowed to cost.
 *
 * Both tests here are about money. The byte cap is the only thing between an
 * upload and a transcription bill, and the charge is the only thing that makes
 * audio count against a quota the rest of the app denominates in tokens. A
 * regression in either is invisible until an account's free allowance is gone.
 */

const reserve = vi.fn();
const reconcile = vi.fn();
const refund = vi.fn();
vi.mock("@/server/ai/quota", () => ({ reserve, reconcile, refund }));

const resolveTranscriptionModels = vi.fn();
const resolveSpeechModel = vi.fn();
vi.mock("@/server/ai/providers", () => ({ resolveTranscriptionModels, resolveSpeechModel }));

const transcribe = vi.fn();
const generateSpeech = vi.fn();
vi.mock("ai", () => ({ transcribe, generateSpeech }));

const logAiRequest = vi.fn();
vi.mock("@/server/ai/run", () => ({ logAiRequest }));

const { AUDIO_LIMITS, AUDIO_TOKEN_COST } = await import("@/server/ai/models");
const { chargeableSeconds, transcribeAnswer } = await import("@/server/ai/speech");
const { SpeechFailedError, NoProviderError } = await import("@/server/ai/errors");

beforeEach(() => {
  vi.clearAllMocks();
  reserve.mockResolvedValue({ reserved: 100, limit: 50_000, used: 100, byok: false });
  resolveTranscriptionModels.mockReturnValue([
    { model: { modelId: "@cf/openai/whisper-large-v3-turbo" }, modelId: "turbo" },
    { model: { modelId: "@cf/openai/whisper" }, modelId: "whisper" },
  ]);
});

describe("chargeableSeconds", () => {
  it("derives a duration from the upload's own length", () => {
    expect(chargeableSeconds(AUDIO_TOKEN_COST.bytesPerSecond * 10)).toBe(10);
  });

  it("charges at least one second, so empty uploads are not free", () => {
    expect(chargeableSeconds(1)).toBe(1);
  });

  it("never charges beyond the cap the byte limit already enforces", () => {
    expect(chargeableSeconds(Number.MAX_SAFE_INTEGER)).toBe(AUDIO_LIMITS.maxAnswerSeconds);
  });
});

describe("transcribeAnswer", () => {
  const audio = (bytes: number) => new Uint8Array(bytes);

  it("refuses an oversized recording before touching the quota", async () => {
    await expect(
      transcribeAnswer({
        userId: "u1",
        audio: audio(AUDIO_LIMITS.maxAnswerBytes + 1),
        mediaType: "audio/webm",
      }),
    ).rejects.toBeInstanceOf(SpeechFailedError);

    // The order is the point: a cap checked after the reservation would have
    // already debited the user for a call that never happens.
    expect(reserve).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("refuses an empty recording", async () => {
    await expect(
      transcribeAnswer({ userId: "u1", audio: audio(0), mediaType: "audio/webm" }),
    ).rejects.toBeInstanceOf(SpeechFailedError);
    expect(reserve).not.toHaveBeenCalled();
  });

  it("reports no provider when Workers AI is not configured", async () => {
    resolveTranscriptionModels.mockReturnValue([]);
    await expect(
      transcribeAnswer({ userId: "u1", audio: audio(1_000), mediaType: "audio/webm" }),
    ).rejects.toBeInstanceOf(NoProviderError);
    expect(reserve).not.toHaveBeenCalled();
  });

  it("reconciles the charge against the duration the provider decoded", async () => {
    // Reserved from 30 seconds of bytes; Whisper says it was really 12.
    transcribe.mockResolvedValue({ text: "  My answer.  ", durationInSeconds: 12 });

    const result = await transcribeAnswer({
      userId: "u1",
      audio: audio(AUDIO_TOKEN_COST.bytesPerSecond * 30),
      mediaType: "audio/webm",
    });

    expect(result.text).toBe("My answer.");
    expect(reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: "TRANSCRIBE",
        estimatedTokens: 30 * AUDIO_TOKEN_COST.perTranscribedSecond,
        // Audio has no BYOK leg: no provider we support offers transcription
        // through a user's own key, so it is always the shared allowance.
        byok: false,
      }),
    );
    expect(reconcile).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: "TRANSCRIBE",
        reserved: 100,
        promptTokens: 12 * AUDIO_TOKEN_COST.perTranscribedSecond,
      }),
    );
  });

  it("falls back to the byte estimate when the provider reports no duration", async () => {
    transcribe.mockResolvedValue({ text: "answer", durationInSeconds: undefined });

    await transcribeAnswer({
      userId: "u1",
      audio: audio(AUDIO_TOKEN_COST.bytesPerSecond * 5),
      mediaType: "audio/webm",
    });

    expect(reconcile).toHaveBeenCalledWith(
      expect.objectContaining({ promptTokens: 5 * AUDIO_TOKEN_COST.perTranscribedSecond }),
    );
  });

  it("tries the second model when the first is unavailable", async () => {
    transcribe
      .mockRejectedValueOnce(new Error("403 code 5035: model restricted on this plan"))
      .mockResolvedValueOnce({ text: "answer", durationInSeconds: 4 });

    const result = await transcribeAnswer({
      userId: "u1",
      audio: audio(10_000),
      mediaType: "audio/webm",
    });

    expect(transcribe).toHaveBeenCalledTimes(2);
    expect(result.model).toBe("whisper");
  });

  it("does not try the second model on silence, and refunds the reservation", async () => {
    transcribe.mockResolvedValue({ text: "   ", durationInSeconds: 3 });

    await expect(
      transcribeAnswer({ userId: "u1", audio: audio(10_000), mediaType: "audio/webm" }),
    ).rejects.toBeInstanceOf(SpeechFailedError);

    // A silent recording is not a provider failure: transcribing it twice
    // would spend the allowance again to learn the same thing.
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(refund).toHaveBeenCalledWith("u1", 100);
  });

  it("refunds the whole reservation when every model fails", async () => {
    transcribe.mockRejectedValue(new Error("gateway timeout"));

    await expect(
      transcribeAnswer({ userId: "u1", audio: audio(10_000), mediaType: "audio/webm" }),
    ).rejects.toBeInstanceOf(SpeechFailedError);

    expect(reconcile).not.toHaveBeenCalled();
    expect(refund).toHaveBeenCalledWith("u1", 100);
  });
});

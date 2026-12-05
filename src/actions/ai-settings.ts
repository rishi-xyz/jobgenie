"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { AiProvider } from "@/generated/prisma/enums";
import { toUserMessage } from "@/server/ai/errors";
import {
  deleteProviderKey,
  listProviderKeys,
  revalidateProviderKey,
  saveProviderKey,
  type ProviderKeySummary,
} from "@/server/ai/keys";
import { getQuotaStatus, type QuotaStatus } from "@/server/ai/quota";
import { requireUserForAction } from "@/server/auth/require-user";

/**
 * Server actions for /settings/models.
 *
 * The contract with the client is deliberately one-way: a key can be written
 * and deleted, never read. Every return type here is a summary containing
 * `last4` and a status — there is no action that returns a stored key, so
 * there is no endpoint to abuse into leaking one.
 */

const BYOK_PROVIDERS = ["OPENROUTER", "GOOGLE", "OPENAI_COMPATIBLE"] as const;

const saveKeySchema = z.object({
  provider: z.enum(BYOK_PROVIDERS),
  // Not `.trim()`-ed into oblivion: a key is opaque, so only the obvious
  // whitespace is removed and the provider decides if it is valid.
  apiKey: z.string().min(8, "That key looks too short").max(500),
  label: z.string().max(60).optional(),
});

export type SaveKeyInput = z.input<typeof saveKeySchema>;

export async function saveKey(input: SaveKeyInput): Promise<ProviderKeySummary> {
  const user = await requireUserForAction();
  const parsed = saveKeySchema.parse(input);

  try {
    return await saveProviderKey({
      userId: user.id,
      provider: parsed.provider,
      apiKey: parsed.apiKey,
      label: parsed.label ?? null,
    });
  } catch (error) {
    // InvalidKeyError carries a message that is safe to show; anything else
    // is flattened so a provider error body cannot reach the client.
    throw new Error(toUserMessage(error));
  } finally {
    revalidatePath("/settings/models");
  }
}

export async function removeKey(provider: AiProvider): Promise<{ success: true }> {
  const user = await requireUserForAction();
  await deleteProviderKey(user.id, provider);
  revalidatePath("/settings/models");
  return { success: true };
}

export async function testKey(provider: AiProvider): Promise<{ ok: boolean; reason?: string }> {
  const user = await requireUserForAction();
  const result = await revalidateProviderKey(user.id, provider);
  revalidatePath("/settings/models");
  return result;
}

export async function getAiSettings(): Promise<{
  keys: ProviderKeySummary[];
  quota: QuotaStatus;
}> {
  const user = await requireUserForAction();
  const [keys, quota] = await Promise.all([listProviderKeys(user.id), getQuotaStatus(user.id)]);
  return { keys, quota };
}

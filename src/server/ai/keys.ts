import "server-only";

import type { AiProvider, ProviderKeyStatus } from "@/generated/prisma/enums";
import { client } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { last4, open, seal } from "@/server/ai/crypto";
import { InvalidKeyError } from "@/server/ai/errors";

/**
 * The BYOK key vault.
 *
 * Two rules the rest of the codebase depends on:
 *
 *  1. A plaintext key leaves this module only via `getDecryptedKey()`, which is
 *     server-only and called exactly one place: the provider registry. Nothing
 *     that can reach a response body ever sees it.
 *  2. A key is never logged. The logger redaction list covers the field names,
 *     but the real defence is that no log call in this file is given the key.
 *
 * `server-only` makes an accidental client import a build error rather than a
 * runtime leak.
 */

/** Everything the UI is allowed to know about a stored key. */
export type ProviderKeySummary = {
  id: string;
  provider: AiProvider;
  label: string | null;
  /** Masked: "••sk12" style, never the key. */
  last4: string;
  status: ProviderKeyStatus;
  lastUsedAt: Date | null;
  lastValidatedAt: Date | null;
  createdAt: Date;
};

export async function listProviderKeys(userId: string): Promise<ProviderKeySummary[]> {
  const keys = await client.userProviderKey.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    // An explicit select, so adding a column to the model can never widen what
    // this returns. `ciphertext`, `iv` and `authTag` are deliberately absent.
    select: {
      id: true,
      provider: true,
      label: true,
      last4: true,
      status: true,
      lastUsedAt: true,
      lastValidatedAt: true,
      createdAt: true,
    },
  });
  return keys;
}

/**
 * Validates a key against the provider's cheapest authenticated endpoint
 * before storing it.
 *
 * A model-list call is used rather than a generation call: it costs nothing,
 * needs no model id, and still proves the credential works. Storing without
 * this check means the first real request fails and the user cannot tell a bad
 * key from a provider outage.
 */
export async function validateProviderKey(
  provider: AiProvider,
  apiKey: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const timeout = AbortSignal.timeout(10_000);

  try {
    switch (provider) {
      case "OPENROUTER": {
        const response = await fetch("https://openrouter.ai/api/v1/key", {
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: timeout,
        });
        if (response.ok) return { ok: true };
        return {
          ok: false,
          reason: response.status === 401 ? "the key was not accepted" : `HTTP ${response.status}`,
        };
      }

      case "GOOGLE": {
        // The key goes in a query parameter for this API, which is why the URL
        // is built here and never logged.
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
          { signal: timeout },
        );
        if (response.ok) return { ok: true };
        return {
          ok: false,
          reason:
            response.status === 400 || response.status === 403
              ? "the key was not accepted"
              : `HTTP ${response.status}`,
        };
      }

      case "OPENAI_COMPATIBLE": {
        const response = await fetch("https://api.openai.com/v1/models", {
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: timeout,
        });
        if (response.ok) return { ok: true };
        return {
          ok: false,
          reason: response.status === 401 ? "the key was not accepted" : `HTTP ${response.status}`,
        };
      }

      case "WORKERS_AI":
        // Validating this needs an account id as well as a token, so it is
        // handled by the server-side env config rather than offered as BYOK.
        return { ok: false, reason: "Workers AI is configured server-side, not per user" };

      default: {
        const exhaustive: never = provider;
        return { ok: false, reason: `unsupported provider ${String(exhaustive)}` };
      }
    }
  } catch (error) {
    const aborted = error instanceof Error && error.name === "TimeoutError";
    // Logs the provider and the failure kind — never the key.
    logger.warn({ provider, aborted }, "provider key validation failed");
    return {
      ok: false,
      reason: aborted ? "the provider did not respond" : "could not reach the provider",
    };
  }
}

/**
 * Stores a key for a user, replacing any existing key for the same provider.
 *
 * Validation happens first, so an invalid key is rejected rather than saved in
 * an INVALID state the user then has to notice.
 */
export async function saveProviderKey(input: {
  userId: string;
  provider: AiProvider;
  apiKey: string;
  label?: string | null;
}): Promise<ProviderKeySummary> {
  const apiKey = input.apiKey.trim();
  if (!apiKey) throw new InvalidKeyError("the key was empty");

  const validation = await validateProviderKey(input.provider, apiKey);
  if (!validation.ok) throw new InvalidKeyError(validation.reason);

  const sealed = seal(apiKey);

  const saved = await client.userProviderKey.upsert({
    where: { userId_provider: { userId: input.userId, provider: input.provider } },
    create: {
      userId: input.userId,
      provider: input.provider,
      label: input.label ?? null,
      ciphertext: sealed.ciphertext,
      iv: sealed.iv,
      authTag: sealed.authTag,
      keyVersion: sealed.keyVersion,
      last4: last4(apiKey),
      status: "ACTIVE",
      lastValidatedAt: new Date(),
    },
    update: {
      label: input.label ?? null,
      ciphertext: sealed.ciphertext,
      iv: sealed.iv,
      authTag: sealed.authTag,
      keyVersion: sealed.keyVersion,
      last4: last4(apiKey),
      status: "ACTIVE",
      lastValidatedAt: new Date(),
    },
    select: {
      id: true,
      provider: true,
      label: true,
      last4: true,
      status: true,
      lastUsedAt: true,
      lastValidatedAt: true,
      createdAt: true,
    },
  });

  logger.info({ userId: input.userId, provider: input.provider }, "provider key saved");
  return saved;
}

export async function deleteProviderKey(userId: string, provider: AiProvider): Promise<void> {
  // Scoped by userId in the where clause, so one user cannot delete another's
  // key by guessing an id.
  await client.userProviderKey.deleteMany({ where: { userId, provider } });
  logger.info({ userId, provider }, "provider key deleted");
}

/**
 * Re-checks a stored key and records the outcome.
 *
 * Keys get revoked on the provider's side without telling us; marking the row
 * INVALID lets the UI say so instead of every generation mysteriously failing.
 */
export async function revalidateProviderKey(
  userId: string,
  provider: AiProvider,
): Promise<{ ok: boolean; reason?: string }> {
  const plaintext = await getDecryptedKey(userId, provider);
  if (!plaintext) return { ok: false, reason: "no key stored" };

  const validation = await validateProviderKey(provider, plaintext);

  await client.userProviderKey.updateMany({
    where: { userId, provider },
    data: {
      status: validation.ok ? "ACTIVE" : "INVALID",
      lastValidatedAt: new Date(),
    },
  });

  return validation.ok ? { ok: true } : { ok: false, reason: validation.reason };
}

/**
 * The only path to a plaintext key.
 *
 * Returns null for a missing or non-ACTIVE key so callers fall through to the
 * shared tier rather than retrying a key the provider already rejected.
 */
export async function getDecryptedKey(
  userId: string,
  provider: AiProvider,
): Promise<string | null> {
  const row = await client.userProviderKey.findUnique({
    where: { userId_provider: { userId, provider } },
    select: { ciphertext: true, iv: true, authTag: true, keyVersion: true, status: true },
  });

  if (!row || row.status !== "ACTIVE") return null;

  try {
    return open({
      ciphertext: row.ciphertext,
      iv: row.iv,
      authTag: row.authTag,
      keyVersion: row.keyVersion,
    });
  } catch (error) {
    // A decryption failure means ENCRYPTION_KEY changed or the row was
    // tampered with. Either way the key is unusable; mark it so.
    logger.error(
      { userId, provider, err: error instanceof Error ? error.message : "unknown" },
      "provider key failed to decrypt",
    );
    await client.userProviderKey.updateMany({
      where: { userId, provider },
      data: { status: "INVALID" },
    });
    return null;
  }
}

/** Records that a key served a request, for the "last used" column. */
export async function touchProviderKey(userId: string, provider: AiProvider): Promise<void> {
  await client.userProviderKey.updateMany({
    where: { userId, provider },
    data: { lastUsedAt: new Date() },
  });
}

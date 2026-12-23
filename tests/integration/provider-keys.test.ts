import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { client } from "@/lib/prisma";
import { last4, open, seal } from "@/server/ai/crypto";
import { getDecryptedKey, listProviderKeys } from "@/server/ai/keys";

/**
 * The BYOK vault against real Postgres.
 *
 * The unit tests cover the cipher in isolation. What needs a real database is
 * the `Bytes` round-trip: Prisma types those columns as
 * `Uint8Array<ArrayBuffer>` while Node's crypto returns `Buffer`, and the
 * conversion between them typechecks in several forms that do not all survive
 * a write-then-read through the pg driver. A key that comes back a byte
 * different is a key that silently fails against the provider.
 *
 * `saveProviderKey` itself is not exercised here because it makes a live HTTP
 * call to the provider to validate the key. The rows are written directly, so
 * the test needs no network.
 *
 * Requires the Docker Postgres:  bun run db:up && bun run db:test:up
 */

const USER_ID = "test-byok-user";
const PLAINTEXT = "sk-or-v1-9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928";

beforeEach(async () => {
  await client.user.upsert({
    where: { id: USER_ID },
    create: {
      id: USER_ID,
      name: "BYOK Test",
      email: "byok-test@jobgenie.local",
      updatedAt: new Date(),
    },
    update: {},
  });
  await client.userProviderKey.deleteMany({ where: { userId: USER_ID } });
});

afterAll(async () => {
  await client.userProviderKey.deleteMany({ where: { userId: USER_ID } });
  await client.user.deleteMany({ where: { id: USER_ID } });
});

async function storeKey(plaintext: string, status: "ACTIVE" | "INVALID" = "ACTIVE") {
  const sealed = seal(plaintext);
  return client.userProviderKey.create({
    data: {
      userId: USER_ID,
      provider: "OPENROUTER",
      ciphertext: sealed.ciphertext,
      iv: sealed.iv,
      authTag: sealed.authTag,
      keyVersion: sealed.keyVersion,
      last4: last4(plaintext),
      status,
    },
  });
}

describe("Bytes round-trip through Postgres", () => {
  it("decrypts to the exact original key after a write and read", async () => {
    await storeKey(PLAINTEXT);

    const recovered = await getDecryptedKey(USER_ID, "OPENROUTER");
    expect(recovered).toBe(PLAINTEXT);
  });

  it("preserves every byte of the ciphertext, iv and auth tag", async () => {
    const sealed = seal(PLAINTEXT);
    await client.userProviderKey.create({
      data: {
        userId: USER_ID,
        provider: "OPENAI_COMPATIBLE",
        ciphertext: sealed.ciphertext,
        iv: sealed.iv,
        authTag: sealed.authTag,
        keyVersion: sealed.keyVersion,
        last4: last4(PLAINTEXT),
      },
    });

    const row = await client.userProviderKey.findUniqueOrThrow({
      where: { userId_provider: { userId: USER_ID, provider: "OPENAI_COMPATIBLE" } },
      select: { ciphertext: true, iv: true, authTag: true, keyVersion: true },
    });

    expect(Buffer.from(row.iv).toString("hex")).toBe(Buffer.from(sealed.iv).toString("hex"));
    expect(Buffer.from(row.authTag).toString("hex")).toBe(
      Buffer.from(sealed.authTag).toString("hex"),
    );
    expect(Buffer.from(row.ciphertext).toString("hex")).toBe(
      Buffer.from(sealed.ciphertext).toString("hex"),
    );

    // And the bytes read back are still usable as a key.
    expect(open(row)).toBe(PLAINTEXT);

    await client.userProviderKey.deleteMany({
      where: { userId: USER_ID, provider: "OPENAI_COMPATIBLE" },
    });
  });

  it("handles a key containing non-ASCII characters", async () => {
    // Unlikely in a real API key, but a silent utf8/latin1 mix-up here would
    // corrupt the key rather than fail, so it is worth pinning.
    const exotic = "sk-ü–🙂-0123456789";
    await storeKey(exotic);

    expect(await getDecryptedKey(USER_ID, "OPENROUTER")).toBe(exotic);
  });
});

describe("read path safety", () => {
  it("never returns key material from listProviderKeys", async () => {
    await storeKey(PLAINTEXT);

    const [summary] = await listProviderKeys(USER_ID);
    const serialised = JSON.stringify(summary);

    // The explicit `select` in keys.ts is what guarantees this, so that adding
    // a column to the model cannot silently widen the response.
    expect(serialised).not.toContain(PLAINTEXT);
    expect(serialised).not.toContain("ciphertext");
    expect(serialised).not.toContain("authTag");
    expect(summary.last4).toBe("3928");
  });

  it("refuses to decrypt a key that is not ACTIVE", async () => {
    await storeKey(PLAINTEXT, "INVALID");

    // Falls through to the shared tier rather than retrying a credential the
    // provider has already rejected.
    expect(await getDecryptedKey(USER_ID, "OPENROUTER")).toBeNull();
  });

  it("returns null for a provider the user has no key for", async () => {
    expect(await getDecryptedKey(USER_ID, "OPENAI_COMPATIBLE")).toBeNull();
  });

  it("marks a row INVALID when its bytes no longer decrypt", async () => {
    const created = await storeKey(PLAINTEXT);

    // Simulates a rotated ENCRYPTION_KEY or a tampered row.
    const corrupted = new Uint8Array(created.ciphertext);
    corrupted[0] ^= 0xff;
    await client.userProviderKey.update({
      where: { id: created.id },
      data: { ciphertext: corrupted },
    });

    expect(await getDecryptedKey(USER_ID, "OPENROUTER")).toBeNull();

    const row = await client.userProviderKey.findUniqueOrThrow({ where: { id: created.id } });
    // So the UI can say "re-enter your key" instead of every generation
    // mysteriously falling back to the free tier.
    expect(row.status).toBe("INVALID");
  });
});

describe("one key per provider per user", () => {
  it("is enforced by the unique constraint", async () => {
    await storeKey(PLAINTEXT);
    await expect(storeKey("sk-or-v1-second-key-for-same-provider")).rejects.toThrow();
  });
});

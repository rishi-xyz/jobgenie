import { describe, expect, it } from "vitest";

/**
 * The BYOK vault's cipher.
 *
 * ENCRYPTION_KEY comes from tests/setup/env.ts, which runs before any module
 * is imported. Modules are still imported dynamically inside each test so the
 * env is guaranteed to be in place first.
 */

describe("AES-256-GCM key vault", () => {
  it("round-trips a provider key", async () => {
    const { seal, open } = await import("@/server/ai/crypto");

    const plaintext = "sk-or-v1-0123456789abcdef0123456789abcdef";
    const sealed = seal(plaintext);

    expect(open(sealed)).toBe(plaintext);
  });

  it("never stores the plaintext in the ciphertext", async () => {
    const { seal } = await import("@/server/ai/crypto");

    const plaintext = "sk-secret-value-here";
    const sealed = seal(plaintext);

    expect(Buffer.from(sealed.ciphertext).toString("utf8")).not.toContain("secret");
    expect(Buffer.from(sealed.ciphertext).toString("base64")).not.toContain(
      Buffer.from(plaintext).toString("base64"),
    );
  });

  it("uses a fresh IV per call, so the same key encrypts differently twice", async () => {
    const { seal } = await import("@/server/ai/crypto");

    const a = seal("identical-input");
    const b = seal("identical-input");

    // IV reuse under GCM is catastrophic — it leaks the keystream — so this
    // is the single most important property of the whole module.
    expect(Buffer.from(a.iv).toString("hex")).not.toBe(Buffer.from(b.iv).toString("hex"));
    expect(Buffer.from(a.ciphertext).toString("hex")).not.toBe(
      Buffer.from(b.ciphertext).toString("hex"),
    );
  });

  it("rejects tampered ciphertext instead of returning garbage", async () => {
    const { seal, open } = await import("@/server/ai/crypto");

    const sealed = seal("sk-tamper-target");
    const tampered = { ...sealed, ciphertext: new Uint8Array(sealed.ciphertext) };
    tampered.ciphertext[0] ^= 0xff;

    // This is why GCM rather than CBC: an altered row fails loudly instead of
    // decrypting to junk that then gets sent to a provider as a bearer token.
    expect(() => open(tampered)).toThrow();
  });

  it("rejects a tampered auth tag", async () => {
    const { seal, open } = await import("@/server/ai/crypto");

    const sealed = seal("sk-tamper-target");
    const tampered = { ...sealed, authTag: new Uint8Array(sealed.authTag) };
    tampered.authTag[0] ^= 0xff;

    expect(() => open(tampered)).toThrow();
  });

  it("refuses an unknown key version rather than guessing", async () => {
    const { seal, open } = await import("@/server/ai/crypto");

    const sealed = seal("sk-version-test");
    expect(() => open({ ...sealed, keyVersion: 99 })).toThrow(/key version 99/);
  });

  it("masks all but the last four characters", async () => {
    const { last4 } = await import("@/server/ai/crypto");

    expect(last4("sk-or-v1-abcdef1234")).toBe("1234");
    // Short input must not reveal the whole key by returning it unpadded.
    expect(last4("ab")).toHaveLength(4);
    expect(last4("ab")).toBe("••ab");
  });

  it("compares in constant time without throwing on length mismatch", async () => {
    const { safeEqual } = await import("@/server/ai/crypto");

    expect(safeEqual("same-value", "same-value")).toBe(true);
    expect(safeEqual("same-value", "other-value")).toBe(false);
    expect(safeEqual("short", "much-longer-value")).toBe(false);
  });
});

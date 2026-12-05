import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";

import { env } from "@/env";

/**
 * AES-256-GCM for the BYOK key vault.
 *
 * Split out from keys.ts so it can be unit-tested without a database. GCM is
 * used rather than CBC because it authenticates the ciphertext: a tampered
 * row fails to decrypt instead of yielding garbage that then gets sent to a
 * provider as a bearer token.
 *
 * `keyVersion` exists so ENCRYPTION_KEY can be rotated. Today there is one
 * generation; when a second arrives, old rows keep decrypting under version 1
 * while new writes use the current version. Nothing re-encrypts in place.
 */

export const CURRENT_KEY_VERSION = 1;

const IV_BYTES = 12; // 96-bit nonce, the GCM standard.

function keyForVersion(version: number): Buffer {
  if (version !== CURRENT_KEY_VERSION) {
    throw new Error(`No ENCRYPTION_KEY configured for key version ${version}`);
  }
  if (!env.ENCRYPTION_KEY) {
    throw new Error("ENCRYPTION_KEY is not set. Generate one with: openssl rand -base64 32");
  }

  const key = Buffer.from(env.ENCRYPTION_KEY, "base64");
  // env.ts already enforces this; re-checked here because a wrong length
  // silently weakens the cipher rather than failing.
  if (key.length !== 32) {
    throw new Error(`ENCRYPTION_KEY must decode to 32 bytes, got ${key.length}`);
  }
  return key;
}

/**
 * Prisma's `Bytes` columns are typed `Uint8Array<ArrayBuffer>`, which a Node
 * `Buffer` (a `Uint8Array<ArrayBufferLike>`) does not satisfy. Converting here
 * keeps the cast out of every call site.
 */
export type SealedSecret = {
  ciphertext: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  authTag: Uint8Array<ArrayBuffer>;
  keyVersion: number;
};

/**
 * Copies into a Uint8Array backed by a plain (never shared) ArrayBuffer.
 * `new Uint8Array(length)` is what pins the type parameter to ArrayBuffer;
 * slicing a Buffer's own `.buffer` keeps the looser ArrayBufferLike.
 */
function toBytes(buffer: Buffer): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(buffer.byteLength);
  bytes.set(buffer);
  return bytes;
}

/** Encrypts a provider key. A fresh random IV per call — never reused. */
export function seal(plaintext: string): SealedSecret {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keyForVersion(CURRENT_KEY_VERSION), iv);

  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);

  return {
    ciphertext: toBytes(ciphertext),
    iv: toBytes(iv),
    authTag: toBytes(cipher.getAuthTag()),
    keyVersion: CURRENT_KEY_VERSION,
  };
}

/** Decrypts a provider key. Throws if the row was tampered with. */
export function open(sealed: SealedSecret): string {
  const decipher = createDecipheriv("aes-256-gcm", keyForVersion(sealed.keyVersion), sealed.iv);
  decipher.setAuthTag(sealed.authTag);

  return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]).toString("utf8");
}

/** Last four characters, for display. The only part of a key ever returned. */
export function last4(plaintext: string): string {
  return plaintext.slice(-4).padStart(4, "•");
}

/** Constant-time compare, for anything that guards a secret. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

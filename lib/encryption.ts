import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

/**
 * AES-256-GCM encryption for Hathway credentials at rest.
 *
 * Stored format: base64(iv):base64(authTag):base64(ciphertext)
 *
 * The Python worker decrypts using the same format — keep
 * `automation/utils/encryption.py` in sync if you change this.
 */

const ALGO = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;

function getKey(): Buffer {
  const hex = process.env.ENCRYPTION_KEY;
  if (!hex) {
    throw new Error("ENCRYPTION_KEY is not set");
  }
  if (hex.length !== KEY_BYTES * 2) {
    throw new Error(`ENCRYPTION_KEY must be ${KEY_BYTES * 2} hex chars (32 bytes)`);
  }
  return Buffer.from(hex, "hex");
}

export function encrypt(plaintext: string): string {
  const key = getKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
}

export function decrypt(stored: string): string {
  const key = getKey();
  const parts = stored.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid ciphertext format");
  }
  const [ivB64, tagB64, ctB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const ct = Buffer.from(ctB64, "base64");
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

/**
 * Returns true if the stored value parses as a valid ciphertext envelope.
 * Used by APIs that need to surface "credential is set" without decrypting.
 */
export function isEncrypted(stored: string | null | undefined): boolean {
  if (!stored) return false;
  const parts = stored.split(":");
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

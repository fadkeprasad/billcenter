import "server-only";
import crypto from "crypto";

const VERSION = 1;
const DATA_KEY_BYTES = 32;
const IV_BYTES = 12;

function getMasterKey(): Buffer {
  const keyB64 = process.env.TOKEN_ENCRYPTION_KEY;
  if (!keyB64) {
    throw new Error("Missing TOKEN_ENCRYPTION_KEY");
  }
  const key = Buffer.from(keyB64, "base64");
  if (key.length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY must be 32 bytes (base64-encoded)");
  }
  return key;
}

function encryptWithKey(key: Buffer, plaintext: Buffer) {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: ciphertext.toString("base64")
  };
}

function decryptWithKey(key: Buffer, payload: { iv: string; tag: string; ciphertext: string }) {
  const iv = Buffer.from(payload.iv, "base64");
  const tag = Buffer.from(payload.tag, "base64");
  const ciphertext = Buffer.from(payload.ciphertext, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function encryptEnvelope(plaintext: string): string {
  const masterKey = getMasterKey();
  const dataKey = crypto.randomBytes(DATA_KEY_BYTES);

  const data = encryptWithKey(dataKey, Buffer.from(plaintext, "utf-8"));
  const key = encryptWithKey(masterKey, dataKey);

  return JSON.stringify({
    v: VERSION,
    key,
    data
  });
}

export function decryptEnvelope(payload: string): string {
  const masterKey = getMasterKey();
  const parsed = JSON.parse(payload) as {
    v: number;
    key: { iv: string; tag: string; ciphertext: string };
    data: { iv: string; tag: string; ciphertext: string };
  };

  if (parsed.v !== VERSION) {
    throw new Error("Unsupported envelope version");
  }

  const dataKey = decryptWithKey(masterKey, parsed.key);
  const plaintext = decryptWithKey(dataKey, parsed.data);
  return plaintext.toString("utf-8");
}

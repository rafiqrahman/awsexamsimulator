import crypto from "node:crypto";

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
  keylen: number;
}

export interface EncryptedBlob {
  alg: "aes-256-gcm";
  ivHex: string;
  authTagHex: string;
  ciphertextHex: string;
}

export const DEFAULT_SCRYPT_PARAMS: ScryptParams = {
  N: 32768,
  r: 8,
  p: 1,
  keylen: 32,
};

export function generateSaltHex(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

export function deriveMasterKey(
  passphrase: string,
  saltHex: string,
  params: ScryptParams = DEFAULT_SCRYPT_PARAMS
): Buffer {
  const salt = Buffer.from(saltHex, "hex");
  return crypto.scryptSync(passphrase, salt, params.keylen, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: 128 * 1024 * 1024,
  });
}

export function encryptSecret(plaintext: string, masterKey: Buffer): EncryptedBlob {
  if (masterKey.length !== 32) {
    throw new Error("Master key must be 32 bytes for AES-256-GCM.");
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", masterKey, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    alg: "aes-256-gcm",
    ivHex: iv.toString("hex"),
    authTagHex: authTag.toString("hex"),
    ciphertextHex: ciphertext.toString("hex"),
  };
}

export function decryptSecret(blob: EncryptedBlob, masterKey: Buffer): string {
  if (masterKey.length !== 32) {
    throw new Error("Master key must be 32 bytes for AES-256-GCM.");
  }
  const iv = Buffer.from(blob.ivHex, "hex");
  const authTag = Buffer.from(blob.authTagHex, "hex");
  const ciphertext = Buffer.from(blob.ciphertextHex, "hex");

  const decipher = crypto.createDecipheriv("aes-256-gcm", masterKey, iv);
  decipher.setAuthTag(authTag);

  const plaintextBuf = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  const text = plaintextBuf.toString("utf8");
  plaintextBuf.fill(0);
  return text;
}

export function maskApiKeySuffix(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

export function zeroBuffer(buf: Buffer | undefined | null): void {
  if (buf && Buffer.isBuffer(buf)) {
    buf.fill(0);
  }
}

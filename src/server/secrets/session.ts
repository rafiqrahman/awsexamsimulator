import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { NextResponse } from "next/server";
import { ensureSqlitePragmas } from "@/server/db/client";
import { AppHttpError } from "@/server/http/errors";
import {
  DEFAULT_SCRYPT_PARAMS,
  decryptSecret,
  deriveMasterKey,
  encryptSecret,
  generateSaltHex,
  zeroBuffer,
  type EncryptedBlob,
  type ScryptParams,
} from "@/server/secrets/crypto";

export const ADMIN_SESSION_COOKIE = "saa_admin_unlock";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours in memory; cleared on restart
const VERIFIER_PLAINTEXT = "aws-saa-c03-vault-verifier-v1";

interface UnlockedSessionEntry {
  key: Buffer;
  expiresAt: number;
}

const globalVaultStore = globalThis as unknown as {
  __saaAdminSessions?: Map<string, UnlockedSessionEntry>;
};

function getSessionStore(): Map<string, UnlockedSessionEntry> {
  if (!globalVaultStore.__saaAdminSessions) {
    globalVaultStore.__saaAdminSessions = new Map();
  }
  return globalVaultStore.__saaAdminSessions;
}

export function parseCookieToken(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === ADMIN_SESSION_COOKIE) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export async function getVaultStatus(db: PrismaClient, request?: Request) {
  await ensureSqlitePragmas(db);
  const config = await db.vaultConfig.findUnique({ where: { id: "default" } });
  const token = request ? parseCookieToken(request) : null;
  const unlocked = Boolean(token && getUnlockedMasterKeyByToken(token));

  return {
    initialized: Boolean(config),
    unlocked,
  };
}

export function getUnlockedMasterKeyByToken(token: string): Buffer | null {
  const store = getSessionStore();
  const entry = store.get(token);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    zeroBuffer(entry.key);
    store.delete(token);
    return null;
  }
  return entry.key;
}

export function requireAdminUnlocked(request: Request): {
  token: string;
  masterKey: Buffer;
} {
  const token = parseCookieToken(request);
  if (!token) {
    throw new AppHttpError(
      401,
      "ADMIN_LOCKED",
      "Admin credential vault is locked. Unlock with your master passphrase first."
    );
  }
  const masterKey = getUnlockedMasterKeyByToken(token);
  if (!masterKey) {
    throw new AppHttpError(
      401,
      "ADMIN_LOCKED",
      "Admin session expired or server restarted. Unlock with your master passphrase."
    );
  }
  return { token, masterKey };
}

/**
 * Unlocks the local credential vault (initializing it on first use).
 * NEVER persists the master passphrase or derived key.
 */
export async function unlockAdminVault(
  db: PrismaClient,
  passphrase: string
): Promise<{ token: string; initializedNow: boolean }> {
  await ensureSqlitePragmas(db);

  if (passphrase.length < 8) {
    throw new AppHttpError(
      400,
      "WEAK_PASSPHRASE",
      "Master passphrase must be at least 8 characters long."
    );
  }

  const existing = await db.vaultConfig.findUnique({ where: { id: "default" } });
  let derivedKey: Buffer;
  let initializedNow = false;

  if (!existing) {
    const saltHex = generateSaltHex(32);
    derivedKey = deriveMasterKey(passphrase, saltHex, DEFAULT_SCRYPT_PARAMS);
    const verifier = encryptSecret(VERIFIER_PLAINTEXT, derivedKey);

    await db.vaultConfig.create({
      data: {
        id: "default",
        kdf: "scrypt",
        kdfParamsJson: JSON.stringify(DEFAULT_SCRYPT_PARAMS),
        saltHex,
        verifierCiphertextJson: JSON.stringify(verifier),
      },
    });
    initializedNow = true;
  } else {
    const params = JSON.parse(existing.kdfParamsJson) as ScryptParams;
    const verifier = JSON.parse(existing.verifierCiphertextJson) as EncryptedBlob;
    derivedKey = deriveMasterKey(passphrase, existing.saltHex, params);

    try {
      const decrypted = decryptSecret(verifier, derivedKey);
      if (decrypted !== VERIFIER_PLAINTEXT) {
        zeroBuffer(derivedKey);
        throw new Error("Verifier mismatch");
      }
    } catch {
      zeroBuffer(derivedKey);
      throw new AppHttpError(
        401,
        "INVALID_PASSPHRASE",
        "Incorrect master passphrase. Note: forgotten passphrases cannot be recovered; you can reset stored API keys without losing your question bank."
      );
    }
  }

  const token = crypto.randomBytes(32).toString("hex");
  const store = getSessionStore();
  store.set(token, {
    key: derivedKey,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });

  return { token, initializedNow };
}

export function lockAdminSession(token: string | null): void {
  if (!token) return;
  const store = getSessionStore();
  const entry = store.get(token);
  if (entry) {
    zeroBuffer(entry.key);
    store.delete(token);
  }
}

export function lockAllAdminSessions(): void {
  const store = getSessionStore();
  for (const entry of store.values()) {
    zeroBuffer(entry.key);
  }
  store.clear();
}

/**
 * Recovery path when master passphrase is forgotten (Spec §7.4):
 * wipes encrypted credentials and VaultConfig only — preserves question bank & exam history.
 */
export async function resetVaultCredentialsOnly(db: PrismaClient): Promise<void> {
  await ensureSqlitePragmas(db);
  lockAllAdminSessions();
  await db.$transaction([
    db.providerCredential.deleteMany(),
    db.vaultConfig.deleteMany(),
  ]);
}

export function attachAdminUnlockCookie(
  response: NextResponse,
  token: string,
  request: Request
): NextResponse {
  const isHttps = request.url.startsWith("https://");
  response.cookies.set(ADMIN_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: isHttps,
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  return response;
}

export function clearAdminUnlockCookie(response: NextResponse): NextResponse {
  response.cookies.set(ADMIN_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}

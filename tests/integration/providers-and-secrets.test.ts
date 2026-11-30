import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_SCRYPT_PARAMS,
  decryptSecret,
  deriveMasterKey,
  encryptSecret,
  generateSaltHex,
} from "@/server/secrets/crypto";
import {
  getUnlockedMasterKeyByToken,
  lockAdminSession,
  requireAdminUnlocked,
  unlockAdminVault,
} from "@/server/secrets/session";
import {
  getCachedModels,
  getProviderCredentialStatus,
  getRoleModelAssignments,
  refreshProviderModels,
  saveProviderCredential,
  setRoleModelAssignment,
  testProviderCredential,
  testSelectedModel,
} from "@/server/ai/service";
import { setCustomProviderFactory } from "@/server/ai/registry";
import { ProviderApiError, type LlmProvider, type ProviderId } from "@/server/ai/types";
import { assertSameOrigin } from "@/server/http/errors";

const TEST_DB_PATH = path.resolve(process.cwd(), ".local-data", "vitest-m3-providers.db");
const TEST_DB_URL = `file:${TEST_DB_PATH.replace(/\\/g, "/")}`;

let db: PrismaClient;

beforeAll(() => {
  fs.mkdirSync(path.dirname(TEST_DB_PATH), { recursive: true });
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
  execSync("npx prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
  });
  db = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });
});

afterEach(() => {
  setCustomProviderFactory(undefined);
});

afterAll(async () => {
  if (db) await db.$disconnect();
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) {
      try {
        fs.unlinkSync(file);
      } catch {
        // ignore
      }
    }
  }
});

function createMockProvider(
  provider: ProviderId,
  opts: { failRefresh?: boolean } = {}
): LlmProvider {
  return {
    id: provider,
    async testCredential() {
      return { ok: true, message: `${provider} connected` };
    },
    async listModels() {
      if (opts.failRefresh) {
        throw new ProviderApiError({
          code: "TRANSIENT_PROVIDER_ERROR",
          userGuidance: "Upstream provider down",
          sanitizedDetail: "503",
          retryable: true,
        });
      }
      const now = new Date().toISOString();
      if (provider === "openai") {
        return [
          {
            provider: "openai",
            id: "gpt-mock-5",
            displayName: "gpt-mock-5",
            support: "listed",
            discoveredAt: now,
          },
          {
            provider: "openai",
            id: "text-embedding-3-large",
            displayName: "text-embedding-3-large",
            support: "unsupported",
            discoveredAt: now,
          },
        ];
      }
      return [
        {
          provider: "gemini",
          id: "gemini-mock-pro",
          displayName: "Gemini Mock Pro",
          support: "listed",
          supportedMethods: ["generateContent"],
          discoveredAt: now,
        },
      ];
    },
    async testModel(modelId) {
      if (modelId.includes("embedding")) {
        return {
          ok: false,
          code: "MODEL_NOT_GENERATION_CAPABLE",
          details: "Embedding model cannot generate structured JSON.",
        };
      }
      return {
        ok: true,
        details: `Verified ${modelId}`,
        usage: { inputTokens: 15, outputTokens: 5 },
      };
    },
    async generateStructured() {
      throw new Error("Not called in M3 test");
    },
  };
}

describe("M3 Encryption, Admin Unlock & OpenAI/Gemini Dynamic Model Discovery", () => {
  it("encrypts and decrypts secrets with AES-256-GCM and rejects wrong passphrase", () => {
    const salt = generateSaltHex();
    const key1 = deriveMasterKey("correct-horse-battery", salt, DEFAULT_SCRYPT_PARAMS);
    const key2 = deriveMasterKey("wrong-passphrase-123", salt, DEFAULT_SCRYPT_PARAMS);

    const secret = "sk-test-secret-key-9876543210";
    const blob = encryptSecret(secret, key1);

    expect(JSON.stringify(blob)).not.toContain(secret);
    expect(decryptSecret(blob, key1)).toBe(secret);
    expect(() => decryptSecret(blob, key2)).toThrow();
  });

  it("enforces admin unlock session and blocks cross-origin requests", () => {
    const noCookieReq = new Request("http://127.0.0.1:3000/api/admin/providers/openai/test", {
      method: "POST",
    });
    expect(() => requireAdminUnlocked(noCookieReq)).toThrow();

    const crossOriginReq = new Request("http://127.0.0.1:3000/api/admin/unlock", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "https://evil.example.com",
      },
    });
    expect(() => assertSameOrigin(crossOriginReq)).toThrow();
  });

  it("saves encrypted OpenAI + Gemini keys without exposing secrets, refreshes live models, preserves stale cache on failure, tests capability, and assigns roles", async () => {
    const { token, initializedNow } = await unlockAdminVault(db, "MyStrongMasterPass123!");
    expect(initializedNow).toBe(true);

    // Wrong passphrase rejected
    await expect(unlockAdminVault(db, "WrongPassphrase999!")).rejects.toMatchObject({
      status: 401,
      code: "INVALID_PASSPHRASE",
    });

    const masterKey = getUnlockedMasterKeyByToken(token)!;
    expect(masterKey).not.toBeNull();

    const fakeOpenAiKey = "sk-proj-supersecret-1234";
    const fakeGeminiKey = "AIzaSySecretGeminiKey5678";

    const openaiStatus = await saveProviderCredential(db, "openai", fakeOpenAiKey, masterKey);
    const geminiStatus = await saveProviderCredential(db, "gemini", fakeGeminiKey, masterKey);

    // Plaintext keys MUST NEVER appear in status responses or raw DB column
    expect(JSON.stringify(openaiStatus)).not.toContain(fakeOpenAiKey);
    expect(JSON.stringify(geminiStatus)).not.toContain(fakeGeminiKey);
    expect(openaiStatus.keySuffix).toBe("••••1234");
    expect(geminiStatus.keySuffix).toBe("••••5678");

    const rawDbCreds = await db.providerCredential.findMany();
    expect(JSON.stringify(rawDbCreds)).not.toContain(fakeOpenAiKey);
    expect(JSON.stringify(rawDbCreds)).not.toContain(fakeGeminiKey);

    // Mock both providers and run credential test + Refresh Models
    setCustomProviderFactory((p) => createMockProvider(p));

    const testO = await testProviderCredential(db, "openai", masterKey);
    const testG = await testProviderCredential(db, "gemini", masterKey);
    expect(testO.ok).toBe(true);
    expect(testG.ok).toBe(true);

    const refreshedO = await refreshProviderModels(db, "openai", masterKey);
    const refreshedG = await refreshProviderModels(db, "gemini", masterKey);
    expect(refreshedO.refreshed).toBe(true);
    expect(refreshedO.models.map((m) => m.id)).toContain("gpt-mock-5");
    expect(refreshedG.refreshed).toBe(true);
    expect(refreshedG.models.map((m) => m.id)).toContain("gemini-mock-pro");

    // Capability test verifies good model and rejects unsupported model
    const modelCheckOk = await testSelectedModel(db, "openai", "gpt-mock-5", masterKey);
    expect(modelCheckOk.ok).toBe(true);
    expect(modelCheckOk.support).toBe("verified");

    const modelCheckBad = await testSelectedModel(
      db,
      "openai",
      "text-embedding-3-large",
      masterKey
    );
    expect(modelCheckBad.ok).toBe(false);
    expect(modelCheckBad.support).toBe("unsupported");

    // Unsupported model blocked from role assignment
    await expect(
      setRoleModelAssignment(db, {
        role: "generator",
        provider: "openai",
        modelId: "text-embedding-3-large",
      })
    ).rejects.toMatchObject({ code: "MODEL_NOT_GENERATION_CAPABLE", status: 422 });

    // Cross-provider per-role assignment (OpenAI generator, Gemini reviewer)
    await setRoleModelAssignment(db, {
      role: "generator",
      provider: "openai",
      modelId: "gpt-mock-5",
    });
    await setRoleModelAssignment(db, {
      role: "reviewer",
      provider: "gemini",
      modelId: "gemini-mock-pro",
    });

    const roles = await getRoleModelAssignments(db);
    expect(roles.find((r) => r.role === "generator")?.provider).toBe("openai");
    expect(roles.find((r) => r.role === "reviewer")?.provider).toBe("gemini");

    // Failed Refresh Models preserves old cached models and marks them stale!
    setCustomProviderFactory((p) => createMockProvider(p, { failRefresh: true }));
    const failedRefresh = await refreshProviderModels(db, "openai", masterKey);
    expect(failedRefresh.refreshed).toBe(false);
    expect(failedRefresh.isStale).toBe(true);
    expect(failedRefresh.models.map((m) => m.id)).toContain("gpt-mock-5");

    const cachedAfterFail = await getCachedModels(db, "openai");
    expect(cachedAfterFail.isStale).toBe(true);

    // Locking clears session key
    lockAdminSession(token);
    expect(getUnlockedMasterKeyByToken(token)).toBeNull();
    const lockedView = await getProviderCredentialStatus(db, "openai", false);
    expect(lockedView.status).toBe("locked");
  });
});

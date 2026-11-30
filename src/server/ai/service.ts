import type { PrismaClient } from "@prisma/client";
import { ensureSqlitePragmas } from "@/server/db/client";
import { safeJsonParse } from "@/server/exam/serializers";
import { AppHttpError } from "@/server/http/errors";
import {
  decryptSecret,
  encryptSecret,
  maskApiKeySuffix,
  type EncryptedBlob,
} from "@/server/secrets/crypto";
import { getProviderAdapter } from "@/server/ai/registry";
import {
  MODEL_ROLES,
  PROVIDER_IDS,
  ProviderApiError,
  redactSecrets,
  type LlmUsage,
  type ModelInfo,
  type ModelRole,
  type ProviderId,
} from "@/server/ai/types";

export function assertValidProvider(raw: string): ProviderId {
  if (raw === "openai" || raw === "gemini") return raw;
  throw new AppHttpError(400, "INVALID_PROVIDER", `Unsupported provider "${raw}".`);
}

export async function getProviderCredentialStatus(
  db: PrismaClient,
  provider: ProviderId,
  isUnlocked: boolean
) {
  await ensureSqlitePragmas(db);
  const row = await db.providerCredential.findUnique({ where: { provider } });

  if (!row) {
    return {
      provider,
      configured: false,
      status: "not_configured",
      keySuffix: null,
      lastTestedAt: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      updatedAt: null,
    };
  }

  return {
    provider,
    configured: true,
    status: isUnlocked ? row.status : "locked",
    keySuffix: row.keySuffix, // NEVER returns raw secret!
    lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
    lastErrorCode: row.lastErrorCode,
    lastErrorMessage: row.lastErrorMessage,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function saveProviderCredential(
  db: PrismaClient,
  provider: ProviderId,
  apiKey: string,
  masterKey: Buffer
) {
  await ensureSqlitePragmas(db);
  const trimmed = apiKey.trim();
  if (trimmed.length < 8) {
    throw new AppHttpError(400, "INVALID_API_KEY", "API key appears too short.");
  }

  const encrypted = encryptSecret(trimmed, masterKey);
  const keySuffix = maskApiKeySuffix(trimmed);

  await db.providerCredential.upsert({
    where: { provider },
    create: {
      provider,
      encryptedPayloadJson: JSON.stringify(encrypted),
      keySuffix,
      status: "saved",
    },
    update: {
      encryptedPayloadJson: JSON.stringify(encrypted),
      keySuffix,
      status: "saved",
      lastErrorCode: null,
      lastErrorMessage: null,
    },
  });

  return getProviderCredentialStatus(db, provider, true);
}

export async function deleteProviderCredential(db: PrismaClient, provider: ProviderId) {
  await ensureSqlitePragmas(db);
  await db.providerCredential.deleteMany({ where: { provider } });
  return getProviderCredentialStatus(db, provider, true);
}

export async function resolveProviderApiKey(
  db: PrismaClient,
  provider: ProviderId,
  masterKey: Buffer
): Promise<string> {
  await ensureSqlitePragmas(db);
  const row = await db.providerCredential.findUnique({ where: { provider } });
  if (row) {
    try {
      const blob = JSON.parse(row.encryptedPayloadJson) as EncryptedBlob;
      return decryptSecret(blob, masterKey);
    } catch {
      throw new AppHttpError(
        500,
        "CREDENTIAL_DECRYPT_FAILED",
        `Unable to decrypt saved ${provider} credential. Verify your master passphrase or replace the key.`
      );
    }
  }

  // Optional developer-only env override (never sent back to UI; Spec §20.1)
  const envKey =
    provider === "openai" ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY;
  if (envKey && envKey.trim().length > 0) {
    return envKey.trim();
  }

  throw new AppHttpError(
    400,
    "PROVIDER_NOT_CONFIGURED",
    `No ${provider} API key is configured. Add your key in Provider Settings first.`
  );
}

export async function recordLlmAudit(
  db: PrismaClient,
  entry: {
    jobId?: string;
    provider: ProviderId;
    modelId: string;
    stage: "test" | "generate" | "review_blind" | "review_compare" | "repair" | "tutor";
    usage?: LlmUsage;
    status: "ok" | "error";
    errorCode?: string;
    elapsedMs: number;
    requestId?: string;
  }
) {
  await ensureSqlitePragmas(db);

  // Look up optional user-configured pricing (never fabricate prices if unknown; Spec §7.5)
  const pricing = await db.modelPriceCatalog.findUnique({
    where: {
      provider_modelId: {
        provider: entry.provider,
        modelId: entry.modelId,
      },
    },
  });

  let estimatedCostUsd: number | null = null;
  let pricingAvailable = false;

  if (
    pricing &&
    (entry.usage?.inputTokens !== undefined || entry.usage?.outputTokens !== undefined)
  ) {
    const inCost = ((entry.usage?.inputTokens ?? 0) / 1_000_000) * pricing.inputPerMillionUsd;
    const outCost =
      ((entry.usage?.outputTokens ?? 0) / 1_000_000) * pricing.outputPerMillionUsd;
    estimatedCostUsd = Math.round((inCost + outCost) * 1_000_000) / 1_000_000;
    pricingAvailable = true;
  }

  await db.llmCallAudit.create({
    data: {
      jobId: entry.jobId ?? null,
      provider: entry.provider,
      modelId: entry.modelId,
      stage: entry.stage,
      inputTokens: entry.usage?.inputTokens ?? null,
      outputTokens: entry.usage?.outputTokens ?? null,
      cachedInputTokens: entry.usage?.cachedInputTokens ?? null,
      estimatedCostUsd,
      pricingAvailable,
      status: entry.status,
      errorCode: entry.errorCode ?? null,
      elapsedMs: Math.max(0, Math.round(entry.elapsedMs)),
      requestId: entry.requestId ?? null,
    },
  });
}

export async function testProviderCredential(
  db: PrismaClient,
  provider: ProviderId,
  masterKey: Buffer
) {
  const apiKey = await resolveProviderApiKey(db, provider, masterKey);
  const adapter = getProviderAdapter(provider, apiKey);
  const started = Date.now();
  const result = await adapter.testCredential();
  const elapsedMs = Date.now() - started;

  const nextStatus = result.ok
    ? "connected"
    : result.code === "INVALID_KEY" || result.code === "PERMISSION_DENIED"
      ? "invalid"
      : result.code === "RATE_LIMIT"
        ? "rate_limited"
        : "unreachable";

  await db.providerCredential.updateMany({
    where: { provider },
    data: {
      status: nextStatus,
      lastTestedAt: new Date(),
      lastErrorCode: result.ok ? null : (result.code ?? "UNKNOWN"),
      lastErrorMessage: result.ok ? null : redactSecrets(result.message),
    },
  });

  await recordLlmAudit(db, {
    provider,
    modelId: "_credential_test",
    stage: "test",
    status: result.ok ? "ok" : "error",
    errorCode: result.code,
    elapsedMs,
  });

  return {
    provider,
    ok: result.ok,
    status: nextStatus,
    message: redactSecrets(result.message),
    code: result.code ?? null,
    testedAt: new Date().toISOString(),
  };
}

export async function getCachedModels(db: PrismaClient, provider: ProviderId) {
  await ensureSqlitePragmas(db);
  const rows = await db.providerModelCache.findMany({
    where: { provider },
    orderBy: [{ support: "asc" }, { modelId: "asc" }],
  });

  const latestRetrieved = rows.reduce<Date | null>((acc, r) => {
    if (!acc || r.retrievedAt > acc) return r.retrievedAt;
    return acc;
  }, null);

  return {
    provider,
    cached: true,
    isStale: rows.some((r) => r.isStale),
    lastFetchedAt: latestRetrieved?.toISOString() ?? null,
    models: rows.map((r) => ({
      provider: r.provider as ProviderId,
      id: r.modelId,
      displayName: r.displayName,
      description: r.description ?? undefined,
      support: r.support as ModelInfo["support"],
      supportedMethods: safeJsonParse<string[]>(r.supportedMethodsJson, []),
      inputTokenLimit: r.inputTokenLimit ?? undefined,
      outputTokenLimit: r.outputTokenLimit ?? undefined,
      discoveredAt: r.retrievedAt.toISOString(),
      testedAt: r.testedAt?.toISOString() ?? null,
      testedOk: r.testedOk,
      testedDetails: r.testedDetails,
      isStale: r.isStale,
    })),
  };
}

/**
 * Live model discovery from real provider API (Spec §7.1).
 * On failure, preserves existing cached models and marks them stale!
 */
export async function refreshProviderModels(
  db: PrismaClient,
  provider: ProviderId,
  masterKey: Buffer
) {
  const apiKey = await resolveProviderApiKey(db, provider, masterKey);
  const adapter = getProviderAdapter(provider, apiKey);

  try {
    const freshModels = await adapter.listModels({ forceRefresh: true });
    const now = new Date();

    const existingRows = await db.providerModelCache.findMany({
      where: { provider },
    });
    const existingById = new Map(existingRows.map((r) => [r.modelId, r]));
    const freshIds = new Set(freshModels.map((m) => m.id));

    await db.$transaction(async (tx) => {
      // Remove stale discovered models no longer returned (keep custom verified models if tested)
      for (const old of existingRows) {
        if (!freshIds.has(old.modelId)) {
          await tx.providerModelCache.delete({ where: { id: old.id } });
        }
      }

      for (const m of freshModels) {
        const prev = existingById.get(m.id);
        const preservedSupport =
          prev?.testedOk === true
            ? "verified"
            : prev?.testedOk === false
              ? "unsupported"
              : m.support;

        await tx.providerModelCache.upsert({
          where: { provider_modelId: { provider, modelId: m.id } },
          create: {
            provider,
            modelId: m.id,
            displayName: m.displayName,
            description: m.description ?? null,
            support: preservedSupport,
            supportedMethodsJson: JSON.stringify(m.supportedMethods ?? []),
            inputTokenLimit: m.inputTokenLimit ?? null,
            outputTokenLimit: m.outputTokenLimit ?? null,
            retrievedAt: now,
            isStale: false,
          },
          update: {
            displayName: m.displayName,
            description: m.description ?? null,
            support: preservedSupport,
            supportedMethodsJson: JSON.stringify(m.supportedMethods ?? []),
            inputTokenLimit: m.inputTokenLimit ?? null,
            outputTokenLimit: m.outputTokenLimit ?? null,
            retrievedAt: now,
            isStale: false,
          },
        });
      }

      await tx.providerCredential.updateMany({
        where: { provider },
        data: { status: "connected", lastErrorCode: null, lastErrorMessage: null },
      });
    });

    return {
      refreshed: true,
      error: null,
      ...(await getCachedModels(db, provider)),
    };
  } catch (err) {
    // Preserve previous cache and mark stale (Spec §7.1 & §17.2)
    await db.providerModelCache.updateMany({
      where: { provider },
      data: { isStale: true },
    });

    const mapped =
      err instanceof ProviderApiError
        ? err
        : new ProviderApiError({
            code: "UNKNOWN",
            userGuidance: redactSecrets(
              err instanceof Error ? err.message : "Model refresh failed."
            ),
            sanitizedDetail: "refreshProviderModels error",
            retryable: true,
          });

    const cached = await getCachedModels(db, provider);
    return {
      refreshed: false,
      error: {
        code: mapped.code,
        message: mapped.userGuidance,
        retryable: mapped.retryable,
      },
      ...cached,
    };
  }
}

export async function testSelectedModel(
  db: PrismaClient,
  provider: ProviderId,
  modelId: string,
  masterKey: Buffer
) {
  const trimmedModel = modelId.trim();
  if (!trimmedModel) {
    throw new AppHttpError(400, "INVALID_MODEL_ID", "Model ID is required.");
  }

  const apiKey = await resolveProviderApiKey(db, provider, masterKey);
  const adapter = getProviderAdapter(provider, apiKey);
  const started = Date.now();
  const result = await adapter.testModel(trimmedModel);
  const elapsedMs = Date.now() - started;
  const now = new Date();

  await db.providerModelCache.upsert({
    where: { provider_modelId: { provider, modelId: trimmedModel } },
    create: {
      provider,
      modelId: trimmedModel,
      displayName: trimmedModel,
      description: "Custom / user-tested model ID",
      support: result.ok ? "verified" : "unsupported",
      retrievedAt: now,
      testedAt: now,
      testedOk: result.ok,
      testedDetails: redactSecrets(result.details),
      isStale: false,
    },
    update: {
      support: result.ok ? "verified" : "unsupported",
      testedAt: now,
      testedOk: result.ok,
      testedDetails: redactSecrets(result.details),
    },
  });

  await recordLlmAudit(db, {
    provider,
    modelId: trimmedModel,
    stage: "test",
    usage: result.usage,
    status: result.ok ? "ok" : "error",
    errorCode: result.code,
    elapsedMs,
  });

  return {
    provider,
    modelId: trimmedModel,
    ok: result.ok,
    support: result.ok ? "verified" : "unsupported",
    code: result.code ?? null,
    details: redactSecrets(result.details),
    testedAt: now.toISOString(),
  };
}

export async function getRoleModelAssignments(db: PrismaClient) {
  await ensureSqlitePragmas(db);
  const rows = await db.roleModelAssignment.findMany();
  const byRole = new Map(rows.map((r) => [r.role as ModelRole, r]));

  return MODEL_ROLES.map((role) => {
    const row = byRole.get(role);
    return {
      role,
      provider: (row?.provider as ProviderId) ?? null,
      modelId: row?.modelId ?? null,
      parameters: row ? safeJsonParse<Record<string, unknown>>(row.parametersJson, {}) : {},
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  });
}

export async function setRoleModelAssignment(
  db: PrismaClient,
  input: {
    role: ModelRole;
    provider: ProviderId;
    modelId: string;
    parameters?: Record<string, unknown>;
  }
) {
  await ensureSqlitePragmas(db);
  const trimmedModel = input.modelId.trim();
  if (!trimmedModel) {
    throw new AppHttpError(400, "INVALID_MODEL_ID", "Model ID cannot be empty.");
  }

  // Warn / reject if explicitly known unsupported in cache
  const cached = await db.providerModelCache.findUnique({
    where: {
      provider_modelId: { provider: input.provider, modelId: trimmedModel },
    },
  });
  if (cached && cached.support === "unsupported") {
    throw new AppHttpError(
      422,
      "MODEL_NOT_GENERATION_CAPABLE",
      `Model "${trimmedModel}" is marked unsupported for text generation. Select a generation-capable model or run Test Selected Model.`
    );
  }

  await db.roleModelAssignment.upsert({
    where: { role: input.role },
    create: {
      role: input.role,
      provider: input.provider,
      modelId: trimmedModel,
      parametersJson: JSON.stringify(input.parameters ?? {}),
    },
    update: {
      provider: input.provider,
      modelId: trimmedModel,
      parametersJson: JSON.stringify(input.parameters ?? {}),
    },
  });

  return getRoleModelAssignments(db);
}

/**
 * Resolves model for an AI role using Spec §7.1 precedence:
 * explicitPerJob > configuredRoleDefault > lastVerifiedModel
 */
export async function resolveModelForRole(
  db: PrismaClient,
  role: ModelRole,
  explicit?: { provider: ProviderId; modelId: string }
): Promise<{ provider: ProviderId; modelId: string }> {
  if (explicit && explicit.modelId.trim()) {
    const cached = await db.providerModelCache.findUnique({
      where: {
        provider_modelId: {
          provider: explicit.provider,
          modelId: explicit.modelId.trim(),
        },
      },
    });
    if (cached && cached.support === "unsupported") {
      throw new AppHttpError(
        422,
        "MODEL_NOT_GENERATION_CAPABLE",
        `Model "${explicit.modelId}" is unsupported for structured generation.`
      );
    }
    return { provider: explicit.provider, modelId: explicit.modelId.trim() };
  }

  const assigned = await db.roleModelAssignment.findUnique({ where: { role } });
  if (assigned) {
    return {
      provider: assigned.provider as ProviderId,
      modelId: assigned.modelId,
    };
  }

  const lastVerified = await db.providerModelCache.findFirst({
    where: { support: "verified" },
    orderBy: { testedAt: "desc" },
  });
  if (lastVerified) {
    return {
      provider: lastVerified.provider as ProviderId,
      modelId: lastVerified.modelId,
    };
  }

  throw new AppHttpError(
    422,
    "NO_MODEL_SELECTED",
    `No model is configured for role "${role}". Refresh models and select a model in Settings > Models.`
  );
}

export async function getUsageSummary(db: PrismaClient) {
  await ensureSqlitePragmas(db);
  const [audits, pricing] = await Promise.all([
    db.llmCallAudit.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
    db.modelPriceCatalog.findMany({ orderBy: [{ provider: "asc" }, { modelId: "asc" }] }),
  ]);

  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalEstimatedCostUsd = 0;
  let hasUnknownPricing = false;

  for (const a of audits) {
    totalInputTokens += a.inputTokens ?? 0;
    totalOutputTokens += a.outputTokens ?? 0;
    if (a.pricingAvailable && a.estimatedCostUsd !== null) {
      totalEstimatedCostUsd += a.estimatedCostUsd;
    } else if (a.inputTokens || a.outputTokens) {
      hasUnknownPricing = true;
    }
  }

  return {
    totals: {
      calls: audits.length,
      totalInputTokens,
      totalOutputTokens,
      totalEstimatedCostUsd: Math.round(totalEstimatedCostUsd * 10000) / 10000,
      hasUnknownPricing,
      pricingNote: hasUnknownPricing
        ? "Some calls lack user-configured pricing — showing token usage only for those models."
        : "Estimated costs are calculated from your local editable price catalog.",
    },
    pricingCatalog: pricing.map((p) => ({
      id: p.id,
      provider: p.provider,
      modelId: p.modelId,
      inputPerMillionUsd: p.inputPerMillionUsd,
      outputPerMillionUsd: p.outputPerMillionUsd,
      sourceUrl: p.sourceUrl,
      fetchedAt: p.fetchedAt.toISOString(),
      isEstimate: p.isEstimate,
      notes: p.notes,
    })),
    recentAudits: audits.slice(0, 50).map((a) => ({
      id: a.id,
      jobId: a.jobId,
      provider: a.provider,
      modelId: a.modelId,
      stage: a.stage,
      inputTokens: a.inputTokens,
      outputTokens: a.outputTokens,
      estimatedCostUsd: a.estimatedCostUsd,
      pricingAvailable: a.pricingAvailable,
      status: a.status,
      errorCode: a.errorCode,
      elapsedMs: a.elapsedMs,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

export async function getAllProvidersOverview(db: PrismaClient, isUnlocked: boolean) {
  const statuses = await Promise.all(
    PROVIDER_IDS.map((p) => getProviderCredentialStatus(db, p, isUnlocked))
  );
  const models = await Promise.all(PROVIDER_IDS.map((p) => getCachedModels(db, p)));
  const roles = await getRoleModelAssignments(db);

  return {
    providers: statuses,
    modelsByProvider: Object.fromEntries(models.map((m) => [m.provider, m])),
    roles,
  };
}

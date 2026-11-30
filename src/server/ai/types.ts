export type ProviderId = "openai" | "gemini";
export type ModelRole = "generator" | "reviewer" | "tutor" | "repair";

export const PROVIDER_IDS: readonly ProviderId[] = ["openai", "gemini"];
export const MODEL_ROLES: readonly ModelRole[] = [
  "generator",
  "reviewer",
  "tutor",
  "repair",
];

export type LlmErrorCode =
  | "INVALID_KEY"
  | "PERMISSION_DENIED"
  | "MODEL_NOT_FOUND"
  | "MODEL_NOT_GENERATION_CAPABLE"
  | "BILLING_OR_QUOTA"
  | "RATE_LIMIT"
  | "TRANSIENT_PROVIDER_ERROR"
  | "NETWORK_TIMEOUT"
  | "SCHEMA_INVALID"
  | "SAFETY_REFUSAL"
  | "UNSUPPORTED_SCHEMA"
  | "UNSUPPORTED_ENDPOINT"
  | "CANCELLED"
  | "UNKNOWN";

export interface ModelInfo {
  provider: ProviderId;
  id: string;
  displayName: string;
  description?: string;
  support: "verified" | "listed" | "unknown" | "unsupported";
  supportedMethods?: string[];
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  discoveredAt: string;
}

export interface LlmUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  providerReportedCostUsd?: number;
}

export interface LlmProvider {
  id: ProviderId;
  testCredential(): Promise<{ ok: boolean; message: string; code?: LlmErrorCode }>;
  listModels(opts?: { forceRefresh?: boolean }): Promise<ModelInfo[]>;
  testModel(modelId: string): Promise<{
    ok: boolean;
    details: string;
    code?: LlmErrorCode;
    usage?: LlmUsage;
  }>;
  generateStructured<T>(args: {
    modelId: string;
    instructions: string;
    input: string;
    schemaName: string;
    schema: Record<string, unknown>;
    timeoutMs: number;
    jobId?: string;
    reasoningEffort?: "low" | "medium" | "high";
  }): Promise<{ data: T; usage: LlmUsage; requestId?: string }>;
}

export class ProviderApiError extends Error {
  public readonly code: LlmErrorCode;
  public readonly retryable: boolean;
  public readonly userGuidance: string;
  public readonly sanitizedDetail: string;
  public readonly retryAfterMs?: number;

  constructor(args: {
    code: LlmErrorCode;
    userGuidance: string;
    sanitizedDetail: string;
    retryable: boolean;
    retryAfterMs?: number;
  }) {
    super(args.userGuidance);
    this.name = "ProviderApiError";
    this.code = args.code;
    this.userGuidance = args.userGuidance;
    this.sanitizedDetail = args.sanitizedDetail;
    this.retryable = args.retryable;
    this.retryAfterMs = args.retryAfterMs;
  }
}

/**
 * Redacts potential API key strings from error messages before logging or returning to UI.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(/sk-[a-zA-Z0-9_-]{10,}/g, "[REDACTED_OPENAI_KEY]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_GEMINI_KEY]")
    .replace(/Bearer\s+[^\s"']+/gi, "Bearer [REDACTED]");
}

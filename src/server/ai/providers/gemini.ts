import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import {
  ProviderApiError,
  redactSecrets,
  type LlmProvider,
  type LlmUsage,
  type ModelInfo,
} from "@/server/ai/types";

function mapThinkingLevel(effort: "low" | "medium" | "high"): ThinkingLevel {
  switch (effort) {
    case "low":
      return ThinkingLevel.LOW;
    case "medium":
      return ThinkingLevel.MEDIUM;
    case "high":
      return ThinkingLevel.HIGH;
  }
}

function mapGeminiError(err: unknown): ProviderApiError {
  const status =
    (err as { status?: number; statusCode?: number })?.status ??
    (err as { statusCode?: number })?.statusCode;
  const rawMessage = redactSecrets(
    err instanceof Error ? err.message : String(err ?? "Unknown Gemini error")
  );
  const lower = rawMessage.toLowerCase();

  if (status === 401 || lower.includes("api_key_invalid") || lower.includes("api key not valid")) {
    return new ProviderApiError({
      code: "INVALID_KEY",
      userGuidance: "Google Gemini API key was rejected. Check or replace your key.",
      sanitizedDetail: rawMessage,
      retryable: false,
    });
  }
  if (status === 403 || lower.includes("permission_denied")) {
    return new ProviderApiError({
      code: "PERMISSION_DENIED",
      userGuidance: "Gemini key lacks permission for this model or endpoint (403).",
      sanitizedDetail: rawMessage,
      retryable: false,
    });
  }
  if (status === 404 || lower.includes("not found")) {
    return new ProviderApiError({
      code: "MODEL_NOT_FOUND",
      userGuidance: "Selected Gemini model was not found or is unsupported on this endpoint (404).",
      sanitizedDetail: rawMessage,
      retryable: false,
    });
  }
  if (status === 429 || lower.includes("resource_exhausted") || lower.includes("quota")) {
    if (lower.includes("quota") || lower.includes("billing")) {
      return new ProviderApiError({
        code: "BILLING_OR_QUOTA",
        userGuidance: "Gemini quota or billing limit reached. Check Google AI Studio quota.",
        sanitizedDetail: rawMessage,
        retryable: false,
      });
    }
    return new ProviderApiError({
      code: "RATE_LIMIT",
      userGuidance: "Gemini rate limit reached (429). Will back off and retry.",
      sanitizedDetail: rawMessage,
      retryable: true,
      retryAfterMs: 5000,
    });
  }
  if (status && status >= 500) {
    return new ProviderApiError({
      code: "TRANSIENT_PROVIDER_ERROR",
      userGuidance: `Gemini temporary server error (${status}). Safe to retry.`,
      sanitizedDetail: rawMessage,
      retryable: true,
    });
  }
  if (lower.includes("timeout") || lower.includes("abort")) {
    return new ProviderApiError({
      code: "NETWORK_TIMEOUT",
      userGuidance: "Gemini request timed out. Check internet connectivity or retry.",
      sanitizedDetail: rawMessage,
      retryable: true,
    });
  }
  if (lower.includes("safety") || lower.includes("blocked")) {
    return new ProviderApiError({
      code: "SAFETY_REFUSAL",
      userGuidance: "Gemini blocked output due to a safety filter.",
      sanitizedDetail: rawMessage,
      retryable: false,
    });
  }

  return new ProviderApiError({
    code: "UNKNOWN",
    userGuidance: `Gemini request failed: ${rawMessage}`,
    sanitizedDetail: rawMessage,
    retryable: false,
  });
}

function normalizeGeminiModelId(name: string): string {
  return name.startsWith("models/") ? name.slice("models/".length) : name;
}

export function createGeminiProvider(apiKey: string): LlmProvider {
  const ai = new GoogleGenAI({ apiKey });

  return {
    id: "gemini",

    async testCredential() {
      try {
        const pager = await ai.models.list({ config: { pageSize: 5 } });
        // Iterate at most 1 item to validate credentials cleanly
        for await (const _model of pager) {
          break;
        }
        return { ok: true, message: "Google Gemini API key verified successfully." };
      } catch (err) {
        const mapped = mapGeminiError(err);
        return { ok: false, message: mapped.userGuidance, code: mapped.code };
      }
    },

    async listModels() {
      try {
        const discoveredAt = new Date().toISOString();
        const models: ModelInfo[] = [];
        const pager = await ai.models.list({ config: { pageSize: 100 } });

        for await (const model of pager) {
          const rawName = model.name ?? "";
          if (!rawName) continue;
          const id = normalizeGeminiModelId(rawName);
          const supportedActions = model.supportedActions ?? [];
          const supportsGenerate =
            supportedActions.length === 0 ||
            supportedActions.includes("generateContent");

          models.push({
            provider: "gemini",
            id,
            displayName: model.displayName ?? id,
            description: model.description ?? undefined,
            support: supportsGenerate ? "listed" : "unsupported",
            supportedMethods: supportedActions,
            inputTokenLimit: model.inputTokenLimit ?? undefined,
            outputTokenLimit: model.outputTokenLimit ?? undefined,
            discoveredAt,
          });
        }

        return models.sort((a, b) => a.id.localeCompare(b.id));
      } catch (err) {
        throw mapGeminiError(err);
      }
    },

    async testModel(modelId: string) {
      try {
        const res = await this.generateStructured<{ ok: boolean }>({
          modelId,
          instructions: "Return JSON matching the schema with ok: true.",
          input: "Capability check.",
          schemaName: "capability_check",
          schema: {
            type: "object",
            properties: { ok: { type: "boolean" } },
            required: ["ok"],
          },
          timeoutMs: 20000,
        });
        if (res.data && typeof res.data.ok === "boolean") {
          return {
            ok: true,
            details: `Model ${modelId} verified for structured JSON output via Google GenAI SDK (generateContent).`,
            usage: res.usage,
          };
        }
        return {
          ok: false,
          code: "SCHEMA_INVALID",
          details: `Model ${modelId} returned unexpected structure.`,
        };
      } catch (err) {
        const mapped = err instanceof ProviderApiError ? err : mapGeminiError(err);
        return {
          ok: false,
          code: mapped.code,
          details: mapped.userGuidance,
        };
      }
    },

    async generateStructured<T>(args: {
      modelId: string;
      instructions: string;
      input: string;
      schemaName: string;
      schema: Record<string, unknown>;
      timeoutMs: number;
      reasoningEffort?: "low" | "medium" | "high";
    }): Promise<{ data: T; usage: LlmUsage; requestId?: string }> {
      try {
        const baseConfig = {
          systemInstruction: args.instructions,
          responseMimeType: "application/json",
          responseJsonSchema: args.schema,
        };

        let response;
        if (args.reasoningEffort) {
          try {
            response = await ai.models.generateContent({
              model: args.modelId,
              contents: args.input,
              config: {
                ...baseConfig,
                thinkingConfig: {
                  thinkingLevel: mapThinkingLevel(args.reasoningEffort),
                },
                abortSignal: AbortSignal.timeout(args.timeoutMs),
              },
            });
          } catch (err) {
            const status =
              (err as { status?: number; statusCode?: number })?.status ??
              (err as { statusCode?: number })?.statusCode;
            const msg = String(err instanceof Error ? err.message : err).toLowerCase();
            if (status === 400 && (msg.includes("thinking") || msg.includes("budget"))) {
              response = await ai.models.generateContent({
                model: args.modelId,
                contents: args.input,
                config: {
                  ...baseConfig,
                  abortSignal: AbortSignal.timeout(args.timeoutMs),
                },
              });
            } else {
              throw err;
            }
          }
        } else {
          response = await ai.models.generateContent({
            model: args.modelId,
            contents: args.input,
            config: {
              ...baseConfig,
              abortSignal: AbortSignal.timeout(args.timeoutMs),
            },
          });
        }

        const rawText = response.text;
        if (!rawText) {
          throw new ProviderApiError({
            code: "SCHEMA_INVALID",
            userGuidance: "Gemini returned an empty response.",
            sanitizedDetail: "Empty response text",
            retryable: true,
          });
        }

        let parsed: T;
        try {
          parsed = JSON.parse(rawText) as T;
        } catch {
          throw new ProviderApiError({
            code: "SCHEMA_INVALID",
            userGuidance: "Gemini response was not valid JSON.",
            sanitizedDetail: "JSON.parse failed",
            retryable: true,
          });
        }

        const usage: LlmUsage = {
          inputTokens: response.usageMetadata?.promptTokenCount ?? undefined,
          outputTokens: response.usageMetadata?.candidatesTokenCount ?? undefined,
          cachedInputTokens: response.usageMetadata?.cachedContentTokenCount ?? undefined,
        };

        return { data: parsed, usage };
      } catch (err) {
        if (err instanceof ProviderApiError) throw err;
        throw mapGeminiError(err);
      }
    },
  };
}

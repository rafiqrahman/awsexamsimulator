import OpenAI from "openai";
import {
  ProviderApiError,
  redactSecrets,
  type LlmProvider,
  type LlmUsage,
  type ModelInfo,
} from "@/server/ai/types";

const NON_GENERATION_PREFIXES = [
  "text-embedding",
  "embedding",
  "whisper",
  "tts-",
  "dall-e",
  "omni-moderation",
  "text-moderation",
  "babbage",
  "davinci",
  "gpt-image",
  "sora",
];

function classifyOpenAiModelSupport(id: string): ModelInfo["support"] {
  const lower = id.toLowerCase();
  if (NON_GENERATION_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return "unsupported";
  }
  if (lower.includes("realtime") || lower.includes("audio") || lower.includes("transcribe")) {
    return "unsupported";
  }
  return "listed";
}

function mapOpenAiError(err: unknown): ProviderApiError {
  const status = (err as { status?: number })?.status;
  const rawMessage = redactSecrets(
    err instanceof Error ? err.message : String(err ?? "Unknown OpenAI error")
  );

  if (status === 401) {
    return new ProviderApiError({
      code: "INVALID_KEY",
      userGuidance: "OpenAI API key was rejected (401). Check or replace the key.",
      sanitizedDetail: rawMessage,
      retryable: false,
    });
  }
  if (status === 403) {
    return new ProviderApiError({
      code: "PERMISSION_DENIED",
      userGuidance: "OpenAI key lacks permission for this endpoint or model (403).",
      sanitizedDetail: rawMessage,
      retryable: false,
    });
  }
  if (status === 404) {
    return new ProviderApiError({
      code: "MODEL_NOT_FOUND",
      userGuidance: "Selected OpenAI model was not found or is unavailable for your key (404).",
      sanitizedDetail: rawMessage,
      retryable: false,
    });
  }
  if (status === 429) {
    const lower = rawMessage.toLowerCase();
    if (lower.includes("quota") || lower.includes("billing")) {
      return new ProviderApiError({
        code: "BILLING_OR_QUOTA",
        userGuidance: "OpenAI billing or quota limit reached (429). Check your OpenAI billing settings.",
        sanitizedDetail: rawMessage,
        retryable: false,
      });
    }
    return new ProviderApiError({
      code: "RATE_LIMIT",
      userGuidance: "OpenAI rate limit reached (429). Will back off and retry.",
      sanitizedDetail: rawMessage,
      retryable: true,
      retryAfterMs: 5000,
    });
  }
  if (status && status >= 500) {
    return new ProviderApiError({
      code: "TRANSIENT_PROVIDER_ERROR",
      userGuidance: `OpenAI temporary server error (${status}). Safe to retry.`,
      sanitizedDetail: rawMessage,
      retryable: true,
    });
  }
  if (rawMessage.toLowerCase().includes("timeout") || rawMessage.toLowerCase().includes("abort")) {
    return new ProviderApiError({
      code: "NETWORK_TIMEOUT",
      userGuidance: "OpenAI request timed out. Check internet connectivity or retry.",
      sanitizedDetail: rawMessage,
      retryable: true,
    });
  }
  if (status === 400 && rawMessage.toLowerCase().includes("schema")) {
    return new ProviderApiError({
      code: "UNSUPPORTED_SCHEMA",
      userGuidance: "Selected OpenAI model rejected the structured output JSON schema.",
      sanitizedDetail: rawMessage,
      retryable: false,
    });
  }

  return new ProviderApiError({
    code: "UNKNOWN",
    userGuidance: `OpenAI request failed: ${rawMessage}`,
    sanitizedDetail: rawMessage,
    retryable: false,
  });
}

export function createOpenAiProvider(apiKey: string): LlmProvider {
  const client = new OpenAI({
    apiKey,
    maxRetries: 0, // Retries managed explicitly by our durable job queue
  });

  return {
    id: "openai",

    async testCredential() {
      try {
        await client.models.list({ timeout: 15000 });
        return { ok: true, message: "OpenAI API key verified successfully." };
      } catch (err) {
        const mapped = mapOpenAiError(err);
        return { ok: false, message: mapped.userGuidance, code: mapped.code };
      }
    },

    async listModels() {
      try {
        const discoveredAt = new Date().toISOString();
        const models: ModelInfo[] = [];
        const list = await client.models.list({ timeout: 20000 });
        for await (const model of list) {
          models.push({
            provider: "openai",
            id: model.id,
            displayName: model.id,
            description: model.owned_by ? `Owner: ${model.owned_by}` : undefined,
            support: classifyOpenAiModelSupport(model.id),
            discoveredAt,
          });
        }
        return models.sort((a, b) => a.id.localeCompare(b.id));
      } catch (err) {
        throw mapOpenAiError(err);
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
            additionalProperties: false,
          },
          timeoutMs: 20000,
        });
        if (res.data && typeof res.data.ok === "boolean") {
          return {
            ok: true,
            details: `Model ${modelId} verified for structured JSON output via OpenAI Responses API.`,
            usage: res.usage,
          };
        }
        return {
          ok: false,
          code: "SCHEMA_INVALID",
          details: `Model ${modelId} returned unexpected structure.`,
        };
      } catch (err) {
        const mapped = err instanceof ProviderApiError ? err : mapOpenAiError(err);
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
        const baseRequest = {
          model: args.modelId,
          instructions: args.instructions,
          input: args.input,
          text: {
            format: {
              type: "json_schema" as const,
              name: args.schemaName,
              strict: true,
              schema: args.schema,
            },
          },
        };

        let response;
        if (args.reasoningEffort) {
          try {
            response = await client.responses.create(
              {
                ...baseRequest,
                reasoning: { effort: args.reasoningEffort },
              },
              { timeout: args.timeoutMs }
            );
          } catch (err) {
            const status = (err as { status?: number })?.status;
            const msg = String(err instanceof Error ? err.message : err).toLowerCase();
            if (status === 400 && msg.includes("reasoning")) {
              response = await client.responses.create(baseRequest, {
                timeout: args.timeoutMs,
              });
            } else {
              throw err;
            }
          }
        } else {
          response = await client.responses.create(baseRequest, {
            timeout: args.timeoutMs,
          });
        }

        const rawText = response.output_text;
        if (!rawText) {
          throw new ProviderApiError({
            code: "SCHEMA_INVALID",
            userGuidance: "OpenAI returned an empty response.",
            sanitizedDetail: "Empty output_text",
            retryable: true,
          });
        }

        let parsed: T;
        try {
          parsed = JSON.parse(rawText) as T;
        } catch {
          throw new ProviderApiError({
            code: "SCHEMA_INVALID",
            userGuidance: "OpenAI response was not valid JSON.",
            sanitizedDetail: "JSON.parse failed",
            retryable: true,
          });
        }

        const usage: LlmUsage = {
          inputTokens: response.usage?.input_tokens,
          outputTokens: response.usage?.output_tokens,
          cachedInputTokens: response.usage?.input_tokens_details?.cached_tokens,
        };

        return {
          data: parsed,
          usage,
          requestId: response._request_id ?? undefined,
        };
      } catch (err) {
        if (err instanceof ProviderApiError) throw err;
        throw mapOpenAiError(err);
      }
    },
  };
}

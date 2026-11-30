import { createGeminiProvider } from "@/server/ai/providers/gemini";
import { createOpenAiProvider } from "@/server/ai/providers/openai";
import type { LlmProvider, ProviderId } from "@/server/ai/types";

type ProviderFactory = (provider: ProviderId, apiKey: string) => LlmProvider;

const globalRegistry = globalThis as unknown as {
  __saaCustomProviderFactory?: ProviderFactory;
};

/**
 * Allows deterministic mocked providers in unit/integration/E2E tests without real network calls.
 */
export function setCustomProviderFactory(factory: ProviderFactory | undefined): void {
  globalRegistry.__saaCustomProviderFactory = factory;
}

export function getProviderAdapter(provider: ProviderId, apiKey: string): LlmProvider {
  if (globalRegistry.__saaCustomProviderFactory) {
    return globalRegistry.__saaCustomProviderFactory(provider, apiKey);
  }
  if (process.env.MOCK_LLM_PROVIDERS === "true") {
    return createBuiltInMockProvider(provider, apiKey);
  }
  if (provider === "openai") {
    return createOpenAiProvider(apiKey);
  }
  return createGeminiProvider(apiKey);
}

/**
 * Deterministic mock provider activated ONLY when MOCK_LLM_PROVIDERS=true (Playwright E2E tests).
 */
function createBuiltInMockProvider(provider: ProviderId, apiKey: string): LlmProvider {
  const isInvalidKey = apiKey.toLowerCase().includes("invalid");

  return {
    id: provider,
    async testCredential() {
      if (isInvalidKey) {
        return { ok: false, code: "INVALID_KEY", message: `${provider} mock key rejected.` };
      }
      return { ok: true, message: `${provider} mock credential verified.` };
    },
    async listModels() {
      if (isInvalidKey) {
        throw new Error("Mock invalid key");
      }
      const now = new Date().toISOString();
      if (provider === "openai") {
        return [
          {
            provider: "openai",
            id: "mock-openai-reasoning",
            displayName: "mock-openai-reasoning",
            description: "Owner: openai (E2E mock)",
            support: "listed",
            discoveredAt: now,
          },
          {
            provider: "openai",
            id: "mock-openai-fast",
            displayName: "mock-openai-fast",
            description: "Owner: openai (E2E mock)",
            support: "listed",
            discoveredAt: now,
          },
          {
            provider: "openai",
            id: "text-embedding-3-small",
            displayName: "text-embedding-3-small",
            description: "Embedding only (unsupported for generation)",
            support: "unsupported",
            discoveredAt: now,
          },
        ];
      }
      return [
        {
          provider: "gemini",
          id: "mock-gemini-pro",
          displayName: "Mock Gemini Pro (E2E)",
          description: "Supports generateContent (E2E mock)",
          support: "listed",
          supportedMethods: ["generateContent"],
          inputTokenLimit: 1000000,
          outputTokenLimit: 8192,
          discoveredAt: now,
        },
        {
          provider: "gemini",
          id: "mock-gemini-flash",
          displayName: "Mock Gemini Flash (E2E)",
          description: "Supports generateContent (E2E mock)",
          support: "listed",
          supportedMethods: ["generateContent"],
          inputTokenLimit: 1000000,
          outputTokenLimit: 8192,
          discoveredAt: now,
        },
      ];
    },
    async testModel(modelId: string) {
      if (modelId.includes("embedding") || modelId.includes("unsupported")) {
        return {
          ok: false,
          code: "MODEL_NOT_GENERATION_CAPABLE",
          details: `Model ${modelId} is not generation-capable.`,
        };
      }
      return {
        ok: true,
        details: `Mock model ${modelId} verified for structured JSON output.`,
        usage: { inputTokens: 25, outputTokens: 8 },
      };
    },
    async generateStructured<T>(args: {
      modelId: string;
      schemaName: string;
      input: string;
    }) {
      if (args.schemaName === "independent_review_blind") {
        return {
          data: {
            proposedCorrectOptionIds: ["opt-1"],
            confidence: "high",
            reasoningSummary: "Option 1 satisfies all stated AWS constraints.",
            ambiguityRisk: "low",
          } as unknown as T,
          usage: { inputTokens: 420, outputTokens: 110 },
        };
      }
      if (args.schemaName === "independent_review_compare") {
        return {
          data: {
            agreement: true,
            criticalErrors: [],
            sourceConcerns: [],
            ambiguityRisk: "low",
            recommendation: "technically_checked",
            notes: "Blind solve matched author answer and per-option rationales are sound.",
          } as unknown as T,
          usage: { inputTokens: 510, outputTokens: 130 },
        };
      }
      if (args.schemaName === "socratic_tutor") {
        return {
          data: {
            guidance:
              "Focus on the dominant constraint in the stem: compare operational overhead and failover guarantees across the options.",
            followUpQuestion:
              "How would your choice change if the workload only needed read scaling instead of automatic write failover?",
            citedPrinciple: "Match managed AWS capabilities directly to the stated RTO/RPO and ops requirements.",
          } as unknown as T,
          usage: { inputTokens: 300, outputTokens: 95 },
        };
      }

      // Default: generated SAA-C03 draft item
      const domainMatch = args.input.match(/Domain:\s*(D[1-4])/);
      const taskMatch = args.input.match(/Task:\s*(\d+\.\d+)/);
      const domainId = (domainMatch?.[1] ?? "D1") as "D1" | "D2" | "D3" | "D4";
      const taskId = taskMatch?.[1] ?? (domainId === "D1" ? "1.1" : domainId === "D2" ? "2.1" : domainId === "D3" ? "3.1" : "4.1");

      return {
        data: {
          domainId,
          taskId,
          difficulty: "medium",
          type: "single",
          selectionCount: 1,
          stem: `A financial platform on AWS (${provider}/${args.modelId} draft for Task ${taskId}) requires a managed architecture that satisfies least operational overhead and strict resilience constraints across Availability Zones. Which solution meets these requirements?`,
          options: [
            {
              id: "opt-1",
              text: "Use the AWS-managed Multi-AZ control plane with least-privilege IAM roles and automated failover.",
              explanation:
                "Correct: directly satisfies resilience and minimal operational overhead using managed AWS capabilities.",
            },
            {
              id: "opt-2",
              text: "Deploy a single unmanaged EC2 instance with manual nightly backup scripts.",
              explanation:
                "Incorrect: introduces a single point of failure and high operational overhead.",
            },
            {
              id: "opt-3",
              text: "Expose internal resources publicly with static IAM user credentials embedded in code.",
              explanation: "Incorrect: violates AWS least-privilege security controls.",
            },
            {
              id: "opt-4",
              text: "Route all internal service traffic out through the public internet and a single NAT instance.",
              explanation:
                "Incorrect: adds unnecessary egress charges, latency, and a single point of failure.",
            },
          ],
          correctOptionIds: ["opt-1"],
          winningRationale:
            "Managed Multi-AZ AWS capabilities with IAM roles satisfy resilience, security, and minimal operational overhead simultaneously.",
          decidingRule:
            "Prefer managed Multi-AZ services and IAM roles over self-managed single-instance designs and static keys.",
          awsServices: ["IAM", "Amazon RDS", "Amazon VPC"],
          requirementTags: ["minimal-ops", "high-availability"],
          misconceptionTags: ["single-az-vs-multi-az"],
          evidence: [
            {
              sourceTitle: `AWS SAA-C03 Domain ${domainId} Official Guide`,
              url: `https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/solutions-architect-associate-03-domain${domainId.slice(1)}.html`,
              relevantFact: `Aligns with official SAA-C03 Task ${taskId} requirements.`,
            },
          ],
          requiresSourceVerification: true,
        } as unknown as T,
        usage: { inputTokens: 650, outputTokens: 320 },
      };
    },
  };
}

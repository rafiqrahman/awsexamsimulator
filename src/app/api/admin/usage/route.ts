import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { getUsageSummary } from "@/server/ai/service";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import { requireAdminUnlocked } from "@/server/secrets/session";

export const dynamic = "force-dynamic";

const PriceCatalogEntrySchema = z.object({
  provider: z.enum(["openai", "gemini"]),
  modelId: z.string().min(1).max(200),
  inputPerMillionUsd: z.number().min(0),
  outputPerMillionUsd: z.number().min(0),
  sourceUrl: z.string().url().optional(),
  notes: z.string().max(500).optional(),
});

export async function GET() {
  try {
    const summary = await getUsageSummary(prisma);
    return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    requireAdminUnlocked(request);
    const body = await request.json();
    const parsed = PriceCatalogEntrySchema.parse(body);

    const saved = await prisma.modelPriceCatalog.upsert({
      where: {
        provider_modelId: {
          provider: parsed.provider,
          modelId: parsed.modelId,
        },
      },
      create: {
        provider: parsed.provider,
        modelId: parsed.modelId,
        inputPerMillionUsd: parsed.inputPerMillionUsd,
        outputPerMillionUsd: parsed.outputPerMillionUsd,
        sourceUrl: parsed.sourceUrl ?? null,
        notes: parsed.notes ?? null,
        isEstimate: true,
        fetchedAt: new Date(),
      },
      update: {
        inputPerMillionUsd: parsed.inputPerMillionUsd,
        outputPerMillionUsd: parsed.outputPerMillionUsd,
        sourceUrl: parsed.sourceUrl ?? null,
        notes: parsed.notes ?? null,
        isEstimate: true,
        fetchedAt: new Date(),
      },
    });

    return NextResponse.json(saved, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

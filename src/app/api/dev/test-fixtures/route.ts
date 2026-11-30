import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { getBankSummary } from "@/server/exam/service";
import {
  clearSyntheticTestFixtures,
  seedSyntheticTestFixtures,
} from "@/server/fixtures/synthetic-bank";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

const ActionSchema = z.object({
  action: z.enum(["seed", "clear"]),
});

/**
 * Local-only helper to seed or clear NON-PRODUCTION synthetic test fixtures for M1 engine testing.
 * Never alters real production bank items (isTestFixture = false).
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await request.json();
    const { action } = ActionSchema.parse(body);

    if (action === "seed") {
      const outcome = await seedSyntheticTestFixtures(prisma);
      const bank = await getBankSummary(prisma);
      return NextResponse.json(
        {
          action: "seed",
          isTestFixtureOnly: true,
          notice:
            "Synthetic test fixtures are for M1 exam engine testing ONLY and are never counted as verified AWS production questions.",
          ...outcome,
          bank,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const removed = await clearSyntheticTestFixtures(prisma);
    const bank = await getBankSummary(prisma);
    return NextResponse.json(
      {
        action: "clear",
        removed,
        bank,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

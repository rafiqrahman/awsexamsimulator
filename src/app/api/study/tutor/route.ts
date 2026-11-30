import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import {
  getUnlockedMasterKeyByToken,
  parseCookieToken,
} from "@/server/secrets/session";
import { getGuidedTutorGuidance } from "@/server/study/service";

export const dynamic = "force-dynamic";

const TutorRequestSchema = z.object({
  questionVersionId: z.string().min(1),
  selectedOptionIds: z.array(z.string()).default([]),
  userReasoning: z.string().max(1500).optional(),
  stage: z.enum(["hint", "explain"]).default("hint"),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await request.json();
    const parsed = TutorRequestSchema.parse(body);
    const token = parseCookieToken(request);
    const masterKey = token ? getUnlockedMasterKeyByToken(token) : null;

    const guidance = await getGuidedTutorGuidance(prisma, parsed, masterKey);
    return NextResponse.json(guidance, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

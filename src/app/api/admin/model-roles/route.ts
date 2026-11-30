import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { getRoleModelAssignments, setRoleModelAssignment } from "@/server/ai/service";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import { requireAdminUnlocked } from "@/server/secrets/session";

export const dynamic = "force-dynamic";

const PatchRoleSchema = z.object({
  role: z.enum(["generator", "reviewer", "tutor", "repair"]),
  provider: z.enum(["openai", "gemini"]),
  modelId: z.string().min(1).max(200),
  parameters: z.record(z.string(), z.unknown()).optional(),
});

export async function GET() {
  try {
    const roles = await getRoleModelAssignments(prisma);
    return NextResponse.json({ roles }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    requireAdminUnlocked(request);
    const body = await request.json();
    const parsed = PatchRoleSchema.parse(body);
    const roles = await setRoleModelAssignment(prisma, parsed);
    return NextResponse.json({ roles }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}

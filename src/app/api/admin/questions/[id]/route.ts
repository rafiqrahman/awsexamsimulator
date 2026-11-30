import { NextResponse } from "next/server";
import { z } from "zod";
import { EvidenceSchema, QuestionVersionContentSchema } from "@/lib/schemas/question";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import {
  createNewQuestionVersion,
  getAdminQuestionDetail,
} from "@/server/questions/service";

export const dynamic = "force-dynamic";

const UpdateQuestionSchema = z.object({
  content: QuestionVersionContentSchema,
  evidences: z.array(EvidenceSchema).default([]),
  notes: z.string().max(500).optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const detail = await getAdminQuestionDetail(prisma, id);
    return NextResponse.json(detail, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(request);
    const { id } = await context.params;
    const body = await request.json();
    const parsed = UpdateQuestionSchema.parse(body);
    const updated = await createNewQuestionVersion(prisma, id, parsed);
    return NextResponse.json(updated, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

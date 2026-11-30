import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import {
  listSources,
  SourceDocumentInputSchema,
  upsertSourceDocument,
} from "@/server/questions/service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const sources = await listSources(prisma);
    return NextResponse.json({ sources }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await request.json();
    const parsed = SourceDocumentInputSchema.parse(body);
    const saved = await upsertSourceDocument(prisma, parsed);
    return NextResponse.json(saved, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

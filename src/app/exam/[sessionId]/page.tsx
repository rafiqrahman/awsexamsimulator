import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/server/db/client";
import { getExamSessionForLearner } from "@/server/exam/service";
import { AppHttpError } from "@/server/http/errors";
import { ExamWorkspace } from "@/components/exam/exam-workspace";

export const dynamic = "force-dynamic";

export default async function ActiveExamPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;

  let session;
  try {
    session = await getExamSessionForLearner(prisma, sessionId);
  } catch (err) {
    if (err instanceof AppHttpError && err.status === 404) {
      notFound();
    }
    throw err;
  }

  if (session.status === "READY" || session.status === "CREATED") {
    redirect(`/exam/${session.id}/instructions`);
  }
  if (session.status === "SUBMITTED" || session.status === "TIMED_OUT") {
    redirect(`/exam/${session.id}/results`);
  }

  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-600">Loading exam...</div>}>
      <ExamWorkspace initialSession={session} />
    </Suspense>
  );
}

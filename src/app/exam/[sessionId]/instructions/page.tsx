import { notFound, redirect } from "next/navigation";
import { prisma } from "@/server/db/client";
import { getExamSessionForLearner } from "@/server/exam/service";
import { AppHttpError } from "@/server/http/errors";
import { AppShell } from "@/components/layout/app-shell";
import { ExamInstructionsClient } from "@/components/exam/exam-instructions-client";

export const dynamic = "force-dynamic";

export default async function ExamInstructionsPage({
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

  if (session.status === "IN_PROGRESS") {
    redirect(`/exam/${session.id}`);
  }
  if (session.status === "SUBMITTED" || session.status === "TIMED_OUT") {
    redirect(`/exam/${session.id}/results`);
  }

  return (
    <AppShell>
      <ExamInstructionsClient session={session} />
    </AppShell>
  );
}

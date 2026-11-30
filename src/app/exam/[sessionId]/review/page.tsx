import { notFound, redirect } from "next/navigation";
import { prisma } from "@/server/db/client";
import { getExamSessionForLearner } from "@/server/exam/service";
import { AppHttpError } from "@/server/http/errors";
import { ExamReviewScreen } from "@/components/exam/exam-review-screen";

export const dynamic = "force-dynamic";

export default async function ExamPreSubmitReviewPage({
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

  return <ExamReviewScreen initialSession={session} />;
}

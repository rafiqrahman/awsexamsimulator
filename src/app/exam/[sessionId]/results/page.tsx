import { notFound, redirect } from "next/navigation";
import { prisma } from "@/server/db/client";
import { getExamReview } from "@/server/exam/service";
import { AppHttpError } from "@/server/http/errors";
import { AppShell } from "@/components/layout/app-shell";
import { ExamResultsView } from "@/components/exam/exam-results-view";

export const dynamic = "force-dynamic";

export default async function ExamResultsPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;

  let data;
  try {
    data = await getExamReview(prisma, sessionId);
  } catch (err) {
    if (err instanceof AppHttpError) {
      if (err.status === 404) notFound();
      if (err.code === "EXAM_NOT_FINALIZED") {
        redirect(`/exam/${sessionId}`);
      }
    }
    throw err;
  }

  return (
    <AppShell>
      <ExamResultsView result={data.result} items={data.items} />
    </AppShell>
  );
}

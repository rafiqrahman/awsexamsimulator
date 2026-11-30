import { notFound } from "next/navigation";
import { prisma } from "@/server/db/client";
import { AppHttpError } from "@/server/http/errors";
import { getAdminQuestionDetail } from "@/server/questions/service";
import { AppShell } from "@/components/layout/app-shell";
import { QuestionDetailClient } from "@/components/admin/question-detail-client";

export const dynamic = "force-dynamic";

export default async function AdminQuestionDetailPage({
  params,
}: {
  params: Promise<{ questionId: string }>;
}) {
  const { questionId } = await params;

  let detail;
  try {
    detail = await getAdminQuestionDetail(prisma, questionId);
  } catch (err) {
    if (err instanceof AppHttpError && err.status === 404) notFound();
    throw err;
  }

  return (
    <AppShell>
      <QuestionDetailClient initialDetail={detail} />
    </AppShell>
  );
}

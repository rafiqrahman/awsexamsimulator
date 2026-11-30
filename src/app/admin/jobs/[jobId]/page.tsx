import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/server/db/client";
import { AppHttpError } from "@/server/http/errors";
import { getGenerationJobDetail } from "@/server/jobs/generation-worker";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function AdminJobDetailPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const { jobId } = await params;

  let job;
  try {
    job = await getGenerationJobDetail(prisma, jobId);
  } catch (err) {
    if (err instanceof AppHttpError && err.status === 404) notFound();
    throw err;
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <Link
            href="/admin/generate"
            className="text-xs text-blue-700 underline dark:text-blue-400"
          >
            ← Back to Batch Generation
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold">Generation Job {job.id}</h1>
            <Badge
              variant={
                job.status === "COMPLETED"
                  ? "success"
                  : job.status === "FAILED" || job.status === "CANCELLED"
                    ? "danger"
                    : "warning"
              }
            >
              {job.status}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Valid: {job.validCount}/{job.requestedCount} • Checked: {job.checkedCount} • Failed:{" "}
            {job.failedCount} • Tokens: {job.totalInputTokens.toLocaleString()} in /{" "}
            {job.totalOutputTokens.toLocaleString()} out
          </p>
          {job.errorMessage && (
            <p className="mt-2 rounded border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              {job.errorMessage}
            </p>
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Generated Draft Items</CardTitle>
            <CardDescription>
              Inspect each generated draft and approve manually before exam inclusion.
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
            {job.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">Item #{item.itemIndex + 1}</span>
                    <Badge variant="outline">
                      {item.domainId} • Task {item.taskId} • {item.questionType}
                    </Badge>
                    <Badge
                      variant={
                        item.status === "CHECKED"
                          ? "success"
                          : item.status === "FAILED"
                            ? "danger"
                            : "secondary"
                      }
                    >
                      {item.status}
                    </Badge>
                  </div>
                  {item.errorMessage && (
                    <p className="text-xs text-red-700 dark:text-red-400">
                      [{item.errorCode}] {item.errorMessage}
                    </p>
                  )}
                </div>

                {item.draftQuestionId && (
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/admin/questions/${item.draftQuestionId}`}>
                      Review Draft
                    </Link>
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}

import Link from "next/link";
import { prisma } from "@/server/db/client";
import { listExamHistory } from "@/server/exam/service";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function ResultsHistoryPage() {
  const sessions = await listExamHistory(prisma);

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Assessment History</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              All local exam attempts with reproducible version-locked results and explanations.
            </p>
          </div>
          <Button asChild>
            <Link href="/exam/setup">Start New Session</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sessions ({sessions.length})</CardTitle>
            <CardDescription>
              Raw all-question scores are primary; simulated 50-item scored percentages exclude
              the 15 hidden pilot questions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {sessions.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No exam sessions recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 px-3">Mode</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3 text-right">All-Item Raw</th>
                      <th className="py-2 px-3 text-right">Simulated Scored</th>
                      <th className="py-2 pl-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sessions.map((s) => {
                      const finished = s.status === "SUBMITTED" || s.status === "TIMED_OUT";
                      return (
                        <tr key={s.id}>
                          <td className="py-2.5 pr-3">
                            {new Date(s.submittedAt ?? s.createdAt).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="font-medium">{s.mode}</span>
                            {s.useTestFixtures && (
                              <Badge variant="outline" className="ml-2">
                                Synthetic Fixtures
                              </Badge>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <Badge
                              variant={
                                s.status === "SUBMITTED"
                                  ? "success"
                                  : s.status === "TIMED_OUT"
                                    ? "warning"
                                    : "secondary"
                              }
                            >
                              {s.status}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3 text-right font-medium">
                            {finished && s.rawPercentAll !== null
                              ? `${s.rawCorrectAll}/${s.rawTotalAll} (${s.rawPercentAll.toFixed(1)}%)`
                              : "—"}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                            {finished && s.simulatedScoredPercent !== null
                              ? `${s.simulatedScoredCorrect}/${s.simulatedScoredTotal} (${s.simulatedScoredPercent.toFixed(1)}%)`
                              : "—"}
                          </td>
                          <td className="py-2.5 pl-3 text-right">
                            <Button asChild variant="outline" size="sm">
                              <Link
                                href={
                                  finished
                                    ? `/exam/${s.id}/results`
                                    : s.status === "IN_PROGRESS"
                                      ? `/exam/${s.id}`
                                      : `/exam/${s.id}/instructions`
                                }
                              >
                                {finished ? "View Results" : "Resume"}
                              </Link>
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}

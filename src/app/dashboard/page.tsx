import Link from "next/link";
import { ArrowRight, CheckCircle2, ClipboardCheck, FlaskConical, Info } from "lucide-react";
import {
  DOMAIN_IDS,
  DOMAINS,
  EXAM_GUIDE_METADATA,
  FULL_EXAM_QUOTAS,
} from "@/lib/exam/blueprint";
import { prisma } from "@/server/db/client";
import { getBankSummary, listExamHistory } from "@/server/exam/service";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const [bank, history] = await Promise.all([
    getBankSummary(prisma),
    listExamHistory(prisma),
  ]);

  const activeSessions = history.filter(
    (s) => s.status === "IN_PROGRESS" || s.status === "READY"
  );
  const completedSessions = history.filter(
    (s) => s.status === "SUBMITTED" || s.status === "TIMED_OUT"
  );

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              AWS SAA-C03 Readiness Dashboard
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Independent local practice simulator aligned to Exam Guide Revision{" "}
              <strong>{EXAM_GUIDE_METADATA.guideRevision}</strong> (
              {EXAM_GUIDE_METADATA.publishedDate}).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild>
              <Link href="/exam/setup">
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                Configure Mock Exam
              </Link>
            </Button>
          </div>
        </div>

        {/* Active Session Resume Banner */}
        {activeSessions.length > 0 && (
          <Card className="border-[#1e3a5f] bg-[#e0eaf5]/40 dark:border-blue-700 dark:bg-blue-950/30">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Active Exam Session</CardTitle>
              <CardDescription>
                You have an unfinished session. The server timer continues running for active
                exams.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {activeSessions.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold">
                      {s.mode === "strict_full"
                        ? "Full Strict Exam (65q / 130m)"
                        : `${s.totalQuestions}q Timed Practice`}
                    </span>
                    <Badge variant={s.status === "IN_PROGRESS" ? "warning" : "secondary"}>
                      {s.status}
                    </Badge>
                    {s.useTestFixtures && (
                      <Badge variant="outline">Synthetic Test Fixtures</Badge>
                    )}
                    {s.deadlineAt && (
                      <span className="text-xs text-slate-600 dark:text-slate-400">
                        Deadline: {new Date(s.deadlineAt).toLocaleTimeString()}
                      </span>
                    )}
                  </div>
                  <Button asChild size="sm">
                    <Link
                      href={
                        s.status === "IN_PROGRESS"
                          ? `/exam/${s.id}`
                          : `/exam/${s.id}/instructions`
                      }
                    >
                      {s.status === "IN_PROGRESS" ? "Resume Exam" : "View Instructions"}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Bank Readiness Overview */}
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Verified Approved Production Bank</CardDescription>
              <CardTitle data-testid="approved-bank-count" className="text-3xl font-bold">
                {bank.productionApprovedTotal}{" "}
                <span className="text-base font-normal text-slate-500">/ 65 minimum</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-slate-600 dark:text-slate-300">
              {bank.canStartProductionFullExam ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  All domain quotas met for full 65-question mock.
                </span>
              ) : (
                <span>
                  Full production mock is locked until all domain quotas are satisfied by
                  human-approved questions. ({bank.draftCount} unapproved draft examples in DB.)
                </span>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Synthetic Engine Test Fixtures (Non-Production)</CardDescription>
              <CardTitle data-testid="fixture-bank-count" className="text-3xl font-bold">
                {bank.testFixtureApprovedTotal}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <FlaskConical className="h-4 w-4 text-amber-600" aria-hidden="true" />
                Strictly isolated from verified production bank counts. Used for M1 exam engine
                verification.
              </span>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Completed Practice Sessions</CardDescription>
              <CardTitle className="text-3xl font-bold">{completedSessions.length}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-slate-600 dark:text-slate-300">
              Exam runs operate 100% locally with zero remote AI or external internet calls.
            </CardContent>
          </Card>
        </div>

        {/* Domain Quota Coverage Table */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Full 65-Question Exam Domain Quotas (50 Scored + 15 Hidden Pilot)
            </CardTitle>
            <CardDescription>
              Real approved production questions available per domain compared to required full
              exam quotas.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Domain</th>
                    <th className="py-2 px-3 text-right">Weight</th>
                    <th className="py-2 px-3 text-right">Scored / Pilot / Total</th>
                    <th className="py-2 px-3 text-right">Approved Real</th>
                    <th className="py-2 pl-3 text-right">Shortfall</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {DOMAIN_IDS.map((id) => {
                    const domain = DOMAINS[id];
                    const quota = FULL_EXAM_QUOTAS[id];
                    const approved = bank.productionApprovedByDomain[id];
                    const shortfall = bank.productionShortfallForFullExam[id];
                    return (
                      <tr key={id}>
                        <td className="py-2.5 pr-3 font-medium">
                          {id} — {domain.title}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-400">
                          {domain.weightPercent}%
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                          {quota.scored} / {quota.pilot} / <strong>{quota.total}</strong>
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium">{approved}</td>
                        <td className="py-2.5 pl-3 text-right">
                          {shortfall === 0 ? (
                            <Badge variant="success">Ready</Badge>
                          ) : (
                            <Badge variant="warning">Short by {shortfall}</Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* Recent Completed Sessions */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">Recent Completed Sessions</CardTitle>
              <CardDescription>
                Review your past answers, per-option rationales, and domain scores.
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/results">View All History</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {completedSessions.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No completed exam sessions yet. Go to{" "}
                <Link href="/exam/setup" className="font-medium text-blue-700 underline">
                  Mock Exam Setup
                </Link>{" "}
                to test the 65-question exam engine.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 px-3">Mode</th>
                      <th className="py-2 px-3 text-right">All-Item Raw</th>
                      <th className="py-2 px-3 text-right">Simulated Scored</th>
                      <th className="py-2 pl-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {completedSessions.slice(0, 5).map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">
                          {s.submittedAt
                            ? new Date(s.submittedAt).toLocaleString()
                            : new Date(s.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-medium">{s.mode}</span>
                          {s.useTestFixtures && (
                            <Badge variant="outline" className="ml-2">
                              Fixtures
                            </Badge>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium">
                          {s.rawCorrectAll}/{s.rawTotalAll} ({s.rawPercentAll?.toFixed(1)}%)
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                          {s.simulatedScoredCorrect}/{s.simulatedScoredTotal} (
                          {s.simulatedScoredPercent?.toFixed(1)}%)
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/exam/${s.id}/results`}>Review</Link>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Transparent Disclaimer */}
        <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <p>
            AWS&apos;s official passing score of 720 (on a 100–1000 scale) is a proprietary scaled
            score, not 72% raw accuracy. This independent simulator tracks raw percentages and
            architectural trade-off mastery without predicting or guaranteeing exam certification
            outcomes.
          </p>
        </div>
      </div>
    </AppShell>
  );
}

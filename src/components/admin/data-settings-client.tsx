"use client";

import * as React from "react";
import { Download, ShieldCheck, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function DataSettingsClient() {
  const [restoreText, setRestoreText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleRestore(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(restoreText);
      } catch {
        setError("Invalid backup JSON syntax.");
        setBusy(false);
        return;
      }

      const res = await fetch("/api/admin/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Restore failed.");
      } else {
        setMessage(
          `Restore succeeded: ${data.restoredQuestions} questions, ${data.restoredExamSessions} exam sessions, ${data.restoredStudyAttempts} study attempts.`
        );
        setRestoreText("");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Data, Backups & Friend Sharing</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          All exports and backups exclude API keys, master passphrases, and derived keys by
          default.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
              Sanitized Full Backup (Checksummed)
            </CardTitle>
            <CardDescription>
              Exports your questions, immutable versions, citations, exam history, and study
              progress with a SHA-256 integrity checksum. Zero API keys included.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <a href="/api/admin/backups" download data-testid="download-backup-btn">
                <Download className="h-4 w-4" />
                Download Sanitized Backup JSON
              </a>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Git-Shareable Approved Question Bank</CardTitle>
            <CardDescription>
              Share verified questions with a friend via Git (`bank/approved-bank.json`) without
              sharing your personal exam attempts, scores, or API keys.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <Button asChild variant="outline">
              <a href="/api/admin/questions/export?approvedOnly=true" download>
                <Download className="h-4 w-4" />
                Download Approved Bank JSON
              </a>
            </Button>
            <p className="text-xs text-slate-500">
              CLI shortcut: <code>npm run bank:export</code> and <code>npm run bank:import</code>
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Upload className="h-4 w-4" />
            Restore from Checksummed Backup
          </CardTitle>
          <CardDescription>
            Verifies schema compatibility and SHA-256 checksum before replacing non-secret data.
            Encrypted API credentials are preserved untouched.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleRestore} className="space-y-3">
            <textarea
              rows={6}
              value={restoreText}
              onChange={(e) => setRestoreText(e.target.value)}
              placeholder="Paste sanitized backup JSON here..."
              className="w-full rounded border border-slate-300 bg-white p-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <Button type="submit" variant="secondary" disabled={busy || !restoreText.trim()}>
              {busy ? "Verifying & Restoring..." : "Verify Checksum & Restore"}
            </Button>
          </form>
          {message && (
            <p className="mt-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {message}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-2 text-xs font-medium text-red-700 dark:text-red-400">
              {error}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

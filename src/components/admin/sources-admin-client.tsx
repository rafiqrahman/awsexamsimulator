"use client";

import * as React from "react";
import { ExternalLink, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface SourceRow {
  id: string;
  url: string;
  title: string;
  publisher: string;
  service: string | null;
  licensingNotes: string | null;
  retrievedAt: string;
  checkedAt: string | null;
  evidenceCount: number;
}

export function SourcesAdminClient({ initialSources }: { initialSources: SourceRow[] }) {
  const [sources, setSources] = React.useState(initialSources);
  const [title, setTitle] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [service, setService] = React.useState("");
  const [notes, setNotes] = React.useState("Official AWS documentation");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          url,
          publisher: "AWS",
          service: service || undefined,
          licensingNotes: notes || undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body?.error?.message ?? "Failed to save source.");
      } else {
        const listRes = await fetch("/api/admin/sources");
        if (listRes.ok) {
          const listData = await listRes.json();
          setSources(listData.sources ?? []);
        }
        setTitle("");
        setUrl("");
        setService("");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">AWS Source & Reference Catalog</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Track authoritative AWS documentation URLs backing your question bank.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Register Official Source</CardTitle>
          <CardDescription>
            Store URL, title, service, and freshness timestamps for evidence governance.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAdd} className="grid gap-3 sm:grid-cols-4">
            <input
              required
              placeholder="Document Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="rounded border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              required
              type="url"
              placeholder="https://docs.aws.amazon.com/..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="rounded border border-slate-300 bg-white px-3 py-2 text-sm sm:col-span-2 dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              placeholder="AWS Service (e.g. Amazon S3)"
              value={service}
              onChange={(e) => setService(e.target.value)}
              className="rounded border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              placeholder="Licensing / scope notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="rounded border border-slate-300 bg-white px-3 py-2 text-sm sm:col-span-3 dark:border-slate-700 dark:bg-slate-900"
            />
            <Button type="submit" disabled={saving}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Save Source
            </Button>
          </form>
          {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cataloged Sources ({sources.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {sources.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No custom source documents registered yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
              {sources.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-blue-700 underline dark:text-blue-400"
                    >
                      {s.title} <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <p className="text-xs text-slate-500">
                      {s.publisher}
                      {s.service ? ` • ${s.service}` : ""} • Checked:{" "}
                      {s.checkedAt ? s.checkedAt.slice(0, 10) : "Never"}
                    </p>
                  </div>
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    {s.evidenceCount} linked citation(s)
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

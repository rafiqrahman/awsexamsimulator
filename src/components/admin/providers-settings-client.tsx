"use client";

import * as React from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlock,
} from "lucide-react";
import type { ModelRole, ProviderId } from "@/server/ai/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface ProviderStatusView {
  provider: ProviderId;
  configured: boolean;
  status: string;
  keySuffix: string | null;
  lastTestedAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

interface CachedModelView {
  provider: ProviderId;
  id: string;
  displayName: string;
  description?: string;
  support: "verified" | "listed" | "unknown" | "unsupported";
  testedAt: string | null;
  testedOk: boolean | null;
  testedDetails: string | null;
  isStale: boolean;
}

interface ModelsBucketView {
  provider: ProviderId;
  isStale: boolean;
  lastFetchedAt: string | null;
  models: CachedModelView[];
}

interface RoleAssignmentView {
  role: ModelRole;
  provider: ProviderId | null;
  modelId: string | null;
}

const ROLE_LABELS: Record<ModelRole, { title: string; desc: string }> = {
  generator: {
    title: "Generator",
    desc: "Authors original scenario-based draft questions and per-option explanations.",
  },
  reviewer: {
    title: "Independent Reviewer",
    desc: "Blindly solves draft items without seeing the author key, then critiques options.",
  },
  tutor: {
    title: "Guided Reasoning Tutor",
    desc: "Provides Socratic coaching and follow-up clarifications in Study / Guided mode.",
  },
  repair: {
    title: "Draft Repair (Optional)",
    desc: "Rewrites schema-invalid or ambiguous drafts before manual review.",
  },
};

export function ProvidersSettingsClient({
  initialVault,
  initialProviders,
  initialModels,
  initialRoles,
}: {
  initialVault: { initialized: boolean; unlocked: boolean };
  initialProviders: ProviderStatusView[];
  initialModels: Record<ProviderId, ModelsBucketView>;
  initialRoles: RoleAssignmentView[];
}) {
  const [vault, setVault] = React.useState(initialVault);
  const [passphrase, setPassphrase] = React.useState("");
  const [vaultBusy, setVaultBusy] = React.useState(false);
  const [vaultMsg, setVaultMsg] = React.useState<string | null>(null);
  const [vaultError, setVaultError] = React.useState<string | null>(null);

  const [providers, setProviders] = React.useState<Record<ProviderId, ProviderStatusView>>({
    openai: initialProviders.find((p) => p.provider === "openai")!,
    gemini: initialProviders.find((p) => p.provider === "gemini")!,
  });
  const [modelsByProvider, setModelsByProvider] = React.useState(initialModels);
  const [roles, setRoles] = React.useState<RoleAssignmentView[]>(initialRoles);

  // Per-provider key inputs & UI state
  const [keyInputs, setKeyInputs] = React.useState<Record<ProviderId, string>>({
    openai: "",
    gemini: "",
  });
  const [showKey, setShowKey] = React.useState<Record<ProviderId, boolean>>({
    openai: false,
    gemini: false,
  });
  const [searchTerm, setSearchTerm] = React.useState<Record<ProviderId, string>>({
    openai: "",
    gemini: "",
  });
  const [selectedModelForTest, setSelectedModelForTest] = React.useState<
    Record<ProviderId, string>
  >({
    openai: initialModels.openai?.models.find((m) => m.support !== "unsupported")?.id ?? "",
    gemini: initialModels.gemini?.models.find((m) => m.support !== "unsupported")?.id ?? "",
  });
  const [customModelInput, setCustomModelInput] = React.useState<Record<ProviderId, string>>({
    openai: "",
    gemini: "",
  });
  const [providerBusy, setProviderBusy] = React.useState<Record<ProviderId, string | null>>({
    openai: null,
    gemini: null,
  });
  const [providerFeedback, setProviderFeedback] = React.useState<
    Record<ProviderId, { ok: boolean; text: string } | null>
  >({
    openai: null,
    gemini: null,
  });

  // Role editor feedback
  const [roleFeedback, setRoleFeedback] = React.useState<string | null>(null);
  const [roleError, setRoleError] = React.useState<string | null>(null);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setVaultBusy(true);
    setVaultError(null);
    setVaultMsg(null);
    try {
      const res = await fetch("/api/admin/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVaultError(data?.error?.message ?? "Failed to unlock vault.");
      } else {
        setVault({ initialized: true, unlocked: true });
        setPassphrase("");
        setVaultMsg(data.message ?? "Vault unlocked.");
        // Refresh statuses
        for (const p of ["openai", "gemini"] as const) {
          const sRes = await fetch(`/api/admin/providers/${p}/credential`);
          if (sRes.ok) {
            const sData = await sRes.json();
            setProviders((prev) => ({ ...prev, [p]: sData }));
          }
        }
      }
    } finally {
      setVaultBusy(false);
    }
  }

  async function handleLock() {
    setVaultBusy(true);
    try {
      await fetch("/api/admin/lock", { method: "POST" });
      setVault((prev) => ({ ...prev, unlocked: false }));
      setVaultMsg("Admin vault locked. Re-enter your master passphrase to use provider keys.");
    } finally {
      setVaultBusy(false);
    }
  }

  async function handleSaveKey(provider: ProviderId) {
    const apiKey = keyInputs[provider].trim();
    if (!apiKey) return;
    setProviderBusy((prev) => ({ ...prev, [provider]: "saving" }));
    setProviderFeedback((prev) => ({ ...prev, [provider]: null }));
    try {
      const res = await fetch(`/api/admin/providers/${provider}/credential`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProviderFeedback((prev) => ({
          ...prev,
          [provider]: { ok: false, text: data?.error?.message ?? "Failed to save key." },
        }));
      } else {
        setProviders((prev) => ({ ...prev, [provider]: data }));
        setKeyInputs((prev) => ({ ...prev, [provider]: "" }));
        setProviderFeedback((prev) => ({
          ...prev,
          [provider]: {
            ok: true,
            text: `API key saved encrypted (${data.keySuffix}). Plaintext is never returned to the browser.`,
          },
        }));
      }
    } finally {
      setProviderBusy((prev) => ({ ...prev, [provider]: null }));
    }
  }

  async function handleDeleteKey(provider: ProviderId) {
    setProviderBusy((prev) => ({ ...prev, [provider]: "deleting" }));
    try {
      const res = await fetch(`/api/admin/providers/${provider}/credential`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (res.ok) {
        setProviders((prev) => ({ ...prev, [provider]: data }));
        setProviderFeedback((prev) => ({
          ...prev,
          [provider]: { ok: true, text: "Encrypted key deleted." },
        }));
      }
    } finally {
      setProviderBusy((prev) => ({ ...prev, [provider]: null }));
    }
  }

  async function handleTestConnection(provider: ProviderId) {
    setProviderBusy((prev) => ({ ...prev, [provider]: "testing" }));
    setProviderFeedback((prev) => ({ ...prev, [provider]: null }));
    try {
      const res = await fetch(`/api/admin/providers/${provider}/test`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setProviderFeedback((prev) => ({
          ...prev,
          [provider]: { ok: false, text: data?.error?.message ?? "Connection test failed." },
        }));
      } else {
        setProviders((prev) => ({
          ...prev,
          [provider]: {
            ...prev[provider],
            status: data.status,
            lastTestedAt: data.testedAt,
            lastErrorCode: data.code,
            lastErrorMessage: data.ok ? null : data.message,
          },
        }));
        setProviderFeedback((prev) => ({
          ...prev,
          [provider]: { ok: data.ok, text: data.message },
        }));
      }
    } finally {
      setProviderBusy((prev) => ({ ...prev, [provider]: null }));
    }
  }

  async function handleRefreshModels(provider: ProviderId) {
    setProviderBusy((prev) => ({ ...prev, [provider]: "refreshing" }));
    setProviderFeedback((prev) => ({ ...prev, [provider]: null }));
    try {
      const res = await fetch(`/api/admin/providers/${provider}/models/refresh`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setProviderFeedback((prev) => ({
          ...prev,
          [provider]: { ok: false, text: data?.error?.message ?? "Refresh failed." },
        }));
      } else {
        setModelsByProvider((prev) => ({
          ...prev,
          [provider]: {
            provider,
            isStale: data.isStale,
            lastFetchedAt: data.lastFetchedAt,
            models: data.models ?? [],
          },
        }));
        const firstGen = (data.models ?? []).find(
          (m: CachedModelView) => m.support !== "unsupported"
        );
        if (firstGen && !selectedModelForTest[provider]) {
          setSelectedModelForTest((prev) => ({ ...prev, [provider]: firstGen.id }));
        }
        setProviderFeedback((prev) => ({
          ...prev,
          [provider]: data.refreshed
            ? {
                ok: true,
                text: `Fetched ${(data.models ?? []).length} live models from ${provider}.`,
              }
            : {
                ok: false,
                text: `Refresh failed (${data.error?.message ?? "error"}); showing cached list marked stale.`,
              },
        }));
      }
    } finally {
      setProviderBusy((prev) => ({ ...prev, [provider]: null }));
    }
  }

  async function handleTestModel(provider: ProviderId, modelId: string) {
    if (!modelId.trim()) return;
    setProviderBusy((prev) => ({ ...prev, [provider]: "testing_model" }));
    setProviderFeedback((prev) => ({ ...prev, [provider]: null }));
    try {
      const res = await fetch(`/api/admin/providers/${provider}/models/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelId: modelId.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProviderFeedback((prev) => ({
          ...prev,
          [provider]: { ok: false, text: data?.error?.message ?? "Model test failed." },
        }));
      } else {
        // Refresh cached view from server
        const cacheRes = await fetch(`/api/admin/providers/${provider}/models`);
        if (cacheRes.ok) {
          const cacheData = await cacheRes.json();
          setModelsByProvider((prev) => ({ ...prev, [provider]: cacheData }));
        }
        setProviderFeedback((prev) => ({
          ...prev,
          [provider]: { ok: data.ok, text: data.details },
        }));
      }
    } finally {
      setProviderBusy((prev) => ({ ...prev, [provider]: null }));
    }
  }

  async function handleAssignRole(
    role: ModelRole,
    provider: ProviderId,
    modelId: string
  ) {
    setRoleFeedback(null);
    setRoleError(null);
    const res = await fetch("/api/admin/model-roles", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role, provider, modelId }),
    });
    const data = await res.json();
    if (!res.ok) {
      setRoleError(data?.error?.message ?? "Failed to update role assignment.");
    } else {
      setRoles(data.roles);
      setRoleFeedback(`Assigned ${provider}/${modelId} to ${role}.`);
    }
  }

  const allAvailableModels = [
    ...(modelsByProvider.openai?.models ?? []),
    ...(modelsByProvider.gemini?.models ?? []),
  ].filter((m) => m.support !== "unsupported");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          AI Provider & Model Configuration
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Configure encrypted OpenAI and Google Gemini API keys locally, dynamically fetch live
          models via Refresh Models, verify structured-output capability, and assign models per
          role. Exams never call external providers.
        </p>
      </div>

      {/* Vault Unlock Card */}
      <Card className={vault.unlocked ? "border-emerald-300 dark:border-emerald-800" : "border-amber-300 dark:border-amber-800"}>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              {vault.unlocked ? (
                <Unlock className="h-4 w-4 text-emerald-700" />
              ) : (
                <Lock className="h-4 w-4 text-amber-600" />
              )}
              Local Encrypted Credential Vault (AES-256-GCM + scrypt)
            </CardTitle>
            <Badge variant={vault.unlocked ? "success" : "warning"} data-testid="vault-status-badge">
              {vault.unlocked
                ? "Unlocked"
                : vault.initialized
                  ? "Locked"
                  : "Not Initialized"}
            </Badge>
          </div>
          <CardDescription>
            {vault.initialized
              ? "Your master passphrase is never saved on disk. Re-unlock after a server restart. Forgotten passphrases require clearing saved API keys (never loses your question bank)."
              : "Set a master passphrase (8+ chars) to encrypt your OpenAI and Gemini API keys locally at rest."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {vault.unlocked ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-emerald-800 dark:text-emerald-300">
                Vault is unlocked for this local server session.
              </p>
              <Button type="button" variant="outline" size="sm" onClick={handleLock} disabled={vaultBusy}>
                <Lock className="h-4 w-4" />
                Lock Vault
              </Button>
            </div>
          ) : (
            <form onSubmit={handleUnlock} className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                required
                minLength={8}
                placeholder={
                  vault.initialized
                    ? "Enter master passphrase to unlock"
                    : "Create master passphrase (min 8 chars)"
                }
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                data-testid="vault-passphrase-input"
                className="min-w-[260px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
              <Button type="submit" disabled={vaultBusy} data-testid="vault-unlock-btn">
                <ShieldCheck className="h-4 w-4" />
                {vault.initialized ? "Unlock Vault" : "Initialize & Unlock"}
              </Button>
            </form>
          )}
          {vaultMsg && <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">{vaultMsg}</p>}
          {vaultError && <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-400">{vaultError}</p>}
        </CardContent>
      </Card>

      {/* OpenAI & Gemini Provider Cards */}
      <div className="grid gap-6 lg:grid-cols-2">
        {(["openai", "gemini"] as const).map((provider) => {
          const info = providers[provider];
          const bucket = modelsByProvider[provider];
          const busy = providerBusy[provider];
          const feedback = providerFeedback[provider];
          const query = searchTerm[provider].toLowerCase().trim();
          const filteredModels = (bucket?.models ?? []).filter((m) =>
            !query
              ? true
              : m.id.toLowerCase().includes(query) ||
                m.displayName.toLowerCase().includes(query)
          );

          return (
            <Card key={provider} data-testid={`provider-card-${provider}`}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <KeyRound className="h-4 w-4" />
                    {provider === "openai" ? "OpenAI GPT" : "Google Gemini"}
                  </CardTitle>
                  <Badge
                    data-testid={`provider-status-${provider}`}
                    variant={
                      info.status === "connected"
                        ? "success"
                        : info.status === "invalid"
                          ? "danger"
                          : "secondary"
                    }
                  >
                    {info.status.toUpperCase()}
                    {info.keySuffix ? ` (${info.keySuffix})` : ""}
                  </Badge>
                </div>
                <CardDescription>
                  {provider === "openai"
                    ? "Queries live /v1/models and uses the OpenAI Responses API for structured JSON outputs."
                    : "Queries live Gemini models API and uses official Google GenAI SDK (generateContent)."}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {/* Key Entry */}
                <div className="space-y-2">
                  <label className="text-xs font-medium">
                    {info.configured ? "Replace API Key" : "API Key"} (stored encrypted server-side)
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showKey[provider] ? "text" : "password"}
                        placeholder={
                          provider === "openai" ? "sk-..." : "AIza..."
                        }
                        value={keyInputs[provider]}
                        onChange={(e) =>
                          setKeyInputs((prev) => ({ ...prev, [provider]: e.target.value }))
                        }
                        disabled={!vault.unlocked}
                        data-testid={`api-key-input-${provider}`}
                        className="w-full rounded-md border border-slate-300 bg-white py-2 pl-3 pr-9 text-sm dark:border-slate-700 dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setShowKey((prev) => ({ ...prev, [provider]: !prev[provider] }))
                        }
                        aria-label={showKey[provider] ? "Hide API key" : "Show API key"}
                        className="absolute right-2.5 top-2.5 text-slate-500"
                      >
                        {showKey[provider] ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!vault.unlocked || !keyInputs[provider].trim() || Boolean(busy)}
                      onClick={() => void handleSaveKey(provider)}
                      data-testid={`save-key-btn-${provider}`}
                    >
                      Save
                    </Button>
                  </div>
                </div>

                {/* Connection Test, Refresh Models, Delete */}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!vault.unlocked || !info.configured || Boolean(busy)}
                    onClick={() => void handleTestConnection(provider)}
                    data-testid={`test-conn-btn-${provider}`}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Test Connection
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!vault.unlocked || !info.configured || Boolean(busy)}
                    onClick={() => void handleRefreshModels(provider)}
                    data-testid={`refresh-models-btn-${provider}`}
                  >
                    <RefreshCw
                      className={busy === "refreshing" ? "h-4 w-4 animate-spin" : "h-4 w-4"}
                    />
                    Refresh Models
                  </Button>
                  {info.configured && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!vault.unlocked || Boolean(busy)}
                      onClick={() => void handleDeleteKey(provider)}
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete Key
                    </Button>
                  )}
                </div>

                {feedback && (
                  <p
                    role="status"
                    data-testid={`provider-feedback-${provider}`}
                    className={
                      feedback.ok
                        ? "text-xs text-emerald-700 dark:text-emerald-400"
                        : "text-xs text-red-700 dark:text-red-400"
                    }
                  >
                    {feedback.text}
                  </p>
                )}

                {/* Searchable Live Model Selector & Capability Test */}
                <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold">
                      Discovered Models ({bucket?.models.length ?? 0})
                    </span>
                    <span className="text-slate-500">
                      {bucket?.lastFetchedAt
                        ? `${bucket.isStale ? "STALE cache — " : "Fetched "} ${bucket.lastFetchedAt.slice(11, 19)} UTC`
                        : "Not fetched yet"}
                    </span>
                  </div>

                  <input
                    type="search"
                    placeholder="Filter fetched models..."
                    value={searchTerm[provider]}
                    onChange={(e) =>
                      setSearchTerm((prev) => ({ ...prev, [provider]: e.target.value }))
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                  />

                  <div className="flex gap-2">
                    <select
                      aria-label={`${provider} fetched models`}
                      value={selectedModelForTest[provider]}
                      onChange={(e) =>
                        setSelectedModelForTest((prev) => ({
                          ...prev,
                          [provider]: e.target.value,
                        }))
                      }
                      data-testid={`model-select-${provider}`}
                      className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="">— Select fetched model —</option>
                      {filteredModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id} [{m.support}]
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        !vault.unlocked || !selectedModelForTest[provider] || Boolean(busy)
                      }
                      onClick={() =>
                        void handleTestModel(provider, selectedModelForTest[provider])
                      }
                      data-testid={`test-model-btn-${provider}`}
                    >
                      Test Selected Model
                    </Button>
                  </div>

                  {/* Custom Model ID Override */}
                  <div className="flex gap-2 pt-1">
                    <input
                      placeholder="Or enter custom model ID (unverified until tested)"
                      value={customModelInput[provider]}
                      onChange={(e) =>
                        setCustomModelInput((prev) => ({
                          ...prev,
                          [provider]: e.target.value,
                        }))
                      }
                      className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        !vault.unlocked || !customModelInput[provider].trim() || Boolean(busy)
                      }
                      onClick={() =>
                        void handleTestModel(provider, customModelInput[provider])
                      }
                    >
                      Test Custom ID
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Role-Specific Model Selection */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Per-Role Model Selection</CardTitle>
          <CardDescription>
            Assign providers and models independently for Authoring, Blind Independent Review
            (cross-provider recommended), Guided Reasoning Tutor, and Repair.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {roles.map((r) => {
            const meta = ROLE_LABELS[r.role];
            const currentVal = r.provider && r.modelId ? `${r.provider}::${r.modelId}` : "";
            return (
              <div
                key={r.role}
                className="flex flex-col justify-between gap-2 rounded-md border border-slate-200 p-3.5 sm:flex-row sm:items-center dark:border-slate-700"
              >
                <div>
                  <p className="text-sm font-semibold">{meta.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{meta.desc}</p>
                </div>
                <select
                  aria-label={`Model for ${meta.title}`}
                  disabled={!vault.unlocked}
                  value={currentVal}
                  onChange={(e) => {
                    const [prov, ...rest] = e.target.value.split("::");
                    const modelId = rest.join("::");
                    if ((prov === "openai" || prov === "gemini") && modelId) {
                      void handleAssignRole(r.role, prov, modelId);
                    }
                  }}
                  data-testid={`role-select-${r.role}`}
                  className="min-w-[260px] rounded border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="">— Not assigned (Refresh models first) —</option>
                  {allAvailableModels.map((m) => (
                    <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                      {m.provider} / {m.id} ({m.support})
                    </option>
                  ))}
                </select>
              </div>
            );
          })}

          {roleFeedback && (
            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {roleFeedback}
            </p>
          )}
          {roleError && (
            <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
              {roleError}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

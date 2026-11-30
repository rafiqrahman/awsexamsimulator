import type { PrismaClient } from "@prisma/client";
import { ensureSqlitePragmas } from "@/server/db/client";

const ALLOWED_AWS_HOSTS = new Set([
  "docs.aws.amazon.com",
  "aws.amazon.com",
  "wa.aws.amazon.com",
  "d1.awsstatic.com",
]);

export function isAllowedAwsDocUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    return ALLOWED_AWS_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export async function verifyEvidenceUrl(rawUrl: string): Promise<{
  status: "reachable" | "failed" | "unverified";
  httpStatus?: number;
  note: string;
  checkedAt: string;
}> {
  const checkedAt = new Date().toISOString();
  if (!isAllowedAwsDocUrl(rawUrl)) {
    return {
      status: "unverified",
      note: "URL host is outside the allowlisted official AWS documentation domains; verify manually.",
      checkedAt,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(rawUrl, {
        method: "HEAD",
        redirect: "follow",
        signal: controller.signal,
      });
      if (res.ok || (res.status >= 200 && res.status < 400)) {
        return {
          status: "reachable",
          httpStatus: res.status,
          note: `Official AWS URL responded HTTP ${res.status}. Human content check still recommended.`,
          checkedAt,
        };
      }
      return {
        status: "failed",
        httpStatus: res.status,
        note: `URL returned HTTP ${res.status}.`,
        checkedAt,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return {
      status: "unverified",
      note: "Network unavailable or request timed out — marked reference_unverified.",
      checkedAt,
    };
  }
}

export async function verifyQuestionVersionEvidences(
  db: PrismaClient,
  questionVersionId: string
) {
  await ensureSqlitePragmas(db);
  const evidences = await db.questionEvidence.findMany({
    where: { questionVersionId },
  });

  const results = [];
  for (const ev of evidences) {
    const check = await verifyEvidenceUrl(ev.url);
    await db.questionEvidence.update({
      where: { id: ev.id },
      data: {
        verificationStatus: check.status,
        verifiedAt: check.status === "reachable" ? new Date(check.checkedAt) : null,
      },
    });
    results.push({ evidenceId: ev.id, url: ev.url, ...check });
  }
  return results;
}

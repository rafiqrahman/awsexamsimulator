/**
 * Deterministic stem normalization & n-gram Jaccard similarity for near-duplicate detection (Spec §6.5).
 */

export function normalizeStem(text: string): string {
  return text
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildWordNgrams(normalizedText: string, n = 3): Set<string> {
  const words = normalizedText.split(" ").filter(Boolean);
  if (words.length === 0) return new Set();
  if (words.length < n) return new Set([words.join(" ")]);

  const grams = new Set<string>();
  for (let i = 0; i <= words.length - n; i += 1) {
    grams.add(words.slice(i, i + n).join(" "));
  }
  return grams;
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;

  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface DuplicateMatch {
  questionId: string;
  questionVersionId: string;
  similarity: number;
  stemPreview: string;
}

export function findNearDuplicates(
  candidateStem: string,
  existing: Array<{ questionId: string; questionVersionId: string; stem: string }>,
  opts: { threshold?: number; excludeQuestionId?: string } = {}
): DuplicateMatch[] {
  const threshold = opts.threshold ?? 0.55;
  const candNorm = normalizeStem(candidateStem);
  const candGrams = buildWordNgrams(candNorm, 3);

  const matches: DuplicateMatch[] = [];
  for (const item of existing) {
    if (opts.excludeQuestionId && item.questionId === opts.excludeQuestionId) {
      continue;
    }
    const otherNorm = normalizeStem(item.stem);
    if (candNorm === otherNorm) {
      matches.push({
        questionId: item.questionId,
        questionVersionId: item.questionVersionId,
        similarity: 1,
        stemPreview: item.stem.slice(0, 140),
      });
      continue;
    }
    const sim = jaccardSimilarity(candGrams, buildWordNgrams(otherNorm, 3));
    if (sim >= threshold) {
      matches.push({
        questionId: item.questionId,
        questionVersionId: item.questionVersionId,
        similarity: Math.round(sim * 1000) / 1000,
        stemPreview: item.stem.slice(0, 140),
      });
    }
  }

  return matches.sort((a, b) => b.similarity - a.similarity);
}

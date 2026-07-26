import { jaccardSimilarity } from "./similarity";

export interface CategoryOption {
  id: string;
  label: string;
}

/**
 * Matches the model's free-text category guess against the real taxonomy.
 * Deliberately returns null rather than guessing when nothing clears the
 * threshold -- an uncategorized finding a human can fix beats a confidently
 * wrong category (requirements §48's "avoid inventing values" principle,
 * applied here too).
 */
export function matchCategory(guess: string, options: CategoryOption[]): string | null {
  if (!guess) return null;
  const exact = options.find((o) => o.label.toLowerCase() === guess.toLowerCase());
  if (exact) return exact.id;

  let best: { id: string; score: number } | null = null;
  for (const o of options) {
    const score = jaccardSimilarity(guess, o.label);
    if (score >= 0.34 && (!best || score > best.score)) {
      best = { id: o.id, score };
    }
  }
  return best?.id ?? null;
}

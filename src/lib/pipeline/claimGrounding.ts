import { jaccardSimilarity } from "./similarity";

/**
 * PRD FR-096 / the "Claim grounding" acceptance scenario: a cited passage
 * must actually be checked against the source document, not merely trusted
 * because the model asserted it. This is a real, if imperfect, check -- not
 * a rubber stamp -- and it's what separates "evidence-linked" from
 * "evidence-claimed."
 *
 * Checks (in order, cheapest/most-precise first):
 * 1. Exact-ish substring match after whitespace/case normalization -- covers
 *    the common case of a verbatim quote.
 * 2. Otherwise, the best-matching window of the document must be reasonably
 *    similar to the quote (token overlap) -- catches near-verbatim quotes
 *    with minor paraphrasing while still rejecting fabricated ones.
 *
 * Returns false (ungrounded) rather than throwing -- callers decide what to
 * do with an ungrounded citation (flag it, don't silently drop the finding).
 */
export function isQuoteGrounded(quote: string | null, documentText: string): boolean {
  if (!quote) return true; // no quote claimed -- nothing to ground-check
  const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const normQuote = normalize(quote);
  const normDoc = normalize(documentText);

  if (normQuote.length < 12) return true; // too short to meaningfully verify either way

  if (normDoc.includes(normQuote)) return true;

  const windowSize = Math.max(normQuote.length * 2, 200);
  const step = Math.max(Math.floor(windowSize / 2), 50);
  let bestSimilarity = 0;
  for (let i = 0; i < normDoc.length; i += step) {
    const window = normDoc.slice(i, i + windowSize);
    const similarity = jaccardSimilarity(normQuote, window);
    if (similarity > bestSimilarity) bestSimilarity = similarity;
    if (bestSimilarity >= 0.6) break;
  }

  return bestSimilarity >= 0.6;
}

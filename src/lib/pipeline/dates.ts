/**
 * Best-effort normalization of a model-provided date string to YYYY-MM-DD, or
 * null. Deliberately timezone-safe: an ISO-ish input is sliced directly
 * (never round-tripped through Date, which parses date-only ISO strings as
 * UTC midnight); anything else is parsed with `Date` (which parses
 * human-readable strings like "July 26, 2026" as LOCAL midnight) and read
 * back using LOCAL getters, not `toISOString()` (UTC). Mixing UTC parsing
 * with local reading (or vice versa) silently shifts the result by a day
 * depending on the server's timezone -- caught by a failing test on this
 * exact function.
 */
export function normalizeDate(input: string | null | undefined): string | null {
  if (!input) return null;

  const isoMatch = input.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];

  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) return null;

  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

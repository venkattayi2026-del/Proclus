/**
 * Plain TypeScript mirrors of the Postgres enums in src/lib/db/schema/intel.ts.
 * Kept here (not re-derived from the Drizzle enum objects) so application code
 * -- pipeline logic, UI components -- can import a type without pulling in
 * the database layer. The Drizzle enums remain the single source of truth for
 * what's actually enforced at the DB level; these must stay in sync with them.
 */
export type ImportanceLevel = "critical" | "high" | "medium" | "low";
export type ConfidenceLevel = "high" | "medium" | "low";
export type VerificationStatus =
  | "confirmed"
  | "corroborated"
  | "single_source"
  | "unverified"
  | "disputed";
export type ReviewStatus = "pending" | "approved" | "edited" | "rejected";
export type SourceTier = "tier_1" | "tier_2" | "tier_3" | "tier_4";
export type ReportStatus = "draft" | "pending_approval" | "approved" | "sent";
export type RunStage =
  | "planning"
  | "retrieving"
  | "extracting"
  | "deduplicating"
  | "classifying"
  | "verifying"
  | "synthesizing"
  | "composing"
  | "awaiting_review"
  | "approved"
  | "rejected"
  | "failed";

/** Small Result type for functions where "failed, here's why" is a normal
 * outcome, not an exceptional one (reserve thrown errors for actual bugs/
 * unrecoverable failures). */
export type Result<T, E = string> = { ok: true; value: T } | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

import { z } from "zod";

/** Strict YYYY-MM-DD, for validating already-normalized dates. */
export const isoDateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Loose, for raw LLM output -- models rarely emit a clean ISO date on the
 * first try. Pass results through `normalizeDate()` (lib/pipeline/dates.ts)
 * before storing. */
export const looseDateString = z.string().nullable();

export const urlString = z.string().url();
export const nonEmptyString = z.string().min(1);

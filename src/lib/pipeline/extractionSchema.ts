import { z } from "zod";
import { looseDateString } from "@/lib/ts-commons";

/**
 * One document -> zero or more candidate findings. `isRelevant: false` and
 * `trackedEntityName` outside the requested scope are both used as filters
 * downstream -- see research.ts. Every field the requirements doc's finding
 * schema (§36) calls for that can reasonably come from a single document is
 * captured here in one call rather than split across several, to stay inside
 * free-tier LLM rate limits (see pipeline/config.ts).
 */
export const CandidateFindingSchema = z.object({
  isRelevant: z.boolean(),
  // Must exactly match one of the tracked-entity names provided in the prompt,
  // or "none" if the document isn't actually about a monitored competitor.
  trackedEntityName: z.string(),
  headline: z.string(),
  productOrService: z.string().nullable(),
  primaryCategoryGuess: z.string(),
  secondaryCategoryGuesses: z.array(z.string()).default([]),
  factualSummary: z.string(),
  quotedPassage: z.string().nullable(),
  announcementDate: looseDateString,
  eventDate: looseDateString,
  geography: z.string().nullable(),
  technologyTopic: z.string().nullable(),
  importanceLevel: z.enum(["critical", "high", "medium", "low"]),
  importanceReasoning: z.string(),
  whyItMatters: z.string().nullable(),
  // PRD FR-079/080: a clearly-labeled interpretation, never presented as a
  // sourced fact -- null when the finding doesn't warrant one (e.g. routine
  // updates with no real strategic angle).
  strategicImplication: z.string().nullable(),
  // PRD FR-084/085: an optional, non-binding suggested next step -- always
  // presented as an option for a human to consider, per FR-086.
  recommendedFollowUp: z.string().nullable(),
});

export const DocumentExtractionSchema = z.object({
  findings: z.array(CandidateFindingSchema).default([]),
});

export type CandidateFinding = z.infer<typeof CandidateFindingSchema>;

import { z } from "zod";

export const ComposerOutputSchema = z.object({
  executiveSummary: z.string(),
  // Only ever populated from patterns actually present in the findings list
  // passed in -- the prompt instructs against speculating beyond it (§42).
  crossCompetitorTrends: z.array(z.string()).default([]),
  threatsAndOpportunities: z
    .array(
      z.object({
        type: z.enum(["threat", "opportunity", "neutral"]),
        description: z.string(),
        relatedFindingHeadlines: z.array(z.string()).default([]),
      })
    )
    .default([]),
  recommendedFollowUpQuestions: z.array(z.string()).default([]),
});

export type ComposerOutput = z.infer<typeof ComposerOutputSchema>;

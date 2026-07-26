import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { industries, trackedEntities, researchRuns } from "@/lib/db/schema";
import { search } from "@/lib/search";
import { generateStructured, untrustedContentBlock } from "@/lib/llm";
import { uniqueBy } from "@/lib/ts-commons";

/**
 * Setup-time "Discovery" pipeline stage: analyst names an industry, this
 * searches the web and proposes candidate competitors, but NOTHING is tracked
 * until a human approves it in the review step. See process.md's decision on
 * why this deviates slightly from the requirements doc's literal "fixed list"
 * v1 recommendation while preserving its human-approves-the-scope principle.
 */

const CompetitorCandidateSchema = z.object({
  name: z.string().min(1),
  // Alternate names, abbreviations, or former names -- widens search-query
  // recall later (PRD FR-006/010/011). Empty array if none apply.
  aliases: z.array(z.string()).default([]),
  website: z.string().nullable(),
  description: z.string().min(1),
  rationale: z.string().min(1),
  // False when the model is relying on its own background knowledge rather
  // than the supplied search results -- surfaced to the analyst as a
  // "verify before tracking" flag, never silently hidden.
  groundedInSearchResults: z.boolean(),
  supportingResultIndexes: z.array(z.number().int().min(0)).default([]),
});

const DiscoveryResultSchema = z.object({
  competitors: z.array(CompetitorCandidateSchema).min(1).max(12),
});

export interface RunDiscoveryInput {
  industryName: string;
  industryDescription?: string;
  requestedBy: string;
}

export interface RunDiscoveryResult {
  industryId: string;
  researchRunId: string;
  proposedCount: number;
}

/** Fast prelude: creates the industry + run row so a caller has real IDs to
 * redirect to immediately. See research.ts's createResearchRun for the same
 * pattern and why it's split out this way. */
export async function createDiscoveryRun(
  input: RunDiscoveryInput
): Promise<{ industryId: string; runId: string }> {
  const [industry] = await db
    .insert(industries)
    .values({
      name: input.industryName,
      description: input.industryDescription,
      createdBy: input.requestedBy,
    })
    .returning();

  const [run] = await db
    .insert(researchRuns)
    .values({
      triggerType: "discovery",
      requestedBy: input.requestedBy,
      industryId: industry.id,
      stage: "retrieving",
      question: `Discover top competitors in: ${input.industryName}`,
    })
    .returning();

  return { industryId: industry.id, runId: run.id };
}

export async function runDiscoveryStages(
  industryId: string,
  runId: string,
  input: RunDiscoveryInput
): Promise<RunDiscoveryResult> {
  try {
    const queries = [
      `top companies in ${input.industryName}`,
      `leading competitors ${input.industryName} market`,
    ];
    const resultsNested = await Promise.all(queries.map((q) => search(q, { maxResults: 8 })));
    const results = uniqueBy(resultsNested.flat(), (r) => r.url);

    await db
      .update(researchRuns)
      .set({ stage: "classifying", stats: { sourcesSearched: results.length } })
      .where(eq(researchRuns.id, runId));

    const searchResultsBlock = results
      .map(
        (r, i) =>
          `[${i}] ${r.title}\nURL: ${r.url}\n${(r.rawContent ?? r.snippet ?? "").slice(0, 1500)}`
      )
      .join("\n\n");

    const systemPrompt = [
      "You identify companies that compete in a given industry, for a competitive-intelligence tool.",
      "Ground your answer in the provided search results wherever possible, and cite which result",
      "index(es) support each competitor via supportingResultIndexes.",
      "If you are highly confident about a major competitor the search results didn't surface, you",
      "may still include it, but set groundedInSearchResults to false so a human knows to verify it.",
      "Never invent a website URL you are not confident about -- use null instead of guessing.",
      "Include any well-known alternate names, abbreviations, or former names for each company",
      "in aliases (empty array if none) -- these will be used to widen future search coverage.",
    ].join(" ");

    const userPrompt = [
      `Industry: ${input.industryName}`,
      input.industryDescription ? `Additional context: ${input.industryDescription}` : "",
      "",
      untrustedContentBlock("search_results", searchResultsBlock),
      "",
      "List the most relevant competitor companies in this industry (aim for 5-10).",
    ]
      .filter(Boolean)
      .join("\n");

    const { competitors } = await generateStructured({
      schema: DiscoveryResultSchema,
      schemaName: "discovery_result",
      systemPrompt,
      userPrompt,
      stage: "discovery",
      researchRunId: runId,
    });

    for (const c of competitors) {
      const supportingSources = c.supportingResultIndexes
        .map((i) => results[i])
        .filter((r): r is NonNullable<typeof r> => Boolean(r))
        .map((r) => ({ title: r.title, url: r.url, snippet: r.snippet }));

      const description = c.groundedInSearchResults
        ? c.description
        : `${c.description} (not confirmed in search results -- verify before tracking)`;

      await db.insert(trackedEntities).values({
        industryId,
        name: c.name,
        aliases: c.aliases,
        website: c.website,
        description,
        status: "proposed",
        discoveredVia: "agent_discovery",
        discoverySources: supportingSources,
      });
    }

    await db
      .update(researchRuns)
      .set({
        stage: "awaiting_review",
        completedAt: new Date(),
        stats: { sourcesSearched: results.length, findingsProduced: competitors.length },
      })
      .where(eq(researchRuns.id, runId));

    return { industryId, researchRunId: runId, proposedCount: competitors.length };
  } catch (err) {
    await db
      .update(researchRuns)
      .set({
        stage: "failed",
        stageDetail: err instanceof Error ? err.message : String(err),
      })
      .where(eq(researchRuns.id, runId));
    throw err;
  }
}

/** Convenience wrapper that does the prelude and waits for discovery to
 * finish before returning -- used by tests and anywhere synchronous,
 * complete-before-returning behavior is actually wanted. The Server Action
 * path uses `createDiscoveryRun` + `runDiscoveryStages` separately instead,
 * so it can redirect after just the prelude. */
export async function runCompetitorDiscovery(
  input: RunDiscoveryInput
): Promise<RunDiscoveryResult> {
  const { industryId, runId } = await createDiscoveryRun(input);
  return runDiscoveryStages(industryId, runId, input);
}

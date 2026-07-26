import { describe, it, expect, vi, beforeAll } from "vitest";
import { eq } from "drizzle-orm";

vi.mock("@/lib/db", async () => {
  const { getSharedTestDb } = await import("@/lib/db/testDb");
  const { db } = await getSharedTestDb();
  return { db };
});

// Mocked at the provider boundary (not the top-level generateStructured
// orchestrator) so the real cost-logging/rollup/retry logic in lib/llm/index.ts
// still runs against the mocked-but-realistic provider response -- this is
// what lets the cost-rollup and cost-ceiling behavior actually be exercised,
// not just the pipeline's own logic in isolation.
let mockCostPerCall = 0.01;
vi.mock("@/lib/llm/openrouter", () => ({
  generateStructuredOpenRouter: vi.fn(async (opts: { schema: { parse: (v: unknown) => unknown }; schemaName: string; userPrompt: string }) => {
    const raw = buildCannedResponse(opts.schemaName, opts.userPrompt);
    const data = opts.schema.parse(raw);
    return {
      data,
      promptTokens: 100,
      completionTokens: 50,
      costUsd: mockCostPerCall,
      latencyMs: 5,
      model: "mock-model",
      provider: "openrouter",
    };
  }),
}));

vi.mock("@/lib/search", () => ({
  search: vi.fn(async () => FIXTURE_SEARCH_RESULTS),
}));

// ---- Fixture data ----------------------------------------------------------

const FIXTURE_SEARCH_RESULTS = [
  {
    title: "Acme Corp Launch Announcement",
    url: "https://acme.com/blog/widget-pro-launch",
    publishedDate: "2026-07-01",
    rawContent:
      "MARKER_DOC_1 Acme Corp today announced the launch of Acme Widget Pro, a revolutionary " +
      'new product. "This is a great product for our customers," said the CEO in a statement. ' +
      "The launch takes effect July 1, 2026. Padding text to exceed the minimum content length " +
      "threshold required for this fixture to be processed by the pipeline under test here.",
  },
  {
    title: "TechCrunch: Acme launches Widget Pro",
    url: "https://techcrunch.com/2026/acme-widget-pro",
    publishedDate: "2026-07-02",
    rawContent:
      "MARKER_DOC_2 According to sources, Acme Corp has launched Widget Pro, its newest " +
      "offering. The report indicates the rollout began July 2, 2026, one day later than " +
      "initially expected by some industry watchers. Padding text to exceed the minimum " +
      "content length threshold required for this fixture to be processed under test here.",
  },
  {
    title: "Random Blog: Globex partnership rumor",
    url: "https://some-blog.example/globex-rumor",
    publishedDate: "2026-07-05",
    rawContent:
      "MARKER_DOC_3 Globex Inc is reportedly exploring a new partnership in the enterprise " +
      "software space, according to unnamed sources familiar with the matter discussed in " +
      "this post. Padding text to exceed the minimum content length threshold required for " +
      "this fixture to be processed by the pipeline under test in this scenario here.",
  },
  {
    title: "Unrelated Initech news",
    url: "https://example.com/initech-news",
    publishedDate: "2026-07-10",
    rawContent:
      "MARKER_DOC_4 Initech announced quarterly earnings today that were largely in line " +
      "with analyst expectations for the period, according to the filing. Padding text to " +
      "exceed the minimum content length threshold required for this fixture under test here.",
  },
];

function buildCannedResponse(schemaName: string, userPrompt: string): unknown {
  if (schemaName === "document_extraction") {
    if (userPrompt.includes("MARKER_DOC_1")) {
      return {
        findings: [
          {
            isRelevant: true,
            trackedEntityName: "Acme Corp",
            headline: "Acme Corp launches Widget Pro",
            productOrService: "Widget Pro",
            primaryCategoryGuess: "Product launch",
            secondaryCategoryGuesses: [],
            factualSummary: "Acme Corp launched Widget Pro on July 1, 2026.",
            quotedPassage: "This is a great product for our customers",
            announcementDate: "2026-07-01",
            eventDate: "2026-07-01",
            geography: null,
            technologyTopic: null,
            importanceLevel: "high",
            importanceReasoning: "Major product launch from a tracked competitor.",
            whyItMatters: "Indicates the competitor is expanding this product line.",
            strategicImplication: "May increase pressure to differentiate our own roadmap.",
            recommendedFollowUp: "Evaluate feature parity with Widget Pro.",
          },
        ],
      };
    }
    if (userPrompt.includes("MARKER_DOC_2")) {
      return {
        findings: [
          {
            isRelevant: true,
            trackedEntityName: "Acme Corp",
            headline: "Acme launches Widget Pro to market",
            productOrService: "Widget Pro",
            primaryCategoryGuess: "Product launch",
            secondaryCategoryGuesses: [],
            factualSummary: "Acme Corp rolled out Widget Pro starting July 2, 2026, per industry reports.",
            quotedPassage: "one day later than initially expected by some industry watchers",
            announcementDate: "2026-07-02",
            eventDate: "2026-07-02",
            geography: null,
            technologyTopic: null,
            importanceLevel: "high",
            importanceReasoning: "Secondary coverage corroborating a major competitor launch.",
            whyItMatters: null,
            strategicImplication: null,
            recommendedFollowUp: null,
          },
        ],
      };
    }
    if (userPrompt.includes("MARKER_DOC_3")) {
      return {
        findings: [
          {
            isRelevant: true,
            trackedEntityName: "Globex Inc",
            headline: "Globex explores new partnership",
            productOrService: null,
            primaryCategoryGuess: "Partnership",
            secondaryCategoryGuesses: [],
            factualSummary: "Globex Inc is reportedly exploring a new enterprise partnership.",
            // Deliberately fabricated -- never appears in MARKER_DOC_3's text --
            // to exercise the claim-grounding check's rejection path.
            quotedPassage: "Globex plans to acquire three companies next quarter",
            announcementDate: "2026-07-05",
            eventDate: "2026-07-05",
            geography: null,
            technologyTopic: null,
            importanceLevel: "medium",
            importanceReasoning: "Unconfirmed rumor from a single low-tier source.",
            whyItMatters: null,
            strategicImplication: null,
            recommendedFollowUp: "Monitor for an official confirmation.",
          },
        ],
      };
    }
    // MARKER_DOC_4 (Initech, not a tracked entity) and anything else: nothing relevant.
    return { findings: [] };
  }

  if (schemaName === "composer_output") {
    return {
      executiveSummary: "Test executive summary covering this run's findings.",
      crossCompetitorTrends: [],
      threatsAndOpportunities: [],
      recommendedFollowUpQuestions: ["Confirm the Globex partnership rumor with a primary source."],
    };
  }

  if (schemaName === "discovery_result") {
    return {
      competitors: [
        {
          name: "Acme Corp",
          aliases: ["Acme"],
          website: "https://acme.com",
          description: "A company in the fixture industry.",
          rationale: "Appears in the mocked search results.",
          groundedInSearchResults: true,
          supportingResultIndexes: [0],
        },
      ],
    };
  }

  return {};
}

// ---- Imports that must come after the mocks above are registered ----------

import { db } from "@/lib/db";
import {
  industries,
  categories,
  trackedEntities,
  sourcesRegistry,
  users,
  researchRuns,
  findings,
  citations,
  findingConflicts,
  documents,
  reports,
  actionItems,
} from "@/lib/db/schema";
import { seedDatabase } from "@/lib/db/seed";
import { runResearch } from "@/lib/pipeline/research";
import { runCompetitorDiscovery } from "@/lib/pipeline/discovery";
import { assertUnderDailyRunLimit, RateLimitError } from "@/lib/pipeline/rateLimit";

describe("runResearch (full pipeline, mocked search/LLM, real database)", () => {
  let acmeId: string;
  let globexId: string;
  let productLaunchCategoryId: string;
  let partnershipCategoryId: string;
  let testUserId: string;

  beforeAll(async () => {
    await seedDatabase();

    const [user] = await db.insert(users).values({ email: "pipeline-test@example.com" }).returning();
    testUserId = user.id;

    const [industry] = await db.insert(industries).values({ name: "Fixture Industry" }).returning();

    const [acme] = await db
      .insert(trackedEntities)
      .values({ industryId: industry.id, name: "Acme Corp", website: "https://acme.com", status: "approved" })
      .returning();
    acmeId = acme.id;

    const [globex] = await db
      .insert(trackedEntities)
      .values({ industryId: industry.id, name: "Globex Inc", website: "https://globex.com", status: "approved" })
      .returning();
    globexId = globex.id;

    // Registered secondary source -- exercises registry-based tiering (FR-050),
    // distinct from the own-domain tier_1 path.
    await db.insert(sourcesRegistry).values({
      name: "TechCrunch",
      url: "https://techcrunch.com",
      sourceType: "secondary_news",
      tier: "tier_2",
      isActive: true,
    });

    const productLaunch = await db.query.categories.findFirst({
      where: eq(categories.key, "product_launch"),
    });
    const partnership = await db.query.categories.findFirst({ where: eq(categories.key, "partnership") });
    productLaunchCategoryId = productLaunch!.id;
    partnershipCategoryId = partnership!.id;
  });

  it("runs end to end and produces the expected findings, dedup, conflict, and grounding outcomes", async () => {
    mockCostPerCall = 0.01;

    const result = await runResearch({
      trackedEntityIds: [acmeId, globexId],
      categoryIds: [productLaunchCategoryId, partnershipCategoryId],
      requestedBy: testUserId,
      triggerType: "on_demand",
    });

    expect(result.researchRunId).toBeTruthy();
    expect(result.reportId).toBeTruthy();

    const run = await db.query.researchRuns.findFirst({ where: eq(researchRuns.id, result.researchRunId) });
    expect(run?.stage).toBe("awaiting_review");
    expect(run?.costUsd).not.toBeNull();
    expect(run!.costUsd!).toBeGreaterThan(0);

    // 4 unique documents (deduped across the multiple queries issued).
    const runDocuments = await db.select().from(documents).where(eq(documents.researchRunId, result.researchRunId));
    expect(runDocuments.length).toBe(4);
    const initechDoc = runDocuments.find((d) => d.url.includes("initech"));
    expect(initechDoc?.relevanceStatus).toBe("irrelevant");
    const acmeDoc = runDocuments.find((d) => d.url.includes("acme.com"));
    expect(acmeDoc?.relevanceStatus).toBe("highly_relevant");

    const allRunFindings = await db.select().from(findings).where(eq(findings.researchRunId, result.researchRunId));
    // 3 candidate findings inserted (doc1, doc2, doc3); doc1+doc2 merge into
    // one primary + one duplicate; doc3's Globex finding stands alone.
    expect(allRunFindings.length).toBe(3);

    const primaryFindings = allRunFindings.filter((f) => !f.isDuplicate);
    expect(primaryFindings.length).toBe(2);
    const duplicateFindings = allRunFindings.filter((f) => f.isDuplicate);
    expect(duplicateFindings.length).toBe(1);
    expect(duplicateFindings[0].duplicateOfFindingId).toBe(
      primaryFindings.find((f) => f.trackedEntityId === acmeId)?.id
    );

    const acmeFinding = primaryFindings.find((f) => f.trackedEntityId === acmeId);
    const globexFinding = primaryFindings.find((f) => f.trackedEntityId === globexId);
    expect(acmeFinding).toBeTruthy();
    expect(globexFinding).toBeTruthy();

    // --- Conflict detection (FR-053/054): the two Acme documents disagree
    // on the event date -- must be recorded and marked disputed, and MUST
    // survive the later verification pass (which uses a different code path
    // and could silently overwrite it if hasConflict weren't threaded through).
    expect(acmeFinding!.verificationStatus).toBe("disputed");
    const conflicts = await db
      .select()
      .from(findingConflicts)
      .where(eq(findingConflicts.findingId, acmeFinding!.id));
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].claimA).toContain("2026-07-01");
    expect(conflicts[0].claimB).toContain("2026-07-02");

    // --- Primary-source-by-authority (FR-042): acme.com is tier_1, techcrunch
    // (registry) is tier_2 -- the tier_1 citation's finding must have become
    // primary, not whichever document happened to be processed first.
    const acmeCitations = await db.select().from(citations).where(eq(citations.findingId, acmeFinding!.id));
    expect(acmeCitations.length).toBe(2); // re-parented from both documents
    expect(acmeCitations.some((c) => c.sourceTier === "tier_1")).toBe(true);
    expect(acmeCitations.some((c) => c.sourceTier === "tier_2")).toBe(true);

    // --- Claim grounding (FR-096): doc1's quote is real, doc2's citation
    // rides along on the merge (not independently re-checked), Globex's
    // quote was fabricated and must be flagged.
    const acmeGroundedCitation = acmeCitations.find((c) => c.sourceUrl.includes("acme.com"));
    expect(acmeGroundedCitation?.passageGrounded).toBe(true);

    const globexCitations = await db.select().from(citations).where(eq(citations.findingId, globexFinding!.id));
    expect(globexCitations.length).toBe(1);
    expect(globexCitations[0].passageGrounded).toBe(false);
    expect(globexFinding!.verificationStatus).toBe("unverified"); // its only citation is ungrounded, so 0 grounded citations
    expect(globexFinding!.analystNotes).toContain("could not be verified");

    // --- Strategic implication / recommended follow-up wiring.
    expect(acmeFinding!.strategicImplication).toContain("differentiate");
    expect(acmeFinding!.recommendedFollowUp).toContain("feature parity");

    // --- Category matching against the seeded taxonomy.
    expect(acmeFinding!.primaryCategoryId).toBe(productLaunchCategoryId);
    expect(globexFinding!.primaryCategoryId).toBe(partnershipCategoryId);

    // --- Report content (FR-069: low-confidence findings, even "high"
    // importance ones, must not leak into criticalDevelopments).
    const report = await db.query.reports.findFirst({ where: eq(reports.id, result.reportId) });
    expect(report?.status).toBe("draft");
    const content = report!.content as {
      criticalDevelopments: unknown[];
      majorFindings: unknown[];
    };
    expect(content.majorFindings.length).toBe(2);
    expect(acmeFinding!.confidenceLevel).toBe("low"); // disputed -> low
    expect(globexFinding!.confidenceLevel).toBe("low"); // unverified -> low
    expect(content.criticalDevelopments.length).toBe(0);

    // --- Auto-drafted action items (never auto-sent).
    const items = await db.select().from(actionItems).where(eq(actionItems.reportId, result.reportId));
    expect(items.length).toBe(2);
    expect(items.every((i) => i.status === "draft")).toBe(true);
  });

  it("stops early and preserves partial results once the per-run cost ceiling is hit", async () => {
    // Default ceiling is $2.00 (pipeline/config.ts); one call at this cost
    // blows straight through it, so the second document's iteration should
    // never even begin.
    mockCostPerCall = 3.0;

    const result = await runResearch({
      trackedEntityIds: [acmeId],
      categoryIds: [productLaunchCategoryId],
      requestedBy: testUserId,
      triggerType: "on_demand",
    });

    const run = await db.query.researchRuns.findFirst({ where: eq(researchRuns.id, result.researchRunId) });
    expect(run?.stageDetail).toContain("cost limit");

    const runDocuments = await db.select().from(documents).where(eq(documents.researchRunId, result.researchRunId));
    expect(runDocuments.length).toBe(1); // stopped after the first document

    mockCostPerCall = 0.01; // reset for any later test
  });
});

describe("runCompetitorDiscovery (mocked search/LLM, real database)", () => {
  it("proposes candidates as status=proposed, never auto-approved", async () => {
    await seedDatabase();
    const [user] = await db.insert(users).values({ email: "discovery-test@example.com" }).returning();

    const result = await runCompetitorDiscovery({
      industryName: "Fixture Discovery Industry",
      requestedBy: user.id,
    });

    const proposed = await db
      .select()
      .from(trackedEntities)
      .where(eq(trackedEntities.industryId, result.industryId));
    expect(proposed.length).toBe(1);
    expect(proposed[0].status).toBe("proposed");
    expect(proposed[0].name).toBe("Acme Corp");
    expect(proposed[0].discoveredVia).toBe("agent_discovery");
  });
});

describe("assertUnderDailyRunLimit (real database)", () => {
  it("throws once a user's runs in the last 24h reach the configured limit", async () => {
    const [user] = await db.insert(users).values({ email: "ratelimit-test@example.com" }).returning();
    const limit = Number(process.env.MAX_RESEARCH_RUNS_PER_USER_PER_DAY ?? 20);

    for (let i = 0; i < limit; i++) {
      await db.insert(researchRuns).values({ triggerType: "on_demand", requestedBy: user.id });
    }

    await expect(assertUnderDailyRunLimit(user.id)).rejects.toThrow(RateLimitError);
  });

  it("does not throw for a user under the limit", async () => {
    const [user] = await db.insert(users).values({ email: "ratelimit-ok-test@example.com" }).returning();
    await db.insert(researchRuns).values({ triggerType: "on_demand", requestedBy: user.id });
    await expect(assertUnderDailyRunLimit(user.id)).resolves.toBeUndefined();
  });
});

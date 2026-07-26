import { eq, inArray, and } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  researchRuns,
  researchRunEntities,
  researchRunTopics,
  trackedEntities,
  categories,
  sourcesRegistry,
  documents,
  findings,
  citations,
  findingConflicts,
  reports,
  actionItems,
  users,
} from "@/lib/db/schema";
import { search } from "@/lib/search";
import { fetchAndExtract, classifyFetchError } from "@/lib/documents/fetch";
import type { RetrievalStatus } from "@/lib/documents/fetch";
import { generateStructured, untrustedContentBlock } from "@/lib/llm";
import { uniqueBy, truncate } from "@/lib/ts-commons";
import type { SourceTier } from "@/lib/ts-commons";
import { PIPELINE_LIMITS } from "./config";
import { jaccardSimilarity } from "./similarity";
import { resolveSourceTier } from "./sourceTier";
import { matchCategory } from "./categoryMatch";
import { deriveVerification } from "./verification";
import { isQuoteGrounded } from "./claimGrounding";
import { normalizeDate } from "./dates";
import { DocumentExtractionSchema } from "./extractionSchema";
import { ComposerOutputSchema } from "./composerSchema";
import type { ReportContent } from "./reportContent";

export interface RunResearchInput {
  trackedEntityIds: string[];
  categoryIds?: string[];
  question?: string;
  dateRangeStart?: string;
  dateRangeEnd?: string;
  geography?: string;
  requestedBy: string;
  triggerType: "on_demand" | "scheduled";
}

export interface RunResearchResult {
  researchRunId: string;
  reportId: string;
  findingsProduced: number;
}

type Entity = typeof trackedEntities.$inferSelect;
type Category = typeof categories.$inferSelect;

/**
 * Fast, synchronous prelude: resolves scope and creates the `research_run`
 * row (and its entity/topic join rows) so a caller has a real run ID to
 * redirect to immediately, without waiting for the actual pipeline (which
 * can take minutes on free-tier providers). Split out specifically so a
 * Server Action can redirect right after this resolves and run the rest via
 * `after()` -- see src/app/research/new/actions.ts.
 */
export async function createResearchRun(
  input: RunResearchInput
): Promise<{ runId: string; entities: Entity[]; categoryRows: Category[] }> {
  const entities = await db
    .select()
    .from(trackedEntities)
    .where(inArray(trackedEntities.id, input.trackedEntityIds));
  if (entities.length === 0) {
    throw new Error("runResearch requires at least one tracked entity.");
  }

  const categoryRows =
    input.categoryIds && input.categoryIds.length > 0
      ? await db.select().from(categories).where(inArray(categories.id, input.categoryIds))
      : await db.select().from(categories).where(eq(categories.isActive, true));

  const [run] = await db
    .insert(researchRuns)
    .values({
      triggerType: input.triggerType,
      requestedBy: input.requestedBy,
      question: input.question,
      industryId: entities[0].industryId,
      dateRangeStart: input.dateRangeStart,
      dateRangeEnd: input.dateRangeEnd,
      geography: input.geography,
      stage: "planning",
    })
    .returning();

  // Record exactly what was in scope for this run (requirements §26).
  await db.insert(researchRunEntities).values(entities.map((e) => ({ researchRunId: run.id, trackedEntityId: e.id })));
  if (categoryRows.length > 0) {
    await db
      .insert(researchRunTopics)
      .values(categoryRows.map((c) => ({ researchRunId: run.id, categoryId: c.id })));
  }

  return { runId: run.id, entities, categoryRows };
}

/** Runs the actual pipeline stages against an already-created run, marking
 * the run "failed" (with the error message preserved) rather than leaving it
 * stuck in whatever stage it was in if something throws. */
export async function runPipelineStages(
  runId: string,
  entities: Entity[],
  categoryRows: Category[],
  input: RunResearchInput
): Promise<RunResearchResult> {
  try {
    return await executePipeline(runId, entities, categoryRows, input);
  } catch (err) {
    await db
      .update(researchRuns)
      .set({ stage: "failed", stageDetail: err instanceof Error ? err.message : String(err) })
      .where(eq(researchRuns.id, runId));
    throw err;
  }
}

/** Convenience wrapper that does the prelude and waits for the full pipeline
 * to finish before returning -- used by tests and anywhere synchronous,
 * complete-before-returning behavior is actually wanted. The Server Action
 * path uses `createResearchRun` + `runPipelineStages` separately instead, so
 * it can redirect after just the prelude. */
export async function runResearch(input: RunResearchInput): Promise<RunResearchResult> {
  const { runId, entities, categoryRows } = await createResearchRun(input);
  return runPipelineStages(runId, entities, categoryRows, input);
}

async function executePipeline(
  runId: string,
  entities: Entity[],
  categoryRows: Category[],
  input: RunResearchInput
): Promise<RunResearchResult> {
  // ---- Stage: planning -- build search queries -----------------------------
  const queries: string[] = [];
  for (const entity of entities) {
    const topicKeywords =
      categoryRows.length > 0
        ? categoryRows.slice(0, PIPELINE_LIMITS.maxQueriesPerEntity).map((c) => c.label)
        : ["news announcement"];
    for (const keyword of topicKeywords) {
      queries.push(`${entity.name} ${keyword}`);
    }
    if (input.question) {
      queries.push(`${entity.name} ${input.question}`);
    }
    // FR-006/010/011: widen recall with one alias-based query per entity
    // (not one per alias -- that would multiply query volume unboundedly)
    // rather than only ever searching the canonical name.
    const aliases = (entity.aliases as string[] | null) ?? [];
    if (aliases.length > 0) {
      queries.push(`${aliases[0]} ${topicKeywords[0]}`);
    }
  }

  // ---- Stage: retrieving -----------------------------------------------------
  await db.update(researchRuns).set({ stage: "retrieving" }).where(eq(researchRuns.id, runId));

  const resultsNested = await Promise.all(
    queries.map((q) => search(q, { maxResults: PIPELINE_LIMITS.maxResultsPerQuery }))
  );
  const searchResults = uniqueBy(resultsNested.flat(), (r) => r.url).slice(
    0,
    PIPELINE_LIMITS.maxDocumentsPerRun
  );

  const registryRows = await db
    .select()
    .from(sourcesRegistry)
    .where(eq(sourcesRegistry.isActive, true));
  const registryTierByDomain = new Map<string, SourceTier>();
  for (const r of registryRows) {
    try {
      registryTierByDomain.set(new URL(r.url).hostname.replace(/^www\./, ""), r.tier);
    } catch {
      // malformed registry URL -- skip, don't fail the run over it
    }
  }

  // Indexed by canonical name AND every alias, so the model can identify a
  // document that only ever refers to the entity by an alternate name.
  const entityByExactName = new Map(entities.flatMap((e) => {
    const aliases = (e.aliases as string[] | null) ?? [];
    return [e.name.toLowerCase(), ...aliases.map((a) => a.toLowerCase())].map(
      (key) => [key, e] as const
    );
  }));

  // ---- Stage: extracting (per document: fetch + classify + score inline) ---
  await db.update(researchRuns).set({ stage: "extracting" }).where(eq(researchRuns.id, runId));

  let documentsProcessed = 0;
  let stoppedEarlyReason: string | null = null;

  for (const result of searchResults) {
    // FR-017/NFR-012: stop safely once the run's rolled-up cost crosses the
    // configured ceiling, rather than an unbounded number of paid LLM calls.
    // Re-read from the DB (not a local counter) since generateStructured()
    // writes the authoritative total after every call.
    const [{ costUsd: costSoFar }] = await db
      .select({ costUsd: researchRuns.costUsd })
      .from(researchRuns)
      .where(eq(researchRuns.id, runId));
    if ((costSoFar ?? 0) >= PIPELINE_LIMITS.maxCostUsdPerRun) {
      stoppedEarlyReason = `Stopped early: reached the per-run cost limit ($${PIPELINE_LIMITS.maxCostUsdPerRun}). ${documentsProcessed} of ${searchResults.length} documents were processed.`;
      console.warn(stoppedEarlyReason);
      break;
    }

    let text = result.rawContent && result.rawContent.length > 200 ? result.rawContent : null;
    // "retrieved" whenever rawContent was usable as-is (no fetch attempted);
    // overwritten below if an actual fetch is attempted and fails.
    let retrievalStatus: RetrievalStatus | "retrieved" = "retrieved";

    if (!text) {
      try {
        const extracted = await fetchAndExtract(result.url);
        text = extracted.text;
      } catch (fetchErr) {
        text = "";
        retrievalStatus = classifyFetchError(fetchErr);
        console.warn(`Document fetch failed for ${result.url}:`, fetchErr);
      }
    }

    // One consistently-truncated copy of the text is used for storage, the
    // LLM prompt, AND the claim-grounding check below -- previously the
    // prompt saw more text (via untrustedContentBlock's own default cap)
    // than what got stored/checked, which would have made grounding checks
    // unreliable for anything quoted from the tail of a long document.
    const documentText = text ? truncate(text, PIPELINE_LIMITS.maxDocumentTextChars) : null;

    const [doc] = await db
      .insert(documents)
      .values({
        researchRunId: runId,
        url: result.url,
        title: result.title,
        publicationDate: normalizeDate(result.publishedDate),
        extractedText: documentText,
        fetchStatus: documentText ? "retrieved" : retrievalStatus,
      })
      .returning();
    documentsProcessed++;

    if (!documentText || documentText.trim().length < 100) continue; // too little content to extract from

    const entityNames = entities
      .map((e) => {
        const aliases = (e.aliases as string[] | null) ?? [];
        return aliases.length > 0 ? `${e.name} (also known as: ${aliases.join(", ")})` : e.name;
      })
      .join("; ");
    const categoryLabels = categoryRows.map((c) => c.label).join(", ") || "(no specific topic filter)";

    const systemPrompt = [
      "You extract competitive-intelligence findings from a single web document for a",
      "competitive-intelligence research tool. Only report findings about the specific",
      "companies listed as tracked entities -- ignore mentions of any other company.",
      "If the document isn't about any of the tracked entities, or contains no",
      "substantive new information (e.g. it's a generic listing page, an ad, or",
      "irrelevant), return an empty findings array or set isRelevant to false.",
      "Every factual field must be directly supported by the document text -- never invent",
      "a date, figure, or quote that isn't there. Use null for anything not stated.",
      "strategicImplication is your interpretation of what the fact might mean for a company",
      "watching this competitor -- clearly label it as reasoning, not another fact, and set it to",
      "null when there's no real strategic angle. recommendedFollowUp is an optional, non-binding",
      "suggested next step (e.g. 'verify pricing directly', 'monitor for a broader rollout') --",
      "never a directive, and null when nothing warrants one.",
    ].join(" ");

    const userPrompt = [
      `Tracked entities (only report on these): ${entityNames}`,
      `Topics of interest: ${categoryLabels}`,
      input.question ? `Research question: ${input.question}` : "",
      input.dateRangeStart || input.dateRangeEnd
        ? `Date range of interest: ${input.dateRangeStart ?? "any"} to ${input.dateRangeEnd ?? "any"}`
        : "",
      "",
      untrustedContentBlock("document", documentText, PIPELINE_LIMITS.maxDocumentTextChars),
    ]
      .filter(Boolean)
      .join("\n");

    let extraction;
    try {
      extraction = await generateStructured({
        schema: DocumentExtractionSchema,
        schemaName: "document_extraction",
        systemPrompt,
        userPrompt,
        stage: "extractor",
        researchRunId: runId,
      });
    } catch (llmErr) {
      console.warn(`Extraction failed for document ${doc.id}:`, llmErr);
      continue;
    }

    // PRD FR-024/025: binary coverage of the relevance taxonomy (the full
    // 4-level scale -- highly/potentially relevant, low relevance, irrelevant
    // -- would need a graded judgment from the model rather than the boolean
    // isRelevant flag already collected; deferred, tracked in the
    // traceability doc).
    const hasRelevantMatch = extraction.findings.some(
      (c) => c.isRelevant && entityByExactName.has(c.trackedEntityName.toLowerCase())
    );
    await db
      .update(documents)
      .set({ relevanceStatus: hasRelevantMatch ? "highly_relevant" : "irrelevant" })
      .where(eq(documents.id, doc.id));

    for (const candidate of extraction.findings) {
      if (!candidate.isRelevant) continue;
      const entity = entityByExactName.get(candidate.trackedEntityName.toLowerCase());
      if (!entity) continue; // model named a company outside the requested scope -- drop it

      const primaryCategoryId = matchCategory(candidate.primaryCategoryGuess, categoryRows);
      const secondaryCategoryIds = candidate.secondaryCategoryGuesses
        .map((g) => matchCategory(g, categoryRows))
        .filter((id): id is string => Boolean(id));

      const [finding] = await db
        .insert(findings)
        .values({
          researchRunId: runId,
          trackedEntityId: entity.id,
          headline: candidate.headline,
          productOrService: candidate.productOrService,
          primaryCategoryId,
          secondaryCategoryIds,
          announcementDate: normalizeDate(candidate.announcementDate),
          eventDate: normalizeDate(candidate.eventDate),
          publicationDate: normalizeDate(result.publishedDate),
          geography: candidate.geography,
          technologyTopic: candidate.technologyTopic,
          factualSummary: candidate.factualSummary,
          whyItMatters: candidate.whyItMatters,
          strategicImplication: candidate.strategicImplication,
          recommendedFollowUp: candidate.recommendedFollowUp,
          importanceLevel: candidate.importanceLevel,
          importanceReasoning: candidate.importanceReasoning,
        })
        .returning();

      const tier = resolveSourceTier(result.url, entity.website, registryTierByDomain);
      await db.insert(citations).values({
        findingId: finding.id,
        documentId: doc.id,
        sourceTitle: result.title || doc.title || result.url,
        sourceUrl: result.url,
        publicationDate: normalizeDate(result.publishedDate),
        sourceTier: tier,
        quotedPassage: candidate.quotedPassage,
        passageGrounded: isQuoteGrounded(candidate.quotedPassage, documentText),
      });
    }
  }

  // ---- Stage: deduplicating -------------------------------------------------
  await db.update(researchRuns).set({ stage: "deduplicating" }).where(eq(researchRuns.id, runId));

  const runFindings = await db.select().from(findings).where(eq(findings.researchRunId, runId));
  const assigned = new Set<string>();
  const clusters: (typeof runFindings)[] = [];

  for (const f of runFindings) {
    if (assigned.has(f.id)) continue;
    assigned.add(f.id);
    const cluster = [f];
    for (const g of runFindings) {
      if (assigned.has(g.id) || g.id === f.id) continue;
      if (!f.trackedEntityId || f.trackedEntityId !== g.trackedEntityId) continue;

      const sameDate =
        (f.eventDate && g.eventDate && f.eventDate === g.eventDate) ||
        (f.announcementDate && g.announcementDate && f.announcementDate === g.announcementDate);
      const similarity = jaccardSimilarity(f.headline, g.headline);
      const isDuplicate = (sameDate && similarity >= 0.25) || similarity >= 0.5;
      if (!isDuplicate) continue;

      assigned.add(g.id);
      cluster.push(g);
    }
    clusters.push(cluster);
  }

  const TIER_RANK: Record<SourceTier, number> = { tier_1: 0, tier_2: 1, tier_3: 2, tier_4: 3 };
  let duplicatesRemoved = 0;

  for (const cluster of clusters) {
    if (cluster.length <= 1) continue;

    // FR-042: the most authoritative member becomes primary, not whichever
    // was inserted first.
    const bestTierRank = new Map<string, number>();
    for (const member of cluster) {
      const memberCitations = await db.select().from(citations).where(eq(citations.findingId, member.id));
      const rank = memberCitations.reduce((best, c) => {
        const r = c.sourceTier ? TIER_RANK[c.sourceTier] : 4;
        return Math.min(best, r);
      }, 4);
      bestTierRank.set(member.id, rank);
    }
    const primary = cluster.reduce((best, m) =>
      (bestTierRank.get(m.id) ?? 4) < (bestTierRank.get(best.id) ?? 4) ? m : best
    );
    const others = cluster.filter((m) => m.id !== primary.id);

    let disputed = false;
    for (const other of others) {
      // FR-053/054: a clustered "same event" pair that disagrees on the date
      // or has a materially different summary is a conflict to surface, not
      // a merge to perform silently -- e.g. "sources report different launch
      // dates" is the requirements doc's own canonical example.
      const dateConflict = Boolean(
        primary.eventDate && other.eventDate && primary.eventDate !== other.eventDate
      );
      const summaryConflict = jaccardSimilarity(primary.factualSummary, other.factualSummary) < 0.3;

      if (dateConflict || summaryConflict) {
        disputed = true;
        const [primaryCitation] = await db
          .select()
          .from(citations)
          .where(eq(citations.findingId, primary.id))
          .limit(1);
        const [otherCitation] = await db
          .select()
          .from(citations)
          .where(eq(citations.findingId, other.id))
          .limit(1);

        await db.insert(findingConflicts).values({
          findingId: primary.id,
          claimA: dateConflict ? `Event date: ${primary.eventDate}` : primary.factualSummary,
          claimACitationId: primaryCitation?.id,
          claimB: dateConflict ? `Event date: ${other.eventDate}` : other.factualSummary,
          claimBCitationId: otherCitation?.id,
          possibleReason: dateConflict
            ? "Sources report different dates for the same event."
            : "Sources describe the same clustered event with materially different details.",
        });
      }

      duplicatesRemoved++;
      await db.update(citations).set({ findingId: primary.id }).where(eq(citations.findingId, other.id));
      await db
        .update(findings)
        .set({ isDuplicate: true, duplicateOfFindingId: primary.id })
        .where(eq(findings.id, other.id));
    }

    if (disputed) {
      await db
        .update(findings)
        .set({ verificationStatus: "disputed" })
        .where(eq(findings.id, primary.id));
    }
  }

  // ---- Stage: verifying -------------------------------------------------------
  await db.update(researchRuns).set({ stage: "verifying" }).where(eq(researchRuns.id, runId));

  const primaryFindings = await db
    .select()
    .from(findings)
    .where(and(eq(findings.researchRunId, runId), eq(findings.isDuplicate, false)));

  for (const finding of primaryFindings) {
    const findingCitations = await db
      .select()
      .from(citations)
      .where(eq(citations.findingId, finding.id));

    // Only grounded citations count as evidence -- an ungrounded quote isn't
    // corroboration, it's an unverified assertion (FR-096).
    const groundedCitations = findingCitations.filter((c) => c.passageGrounded);
    const tiers = groundedCitations
      .map((c) => c.sourceTier)
      .filter((t): t is SourceTier => Boolean(t));
    const verification = deriveVerification({
      citationCount: groundedCitations.length,
      tiers,
      // The dedup stage already marked this "disputed" if a clustered
      // duplicate conflicted with it on a key fact -- preserve that rather
      // than letting the tier-based rule below silently overwrite it.
      hasConflict: finding.verificationStatus === "disputed",
    });

    const hasUngroundedCitation = findingCitations.some((c) => !c.passageGrounded);
    const analystNotes = hasUngroundedCitation
      ? "One or more quoted passages could not be verified against the source text -- review before relying on this finding."
      : null;

    await db
      .update(findings)
      .set({
        verificationStatus: verification.verificationStatus,
        confidenceLevel: verification.confidenceLevel,
        analystNotes,
      })
      .where(eq(findings.id, finding.id));
  }

  // ---- Stage: synthesizing + composing ---------------------------------------
  await db.update(researchRuns).set({ stage: "synthesizing" }).where(eq(researchRuns.id, runId));

  const finalFindings = await db
    .select()
    .from(findings)
    .where(and(eq(findings.researchRunId, runId), eq(findings.isDuplicate, false)));

  const entityById = new Map(entities.map((e) => [e.id, e]));
  const categoryById = new Map(categoryRows.map((c) => [c.id, c]));

  const findingSummaryLines = finalFindings.map((f) => {
    const entityName = f.trackedEntityId ? entityById.get(f.trackedEntityId)?.name : "Unknown";
    const categoryLabel = f.primaryCategoryId ? categoryById.get(f.primaryCategoryId)?.label : "Uncategorized";
    return `- [${f.importanceLevel ?? "unrated"}] ${entityName} -- ${f.headline} (${categoryLabel}): ${f.factualSummary}`;
  });

  let composerOutput;
  if (findingSummaryLines.length > 0) {
    composerOutput = await generateStructured({
      schema: ComposerOutputSchema,
      schemaName: "composer_output",
      systemPrompt: [
        "You write the executive-summary section of a competitive-intelligence brief.",
        "Base everything strictly on the findings list provided -- do not introduce facts",
        "not present in it. Only report a cross-competitor trend if it's supported by two",
        "or more of the findings listed.",
      ].join(" "),
      userPrompt: [
        `Findings from this research run:`,
        untrustedContentBlock("findings", findingSummaryLines.join("\n")),
      ].join("\n"),
      stage: "composer",
      researchRunId: runId,
    });
  } else {
    composerOutput = {
      executiveSummary: "No relevant findings were identified for the selected scope and time period.",
      crossCompetitorTrends: [],
      threatsAndOpportunities: [],
      recommendedFollowUpQuestions: [],
    };
  }

  const allCitations = await db
    .select()
    .from(citations)
    .where(
      inArray(
        citations.findingId,
        finalFindings.map((f) => f.id)
      )
    );

  const reportContent: ReportContent = {
    reportScope: {
      entities: entities.map((e) => e.name),
      categories: categoryRows.map((c) => c.label),
      dateRangeStart: input.dateRangeStart ?? null,
      dateRangeEnd: input.dateRangeEnd ?? null,
      geography: input.geography ?? null,
      question: input.question ?? null,
    },
    executiveSummary: composerOutput.executiveSummary,
    // FR-069: low-confidence findings don't automatically enter the
    // executive summary, regardless of how important they'd otherwise look --
    // a reviewer has to explicitly promote one (by editing/approving it),
    // not have it show up there by default.
    criticalDevelopments: finalFindings
      .filter(
        (f) =>
          (f.importanceLevel === "critical" || f.importanceLevel === "high") &&
          f.confidenceLevel !== "low"
      )
      .map((f) => ({ id: f.id, headline: f.headline, whyItMatters: f.whyItMatters, summary: f.factualSummary })),
    majorFindings: finalFindings.map((f) => ({
      id: f.id,
      headline: f.headline,
      entity: (f.trackedEntityId ? entityById.get(f.trackedEntityId)?.name : null) ?? null,
      category: (f.primaryCategoryId ? categoryById.get(f.primaryCategoryId)?.label : null) ?? null,
      importance: f.importanceLevel,
      confidence: f.confidenceLevel,
      verification: f.verificationStatus,
      summary: f.factualSummary,
    })),
    competitorUpdates: entities.map((e) => ({
      entity: e.name,
      findings: finalFindings.filter((f) => f.trackedEntityId === e.id).map((f) => f.headline),
    })),
    crossCompetitorTrends: composerOutput.crossCompetitorTrends,
    threatsAndOpportunities: composerOutput.threatsAndOpportunities,
    recommendedFollowUpQuestions: composerOutput.recommendedFollowUpQuestions,
    sourceList: uniqueBy(allCitations, (c) => c.sourceUrl).map((c) => ({
      title: c.sourceTitle,
      url: c.sourceUrl,
      tier: c.sourceTier,
    })),
    methodologyNotes: {
      sourcesSearched: searchResults.length,
      documentsProcessed,
      findingsProduced: finalFindings.length,
      duplicatesRemoved,
    },
  };

  await db.update(researchRuns).set({ stage: "composing" }).where(eq(researchRuns.id, runId));

  const [report] = await db
    .insert(reports)
    .values({
      researchRunId: runId,
      type: "executive_brief",
      title: `Competitive Intelligence Brief -- ${entities.map((e) => e.name).join(", ")}`,
      status: "draft",
      // The jsonb column is typed generically (Record<string, unknown>) at the
      // schema layer so src/lib/db doesn't need to depend on pipeline types;
      // ReportContent is the real shape, enforced at this boundary instead.
      content: reportContent as unknown as Record<string, unknown>,
    })
    .returning();

  // Auto-draft, never auto-send: an email notification and a follow-up
  // calendar reminder are prepared here as DRAFTS only. Nothing here calls
  // the Gmail/Calendar APIs -- that only happens from an explicit human
  // approval action (see src/app/research/[runId]/google-actions.ts) gated
  // on the "distribution.authorize" permission. See process.md's governance
  // decisions: the agent may draft, a human must send.
  const requester = await db.query.users.findFirst({ where: eq(users.id, input.requestedBy) });
  await db.insert(actionItems).values({
    reportId: report.id,
    type: "email",
    status: "draft",
    payload: {
      to: requester?.email ?? "",
      subject: report.title,
      body: `${reportContent.executiveSummary}\n\n(Full brief and findings are in the app.)`,
    },
  });

  const followUpStart = new Date();
  followUpStart.setDate(followUpStart.getDate() + 7);
  followUpStart.setHours(10, 0, 0, 0);
  const followUpEnd = new Date(followUpStart.getTime() + 30 * 60_000);
  await db.insert(actionItems).values({
    reportId: report.id,
    type: "calendar_event",
    status: "draft",
    payload: {
      title: `Follow-up: ${report.title}`,
      description: "Review recommended follow-up questions from this competitive-intelligence brief.",
      startTime: followUpStart.toISOString(),
      endTime: followUpEnd.toISOString(),
    },
  });

  await db
    .update(researchRuns)
    .set({
      stage: "awaiting_review",
      stageDetail: stoppedEarlyReason,
      completedAt: new Date(),
      stats: {
        sourcesSearched: searchResults.length,
        documentsProcessed,
        findingsProduced: finalFindings.length,
        duplicatesRemoved,
      },
    })
    .where(eq(researchRuns.id, runId));

  return { researchRunId: runId, reportId: report.id, findingsProduced: finalFindings.length };
}

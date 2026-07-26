import {
  pgTable,
  text,
  timestamp,
  boolean,
  real,
  integer,
  jsonb,
  pgEnum,
  primaryKey,
  date,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { industries, categories } from "./taxonomy";

// ---------------------------------------------------------------------------
// Enums -- constrained at the database level, not just in application code.
// Every one of these maps directly to a controlled vocabulary the requirements
// docs specify explicitly (source tiers §22, verification labels §23,
// importance scale §37, run stages §76, etc).
// ---------------------------------------------------------------------------

export const entityStatusEnum = pgEnum("entity_status", [
  "proposed", // suggested by the discovery agent, awaiting analyst decision
  "approved", // analyst chose to track it
  "rejected", // analyst declined it
]);

export const sourceTierEnum = pgEnum("source_tier", [
  "tier_1", // primary/authoritative -- company filings, regulators, official docs
  "tier_2", // highly credible secondary -- major business/financial press
  "tier_3", // specialist/supporting -- trade press, conference materials
  "tier_4", // low-confidence discovery only -- social media, forums, aggregators
]);

export const triggerTypeEnum = pgEnum("trigger_type", [
  "discovery", // the setup-wizard competitor-discovery run
  "scheduled", // weekly/monthly monitoring
  "on_demand", // analyst-initiated research question
]);

export const runStageEnum = pgEnum("run_stage", [
  "planning",
  "retrieving",
  "extracting",
  "deduplicating",
  "classifying",
  "verifying",
  "synthesizing",
  "composing",
  "awaiting_review",
  "approved",
  "rejected",
  "failed",
]);

export const importanceEnum = pgEnum("importance_level", [
  "critical",
  "high",
  "medium",
  "low",
]);

export const confidenceEnum = pgEnum("confidence_level", ["high", "medium", "low"]);

export const verificationStatusEnum = pgEnum("verification_status", [
  "confirmed", // one authoritative primary source
  "corroborated", // 2+ independent credible secondary sources agree
  "single_source", // only one secondary source -- flagged, not hidden
  "unverified", // could not be corroborated at all
  "disputed", // sources actively conflict
]);

export const reviewStatusEnum = pgEnum("finding_review_status", [
  "pending",
  "approved",
  "edited",
  "rejected",
]);

export const reportTypeEnum = pgEnum("report_type", [
  "executive_brief",
  "detailed_analyst",
]);

export const reportStatusEnum = pgEnum("report_status", [
  "draft",
  "pending_approval",
  "approved",
  "sent",
]);

export const relevanceStatusEnum = pgEnum("relevance_status", [
  "highly_relevant",
  "potentially_relevant",
  "low_relevance",
  "irrelevant",
]);

// ---------------------------------------------------------------------------
// Tracked entities (competitors) & the approved source registry
// ---------------------------------------------------------------------------

export const trackedEntities = pgTable("tracked_entity", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  industryId: text("industry_id")
    .notNull()
    .references(() => industries.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  // PRD FR-006/010/011: alternate names, abbreviations, or former names used
  // to widen search-query recall beyond the canonical name alone.
  aliases: jsonb("aliases").$type<string[]>().default([]),
  website: text("website"),
  description: text("description"),
  status: entityStatusEnum("status").notNull().default("proposed"),
  // How this entity entered the system: "agent_discovery" or "manual".
  discoveredVia: text("discovered_via").notNull().default("manual"),
  // Citations backing the discovery agent's proposal, e.g. [{title,url,snippet}] --
  // lets the analyst see *why* the agent suggested this competitor before approving it.
  discoverySources: jsonb("discovery_sources").$type<
    Array<{ title: string; url: string; snippet?: string }>
  >(),
  decidedBy: text("decided_by").references(() => users.id),
  decidedAt: timestamp("decided_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const sourcesRegistry = pgTable("source_registry", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  // Null trackedEntityId = a general secondary-source outlet (e.g. a trade
  // publication) rather than one company's own newsroom/IR page.
  trackedEntityId: text("tracked_entity_id").references(() => trackedEntities.id, {
    onDelete: "cascade",
  }),
  name: text("name").notNull(),
  url: text("url").notNull(),
  sourceType: text("source_type").notNull(), // official_website | newsroom | investor_relations | regulatory | product_docs | press | secondary_news | industry_publication | ...
  tier: sourceTierEnum("tier").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  addedBy: text("added_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Scheduled monitoring -- recurring weekly research runs per industry
// (requirements' core "recurring monitoring" use case). One schedule per
// industry (enforced via unique industryId) keeps this simple: a cron route
// checks daily whether today matches dayOfWeek and the schedule hasn't
// already fired this week, then kicks off a normal "scheduled" research run
// against whichever competitors/categories are currently approved -- so the
// schedule always reflects the live tracked-entity set, not a frozen list.
// ---------------------------------------------------------------------------

export const scheduledMonitors = pgTable("scheduled_monitor", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  industryId: text("industry_id")
    .notNull()
    .unique()
    .references(() => industries.id, { onDelete: "cascade" }),
  // Empty array = all active categories at run time, same convention as
  // on-demand research runs leaving categoryIds unset.
  categoryIds: jsonb("category_ids").$type<string[]>().default([]),
  dayOfWeek: integer("day_of_week").notNull(), // 0=Sunday..6=Saturday (UTC, matches Date#getUTCDay)
  hourUtc: integer("hour_utc").notNull().default(9),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: text("created_by").references(() => users.id),
  lastTriggeredAt: timestamp("last_triggered_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Research runs -- one row per pipeline execution (discovery, scheduled, or
// on-demand). Stage transitions are what drive the progress UI (requirements §76).
// ---------------------------------------------------------------------------

export const researchRuns = pgTable("research_run", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  triggerType: triggerTypeEnum("trigger_type").notNull(),
  requestedBy: text("requested_by").references(() => users.id),
  question: text("question"), // free-text research question, for on_demand runs
  industryId: text("industry_id").references(() => industries.id),
  dateRangeStart: date("date_range_start"),
  dateRangeEnd: date("date_range_end"),
  geography: text("geography"),
  stage: runStageEnum("stage").notNull().default("planning"),
  stageDetail: text("stage_detail"), // short human-readable progress note for the current stage
  stats: jsonb("stats").$type<{
    sourcesSearched?: number;
    documentsProcessed?: number;
    findingsProduced?: number;
    duplicatesRemoved?: number;
  }>(),
  costUsd: real("cost_usd").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
});

export const researchRunEntities = pgTable(
  "research_run_entity",
  {
    researchRunId: text("research_run_id")
      .notNull()
      .references(() => researchRuns.id, { onDelete: "cascade" }),
    trackedEntityId: text("tracked_entity_id")
      .notNull()
      .references(() => trackedEntities.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.researchRunId, t.trackedEntityId] })]
);

export const researchRunTopics = pgTable(
  "research_run_topic",
  {
    researchRunId: text("research_run_id")
      .notNull()
      .references(() => researchRuns.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.researchRunId, t.categoryId] })]
);

// ---------------------------------------------------------------------------
// Documents -- every page/PDF/article the Retriever opened, kept regardless of
// whether it produced a finding (needed to answer "how many sources were
// searched/processed", requirements §75/§80).
// ---------------------------------------------------------------------------

export const documents = pgTable("document", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  researchRunId: text("research_run_id")
    .notNull()
    .references(() => researchRuns.id, { onDelete: "cascade" }),
  sourceRegistryId: text("source_registry_id").references(() => sourcesRegistry.id),
  url: text("url").notNull(),
  title: text("title"),
  sourceType: text("source_type"),
  publicationDate: date("publication_date"),
  retrievalDate: timestamp("retrieval_date").defaultNow().notNull(),
  // Extracted plain text, truncated to a sane cap before storage -- large PDFs/
  // transcripts are chunked upstream, not stored whole here.
  extractedText: text("extracted_text"),
  contentHash: text("content_hash"), // for near-duplicate document detection
  // PRD FR-019: retrieved | blocked | paywalled | unavailable | unsupported | failed
  fetchStatus: text("fetch_status").notNull().default("retrieved"),
  // PRD FR-024/025: set after extraction runs against this document; null if
  // extraction was never attempted (e.g. fetch failed first).
  relevanceStatus: relevanceStatusEnum("relevance_status"),
});

// ---------------------------------------------------------------------------
// Findings -- the atomic unit of the whole product. Field set mirrors
// requirements §36 closely; every AI-authored field is distinguishable from
// analyst edits via the audit log, not by separate columns here.
// ---------------------------------------------------------------------------

export const findings = pgTable("finding", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  researchRunId: text("research_run_id")
    .notNull()
    .references(() => researchRuns.id, { onDelete: "cascade" }),
  trackedEntityId: text("tracked_entity_id").references(() => trackedEntities.id),

  headline: text("headline").notNull(),
  productOrService: text("product_or_service"),
  primaryCategoryId: text("primary_category_id").references(() => categories.id),
  secondaryCategoryIds: jsonb("secondary_category_ids").$type<string[]>().default([]),

  announcementDate: date("announcement_date"),
  publicationDate: date("publication_date"),
  eventDate: date("event_date"),
  geography: text("geography"),
  customerSegment: text("customer_segment"),
  technologyTopic: text("technology_topic"),

  factualSummary: text("factual_summary").notNull(),
  whyItMatters: text("why_it_matters"), // required for critical/high findings, §50
  strategicImplication: text("strategic_implication"), // clearly-labeled interpretation, §44
  recommendedFollowUp: text("recommended_follow_up"), // clearly-labeled suggestion, §45 -- never auto-actioned

  importanceLevel: importanceEnum("importance_level"),
  importanceReasoning: text("importance_reasoning"), // §38 -- must explain the rating
  confidenceLevel: confidenceEnum("confidence_level"),
  verificationStatus: verificationStatusEnum("verification_status")
    .notNull()
    .default("unverified"),

  isDuplicate: boolean("is_duplicate").notNull().default(false),
  duplicateOfFindingId: text("duplicate_of_finding_id"),
  previousRelatedFindingId: text("previous_related_finding_id"), // §31 -- links updates to prior findings

  reviewStatus: reviewStatusEnum("review_status").notNull().default("pending"),
  analystNotes: text("analyst_notes"),
  reviewedBy: text("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at"),

  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const citations = pgTable("citation", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  findingId: text("finding_id")
    .notNull()
    .references(() => findings.id, { onDelete: "cascade" }),
  documentId: text("document_id").references(() => documents.id),
  sourceTitle: text("source_title").notNull(),
  publisher: text("publisher"),
  sourceUrl: text("source_url").notNull(),
  publicationDate: date("publication_date"),
  sourceType: text("source_type"),
  sourceTier: sourceTierEnum("source_tier"),
  quotedPassage: text("quoted_passage"), // the exact evidence text this citation backs
  // PRD FR-096: whether quotedPassage was actually found in (or closely
  // matches) the source document text -- checked programmatically, not
  // trusted from the model's own claim. Null quote => trivially true.
  passageGrounded: boolean("passage_grounded").notNull().default(true),
});

/**
 * Conflicting claims between sources on the same finding (requirements §24, §49).
 * Kept separate from `findings` rather than a boolean flag, because a conflict
 * needs to preserve BOTH versions with their own sources, not just note that
 * disagreement exists.
 */
export const findingConflicts = pgTable("finding_conflict", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  findingId: text("finding_id")
    .notNull()
    .references(() => findings.id, { onDelete: "cascade" }),
  claimA: text("claim_a").notNull(),
  claimACitationId: text("claim_a_citation_id").references(() => citations.id),
  claimB: text("claim_b").notNull(),
  claimBCitationId: text("claim_b_citation_id").references(() => citations.id),
  possibleReason: text("possible_reason"),
  resolutionStatus: text("resolution_status").notNull().default("unresolved"), // unresolved | resolved_by_human
  resolvedBy: text("resolved_by").references(() => users.id),
  resolvedAt: timestamp("resolved_at"),
});

// ---------------------------------------------------------------------------
// Reports -- the composed brief. Content is structured JSON (section -> content)
// so the same data can render as a web view, PDF, or email export without
// re-deriving it from findings each time.
// ---------------------------------------------------------------------------

export const reports = pgTable("report", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  researchRunId: text("research_run_id")
    .notNull()
    .references(() => researchRuns.id, { onDelete: "cascade" }),
  type: reportTypeEnum("type").notNull().default("executive_brief"),
  title: text("title").notNull(),
  status: reportStatusEnum("status").notNull().default("draft"),
  content: jsonb("content").$type<Record<string, unknown>>(), // structured sections per §52
  generatedAt: timestamp("generated_at").defaultNow().notNull(),
  approvedBy: text("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at"),
});

import { pgTable, text, timestamp, integer, real, jsonb, pgEnum } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { researchRuns, reports } from "./intel";

// ---------------------------------------------------------------------------
// Audit log -- every human edit/approval AND every agent-authored change,
// recorded the same way (requirements §66, §80). This is a security control as
// much as a compliance one: it's what makes "who changed this and from what"
// answerable after the fact.
// ---------------------------------------------------------------------------

export const auditLog = pgTable("audit_log", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  // Null actorUserId = the system/agent made this change autonomously (e.g. an
  // agent-authored finding before any human touched it).
  actorUserId: text("actor_user_id").references(() => users.id),
  actorType: text("actor_type").notNull().default("human"), // "human" | "agent"
  action: text("action").notNull(), // e.g. "finding.edit", "report.approve", "source.add"
  entityType: text("entity_type").notNull(), // e.g. "finding", "report", "tracked_entity"
  entityId: text("entity_id").notNull(),
  beforeValue: jsonb("before_value"),
  afterValue: jsonb("after_value"),
  comment: text("comment"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Model calls -- one row per LLM invocation, for cost tracking (§77) and audit
// (§80). Prompts/responses are stored truncated + hashed rather than verbatim
// in full by default, to bound row size and avoid retaining scraped
// third-party content longer than needed -- see retention notes in process.md.
// ---------------------------------------------------------------------------

export const modelCalls = pgTable("model_call", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  researchRunId: text("research_run_id").references(() => researchRuns.id, {
    onDelete: "cascade",
  }),
  stage: text("stage").notNull(), // planner | retriever | extractor | classifier | verifier | synthesizer | composer | discovery
  provider: text("provider").notNull(), // "openrouter" | "anthropic" | ...
  model: text("model").notNull(),
  promptTokens: integer("prompt_tokens"),
  completionTokens: integer("completion_tokens"),
  costUsd: real("cost_usd"),
  latencyMs: integer("latency_ms"),
  promptSummary: text("prompt_summary"), // short description, not the full prompt
  succeeded: text("succeeded").notNull().default("true"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Action items -- agent-drafted Gmail/Calendar actions. Governance rule: the
// agent may only ever create rows here in "draft" status. Only a human action
// (an authenticated API call from the review UI) can move a row to "approved",
// and only that transition is allowed to trigger the actual Gmail/Calendar API
// call. There is no code path where an agent stage sends or schedules directly.
// ---------------------------------------------------------------------------

export const actionItemTypeEnum = pgEnum("action_item_type", [
  "email",
  "calendar_event",
]);

export const actionItemStatusEnum = pgEnum("action_item_status", [
  "draft",
  "approved",
  "sent",
  "cancelled",
  "failed",
]);

export const actionItems = pgTable("action_item", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  reportId: text("report_id").references(() => reports.id, { onDelete: "cascade" }),
  type: actionItemTypeEnum("type").notNull(),
  status: actionItemStatusEnum("status").notNull().default("draft"),
  // For type=email: {to, subject, body}. For type=calendar_event: {title, description, startTime, endTime}.
  payload: jsonb("payload").notNull().$type<Record<string, unknown>>(),
  createdByAgent: text("created_by_agent").notNull().default("true"),
  approvedBy: text("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at"),
  sentAt: timestamp("sent_at"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

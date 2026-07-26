CREATE TYPE "public"."confidence_level" AS ENUM('high', 'medium', 'low');--> statement-breakpoint
CREATE TYPE "public"."entity_status" AS ENUM('proposed', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."importance_level" AS ENUM('critical', 'high', 'medium', 'low');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('draft', 'pending_approval', 'approved', 'sent');--> statement-breakpoint
CREATE TYPE "public"."report_type" AS ENUM('executive_brief', 'detailed_analyst');--> statement-breakpoint
CREATE TYPE "public"."finding_review_status" AS ENUM('pending', 'approved', 'edited', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."run_stage" AS ENUM('planning', 'retrieving', 'extracting', 'deduplicating', 'classifying', 'verifying', 'synthesizing', 'composing', 'awaiting_review', 'approved', 'rejected', 'failed');--> statement-breakpoint
CREATE TYPE "public"."source_tier" AS ENUM('tier_1', 'tier_2', 'tier_3', 'tier_4');--> statement-breakpoint
CREATE TYPE "public"."trigger_type" AS ENUM('discovery', 'scheduled', 'on_demand');--> statement-breakpoint
CREATE TYPE "public"."verification_status" AS ENUM('confirmed', 'corroborated', 'single_source', 'unverified', 'disputed');--> statement-breakpoint
CREATE TYPE "public"."action_item_status" AS ENUM('draft', 'approved', 'sent', 'cancelled', 'failed');--> statement-breakpoint
CREATE TYPE "public"."action_item_type" AS ENUM('email', 'calendar_event');--> statement-breakpoint
CREATE TABLE "account" (
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "account_provider_provider_account_id_pk" PRIMARY KEY("provider","provider_account_id")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"session_token" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"email_verified" timestamp,
	"image" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification_token" (
	"identifier" text NOT NULL,
	"token" text NOT NULL,
	"expires" timestamp NOT NULL,
	CONSTRAINT "verification_token_identifier_token_pk" PRIMARY KEY("identifier","token")
);
--> statement-breakpoint
CREATE TABLE "permission" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"description" text,
	CONSTRAINT "permission_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "role_permission" (
	"role_id" text NOT NULL,
	"permission_id" text NOT NULL,
	CONSTRAINT "role_permission_role_id_permission_id_pk" PRIMARY KEY("role_id","permission_id")
);
--> statement-breakpoint
CREATE TABLE "role" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"is_system_role" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "role_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "user_role" (
	"user_id" text NOT NULL,
	"role_id" text NOT NULL,
	CONSTRAINT "user_role_user_id_role_id_pk" PRIMARY KEY("user_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "category" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"industry_id" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "category_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "industry" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "citation" (
	"id" text PRIMARY KEY NOT NULL,
	"finding_id" text NOT NULL,
	"document_id" text,
	"source_title" text NOT NULL,
	"publisher" text,
	"source_url" text NOT NULL,
	"publication_date" date,
	"source_type" text,
	"source_tier" "source_tier",
	"quoted_passage" text
);
--> statement-breakpoint
CREATE TABLE "document" (
	"id" text PRIMARY KEY NOT NULL,
	"research_run_id" text NOT NULL,
	"source_registry_id" text,
	"url" text NOT NULL,
	"title" text,
	"source_type" text,
	"publication_date" date,
	"retrieval_date" timestamp DEFAULT now() NOT NULL,
	"extracted_text" text,
	"content_hash" text,
	"fetch_status" text DEFAULT 'ok' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "finding_conflict" (
	"id" text PRIMARY KEY NOT NULL,
	"finding_id" text NOT NULL,
	"claim_a" text NOT NULL,
	"claim_a_citation_id" text,
	"claim_b" text NOT NULL,
	"claim_b_citation_id" text,
	"possible_reason" text,
	"resolution_status" text DEFAULT 'unresolved' NOT NULL,
	"resolved_by" text,
	"resolved_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "finding" (
	"id" text PRIMARY KEY NOT NULL,
	"research_run_id" text NOT NULL,
	"tracked_entity_id" text,
	"headline" text NOT NULL,
	"product_or_service" text,
	"primary_category_id" text,
	"secondary_category_ids" jsonb DEFAULT '[]'::jsonb,
	"announcement_date" date,
	"publication_date" date,
	"event_date" date,
	"geography" text,
	"customer_segment" text,
	"technology_topic" text,
	"factual_summary" text NOT NULL,
	"why_it_matters" text,
	"strategic_implication" text,
	"recommended_follow_up" text,
	"importance_level" "importance_level",
	"importance_reasoning" text,
	"confidence_level" "confidence_level",
	"verification_status" "verification_status" DEFAULT 'unverified' NOT NULL,
	"is_duplicate" boolean DEFAULT false NOT NULL,
	"duplicate_of_finding_id" text,
	"previous_related_finding_id" text,
	"review_status" "finding_review_status" DEFAULT 'pending' NOT NULL,
	"analyst_notes" text,
	"reviewed_by" text,
	"reviewed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report" (
	"id" text PRIMARY KEY NOT NULL,
	"research_run_id" text NOT NULL,
	"type" "report_type" DEFAULT 'executive_brief' NOT NULL,
	"title" text NOT NULL,
	"status" "report_status" DEFAULT 'draft' NOT NULL,
	"content" jsonb,
	"generated_at" timestamp DEFAULT now() NOT NULL,
	"approved_by" text,
	"approved_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "research_run_entity" (
	"research_run_id" text NOT NULL,
	"tracked_entity_id" text NOT NULL,
	CONSTRAINT "research_run_entity_research_run_id_tracked_entity_id_pk" PRIMARY KEY("research_run_id","tracked_entity_id")
);
--> statement-breakpoint
CREATE TABLE "research_run_topic" (
	"research_run_id" text NOT NULL,
	"category_id" text NOT NULL,
	CONSTRAINT "research_run_topic_research_run_id_category_id_pk" PRIMARY KEY("research_run_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "research_run" (
	"id" text PRIMARY KEY NOT NULL,
	"trigger_type" "trigger_type" NOT NULL,
	"requested_by" text,
	"question" text,
	"industry_id" text,
	"date_range_start" date,
	"date_range_end" date,
	"geography" text,
	"stage" "run_stage" DEFAULT 'planning' NOT NULL,
	"stage_detail" text,
	"stats" jsonb,
	"cost_usd" real DEFAULT 0,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "source_registry" (
	"id" text PRIMARY KEY NOT NULL,
	"tracked_entity_id" text,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"source_type" text NOT NULL,
	"tier" "source_tier" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"added_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tracked_entity" (
	"id" text PRIMARY KEY NOT NULL,
	"industry_id" text NOT NULL,
	"name" text NOT NULL,
	"website" text,
	"description" text,
	"status" "entity_status" DEFAULT 'proposed' NOT NULL,
	"discovered_via" text DEFAULT 'manual' NOT NULL,
	"discovery_sources" jsonb,
	"decided_by" text,
	"decided_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "action_item" (
	"id" text PRIMARY KEY NOT NULL,
	"report_id" text,
	"type" "action_item_type" NOT NULL,
	"status" "action_item_status" DEFAULT 'draft' NOT NULL,
	"payload" jsonb NOT NULL,
	"created_by_agent" text DEFAULT 'true' NOT NULL,
	"approved_by" text,
	"approved_at" timestamp,
	"sent_at" timestamp,
	"error_message" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_user_id" text,
	"actor_type" text DEFAULT 'human' NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"before_value" jsonb,
	"after_value" jsonb,
	"comment" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "model_call" (
	"id" text PRIMARY KEY NOT NULL,
	"research_run_id" text,
	"stage" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"prompt_tokens" integer,
	"completion_tokens" integer,
	"cost_usd" real,
	"latency_ms" integer,
	"prompt_summary" text,
	"succeeded" text DEFAULT 'true' NOT NULL,
	"error_message" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_role_id_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."role"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_permission_id_permission_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."permission"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_role" ADD CONSTRAINT "user_role_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_role" ADD CONSTRAINT "user_role_role_id_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."role"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category" ADD CONSTRAINT "category_industry_id_industry_id_fk" FOREIGN KEY ("industry_id") REFERENCES "public"."industry"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "industry" ADD CONSTRAINT "industry_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation" ADD CONSTRAINT "citation_finding_id_finding_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."finding"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation" ADD CONSTRAINT "citation_document_id_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."document"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_research_run_id_research_run_id_fk" FOREIGN KEY ("research_run_id") REFERENCES "public"."research_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_source_registry_id_source_registry_id_fk" FOREIGN KEY ("source_registry_id") REFERENCES "public"."source_registry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_conflict" ADD CONSTRAINT "finding_conflict_finding_id_finding_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."finding"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_conflict" ADD CONSTRAINT "finding_conflict_claim_a_citation_id_citation_id_fk" FOREIGN KEY ("claim_a_citation_id") REFERENCES "public"."citation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_conflict" ADD CONSTRAINT "finding_conflict_claim_b_citation_id_citation_id_fk" FOREIGN KEY ("claim_b_citation_id") REFERENCES "public"."citation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_conflict" ADD CONSTRAINT "finding_conflict_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding" ADD CONSTRAINT "finding_research_run_id_research_run_id_fk" FOREIGN KEY ("research_run_id") REFERENCES "public"."research_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding" ADD CONSTRAINT "finding_tracked_entity_id_tracked_entity_id_fk" FOREIGN KEY ("tracked_entity_id") REFERENCES "public"."tracked_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding" ADD CONSTRAINT "finding_primary_category_id_category_id_fk" FOREIGN KEY ("primary_category_id") REFERENCES "public"."category"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding" ADD CONSTRAINT "finding_reviewed_by_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report" ADD CONSTRAINT "report_research_run_id_research_run_id_fk" FOREIGN KEY ("research_run_id") REFERENCES "public"."research_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report" ADD CONSTRAINT "report_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_run_entity" ADD CONSTRAINT "research_run_entity_research_run_id_research_run_id_fk" FOREIGN KEY ("research_run_id") REFERENCES "public"."research_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_run_entity" ADD CONSTRAINT "research_run_entity_tracked_entity_id_tracked_entity_id_fk" FOREIGN KEY ("tracked_entity_id") REFERENCES "public"."tracked_entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_run_topic" ADD CONSTRAINT "research_run_topic_research_run_id_research_run_id_fk" FOREIGN KEY ("research_run_id") REFERENCES "public"."research_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_run_topic" ADD CONSTRAINT "research_run_topic_category_id_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."category"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_run" ADD CONSTRAINT "research_run_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_run" ADD CONSTRAINT "research_run_industry_id_industry_id_fk" FOREIGN KEY ("industry_id") REFERENCES "public"."industry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_registry" ADD CONSTRAINT "source_registry_tracked_entity_id_tracked_entity_id_fk" FOREIGN KEY ("tracked_entity_id") REFERENCES "public"."tracked_entity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_registry" ADD CONSTRAINT "source_registry_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracked_entity" ADD CONSTRAINT "tracked_entity_industry_id_industry_id_fk" FOREIGN KEY ("industry_id") REFERENCES "public"."industry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracked_entity" ADD CONSTRAINT "tracked_entity_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_item" ADD CONSTRAINT "action_item_report_id_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."report"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_item" ADD CONSTRAINT "action_item_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_call" ADD CONSTRAINT "model_call_research_run_id_research_run_id_fk" FOREIGN KEY ("research_run_id") REFERENCES "public"."research_run"("id") ON DELETE cascade ON UPDATE no action;
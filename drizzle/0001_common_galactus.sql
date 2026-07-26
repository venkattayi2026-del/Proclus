CREATE TYPE "public"."relevance_status" AS ENUM('highly_relevant', 'potentially_relevant', 'low_relevance', 'irrelevant');--> statement-breakpoint
ALTER TABLE "document" ALTER COLUMN "fetch_status" SET DEFAULT 'retrieved';--> statement-breakpoint
ALTER TABLE "citation" ADD COLUMN "passage_grounded" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "relevance_status" "relevance_status";--> statement-breakpoint
ALTER TABLE "tracked_entity" ADD COLUMN "aliases" jsonb DEFAULT '[]'::jsonb;
CREATE TABLE "scheduled_monitor" (
	"id" text PRIMARY KEY NOT NULL,
	"industry_id" text NOT NULL,
	"category_ids" jsonb DEFAULT '[]'::jsonb,
	"day_of_week" integer NOT NULL,
	"hour_utc" integer DEFAULT 9 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"last_triggered_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "scheduled_monitor_industry_id_unique" UNIQUE("industry_id")
);
--> statement-breakpoint
ALTER TABLE "scheduled_monitor" ADD CONSTRAINT "scheduled_monitor_industry_id_industry_id_fk" FOREIGN KEY ("industry_id") REFERENCES "public"."industry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_monitor" ADD CONSTRAINT "scheduled_monitor_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;
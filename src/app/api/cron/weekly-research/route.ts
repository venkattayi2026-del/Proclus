import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { scheduledMonitors, trackedEntities } from "@/lib/db/schema";
import { createResearchRun, runPipelineStages } from "@/lib/pipeline/research";
import { assertUnderDailyRunLimit, RateLimitError } from "@/lib/pipeline/rateLimit";
import { isScheduleDue } from "@/lib/pipeline/schedule";

// Search + multiple per-document LLM calls, same as an on-demand run (see
// src/app/research/new/page.tsx) -- this route awaits the full pipeline
// synchronously since there's no client redirect to unblock. Vercel Hobby
// caps functions at 60s regardless of this value; Pro or higher is needed
// for a scheduled run to reliably complete (see SETUP_GUIDE.md).
export const maxDuration = 300;

/**
 * Fired by Vercel Cron (see vercel.json) once daily. Vercel signs cron
 * requests with `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is
 * set in the project's environment -- this route rejects anything else so a
 * guessable URL can't be used to trigger paid runs.
 *
 * Hobby-plan cron jobs can't run more than once a day, so this checks
 * "is any schedule due right now" rather than firing at a schedule's exact
 * configured hour -- see isScheduleDue's docs for the actual due condition.
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const schedules = await db
    .select()
    .from(scheduledMonitors)
    .where(eq(scheduledMonitors.isActive, true));

  const due = schedules.filter((s) => isScheduleDue(s, now));
  const results: Array<{ industryId: string; status: string; detail?: string }> = [];

  for (const schedule of due) {
    // Mark triggered before doing the work so an overlapping/retried
    // invocation of this route can't double-fire the same schedule.
    await db
      .update(scheduledMonitors)
      .set({ lastTriggeredAt: now })
      .where(eq(scheduledMonitors.id, schedule.id));

    if (!schedule.createdBy) {
      results.push({ industryId: schedule.industryId, status: "skipped", detail: "no creator on record" });
      continue;
    }

    try {
      await assertUnderDailyRunLimit(schedule.createdBy);
    } catch (err) {
      if (err instanceof RateLimitError) {
        results.push({ industryId: schedule.industryId, status: "skipped", detail: "creator's daily run limit reached" });
        continue;
      }
      throw err;
    }

    const entities = await db
      .select()
      .from(trackedEntities)
      .where(
        and(eq(trackedEntities.industryId, schedule.industryId), eq(trackedEntities.status, "approved"))
      );

    if (entities.length === 0) {
      results.push({ industryId: schedule.industryId, status: "skipped", detail: "no approved competitors" });
      continue;
    }

    const categoryIds = (schedule.categoryIds as string[] | null) ?? [];
    const input = {
      trackedEntityIds: entities.map((e) => e.id),
      categoryIds: categoryIds.length > 0 ? categoryIds : undefined,
      requestedBy: schedule.createdBy,
      triggerType: "scheduled" as const,
    };

    try {
      const { runId, entities: resolvedEntities, categoryRows } = await createResearchRun(input);
      await runPipelineStages(runId, resolvedEntities, categoryRows, input);
      results.push({ industryId: schedule.industryId, status: "completed", detail: runId });
    } catch (err) {
      console.error(`Scheduled run failed for industry ${schedule.industryId}:`, err);
      results.push({
        industryId: schedule.industryId,
        status: "failed",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return NextResponse.json({ checked: schedules.length, due: due.length, results });
}

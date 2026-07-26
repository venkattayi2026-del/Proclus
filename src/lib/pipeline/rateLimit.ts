import { and, eq, gte } from "drizzle-orm";
import { db } from "@/lib/db";
import { researchRuns } from "@/lib/db/schema";

const DEFAULT_DAILY_LIMIT = 20;

export class RateLimitError extends Error {}

/**
 * Per-user daily cap on pipeline-triggering actions (discovery runs and
 * research runs both count) -- requirements §77 calls for per-user/per-team
 * usage limits as one of the cost-control mechanisms. Configurable via
 * MAX_RESEARCH_RUNS_PER_USER_PER_DAY since the right number depends on the
 * org's actual API budget, not something to hardcode.
 */
export async function assertUnderDailyRunLimit(userId: string): Promise<void> {
  const limit = Number(process.env.MAX_RESEARCH_RUNS_PER_USER_PER_DAY ?? DEFAULT_DAILY_LIMIT);
  const since = new Date();
  since.setHours(since.getHours() - 24);

  const rows = await db
    .select({ id: researchRuns.id })
    .from(researchRuns)
    .where(and(eq(researchRuns.requestedBy, userId), gte(researchRuns.createdAt, since)));

  if (rows.length >= limit) {
    throw new RateLimitError(
      `You've reached the limit of ${limit} research/discovery runs per 24 hours. Try again later, or ask an administrator to raise MAX_RESEARCH_RUNS_PER_USER_PER_DAY.`
    );
  }
}

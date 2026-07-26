"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { auth } from "@/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { createResearchRun, runPipelineStages } from "@/lib/pipeline/research";
import { assertUnderDailyRunLimit, RateLimitError } from "@/lib/pipeline/rateLimit";

export async function startResearchAction(formData: FormData) {
  const session = await auth();
  requirePermission(session, "research.run");

  const trackedEntityIds = formData.getAll("trackedEntityIds").map(String);
  const categoryIds = formData.getAll("categoryIds").map(String);
  const question = String(formData.get("question") ?? "").trim();
  const dateRangeStart = String(formData.get("dateRangeStart") ?? "").trim();
  const dateRangeEnd = String(formData.get("dateRangeEnd") ?? "").trim();
  const geography = String(formData.get("geography") ?? "").trim();

  if (trackedEntityIds.length === 0) {
    redirect("/research/new?error=missing_entities");
  }

  try {
    await assertUnderDailyRunLimit(session!.user.id);
  } catch (err) {
    if (err instanceof RateLimitError) redirect("/research/new?error=rate_limited");
    throw err;
  }

  const input = {
    trackedEntityIds,
    categoryIds,
    question: question || undefined,
    dateRangeStart: dateRangeStart || undefined,
    dateRangeEnd: dateRangeEnd || undefined,
    geography: geography || undefined,
    requestedBy: session!.user.id,
    triggerType: "on_demand" as const,
  };

  // Only the fast prelude (create the run row) is awaited here -- the actual
  // pipeline (which can take minutes on free-tier providers) runs via
  // Next.js's `after()`, which keeps executing after the response/redirect
  // is sent instead of blocking the request until it finishes. The run page
  // shows live progress (RunProgress.tsx) by polling instead of the browser
  // just sitting on one long request until it times out.
  const { runId, entities, categoryRows } = await createResearchRun(input);

  after(() =>
    runPipelineStages(runId, entities, categoryRows, input).catch((err) => {
      // runPipelineStages already records the failure on the run row itself;
      // this is just so it doesn't surface as an unhandled rejection.
      console.error(`Background research run ${runId} failed:`, err);
    })
  );

  redirect(`/research/${runId}`);
}

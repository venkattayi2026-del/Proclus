import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { researchRuns } from "@/lib/db/schema";

/** Polled by RunProgress.tsx while a run is executing in the background
 * (via Next.js `after()` -- see the research/discovery Server Actions).
 * Deliberately tiny: just enough for the client to render a live stage
 * indicator without re-fetching the whole page. */
export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { runId } = await params;
  const run = await db.query.researchRuns.findFirst({ where: eq(researchRuns.id, runId) });
  if (!run) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({
    stage: run.stage,
    stageDetail: run.stageDetail,
    stats: run.stats,
  });
}

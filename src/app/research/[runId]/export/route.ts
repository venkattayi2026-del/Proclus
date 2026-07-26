import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { reports } from "@/lib/db/schema";
import { renderReportMarkdown } from "@/lib/pipeline/renderReportMarkdown";
import type { ReportContent } from "@/lib/pipeline/reportContent";

/** Partial FR-103 coverage: Markdown export (email-ready text / structured
 * data). See renderReportMarkdown.ts for what's deferred (real PDF/DOCX). */
export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { runId } = await params;
  const report = await db.query.reports.findFirst({ where: eq(reports.researchRunId, runId) });
  if (!report) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Same rule as the run detail page (requirements §62): a Viewer only ever
  // gets approved reports.
  const isWorkingRole =
    hasPermission(session, "research.run") ||
    hasPermission(session, "findings.review") ||
    hasPermission(session, "reports.approve");
  if (!isWorkingRole && report.status !== "approved") {
    return NextResponse.json({ error: "Report not yet approved" }, { status: 403 });
  }

  const content = report.content as unknown as ReportContent;
  const markdown = renderReportMarkdown(report.title, report.status, content);

  return new NextResponse(markdown, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${report.title.replace(/[^a-z0-9]+/gi, "-")}.md"`,
    },
  });
}

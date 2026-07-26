import { eq, and, inArray } from "drizzle-orm";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import {
  researchRuns,
  findings,
  citations,
  categories,
  trackedEntities,
  reports,
  actionItems,
  findingConflicts,
} from "@/lib/db/schema";
import { hasPermission } from "@/lib/auth/permissions";
import { getGoogleClient } from "@/lib/google/client";
import type { ReportContent } from "@/lib/pipeline/reportContent";
import { reviewFindingAction, editFindingAction, approveReportAction } from "./actions";
import { PrintButton } from "./PrintButton";
import { SubmitButton } from "@/components/SubmitButton";
import { AppHeader } from "@/components/AppHeader";
import { RunProgress, type ProgressStep } from "@/components/RunProgress";
import {
  connectGoogleAction,
  sendEmailActionItemAction,
  createCalendarActionItemAction,
} from "./google-actions";

interface EmailPayload {
  to: string;
  subject: string;
  body: string;
}
interface CalendarPayload {
  title: string;
  description?: string;
  startTime: string;
  endTime: string;
}

const RESEARCH_STEPS: ProgressStep[] = [
  { key: "planning", label: "Planning" },
  { key: "retrieving", label: "Searching sources" },
  { key: "extracting", label: "Extracting findings" },
  { key: "deduplicating", label: "Removing duplicates" },
  { key: "verifying", label: "Verifying claims" },
  { key: "synthesizing", label: "Synthesizing insights" },
  { key: "composing", label: "Composing report" },
];
const NON_TERMINAL_STAGES = new Set(RESEARCH_STEPS.map((s) => s.key));

const STAGE_LABEL: Record<string, string> = {
  planning: "Planning",
  retrieving: "Searching sources",
  extracting: "Extracting findings",
  deduplicating: "Removing duplicates",
  classifying: "Classifying",
  verifying: "Verifying claims",
  synthesizing: "Synthesizing insights",
  composing: "Composing report",
  awaiting_review: "Awaiting review",
  approved: "Approved",
  rejected: "Rejected",
  failed: "Failed",
};

export default async function ResearchRunPage({ params }: { params: Promise<{ runId: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { runId } = await params;

  const run = await db.query.researchRuns.findFirst({ where: eq(researchRuns.id, runId) });
  if (!run) notFound();

  // The pipeline runs in the background (Next.js `after()` -- see
  // research/new/actions.ts) after an immediate redirect here, so this page
  // often loads while the run is still executing. Show live progress instead
  // of an empty/partial report.
  if (NON_TERMINAL_STAGES.has(run.stage)) {
    return (
      <>
        <AppHeader />
        <main className="mx-auto max-w-xl px-6 py-16">
          <Link href="/" className="text-xs text-neutral-400 underline">
            &larr; Home
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
            Preparing your brief
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            Live search and several LLM calls are running now. Feel free to navigate away — the
            run keeps going in the background and this page will be ready when you come back.
          </p>
          <div className="mt-6">
            <RunProgress
              runId={runId}
              steps={RESEARCH_STEPS}
              initialStage={run.stage}
              initialStageDetail={run.stageDetail}
            />
          </div>
        </main>
      </>
    );
  }

  const reportForGate = await db.query.reports.findFirst({ where: eq(reports.researchRunId, runId) });

  // Requirements §62: a plain Viewer (reports.view only, none of the
  // analyst/approver/admin permissions) should only ever see APPROVED
  // reports -- not draft findings, not in-progress or failed runs. Everyone
  // with any working permission on the pipeline sees everything, same as
  // before; this only restricts the read-only Viewer role.
  const isWorkingRole =
    hasPermission(session, "research.run") ||
    hasPermission(session, "findings.review") ||
    hasPermission(session, "reports.approve");
  if (!isWorkingRole && reportForGate?.status !== "approved") {
    return (
      <>
        <AppHeader />
        <main className="mx-auto max-w-2xl px-6 py-16 text-center">
          <p className="text-sm text-neutral-500">This brief is still being prepared or reviewed.</p>
          <Link href="/" className="mt-4 inline-block text-sm font-medium text-accent hover:underline">
            Back home
          </Link>
        </main>
      </>
    );
  }

  const runFindings = await db
    .select()
    .from(findings)
    .where(and(eq(findings.researchRunId, runId), eq(findings.isDuplicate, false)));

  const categoryRows = await db.select().from(categories);
  const categoryLabelById = new Map(categoryRows.map((c) => [c.id, c.label]));

  const entityIds = [...new Set(runFindings.map((f) => f.trackedEntityId).filter((id): id is string => Boolean(id)))];
  const entityRows = entityIds.length > 0
    ? await db.select().from(trackedEntities).where(inArray(trackedEntities.id, entityIds))
    : [];
  const entityNameById = new Map(entityRows.map((e) => [e.id, e.name]));

  const findingIds = runFindings.map((f) => f.id);
  const citationRows = findingIds.length > 0
    ? await db.select().from(citations).where(inArray(citations.findingId, findingIds))
    : [];
  const citationsByFinding = new Map<string, typeof citationRows>();
  for (const c of citationRows) {
    const list = citationsByFinding.get(c.findingId) ?? [];
    list.push(c);
    citationsByFinding.set(c.findingId, list);
  }

  const conflictRows = findingIds.length > 0
    ? await db.select().from(findingConflicts).where(inArray(findingConflicts.findingId, findingIds))
    : [];
  const conflictsByFinding = new Map<string, typeof conflictRows>();
  for (const c of conflictRows) {
    const list = conflictsByFinding.get(c.findingId) ?? [];
    list.push(c);
    conflictsByFinding.set(c.findingId, list);
  }

  const report = reportForGate;
  const content = report?.content as unknown as ReportContent | undefined;

  const reportActionItems = report
    ? await db.select().from(actionItems).where(eq(actionItems.reportId, report.id))
    : [];
  const emailItem = reportActionItems.find((a) => a.type === "email");
  const calendarItem = reportActionItems.find((a) => a.type === "calendar_event");

  const canApproveReport = hasPermission(session, "reports.approve");
  const canReviewFindings = hasPermission(session, "findings.review");
  const canAuthorizeDistribution = hasPermission(session, "distribution.authorize");
  const googleClient = canAuthorizeDistribution ? await getGoogleClient(session.user.id) : null;

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-4xl px-6 py-12">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
          {report?.title ?? "Research run"}
        </h1>
        <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300 print:hidden">
          {STAGE_LABEL[run.stage] ?? run.stage}
        </span>
      </div>

      {report && (
        <div className="mt-3 flex gap-2 print:hidden">
          <PrintButton />
          <a
            href={`/research/${runId}/export`}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900"
          >
            Download as Markdown
          </a>
        </div>
      )}

      {run.stage === "failed" && (
        <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
          This run failed: {run.stageDetail}
        </p>
      )}
      {run.stage !== "failed" && run.stageDetail && (
        <p className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">
          {run.stageDetail}
        </p>
      )}

      {content && (
        <>
          <section className="mt-8">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Executive summary
            </h2>
            <p className="mt-2 text-sm text-neutral-700 dark:text-neutral-300">{content.executiveSummary}</p>
          </section>

          {content.criticalDevelopments.length > 0 && (
            <section className="mt-8">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                Critical developments
              </h2>
              <ul className="mt-2 space-y-3">
                {content.criticalDevelopments.map((d) => (
                  <li key={d.id} className="rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950">
                    <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{d.headline}</p>
                    <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">{d.summary}</p>
                    {d.whyItMatters && (
                      <p className="mt-1 text-xs text-neutral-500">
                        <span className="font-medium">Why it matters: </span>
                        {d.whyItMatters}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {content.crossCompetitorTrends.length > 0 && (
            <section className="mt-8">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                Cross-competitor trends
              </h2>
              <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-neutral-700 dark:text-neutral-300">
                {content.crossCompetitorTrends.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </section>
          )}

          {content.threatsAndOpportunities.length > 0 && (
            <section className="mt-8">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                Threats &amp; opportunities
              </h2>
              <ul className="mt-2 space-y-2">
                {content.threatsAndOpportunities.map((t, i) => (
                  <li key={i} className="text-sm">
                    <span
                      className={`mr-2 rounded-full px-2 py-0.5 text-xs font-medium ${
                        t.type === "threat"
                          ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400"
                          : t.type === "opportunity"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                            : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800"
                      }`}
                    >
                      {t.type}
                    </span>
                    {t.description}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {content.recommendedFollowUpQuestions.length > 0 && (
            <section className="mt-8">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                Recommended follow-up questions
              </h2>
              <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-neutral-700 dark:text-neutral-300">
                {content.recommendedFollowUpQuestions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <section className="mt-10">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
          Findings ({runFindings.length})
        </h2>
        <div className="mt-3 space-y-4">
          {runFindings.length === 0 && (
            <p className="text-sm text-neutral-500">No findings were produced for this scope and time period.</p>
          )}
          {runFindings.map((f) => {
            const findingCitations = citationsByFinding.get(f.id) ?? [];
            const conflicts = conflictsByFinding.get(f.id) ?? [];
            return (
              <div key={f.id} className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-neutral-900 dark:text-neutral-100">{f.headline}</span>
                  {f.importanceLevel && (
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                      {f.importanceLevel}
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${
                      f.verificationStatus === "disputed"
                        ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400"
                        : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                    }`}
                  >
                    {f.verificationStatus}
                  </span>
                  <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                    {f.reviewStatus}
                  </span>
                </div>
                <p className="mt-1 text-xs text-neutral-400">
                  {f.trackedEntityId ? entityNameById.get(f.trackedEntityId) : "Unknown"} &middot;{" "}
                  {f.primaryCategoryId ? categoryLabelById.get(f.primaryCategoryId) : "Uncategorized"}
                </p>
                <p className="mt-2 text-sm text-neutral-700 dark:text-neutral-300">{f.factualSummary}</p>
                {f.importanceReasoning && (
                  <p className="mt-1 text-xs text-neutral-500">
                    <span className="font-medium">Rating rationale: </span>
                    {f.importanceReasoning}
                  </p>
                )}
                {f.strategicImplication && (
                  <p className="mt-1 text-xs italic text-neutral-500">
                    <span className="font-medium not-italic">Interpretation: </span>
                    {f.strategicImplication}
                  </p>
                )}
                {f.recommendedFollowUp && (
                  <p className="mt-1 text-xs text-neutral-500">
                    <span className="font-medium">Suggested follow-up (optional): </span>
                    {f.recommendedFollowUp}
                  </p>
                )}
                {f.analystNotes && (
                  <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{f.analystNotes}</p>
                )}
                {conflicts.length > 0 && (
                  <div className="mt-2 space-y-1 rounded-md bg-red-50 p-2 text-xs text-red-800 dark:bg-red-950 dark:text-red-300">
                    {conflicts.map((c) => (
                      <div key={c.id}>
                        <span className="font-medium">Conflict:</span> &ldquo;{c.claimA}&rdquo; vs. &ldquo;{c.claimB}&rdquo;
                        {c.possibleReason && <span className="text-red-600 dark:text-red-400"> -- {c.possibleReason}</span>}
                      </div>
                    ))}
                  </div>
                )}
                {findingCitations.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {findingCitations.map((c) => (
                      <a
                        key={c.id}
                        href={c.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500 hover:underline dark:bg-neutral-800"
                      >
                        {c.sourceTitle} ({c.sourceTier})
                      </a>
                    ))}
                  </div>
                )}

                {canReviewFindings && f.reviewStatus === "pending" && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800 print:hidden">
                    <form action={reviewFindingAction} className="flex items-center gap-2">
                      <input type="hidden" name="findingId" value={f.id} />
                      <input type="hidden" name="runId" value={runId} />
                      <input type="hidden" name="decision" value="approve" />
                      <button type="submit" className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700">
                        Approve
                      </button>
                    </form>
                    <form action={reviewFindingAction} className="flex items-center gap-2">
                      <input type="hidden" name="findingId" value={f.id} />
                      <input type="hidden" name="runId" value={runId} />
                      <input type="hidden" name="decision" value="reject" />
                      <button type="submit" className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300">
                        Reject
                      </button>
                    </form>
                    <details className="ml-auto text-xs">
                      <summary className="cursor-pointer text-neutral-400">Edit</summary>
                      <form action={editFindingAction} className="mt-2 space-y-2">
                        <input type="hidden" name="findingId" value={f.id} />
                        <input type="hidden" name="runId" value={runId} />
                        <input
                          name="headline"
                          defaultValue={f.headline}
                          className="w-full rounded-md border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                        />
                        <textarea
                          name="factualSummary"
                          defaultValue={f.factualSummary}
                          rows={2}
                          className="w-full rounded-md border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                        />
                        <div className="flex gap-2">
                          <select
                            name="primaryCategoryId"
                            defaultValue={f.primaryCategoryId ?? ""}
                            className="flex-1 rounded-md border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                          >
                            <option value="">Category (unchanged)</option>
                            {categoryRows.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <select
                            name="importanceLevel"
                            defaultValue={f.importanceLevel ?? ""}
                            className="flex-1 rounded-md border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                          >
                            <option value="">Importance (unchanged)</option>
                            <option value="critical">Critical</option>
                            <option value="high">High</option>
                            <option value="medium">Medium</option>
                            <option value="low">Low</option>
                          </select>
                        </div>
                        <input
                          name="reason"
                          placeholder="Reason for this correction (optional)"
                          className="w-full rounded-md border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                        />
                        <button type="submit" className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white hover:bg-accent-hover">
                          Save edit
                        </button>
                      </form>
                    </details>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {content && report && (
        <section className="mt-10">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Sources</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {content.sourceList.map((s, i) => (
              <li key={i}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-neutral-600 underline dark:text-neutral-400">
                  {s.title}
                </a>{" "}
                <span className="text-xs text-neutral-400">({s.tier})</span>
              </li>
            ))}
          </ul>

          <div className="mt-6 flex items-center gap-3 border-t border-neutral-200 pt-6 dark:border-neutral-800">
            <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
              Report status: {report.status}
            </span>
            {canApproveReport && report.status !== "approved" && (
              <form action={approveReportAction} className="print:hidden">
                <input type="hidden" name="reportId" value={report.id} />
                <input type="hidden" name="runId" value={runId} />
                <button type="submit" className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover">
                  Approve report
                </button>
              </form>
            )}
          </div>
        </section>
      )}

      {report && canAuthorizeDistribution && (
        <section className="mt-10 border-t border-neutral-200 pt-8 dark:border-neutral-800 print:hidden">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
            Follow-up actions
          </h2>
          <p className="mt-1 text-xs text-neutral-400">
            The agent drafts these — nothing is sent or scheduled until you approve it here.
          </p>

          {(!googleClient || (!googleClient.hasGmailScope && !googleClient.hasCalendarScope)) && (
            <div className="mt-3 flex items-center justify-between rounded-md bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              <span>Connect Google to enable sending the email draft and calendar reminder.</span>
              <form action={connectGoogleAction}>
                <input type="hidden" name="redirectTo" value={`/research/${runId}`} />
                <button type="submit" className="font-medium underline">
                  Connect Google
                </button>
              </form>
            </div>
          )}

          {emailItem && (
            <div className="mt-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  Email notification
                </h3>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                  {emailItem.status}
                </span>
              </div>
              {emailItem.errorMessage && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">{emailItem.errorMessage}</p>
              )}
              {emailItem.status !== "sent" && googleClient?.hasGmailScope && (
                <form action={sendEmailActionItemAction} className="mt-2 space-y-2">
                  <input type="hidden" name="actionItemId" value={emailItem.id} />
                  <input type="hidden" name="runId" value={runId} />
                  <input
                    name="to"
                    defaultValue={(emailItem.payload as unknown as EmailPayload).to}
                    placeholder="Recipient email"
                    className="w-full rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <input
                    name="subject"
                    defaultValue={(emailItem.payload as unknown as EmailPayload).subject}
                    className="w-full rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <textarea
                    name="body"
                    defaultValue={(emailItem.payload as unknown as EmailPayload).body}
                    rows={3}
                    className="w-full rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <SubmitButton
                    pendingText="Sending…"
                    className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover"
                  >
                    Approve &amp; send
                  </SubmitButton>
                </form>
              )}
            </div>
          )}

          {calendarItem && (
            <div className="mt-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  Calendar reminder
                </h3>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                  {calendarItem.status}
                </span>
              </div>
              {calendarItem.errorMessage && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">{calendarItem.errorMessage}</p>
              )}
              {calendarItem.status !== "sent" && googleClient?.hasCalendarScope && (
                <form action={createCalendarActionItemAction} className="mt-2 space-y-2">
                  <input type="hidden" name="actionItemId" value={calendarItem.id} />
                  <input type="hidden" name="runId" value={runId} />
                  <input
                    name="title"
                    defaultValue={(calendarItem.payload as unknown as CalendarPayload).title}
                    className="w-full rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <input
                    name="description"
                    defaultValue={(calendarItem.payload as unknown as CalendarPayload).description}
                    className="w-full rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <div className="flex gap-2">
                    <input
                      type="datetime-local"
                      name="startTime"
                      defaultValue={(calendarItem.payload as unknown as CalendarPayload).startTime.slice(0, 16)}
                      className="flex-1 rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                    />
                    <input
                      type="datetime-local"
                      name="endTime"
                      defaultValue={(calendarItem.payload as unknown as CalendarPayload).endTime.slice(0, 16)}
                      className="flex-1 rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                    />
                  </div>
                  <SubmitButton
                    pendingText="Adding…"
                    className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover"
                  >
                    Approve &amp; add to calendar
                  </SubmitButton>
                </form>
              )}
            </div>
          )}
        </section>
      )}
      </main>
    </>
  );
}

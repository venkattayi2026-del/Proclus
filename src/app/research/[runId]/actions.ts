"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { findings, reports, auditLog } from "@/lib/db/schema";

export async function reviewFindingAction(formData: FormData) {
  const session = await auth();
  requirePermission(session, "findings.review");
  const userId = session!.user.id;

  const findingId = String(formData.get("findingId") ?? "");
  const decision = String(formData.get("decision") ?? ""); // "approve" | "reject"
  const analystNotes = String(formData.get("analystNotes") ?? "").trim();
  const runId = String(formData.get("runId") ?? "");

  const before = await db.query.findings.findFirst({ where: eq(findings.id, findingId) });
  if (!before) return;

  const reviewStatus = decision === "reject" ? "rejected" : "approved";

  await db
    .update(findings)
    .set({
      reviewStatus,
      analystNotes: analystNotes || before.analystNotes,
      reviewedBy: userId,
      reviewedAt: new Date(),
    })
    .where(eq(findings.id, findingId));

  await db.insert(auditLog).values({
    actorUserId: userId,
    actorType: "human",
    action: `finding.${reviewStatus}`,
    entityType: "finding",
    entityId: findingId,
    beforeValue: { reviewStatus: before.reviewStatus },
    afterValue: { reviewStatus, analystNotes: analystNotes || before.analystNotes },
  });

  revalidatePath(`/research/${runId}`);
}

const ALLOWED_IMPORTANCE_LEVELS = ["critical", "high", "medium", "low"] as const;
type ImportanceLevel = (typeof ALLOWED_IMPORTANCE_LEVELS)[number];
function parseImportanceLevel(value: string): ImportanceLevel | null {
  return (ALLOWED_IMPORTANCE_LEVELS as readonly string[]).includes(value)
    ? (value as ImportanceLevel)
    : null;
}

export async function editFindingAction(formData: FormData) {
  const session = await auth();
  requirePermission(session, "findings.edit");
  const userId = session!.user.id;

  const findingId = String(formData.get("findingId") ?? "");
  const runId = String(formData.get("runId") ?? "");
  const headline = String(formData.get("headline") ?? "").trim();
  const factualSummary = String(formData.get("factualSummary") ?? "").trim();
  const rawCategoryId = String(formData.get("primaryCategoryId") ?? "").trim();
  const rawImportance = String(formData.get("importanceLevel") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();

  const before = await db.query.findings.findFirst({ where: eq(findings.id, findingId) });
  if (!before || !headline || !factualSummary) return;

  // Empty selection means "leave unchanged" -- these are corrections, not
  // required fields, per FR-039/FR-064.
  const primaryCategoryId = rawCategoryId || before.primaryCategoryId;
  const importanceLevel = parseImportanceLevel(rawImportance) ?? before.importanceLevel;

  await db
    .update(findings)
    .set({
      headline,
      factualSummary,
      primaryCategoryId,
      importanceLevel,
      reviewStatus: "edited",
      reviewedBy: userId,
      reviewedAt: new Date(),
    })
    .where(eq(findings.id, findingId));

  // FR-039/FR-064: original value, correction, reason, user, and time must
  // all be retrievable -- audit_log already carries actor+timestamp, this
  // adds the before/after pair and the stated reason in one record.
  await db.insert(auditLog).values({
    actorUserId: userId,
    actorType: "human",
    action: "finding.edit",
    entityType: "finding",
    entityId: findingId,
    beforeValue: {
      headline: before.headline,
      factualSummary: before.factualSummary,
      primaryCategoryId: before.primaryCategoryId,
      importanceLevel: before.importanceLevel,
    },
    afterValue: { headline, factualSummary, primaryCategoryId, importanceLevel },
    comment: reason || null,
  });

  revalidatePath(`/research/${runId}`);
}

export async function approveReportAction(formData: FormData) {
  const session = await auth();
  requirePermission(session, "reports.approve");
  const userId = session!.user.id;

  const reportId = String(formData.get("reportId") ?? "");
  const runId = String(formData.get("runId") ?? "");

  const before = await db.query.reports.findFirst({ where: eq(reports.id, reportId) });
  if (!before) return;

  await db
    .update(reports)
    .set({ status: "approved", approvedBy: userId, approvedAt: new Date() })
    .where(eq(reports.id, reportId));

  await db.insert(auditLog).values({
    actorUserId: userId,
    actorType: "human",
    action: "report.approve",
    entityType: "report",
    entityId: reportId,
    beforeValue: { status: before.status },
    afterValue: { status: "approved" },
  });

  revalidatePath(`/research/${runId}`);
}

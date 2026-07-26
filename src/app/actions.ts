"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { scheduledMonitors, auditLog } from "@/lib/db/schema";

/**
 * Create or update the single weekly-monitoring schedule for an industry
 * (one schedule per industry, enforced by a unique constraint -- see
 * src/lib/db/schema/intel.ts). The actual trigger is a Vercel Cron job
 * hitting /api/cron/weekly-research once a day, which checks dayOfWeek/
 * lastTriggeredAt itself -- this action only ever writes configuration.
 */
export async function saveScheduleAction(formData: FormData) {
  const session = await auth();
  requirePermission(session, "research.run");
  const userId = session!.user.id;

  const industryId = String(formData.get("industryId") ?? "");
  if (!industryId) redirect("/?error=missing_industry");

  const isActive = formData.get("isActive") === "on";
  const dayOfWeek = Number(formData.get("dayOfWeek") ?? 1);
  const hourUtc = Number(formData.get("hourUtc") ?? 9);
  const categoryIds = formData.getAll("categoryIds").map(String);

  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
    redirect("/?error=invalid_schedule");
  }
  if (!Number.isInteger(hourUtc) || hourUtc < 0 || hourUtc > 23) {
    redirect("/?error=invalid_schedule");
  }

  const existing = await db.query.scheduledMonitors.findFirst({
    where: eq(scheduledMonitors.industryId, industryId),
  });

  if (existing) {
    await db
      .update(scheduledMonitors)
      .set({ isActive, dayOfWeek, hourUtc, categoryIds })
      .where(eq(scheduledMonitors.id, existing.id));

    await db.insert(auditLog).values({
      actorUserId: userId,
      actorType: "human",
      action: "scheduled_monitor.update",
      entityType: "scheduled_monitor",
      entityId: existing.id,
      beforeValue: {
        isActive: existing.isActive,
        dayOfWeek: existing.dayOfWeek,
        hourUtc: existing.hourUtc,
        categoryIds: existing.categoryIds,
      },
      afterValue: { isActive, dayOfWeek, hourUtc, categoryIds },
    });
  } else {
    const [created] = await db
      .insert(scheduledMonitors)
      .values({ industryId, isActive, dayOfWeek, hourUtc, categoryIds, createdBy: userId })
      .returning();

    await db.insert(auditLog).values({
      actorUserId: userId,
      actorType: "human",
      action: "scheduled_monitor.create",
      entityType: "scheduled_monitor",
      entityId: created.id,
      afterValue: { isActive, dayOfWeek, hourUtc, categoryIds },
    });
  }

  redirect("/");
}

"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { createDiscoveryRun, runDiscoveryStages } from "@/lib/pipeline/discovery";
import { assertUnderDailyRunLimit, RateLimitError } from "@/lib/pipeline/rateLimit";
import { db } from "@/lib/db";
import { trackedEntities, auditLog } from "@/lib/db/schema";

export async function startDiscoveryAction(formData: FormData) {
  const session = await auth();
  requirePermission(session, "research.run");

  const industryName = String(formData.get("industryName") ?? "").trim();
  const industryDescription = String(formData.get("industryDescription") ?? "").trim();
  if (!industryName) {
    redirect("/setup?error=missing_industry");
  }

  try {
    await assertUnderDailyRunLimit(session!.user.id);
  } catch (err) {
    if (err instanceof RateLimitError) redirect("/setup?error=rate_limited");
    throw err;
  }

  const input = {
    industryName,
    industryDescription: industryDescription || undefined,
    requestedBy: session!.user.id,
  };

  // Same pattern as research runs: only the fast prelude is awaited here,
  // the actual search+LLM work continues via `after()` after the redirect.
  const { industryId, runId } = await createDiscoveryRun(input);

  after(() =>
    runDiscoveryStages(industryId, runId, input).catch((err) => {
      console.error(`Background discovery run ${runId} failed:`, err);
    })
  );

  redirect(`/setup/review/${industryId}`);
}

export async function decideCompetitorsAction(formData: FormData) {
  const session = await auth();
  requirePermission(session, "research.run");
  const userId = session!.user.id;

  const industryId = String(formData.get("industryId") ?? "");
  const candidateIds = String(formData.get("candidateIds") ?? "")
    .split(",")
    .filter(Boolean);

  for (const id of candidateIds) {
    const approved = formData.get(`select_${id}`) === "on";
    const before = await db.query.trackedEntities.findFirst({
      where: eq(trackedEntities.id, id),
    });
    if (!before) continue;

    await db
      .update(trackedEntities)
      .set({
        status: approved ? "approved" : "rejected",
        decidedBy: userId,
        decidedAt: new Date(),
      })
      .where(eq(trackedEntities.id, id));

    await db.insert(auditLog).values({
      actorUserId: userId,
      actorType: "human",
      action: approved ? "tracked_entity.approve" : "tracked_entity.reject",
      entityType: "tracked_entity",
      entityId: id,
      beforeValue: { status: before.status },
      afterValue: { status: approved ? "approved" : "rejected" },
    });
  }

  const manualName = String(formData.get("manualName") ?? "").trim();
  if (manualName) {
    const manualWebsite = String(formData.get("manualWebsite") ?? "").trim();
    const manualAliases = String(formData.get("manualAliases") ?? "")
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean);
    const [created] = await db
      .insert(trackedEntities)
      .values({
        industryId,
        name: manualName,
        aliases: manualAliases,
        website: manualWebsite || null,
        status: "approved",
        discoveredVia: "manual",
        decidedBy: userId,
        decidedAt: new Date(),
      })
      .returning();

    await db.insert(auditLog).values({
      actorUserId: userId,
      actorType: "human",
      action: "tracked_entity.add_manual",
      entityType: "tracked_entity",
      entityId: created.id,
      afterValue: { name: manualName, website: manualWebsite || null, aliases: manualAliases },
    });
  }

  redirect("/");
}

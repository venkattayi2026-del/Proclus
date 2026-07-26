import Link from "next/link";
import { eq, desc } from "drizzle-orm";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { trackedEntities, industries, researchRuns, reports, scheduledMonitors } from "@/lib/db/schema";
import { AppHeader } from "@/components/AppHeader";
import { hasPermission } from "@/lib/auth/permissions";
import { saveScheduleAction } from "./actions";

const STAGE_BADGE: Record<string, string> = {
  approved: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400",
  sent: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400",
  failed: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-400",
  draft: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
};

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const params = await searchParams;
  const canSchedule = hasPermission(session, "research.run");

  const approved = await db
    .select({
      entityId: trackedEntities.id,
      entityName: trackedEntities.name,
      entityWebsite: trackedEntities.website,
      industryId: industries.id,
      industryName: industries.name,
    })
    .from(trackedEntities)
    .innerJoin(industries, eq(trackedEntities.industryId, industries.id))
    .where(eq(trackedEntities.status, "approved"));

  const pendingReview = await db
    .select({ industryId: industries.id, industryName: industries.name })
    .from(trackedEntities)
    .innerJoin(industries, eq(trackedEntities.industryId, industries.id))
    .where(eq(trackedEntities.status, "proposed"));

  const industryGroups = new Map<string, { name: string; entities: typeof approved }>();
  for (const row of approved) {
    if (!industryGroups.has(row.industryId)) {
      industryGroups.set(row.industryId, { name: row.industryName, entities: [] });
    }
    industryGroups.get(row.industryId)!.entities.push(row);
  }
  const pendingIndustryIds = new Map(pendingReview.map((p) => [p.industryId, p.industryName]));

  const schedules = await db.select().from(scheduledMonitors);
  const scheduleByIndustry = new Map(schedules.map((s) => [s.industryId, s]));

  const recentRuns = await db
    .select({
      runId: researchRuns.id,
      stage: researchRuns.stage,
      createdAt: researchRuns.createdAt,
      triggerType: researchRuns.triggerType,
      reportTitle: reports.title,
      reportStatus: reports.status,
    })
    .from(researchRuns)
    .leftJoin(reports, eq(reports.researchRunId, researchRuns.id))
    .where(eq(researchRuns.triggerType, "on_demand"))
    .orderBy(desc(researchRuns.createdAt))
    .limit(10);

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-3xl px-6 py-10">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
            Welcome back
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            Signed in as {session.user.email} &middot; role
            {session.user.roles.length === 1 ? "" : "s"}:{" "}
            <span className="font-medium text-neutral-700 dark:text-neutral-300">
              {session.user.roles.join(", ") || "none"}
            </span>
          </p>
        </div>

        {pendingIndustryIds.size > 0 && (
          <div className="mt-6 space-y-2">
            {Array.from(pendingIndustryIds.entries()).map(([id, name]) => (
              <div
                key={id}
                className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
              >
                <span>Competitor proposals awaiting review for <strong>{name}</strong>.</span>
                <Link href={`/setup/review/${id}`} className="font-medium underline underline-offset-2">
                  Review now →
                </Link>
              </div>
            ))}
          </div>
        )}

        <div className="mt-10 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
            Tracked industries
          </h2>
          <Link
            href="/setup"
            className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-accent-hover"
          >
            + Set up an industry
          </Link>
        </div>

        {params.error === "invalid_schedule" && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
            Couldn&apos;t save that monitoring schedule -- please pick a valid day and hour.
          </p>
        )}

        {industryGroups.size === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500 dark:border-neutral-700">
            No industries set up yet. Start with &ldquo;Set up an industry&rdquo; above.
          </div>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {Array.from(industryGroups.entries()).map(([id, group]) => {
              const schedule = scheduleByIndustry.get(id);
              return (
                <div
                  key={id}
                  className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <h3 className="font-medium text-neutral-900 dark:text-neutral-100">{group.name}</h3>
                  <ul className="mt-2 space-y-1 text-sm text-neutral-600 dark:text-neutral-400">
                    {group.entities.map((e) => (
                      <li key={e.entityId} className="flex items-center gap-1.5">
                        <span className="h-1 w-1 rounded-full bg-neutral-400" />
                        {e.entityName}
                      </li>
                    ))}
                  </ul>

                  {canSchedule && (
                    <form
                      action={saveScheduleAction}
                      className="mt-3 flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3 text-xs dark:border-neutral-800"
                    >
                      <input type="hidden" name="industryId" value={id} />
                      <label className="flex items-center gap-1.5 font-medium text-neutral-700 dark:text-neutral-300">
                        <input
                          type="checkbox"
                          name="isActive"
                          defaultChecked={schedule?.isActive ?? false}
                          className="h-3.5 w-3.5 accent-[var(--accent)]"
                        />
                        Weekly monitoring
                      </label>
                      <span className="text-neutral-400">every</span>
                      <select
                        name="dayOfWeek"
                        defaultValue={schedule?.dayOfWeek ?? 1}
                        className="rounded-md border border-neutral-300 bg-transparent px-1.5 py-1 text-xs dark:border-neutral-700"
                      >
                        {DAY_NAMES.map((day, i) => (
                          <option key={day} value={i}>
                            {day}
                          </option>
                        ))}
                      </select>
                      <input type="hidden" name="hourUtc" value={schedule?.hourUtc ?? 9} />
                      <button
                        type="submit"
                        className="rounded-md bg-neutral-100 px-2 py-1 font-medium text-neutral-700 transition-colors hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
                      >
                        Save
                      </button>
                      {schedule?.isActive && (
                        <span className="w-full text-neutral-400">
                          {schedule.lastTriggeredAt
                            ? `Last run ${schedule.lastTriggeredAt.toLocaleDateString()}`
                            : "Not run yet"}
                        </span>
                      )}
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-10 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
            Research briefs
          </h2>
          <Link
            href="/research/new"
            className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-accent-hover"
          >
            + Run research
          </Link>
        </div>

        {recentRuns.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500 dark:border-neutral-700">
            No research runs yet.
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-900">
            {recentRuns.map((r) => {
              const status = r.reportStatus ?? r.stage;
              return (
                <li key={r.runId}>
                  <Link
                    href={`/research/${r.runId}`}
                    className="flex items-center justify-between px-4 py-3 text-sm transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                  >
                    <span className="text-neutral-800 dark:text-neutral-200">
                      {r.reportTitle ?? "Untitled brief"}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${STAGE_BADGE[status] ?? "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"}`}
                    >
                      {status}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}

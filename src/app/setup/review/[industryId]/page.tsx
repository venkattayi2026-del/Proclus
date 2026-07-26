import { eq, and, desc } from "drizzle-orm";
import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { industries, trackedEntities, researchRuns } from "@/lib/db/schema";
import { decideCompetitorsAction } from "../../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { AppHeader } from "@/components/AppHeader";
import { RunProgress, type ProgressStep } from "@/components/RunProgress";

type DiscoverySource = { title: string; url: string; snippet?: string };

const DISCOVERY_STEPS: ProgressStep[] = [
  { key: "retrieving", label: "Searching the web" },
  { key: "classifying", label: "Identifying competitors" },
];
const NON_TERMINAL_DISCOVERY_STAGES = new Set(DISCOVERY_STEPS.map((s) => s.key));

export default async function ReviewCompetitorsPage({
  params,
}: {
  params: Promise<{ industryId: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { industryId } = await params;

  const industry = await db.query.industries.findFirst({
    where: eq(industries.id, industryId),
  });
  if (!industry) notFound();

  const discoveryRun = await db.query.researchRuns.findFirst({
    where: and(eq(researchRuns.industryId, industryId), eq(researchRuns.triggerType, "discovery")),
    orderBy: [desc(researchRuns.createdAt)],
  });

  if (discoveryRun && NON_TERMINAL_DISCOVERY_STAGES.has(discoveryRun.stage)) {
    return (
      <>
        <AppHeader />
        <main className="mx-auto max-w-2xl px-6 py-16">
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
            Discovering competitors
          </h1>
          <p className="mt-1 text-sm text-accent">{industry.name}</p>
          <p className="mt-2 text-sm text-neutral-500">
            Searching the web and identifying competitors. This page updates automatically.
          </p>
          <div className="mt-8">
            <RunProgress
              runId={discoveryRun.id}
              steps={DISCOVERY_STEPS}
              initialStage={discoveryRun.stage}
              initialStageDetail={discoveryRun.stageDetail}
            />
          </div>
        </main>
      </>
    );
  }

  const candidates = await db
    .select()
    .from(trackedEntities)
    .where(and(eq(trackedEntities.industryId, industryId), eq(trackedEntities.status, "proposed")));

  const candidateIds = candidates.map((c) => c.id).join(",");

  const discoveryFailed = discoveryRun?.stage === "failed";

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-2xl px-6 py-16">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
          Review proposed competitors
        </h1>
        <p className="mt-1 text-sm text-accent">{industry.name}</p>
        <p className="mt-2 text-sm text-neutral-500">
          Uncheck anything that isn&apos;t actually a competitor. Nothing is tracked until you save.
        </p>

        {candidates.length === 0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500 dark:border-neutral-700">
            {discoveryFailed ? (
              <>
                <p className="font-medium text-red-600 dark:text-red-400">Discovery run failed.</p>
                {discoveryRun?.stageDetail && (
                  <p className="mt-1 text-xs text-neutral-400">{discoveryRun.stageDetail}</p>
                )}
              </>
            ) : (
              <p>No candidates are awaiting review for this industry.</p>
            )}
          </div>
        ) : (
          <form action={decideCompetitorsAction} className="mt-8 space-y-4">
            <input type="hidden" name="industryId" value={industryId} />
            <input type="hidden" name="candidateIds" value={candidateIds} />

            {candidates.map((c) => {
              const sources = (c.discoverySources as DiscoverySource[] | null) ?? [];
              return (
                <label
                  key={c.id}
                  className="flex cursor-pointer gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <input
                    type="checkbox"
                    name={`select_${c.id}`}
                    defaultChecked
                    className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-medium text-neutral-900 dark:text-neutral-100">
                        {c.name}
                      </span>
                      {c.website && (
                        <a
                          href={c.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate text-xs text-neutral-400 underline"
                        >
                          {c.website}
                        </a>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                      {c.description}
                    </p>
                    {sources.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {sources.map((s, i) => (
                          <a
                            key={i}
                            href={s.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500 hover:underline dark:bg-neutral-800"
                          >
                            {s.title.length > 40 ? s.title.slice(0, 40) + "…" : s.title}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </label>
              );
            })}

            <div className="rounded-xl border border-dashed border-neutral-300 p-4 dark:border-neutral-700">
              <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                Missing a competitor? Add it manually.
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  name="manualName"
                  placeholder="Company name"
                  className="flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent dark:border-neutral-700 dark:bg-neutral-950"
                />
                <input
                  name="manualWebsite"
                  placeholder="Website (optional)"
                  className="flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>
              <input
                name="manualAliases"
                placeholder="Alternate names, comma-separated (optional) -- widens search coverage"
                className="mt-2 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <SubmitButton
              pendingText="Saving…"
              className="rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-accent-hover"
            >
              Save selections
            </SubmitButton>
          </form>
        )}
      </main>
    </>
  );
}

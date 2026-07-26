import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { trackedEntities, industries, categories } from "@/lib/db/schema";
import { startResearchAction } from "./actions";
import { SubmitButton } from "@/components/SubmitButton";
import { AppHeader } from "@/components/AppHeader";

// Search + LLM calls across multiple documents can take a while on free-tier
// providers -- observed as long as ~6 minutes with a slow free model before
// PIPELINE_MAX_DOCUMENTS_PER_RUN's default was tightened (pipeline/config.ts).
// This is the platform-side ceiling; note Vercel Hobby caps functions at 60s
// regardless of this value (see SETUP_GUIDE.md) -- Pro or higher is needed
// for this route to reliably complete a real run in production.
export const maxDuration = 300;

export default async function NewResearchPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const params = await searchParams;

  const entities = await db
    .select({
      id: trackedEntities.id,
      name: trackedEntities.name,
      industryName: industries.name,
    })
    .from(trackedEntities)
    .innerJoin(industries, eq(trackedEntities.industryId, industries.id))
    .where(eq(trackedEntities.status, "approved"));

  const categoryRows = await db.select().from(categories).where(eq(categories.isActive, true));

  if (entities.length === 0) {
    return (
      <>
        <AppHeader />
        <main className="mx-auto max-w-xl px-6 py-16 text-center">
          <p className="rounded-xl border border-dashed border-neutral-300 p-10 text-sm text-neutral-500 dark:border-neutral-700">
            No approved competitors yet.{" "}
            <a href="/setup" className="font-medium text-accent hover:underline">
              Set up an industry
            </a>{" "}
            first.
          </p>
        </main>
      </>
    );
  }

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-2xl px-6 py-16">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
          Run a research brief
        </h1>
        <p className="mt-2 text-sm text-neutral-500">
          Pick who and what to research. The agent searches, extracts findings, and drafts a brief
          for you to review — nothing is published automatically.
        </p>

        {params.error === "rate_limited" && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
            You&apos;ve reached today&apos;s limit on research/discovery runs. Try again later.
          </p>
        )}
        {params.error && params.error !== "rate_limited" && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
            Select at least one competitor.
          </p>
        )}

        <form
          action={startResearchAction}
          className="mt-6 space-y-6 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-900"
        >
          <fieldset>
            <legend className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Competitors
            </legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {entities.map((e) => (
                <label
                  key={e.id}
                  className="flex items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-sm transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                >
                  <input
                    type="checkbox"
                    name="trackedEntityIds"
                    value={e.id}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  <span>
                    {e.name}{" "}
                    <span className="text-xs text-neutral-400">({e.industryName})</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Topics <span className="font-normal normal-case text-neutral-400">(optional — leave blank for all)</span>
            </legend>
            <div className="mt-2 grid max-h-40 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {categoryRows.map((c) => (
                <label
                  key={c.id}
                  className="flex items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-sm transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                >
                  <input
                    type="checkbox"
                    name="categoryIds"
                    value={c.id}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  <span>{c.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300">
              Research question <span className="font-normal text-neutral-400">(optional)</span>
            </label>
            <textarea
              name="question"
              rows={2}
              placeholder="e.g. Any recent pricing changes or new AI features?"
              className="mt-1.5 w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent dark:border-neutral-700 dark:bg-neutral-950"
            />
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300">
                From
              </label>
              <input
                type="date"
                name="dateRangeStart"
                className="mt-1.5 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300">
                To
              </label>
              <input
                type="date"
                name="dateRangeEnd"
                className="mt-1.5 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300">
                Geography
              </label>
              <input
                name="geography"
                placeholder="e.g. US"
                className="mt-1.5 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>
          </div>

          <SubmitButton
            pendingText="Running research… this can take a few minutes on the free tier"
            className="rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-accent-hover"
          >
            Run research
          </SubmitButton>
          <p className="text-xs text-neutral-400">
            This runs live searches and several LLM calls, one per document — it can take a few
            minutes on free-tier providers. Stay on this tab; if your browser gives up waiting
            before it redirects, check the home page — the run very likely finished anyway.
          </p>
        </form>
      </main>
    </>
  );
}

import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { startDiscoveryAction } from "./actions";
import { SubmitButton } from "@/components/SubmitButton";
import { AppHeader } from "@/components/AppHeader";

// Search + LLM calls can take a while on free-tier providers; give this
// route's server action more headroom than the platform default timeout.
export const maxDuration = 60;

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const params = await searchParams;

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-xl px-6 py-16">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
          Set up an industry to monitor
        </h1>
        <p className="mt-2 text-sm text-neutral-500">
          Tell the agent what industry you want competitive intelligence on. It will search for
          likely competitors and propose a list — nothing is tracked until you review and approve
          it on the next screen.
        </p>

        {params.error === "rate_limited" && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
            You&apos;ve reached today&apos;s limit on research/discovery runs. Try again later.
          </p>
        )}
        {params.error && params.error !== "rate_limited" && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
            Enter an industry name.
          </p>
        )}

        <form
          action={startDiscoveryAction}
          className="mt-6 space-y-4 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div>
            <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300">
              Industry
            </label>
            <input
              name="industryName"
              required
              placeholder="e.g. AI coding assistants"
              className="mt-1.5 w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent dark:border-neutral-700 dark:bg-neutral-950"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300">
              Additional context <span className="font-normal text-neutral-400">(optional)</span>
            </label>
            <textarea
              name="industryDescription"
              rows={3}
              placeholder="Anything that narrows the scope — geography, segment, product category..."
              className="mt-1.5 w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent dark:border-neutral-700 dark:bg-neutral-950"
            />
          </div>
          <SubmitButton
            pendingText="Discovering competitors… this can take up to a minute"
            className="rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-accent-hover"
          >
            Discover competitors
          </SubmitButton>
          <p className="text-xs text-neutral-400">
            This runs a live search and an LLM call — it can take up to a minute on the free tier.
          </p>
        </form>
      </main>
    </>
  );
}

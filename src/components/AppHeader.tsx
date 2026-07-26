import Link from "next/link";
import { auth, signOut } from "@/auth";

/** Shared nav shell for every authenticated page. Previously each page
 * either duplicated its own ad hoc header or had none at all (just a bare
 * "← Home" text link), which is a big part of why the app felt
 * inconsistent/unpolished across pages. */
export async function AppHeader() {
  const session = await auth();

  return (
    <header className="border-b border-neutral-200 bg-white/80 backdrop-blur-sm dark:border-neutral-800 dark:bg-neutral-950/80 print:hidden">
      <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
        <Link href="/" className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white">
            P
          </span>
          <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Proclus
          </span>
        </Link>

        {session?.user && (
          <nav className="flex items-center gap-5 text-sm">
            <Link
              href="/"
              className="text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
            >
              Home
            </Link>
            <Link
              href="/setup"
              className="text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
            >
              Set up
            </Link>
            <Link
              href="/research/new"
              className="text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
            >
              Run research
            </Link>
            <div className="flex items-center gap-3 border-l border-neutral-200 pl-5 dark:border-neutral-800">
              <span className="hidden text-xs text-neutral-400 sm:inline">{session.user.email}</span>
              <form
                action={async () => {
                  "use server";
                  await signOut({ redirectTo: "/login" });
                }}
              >
                <button
                  type="submit"
                  className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs text-neutral-600 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900"
                >
                  Sign out
                </button>
              </form>
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}

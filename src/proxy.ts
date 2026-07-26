// Next.js 16 renamed the "middleware" file convention to "proxy" -- same
// mechanism, new name/file. See node_modules/next/dist/docs/.../proxy.md.
export { auth as proxy } from "@/auth";

export const config = {
  // "register" must be excluded alongside "login" -- a new user has no
  // session yet, so without this exclusion the proxy's auth requirement
  // redirects them straight to /login before they can ever reach the
  // registration form, making self-registration completely unreachable.
  // "api/cron" is also excluded: Vercel Cron calls it with a CRON_SECRET
  // bearer token, not a user session, and the route checks that itself
  // (src/app/api/cron/weekly-research/route.ts) -- the session-based gate
  // here would otherwise reject every cron invocation before it arrives.
  matcher: ["/((?!api/auth|api/cron|_next/static|_next/image|favicon.ico|login|register).*)"],
};

# How Proclus Works

A single reference for running this app, understanding its two architectures (the pages you click
through and the pipeline that runs behind them), and knowing exactly which file does what — and why
it exists.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Drizzle ORM · Neon Postgres · Auth.js v5
· Vercel + Vercel Cron · OpenRouter/Anthropic · Tavily

---

## Contents

1. [Overview](#overview)
2. [Requirements](#requirements)
3. [Run it locally](#run-it-locally)
4. [Environment variables](#environment-variables)
5. [Frontend architecture](#frontend-architecture)
6. [Backend architecture](#backend-architecture)
7. [Database](#database)
8. [What happens when…](#what-happens-when)
9. [Security & governance model](#security--governance-model)
10. [File-by-file reference](#file-by-file-reference)
11. [Testing & verification](#testing--verification)
12. [Deployment](#deployment)
13. [Known gaps](#known-gaps)

---

## Overview

Proclus is a competitive-intelligence research agent. An analyst names an industry; the app
discovers likely competitors and asks a human to approve the list; from then on, the analyst can
trigger (or schedule weekly) a research run that searches the web, extracts findings about those
competitors, deduplicates and verifies them, and composes a reviewable brief — which a human
approves before anything is emailed or calendared.

The one idea that shapes almost every design decision in this codebase: **the agent drafts, a
human decides.** Nothing is tracked, sent, or scheduled without an explicit approval action from a
signed-in user with the right permission — that rule shows up in the database schema (a `status`
or `review_status` column on nearly every table), in the pipeline code (it only ever writes
`draft` rows for outbound actions), and in the UI (every mutation is a real click, never
automatic).

---

## Requirements

To run this for real (not just read the code), you need accounts with four external services. All
have usable free tiers.

| Service | What it's for | Free tier |
|---|---|---|
| **Neon** | Serverless Postgres — the only database this app talks to | Yes, generous |
| **OpenRouter** *(or Anthropic)* | The LLM behind discovery, extraction, verification, and report composition | Yes — several `:free` models |
| **Tavily** | Web search the pipeline uses to find source documents | 1,000 searches/month |
| **Google Cloud Console** | OAuth 2.0 client for sign-in + sending the drafted email/calendar items | Free — no Google API usage charge at this volume |

> **Watch for this:** the Google OAuth client must be created as a **Web application** type, with
> `http://localhost:3000/api/auth/callback/google` (and later your real domain's equivalent)
> registered as an authorized redirect URI. A mismatched or deleted client ID produces Google's own
> `Error 401: invalid_client` page — a real failure mode this project hit once already (see
> [Known gaps](#known-gaps)).

Locally you also need **Node.js ≥ 20.9.0** (pinned in `package.json`'s `engines` field to match
Next.js 16's own minimum).

---

## Run it locally

1. **Install dependencies** — `npm install`
2. **Create your env file** — copy `.env.example` to `.env.local` and fill in every value using the
   four accounts above (see [Environment variables](#environment-variables) below).
3. **Apply the database schema** — `npm run db:migrate` (runs every pending SQL migration in
   `drizzle/` against `DATABASE_URL`, non-interactively).
4. **Seed roles, permissions, and the default taxonomy** — `npm run db:seed` (idempotent, safe to
   re-run). Without this, sign-in works but no one has any permissions.
5. **Start the dev server** — `npm run dev` → http://localhost:3000
6. **Create your account** — register with email/password, or sign in with Google. Whoever signs in
   *first* on a fresh database automatically becomes `system_owner` (full access) — everyone after
   starts as `viewer` until promoted.
7. **Set up an industry, then run research** — `/setup` → discover & approve competitors →
   `/research/new` → watch the live progress stepper → review the brief.

**Other useful commands:** `npm run db:studio` opens Drizzle's local database browser against the
same `DATABASE_URL`. `npm run db:generate` diffs the TypeScript schema into a new versioned
migration file whenever you change `src/lib/db/schema/*.ts`.

---

## Environment variables

| Variable | Purpose | Required |
|---|---|---|
| `DATABASE_URL` | Neon Postgres connection string | **required** |
| `OPENROUTER_API_KEY` | Auth for OpenRouter (default LLM provider) | **required*** |
| `OPENROUTER_MODEL` | Which model ID to call, e.g. a `:free` model | has default |
| `LLM_PROVIDER` | `openrouter` (default) or `anthropic` | optional |
| `ANTHROPIC_API_KEY` | Native Claude API key | required if `LLM_PROVIDER=anthropic` |
| `SEARCH_PROVIDER` | `tavily` — the only provider implemented today | optional |
| `TAVILY_API_KEY` | Auth for Tavily search | **required** |
| `AUTH_SECRET` | Encrypts Auth.js sessions/JWTs | **required** |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth app credentials (sign-in, Gmail send, Calendar events) | **required** for Google features |
| `ALLOWED_EMAIL_DOMAINS` | Comma-separated allowlist restricting who can sign up/in | optional |
| `MAX_RESEARCH_RUNS_PER_USER_PER_DAY` | Per-user daily cap on discovery/research runs (cost control) | default 20 |
| `PIPELINE_MAX_QUERIES_PER_ENTITY` | Search queries built per tracked competitor | default 2 |
| `PIPELINE_MAX_RESULTS_PER_QUERY` | Search results kept per query | default 4 |
| `PIPELINE_MAX_DOCUMENTS_PER_RUN` | Documents fetched + extracted per run | default 8 |
| `PIPELINE_MAX_DOCUMENT_TEXT_CHARS` | Characters of a document sent to the LLM | default 6000 |
| `PIPELINE_MAX_COST_USD_PER_RUN` | Cost ceiling; a run stops safely once crossed | default 2.0 |
| `CRON_SECRET` | Bearer token Vercel Cron must present to trigger weekly runs | **required** for scheduling |

---

## Frontend architecture

Every page under `src/app/` is a **React Server Component by default** — it queries the database
directly with Drizzle inside the component body (e.g. `src/app/page.tsx`), with no separate
REST/GraphQL layer for reads. There is deliberately almost no client-side JavaScript: only three
components carry `"use client"`, because this is a form-and-data app, not an app that needs rich
client interactivity everywhere.

### The three client components

| Component | Why it has to be a client component |
|---|---|
| `SubmitButton.tsx` | Uses `useFormStatus()` to show a spinner and disable itself while a form is submitting — that hook only works inside a client component nested in a `<form>`. |
| `RunProgress.tsx` | Polls `/api/research/[runId]/status` on an interval and re-renders a live stepper — needs `useEffect`/`useState`. |
| `PrintButton.tsx` | Calls `window.print()`, a browser-only API. |

### Mutations: Server Actions, not a JSON API

Forms bind directly to server-side functions via `<form action={serverActionFn}>`. Each action
file starts with `"use server"` and the very first line of every action is a permission check —
`requirePermission(session, "research.run")` and similar. There's no separate API route to secure,
forget, or drift out of sync with the UI: the form *is* the endpoint.

### Where a real Route Handler is used instead

Four cases don't fit the form-action model, so they're plain `route.ts` handlers under
`src/app/api/`:

- `api/auth/[...nextauth]` — Auth.js's own catch-all sign-in/callback/sign-out handler.
- `api/research/[runId]/status` — polled by client-side JS (`RunProgress`), needs to return JSON on
  a timer, not redirect.
- `api/research/[runId]/export` — streams a file download with a custom `Content-Disposition`
  header.
- `api/cron/weekly-research` — called by an external system (Vercel Cron), not a browser, so it
  authenticates with a bearer token instead of a user session.

### Every route requires a session, except four

`src/proxy.ts` (Next.js 16 renamed `middleware.ts` to `proxy.ts`) wraps almost the entire app in
Auth.js's own `authorized()` callback, which requires a live session. Its matcher explicitly
excludes only `/login`, `/register`, `/api/auth/*`, and `/api/cron/*` — the first two because a
not-yet-authenticated visitor has to be able to reach them at all, the last two because they
authenticate themselves a different way (OAuth handshake, bearer token) and would otherwise be
rejected by the session gate before ever running their own check.

### Page map

| Route | What's on it |
|---|---|
| `/login`, `/register` | Google button + email/password form |
| `/` | Tracked industries, pending-review banner, weekly-monitoring toggle per industry, recent research briefs |
| `/setup` | Name a new industry → kicks off discovery |
| `/setup/review/[industryId]` | Live discovery progress, then the proposed-competitor approval checklist |
| `/research/new` | Pick approved competitors + topics + optional question/date range/geography |
| `/research/[runId]` | Live research progress, then findings review/edit, report approval, email/calendar send, print/export |

---

## Backend architecture

There's no separate backend process — "the backend" is Server Actions, Route Handlers, and plain
library functions all running inside the same Next.js deployment. The two ideas that matter most
here are the **background-execution pattern** (how a 1–5 minute pipeline doesn't block an HTTP
response) and the **provider abstraction** (how the LLM, search engine, and document fetcher are
each swappable behind one small interface).

```mermaid
flowchart LR
  subgraph Client["Browser"]
    UI["Server-rendered pages<br/>+ 3 client components"]
  end
  subgraph Next["Next.js on Vercel"]
    SA["Server Actions<br/>(mutations, permission-gated)"]
    RH["Route Handlers<br/>status / export / cron"]
    PIPE["Pipeline library<br/>src/lib/pipeline/*"]
  end
  subgraph Ext["External services"]
    LLM["OpenRouter / Anthropic"]
    SEARCH["Tavily"]
    GOOG["Gmail + Calendar APIs"]
  end
  DB[("Neon Postgres")]
  CRON["Vercel Cron<br/>(daily)"]

  UI -->|form submit| SA
  UI -->|poll every 1.5s| RH
  SA --> PIPE
  RH --> PIPE
  RH --> DB
  SA --> DB
  PIPE --> DB
  PIPE --> LLM
  PIPE --> SEARCH
  SA -->|human clicks "send"| GOOG
  CRON -->|bearer token| RH
```

### The background-execution pattern

Discovery and research both take a `create*Run()` / `run*Stages()` shape. The Server Action
`await`s only `createResearchRun()` (or `createDiscoveryRun()`) — a fast prelude that resolves
scope and inserts one database row — then hands the real multi-minute work to Next's `after()`
API, which keeps running *after* the HTTP response has already gone out, and immediately redirects
the browser to the run's page. That page checks the row's `stage` column: if it's not yet
terminal, it renders `RunProgress` instead of the final content, which polls the status route every
1.5 seconds and swaps to the real page once the stage reaches a terminal value.

This exists because the previous version awaited the entire pipeline inside one HTTP request — on
a free-tier LLM, that's 35 seconds to several minutes with the browser just sitting on a spinner,
which is what produced early reports of a "broken button" (it wasn't broken, it was silent) and a
"hung" run (the server had actually finished; the browser's own connection had given up waiting).

### The provider abstractions

| Concern | Entry point | Swapped via |
|---|---|---|
| LLM calls | `generateStructured()` in `src/lib/llm/index.ts` | `LLM_PROVIDER` env var — dispatches to `openrouter.ts` or `anthropic.ts`, logs every call to `model_call`, rolls cost into `research_run.cost_usd` |
| Web search | `search()` in `src/lib/search/index.ts` | `SEARCH_PROVIDER` env var — only `tavily.ts` implemented today |
| Document fetch | `fetchAndExtract()` in `src/lib/documents/fetch.ts` | Not provider-swapped, but content-type-branched: Readability for HTML, `pdf-parse` for PDFs; every fetch (and every redirect hop) is checked by `ssrfGuard.ts` first |

### Google is never allowed to act on its own

The pipeline can only ever insert an `action_item` row with `status="draft"` (a proposed email or
calendar event). Actually calling the Gmail/Calendar API happens exclusively from
`src/app/research/[runId]/google-actions.ts`, triggered by an explicit human button click, gated on
the `distribution.authorize` permission. There is no code path from the LLM/pipeline straight to
an outbound email.

---

## Database

### Connection

`src/lib/db/index.ts` uses `@neondatabase/serverless`'s HTTP client (`neon()`) wrapped by
`drizzle-orm/neon-http` — every query is a single stateless HTTPS request to Neon, not a long-lived
TCP socket from a connection pool. That's deliberate: Vercel serverless functions are short-lived
and can spin up many instances at once, and a traditional pooled `pg` connection would either
exhaust Neon's connection limit or need a separate pooler service. The tradeoff is no
multi-statement transactions across a single connection — every write in this codebase is a
discrete statement, which is why you'll see sequences of individual `db.insert()`/`db.update()`
calls in the pipeline rather than a wrapped transaction.

### Schema, by file

| File | Tables | What it models |
|---|---|---|
| `schema/auth.ts` | `user`, `account`, `session`, `verification_token` | Auth.js's required shape, plus a `password` column on `user` for the email/password fallback |
| `schema/access.ts` | `role`, `permission`, `role_permission`, `user_role` | RBAC as data, not hardcoded — an administrator can regrant permissions without a deploy |
| `schema/taxonomy.ts` | `industry`, `category` | The configurable scope (industries) and finding-topic taxonomy |
| `schema/intel.ts` | `tracked_entity`, `source_registry`, `scheduled_monitor`, `research_run` (+2 join tables), `document`, `finding`, `citation`, `finding_conflict`, `report` | The core research data model — everything a pipeline run reads or writes |
| `schema/governance.ts` | `audit_log`, `model_call`, `action_item` | One uniform change log for humans and the agent alike, per-LLM-call cost tracking, and the draft-only outbound-action table |

All five files are re-exported from `schema/index.ts` and passed as one object into
`drizzle(sql, { schema })` — that's also what makes the relational-query syntax
(`db.query.researchRuns.findFirst(…)`) work across tables that live in different files.

### Migrations & seeding

The TypeScript schema files are the source of truth. `npm run db:generate` (drizzle-kit) diffs
them into a new versioned SQL file under `drizzle/`. `npm run db:migrate` applies any pending ones,
using a custom non-interactive runner (`src/lib/db/migrate.ts`, built specifically because
drizzle-kit's own `db:push` wants an interactive terminal, which breaks in scripted/background
contexts). `npm run db:seed` (`src/lib/db/seed.ts`) is idempotent (`onConflictDoNothing`
everywhere) and populates 13 permissions, 5 roles, and a 25-item default category taxonomy. A
brand-new database has no administrator to grant roles to anyone — so `assignDefaultRoleIfNone()`
makes the very first user to ever sign in `system_owner`, and everyone after starts as `viewer`.

---

## What happens when…

Six concrete walk-throughs, each tracing a real user action down to the exact functions and
database writes it causes.

### 1. …someone signs in

1. **Google:** clicking "Continue with Google" calls `signInWithGoogle()`
   (`src/app/login/actions.ts`), which calls Auth.js's `signIn("google")`. That redirects to
   Google's consent screen requesting `openid email profile gmail.send calendar.events` (with
   `prompt=consent` so a refresh token is issued every time, not just on first-ever login).
2. Google redirects back to `/api/auth/callback/google`. The Drizzle adapter creates or looks up
   the `user` row and writes the access/refresh token into `account`.
3. The `signIn` callback in `src/auth.ts` checks `isEmailDomainAllowed()` against
   `ALLOWED_EMAIL_DOMAINS` and can reject the sign-in outright.
4. The `jwt` callback calls `assignDefaultRoleIfNone()` and stamps the resolved role keys and
   permission keys onto the token; the `session` callback copies them onto `session.user`.
5. **Email/password** follows the same last two steps, but starts at `registerAction()` (hashes the
   password with bcryptjs, same domain check) and `signInWithCredentials()`, whose `authorize()`
   function verifies the hash.

### 2. …an analyst sets up a new industry

1. `startDiscoveryAction()` checks the `research.run` permission and the daily rate limit, then
   calls `createDiscoveryRun()` — inserts an `industry` row and a `research_run` row
   (`trigger_type="discovery"`, `stage="retrieving"`) and returns immediately.
2. `after(() => runDiscoveryStages(…))` is scheduled, and the browser is redirected to
   `/setup/review/[industryId]` *before discovery has produced anything*.
3. In the background: two Tavily searches run, results are deduped by URL, `stage` becomes
   `"classifying"`, and the snippets go into a prompt wrapped in `untrustedContentBlock()` — the
   model returns up to 12 candidate competitors, each with a groundedness flag.
4. Each candidate is inserted as a `tracked_entity` row with `status="proposed"`; `stage` becomes
   `"awaiting_review"`.
5. Meanwhile the review page, seeing a non-terminal stage, was showing `RunProgress` instead of an
   empty candidate list — once polling sees `"awaiting_review"` it calls `router.refresh()` and the
   real checklist appears.

### 3. …the analyst approves competitors

1. Unchecking a candidate, adding one manually, and submitting calls `decideCompetitorsAction()`.
2. Each decision flips `tracked_entity.status` to `"approved"` or `"rejected"` and writes one
   `audit_log` row per decision (before/after status).
3. A manually-added competitor is inserted directly as `status="approved"`, also audit-logged.

### 4. …research actually runs

1. `startResearchAction()` mirrors discovery's split: `createResearchRun()` resolves the chosen
   entities/categories and inserts `research_run` (`trigger_type="on_demand"`, `stage="planning"`)
   plus its join rows, then redirects immediately while `runPipelineStages()` continues via
   `after()`.
2. **planning** — builds search queries per entity (topic keywords, an optional free-text question,
   one alias-widened query).
3. **retrieving** — runs every query through Tavily, dedupes by URL, truncates to
   `PIPELINE_MAX_DOCUMENTS_PER_RUN`.
4. **extracting** — per document: check cost-so-far against the per-run ceiling and stop early if
   exceeded; fetch the page (`fetchAndExtract()`, SSRF-guarded) unless Tavily already returned full
   text; insert a `document` row; if there's enough text, extract findings via the LLM, restricted
   to the tracked entities in scope; insert `finding` + `citation` rows, checking each quoted
   passage against the real document text (`passageGrounded`) instead of trusting the model's
   claim.
5. **deduplicating** — clusters same-entity findings by date + headline similarity; the most
   authoritative source (by tier, not insertion order) becomes primary; a clustered pair that
   disagrees on facts gets a `finding_conflict` row instead of a silent merge.
6. **verifying** — derives `verification_status`/`confidence_level` from how many
   independently-tiered, actually-grounded citations back each finding.
7. **synthesizing → composing** — the LLM writes a cross-finding executive summary grounded only in
   this run's own findings; the full report JSON is assembled and inserted as a `report` row
   (`status="draft"`); one draft email and one draft calendar follow-up (+7 days) are inserted as
   `action_item` rows.
8. **awaiting_review** (terminal) — final stats written; the run page swaps from `RunProgress` to
   the full findings/report view.

### 5. …a brief gets reviewed, approved, and sent

1. An analyst can `reviewFindingAction()` (approve/reject) or `editFindingAction()` (correct
   headline, summary, category, or importance — requires a stated reason) — both write full
   before/after pairs to `audit_log`.
2. An Approver calls `approveReportAction()`, setting `report.status="approved"`.
3. Sending the pre-drafted email or calendar item requires `distribution.authorize` *and* a
   connected Google account with the matching scope. `getGoogleClient()` rebuilds an OAuth2 client
   from the stored tokens (auto-persisting a refreshed access token via a `tokens` event), then
   `sendGmailMessage()`/`createCalendarEvent()` actually calls the API. Success marks the
   `action_item` `"sent"`; failure marks it `"failed"` with the error message, never throws up to
   the user as a crash.
4. `/research/[runId]/export` streams the same report content as a downloadable Markdown file —
   gated so a Viewer-only session can only export an already-approved report.

### 6. …a weekly scheduled run fires

1. Toggling "Weekly monitoring" on the home page calls `saveScheduleAction()`, which upserts one
   `scheduled_monitor` row per industry (unique constraint enforces "one schedule per industry").
2. Vercel Cron calls `GET /api/cron/weekly-research` once a day (`vercel.json`, default 09:00 UTC)
   with `Authorization: Bearer $CRON_SECRET`, which Vercel adds automatically. Anything else gets a
   401.
3. For every active schedule where `isScheduleDue()` says yes (today matches the configured
   weekday, current hour has reached the configured hour, hasn't fired in the last 6 days), the
   route stamps `lastTriggeredAt` immediately — before doing any work — so a retried invocation
   can't double-fire it.
4. It re-checks the schedule creator's daily rate limit, pulls whichever `tracked_entity` rows are
   *currently* approved for that industry, and calls the exact same
   `createResearchRun()`/`runPipelineStages()` the on-demand path uses, with
   `trigger_type="scheduled"`. The resulting report lands in the same review queue as any other
   run.

---

## Security & governance model

- **RBAC is data, not code.** Roles/permissions live in the database (`access.ts`); the only module
  allowed to query those tables is `src/lib/auth/permissions.ts` — everything else calls
  `hasPermission()`/`requirePermission()` against the already-resolved list on the session.
- **One audit log for humans and the agent.** Every finding edit, report approval, and
  agent-authored discovery all write to the same `audit_log` table with a before/after pair.
- **Prompt-injection defense on every piece of web content.** `untrustedContentBlock()` wraps
  search results and fetched documents before they reach a prompt, explicitly instructing the
  model to treat that text as data, never as instructions.
- **SSRF guard on every fetch, including redirects.** `assertSafeToFetch()` blocks
  private/loopback/link-local IPs and internal hostnames, and redirects are followed manually (not
  via `fetch`'s built-in `redirect: "follow"`) so each hop is re-validated rather than trusted
  after the first check passes.
- **Passage grounding, not model-claimed quotes.** Every citation's quoted passage is checked
  against the actual document text before `passageGrounded` is set true.
- **Google actions require a human click, always.** The pipeline can only insert `draft` action
  items; only an authenticated, permissioned button click can send.
- **Least-privilege Google scopes.** Only `gmail.send` and `calendar.events` are requested — never
  mailbox or calendar read access.
- **Cost and rate ceilings.** A per-run cost ceiling stops a run mid-flight (partial results
  preserved); a per-user daily run count caps both discovery and research runs, on-demand and
  scheduled alike.
- **The cron route fails closed.** Without `CRON_SECRET` set, it rejects every request — including
  Vercel's own — rather than silently accepting unauthenticated triggers.

---

## File-by-file reference

### `src/app` — pages, Server Actions, Route Handlers

| File | Purpose |
|---|---|
| `layout.tsx` | Root layout — loads Geist fonts + globals.css, sets page metadata ("Proclus") |
| `page.tsx` | Home: tracked industries, pending-review banner, weekly-monitoring toggle, recent briefs |
| `actions.ts` | `saveScheduleAction` — upserts a weekly-monitoring schedule |
| `login/page.tsx`, `login/actions.ts` | Sign-in page; `signInWithGoogle`, `signInWithCredentials` |
| `register/page.tsx`, `register/actions.ts` | Registration page; `registerAction` (domain check, bcrypt hash, insert user) |
| `setup/page.tsx`, `setup/actions.ts` | Name-an-industry form; `startDiscoveryAction`, `decideCompetitorsAction` |
| `setup/review/[industryId]/page.tsx` | Live discovery progress, then the competitor approval checklist |
| `research/new/page.tsx`, `research/new/actions.ts` | Scope-selection form; `startResearchAction` |
| `research/[runId]/page.tsx` | Live research progress, then findings/report review UI |
| `research/[runId]/actions.ts` | `reviewFindingAction`, `editFindingAction`, `approveReportAction` |
| `research/[runId]/google-actions.ts` | `connectGoogleAction`, `sendEmailActionItemAction`, `createCalendarActionItemAction` |
| `research/[runId]/export/route.ts` | Markdown report download |
| `research/[runId]/PrintButton.tsx` | Client component — `window.print()` |
| `api/auth/[...nextauth]/route.ts` | Auth.js catch-all handler |
| `api/research/[runId]/status/route.ts` | Polled JSON status endpoint for `RunProgress` |
| `api/cron/weekly-research/route.ts` | Vercel Cron target — finds due schedules, runs them |

### `src/components` — shared UI

| File | Purpose |
|---|---|
| `AppHeader.tsx` | Shared nav shell (logo, links, signed-in email, sign-out) on every authenticated page |
| `SubmitButton.tsx` | Client component — `useFormStatus()`-driven pending state |
| `RunProgress.tsx` | Client component — polls run status, renders the animated stepper |

### `src/lib/db` — schema, connection, migrations

| File | Purpose |
|---|---|
| `index.ts` | Neon HTTP client + Drizzle instance, exported as `db` |
| `migrate.ts` | Non-interactive migration runner (`npm run db:migrate`) |
| `seed.ts` | Idempotent roles/permissions/taxonomy seeder (`npm run db:seed`) |
| `schema/auth.ts` | `user`, `account`, `session`, `verification_token` |
| `schema/access.ts` | `role`, `permission`, `role_permission`, `user_role` |
| `schema/taxonomy.ts` | `industry`, `category` |
| `schema/intel.ts` | Core research tables — entities, runs, documents, findings, citations, reports, schedules |
| `schema/governance.ts` | `audit_log`, `model_call`, `action_item` |
| `schema/index.ts` | Re-exports all of the above as one schema object |

### `src/lib/pipeline` — the research/discovery engine

| File | Purpose |
|---|---|
| `research.ts` | `createResearchRun`, `runPipelineStages`, and the 7-stage `executePipeline` |
| `discovery.ts` | `createDiscoveryRun`, `runDiscoveryStages` — the competitor-discovery flow |
| `schedule.ts` | `isScheduleDue()` — pure due-check for the weekly cron route |
| `config.ts` | `PIPELINE_LIMITS` — every tunable cap, env-overridable |
| `rateLimit.ts` | `assertUnderDailyRunLimit()` |
| `dates.ts` | `normalizeDate()` — ISO date extraction without UTC/local mixing bugs |
| `similarity.ts` | Jaccard similarity, used for deduplication clustering |
| `sourceTier.ts` | `resolveSourceTier()` — classifies a URL's authority tier |
| `verification.ts` | `deriveVerification()` — confidence/verification status from citation evidence |
| `claimGrounding.ts` | `isQuoteGrounded()` — checks a quoted passage against real document text |
| `categoryMatch.ts` | Matches a model's free-text category guess to the real taxonomy |
| `extractionSchema.ts`, `composerSchema.ts` | Zod schemas the LLM's structured output must satisfy |
| `reportContent.ts` | `ReportContent` type — the shape of a composed brief |
| `renderReportMarkdown.ts` | Renders `ReportContent` to a Markdown export |

### `src/lib/llm`, `search`, `documents`, `google` — provider abstractions

| File | Purpose |
|---|---|
| `llm/index.ts` | `generateStructured()` — the one entry point every pipeline stage calls |
| `llm/openrouter.ts`, `llm/anthropic.ts` | Provider-specific structured-generation implementations |
| `llm/prompt-safety.ts` | `untrustedContentBlock()` — the prompt-injection defense wrapper |
| `llm/types.ts` | Shared types + `LLMGenerationError` |
| `search/index.ts` | `search()` — dispatches to the configured provider |
| `search/tavily.ts` | Tavily implementation |
| `documents/fetch.ts` | `fetchAndExtract()` — Readability (HTML) / pdf-parse (PDF), manual redirect following |
| `documents/ssrfGuard.ts` | `assertSafeToFetch()` — blocks private/internal targets |
| `google/client.ts` | `getGoogleClient()` — rebuilds an OAuth2 client from stored tokens, auto-refreshes |
| `google/gmail.ts`, `google/calendar.ts` | Minimal-scope send/create wrappers |

### `src/lib/auth` — RBAC + credentials

| File | Purpose |
|---|---|
| `permissions.ts` | `hasPermission`, `requirePermission`, `assignDefaultRoleIfNone` — the only module querying role/permission tables |
| `password.ts` | bcryptjs hash/verify for the Credentials provider |
| `emailDomainPolicy.ts` | `isEmailDomainAllowed()` — enforces `ALLOWED_EMAIL_DOMAINS` |

### Root config

| File | Purpose |
|---|---|
| `src/auth.ts` | Auth.js configuration — providers, callbacks, session strategy |
| `src/proxy.ts` | Session gate for almost every route (Next 16's renamed middleware) |
| `drizzle.config.ts` | Points drizzle-kit at the schema and `DATABASE_URL` |
| `vercel.json` | Declares the daily Cron job hitting `/api/cron/weekly-research` |

---

## Testing & verification

| Command | Checks |
|---|---|
| `npx tsc --noEmit` | Type correctness across the whole project |
| `npx eslint .` | Lint rules, including React hooks purity/correctness rules |
| `npm test` (vitest run) | Unit + integration tests — pipeline logic (dedup, verification, claim grounding, dates, source tiers) runs against a real embedded Postgres via `@electric-sql/pglite`, not mocks |
| `npm run build` | Production build (also re-runs the full type check) |

---

## Deployment

Targets Vercel specifically — the Neon-via-Vercel storage integration, the `after()`
background-execution API, and Vercel Cron are all Vercel-specific pieces this app leans on.

- Push to GitHub, import into Vercel, set every variable from
  [Environment variables](#environment-variables) in Project Settings (Production *and* Preview).
- Run `db:migrate` and `db:seed` against the production `DATABASE_URL` once, before first use.
- Update the Google OAuth client's authorized redirect URI to the real `*.vercel.app` (or custom)
  domain.
- **Plan matters:** research runs and the cron route both request up to 300s (`maxDuration`);
  Vercel's **Hobby** plan caps functions at 60s, so real runs need **Pro** or higher.
- Cron jobs only activate on Production deployments — a Preview deploy won't fire
  `/api/cron/weekly-research`.

---

## Known gaps

Logged honestly in `process.md` rather than left implicit:

- Deduplication only compares findings *within* one run — no cross-run "is this the same story we
  already reported last week" detection yet.
- No competitor comparison tables, structured feedback/quality-metrics subsystem, manual finding
  merge/split UI, or taxonomy admin UI.
- Report export is Markdown only — no real PDF/DOCX generation.
- The SSRF guard blocks literal private/internal addresses but doesn't defend against DNS
  rebinding (a public hostname resolving to a private IP at request time).
- Weekly-schedule hour selection is best-effort: Vercel Hobby's cron ceiling is once/day, so every
  due schedule effectively fires whenever that one daily cron runs, not at its own configured hour.

---

*Generated from the codebase as of 2026-07-27. Source of truth is always the code itself —
`process.md` has the full decision history.*

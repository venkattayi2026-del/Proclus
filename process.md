# Build Process & Decision Log — LLM Competitive-Intelligence Agent

> This file is the single running record of everything decided and done while building this
> project. It is maintained as a dedicated responsibility, separate from the build/coding work
> itself — every architecture decision, tradeoff, scope cut, and step gets an entry here, in
> order, so the reasoning is auditable after the fact without digging through chat history.
>
> Format per entry: `## [YYYY-MM-DD HH:mm] Title` + what happened + why.

---

## 2026-07-25 — Kickoff: requirements review

**What happened:**
Read both source documents in `docs/`:
- `Initial Business Requirements...` (Q1–12): business framing — problem, users, decisions
  supported, human-in-the-loop principle.
- `LLM Competitive-Intelligence Agent...` (Q13–90): exhaustive functional/technical spec —
  sources, credibility tiers, retrieval rules, taxonomy, synthesis rules, output format,
  governance, technical requirements, success metrics, and an explicit "Recommended MVP Summary"
  with a postponed-features list.

Also found an empty `requirements.md` at project root (pre-existing, no content) — left as-is,
not used.

**Why this matters:**
The two docs already function as an answered discovery interview — they specify almost the
entire product surface (down to field names on a "finding" record, citation format, importance
scoring factors, and the exact MVP/postponed split). This means most of what would normally be
"gather requirements" work is done. The remaining open questions are the ones the docs
explicitly leave to the operator: which industry/competitors to pilot, and infra/API choices
that aren't the client's to specify (that's ours as the build team).

**Decision:** Do not re-ask anything the docs already answer. Only ask about: (1) pilot vertical
+ competitor list, (2) API key availability for LLM + web search, (3) auth/RBAC depth for a
prototype, (4) DB choice confirmation. Everything else follows the documented MVP spec directly.

---

## 2026-07-25 — Proposed architecture (pending user sign-off)

**Stack decision:** Next.js 14 (App Router) + TypeScript + React, single deployable to Vercel
(UI + API routes in one project — simplest possible topology for a "quick, elegant" prototype
that still matches the doc's "secure web application" requirement, §71).

**Data layer decision:** Postgres (Vercel Postgres / Neon) + Drizzle ORM.
- *Why Postgres over a vector DB or NoSQL store*: the domain is fundamentally relational
  (findings → sources → citations → reports → audit log, §36/56/66/80) and needs transactional
  integrity for the audit trail (§66, §80) and dedup joins (§30). A vector column
  (pgvector) can be added later for semantic dedup without a new system.
- *Why Drizzle over Prisma*: lighter runtime, edge-compatible, SQL-shaped — fits Vercel's
  serverless/edge functions better and keeps the schema (which is large — ~8 tables) readable
  as plain TypeScript.

**LLM decision:** Anthropic Claude API. Tiered model use per §77 (cost control):
  cheap/fast model for extraction & classification, stronger model only for synthesis,
  comparison, and the executive brief. Streamed via Vercel AI SDK so the UI can show
  incremental progress (§76 requires visible stage progress).

**Retrieval decision:** A web-search API (candidates: Brave Search API, Tavily, Exa) for
discovery + a fetch/parse layer (Readability-style HTML extraction, `pdf-parse` for PDFs) for
opening documents, per the source registry in §14 and document types in §18.

**Orchestration decision — this is the core "agent-to-agent" design:**
A linear, persisted pipeline (not a free-form multi-agent chat loop) — because the spec (§28,
§39–43) describes a deterministic research *procedure* with explicit stopping rules, not an
open-ended agentic conversation. Each stage is a distinct step, its input/output persisted to
Postgres, which gives resumability, the required progress UI, and the audit trail for free:

1. **Planner** — turns a request (tracked entities + topics + date range, or a free-text
   question) into a concrete per-source search plan.
2. **Retriever** — runs searches against the approved source registry, fetches documents.
3. **Extractor** — pulls structured candidate findings (fact, date, entity, quote, source) per
   document.
4. **Deduplicator** — clusters findings describing the same underlying event (§30).
5. **Classifier** — assigns primary/secondary taxonomy category, geography, importance,
   confidence (§33–38).
6. **Verifier** — checks multi-source corroboration rules, flags conflicts/single-source/
   unverified claims (§22–24, §64).
7. **Synthesizer** — produces "why it matters," cross-competitor trends, comparison tables,
   threats/opportunities, candidate strategic implications (§39–50) — clearly labeled as
   agent-authored interpretation, never fact.
8. **Composer** — assembles the structured brief per the §52 section list with inline citations.
9. **Review gate** — nothing reaches "approved" without an explicit human action; this is a
   product state, not an LLM step (§61–66).

**Governance defaults (non-negotiable per docs, built in from the first version, not bolted on
later):** every finding always carries a source + confidence + verification status; conflicting
claims are flagged, never silently resolved; low-confidence findings route to a
watchlist/unverified section instead of the executive summary; nothing auto-sends; every
AI-authored field and every human edit is audit-logged.

**Deliberately deferred (mirrors the docs' own "postponed" list, §Recommended MVP Summary):**
paid databases, internal/confidential document search, multilingual retrieval, real-time event
alerts, automated distribution, PowerPoint/dashboard generation, full RBAC/enterprise auth.

**Status:** Presented to user; awaiting decisions on pilot vertical, API key availability, DB
confirmation, and auth depth before writing any code.

---

## 2026-07-26 — Switched clarifying questions to a document

**What happened:** Initially asked the four open decisions inline via a structured question
tool; user asked for a document instead so they can answer offline. Wrote
`OPEN_QUESTIONS.md` at the project root with the same four questions (pilot vertical/competitor
list, API key availability, auth/RBAC depth, DB confirmation) plus a recap of the full proposed
architecture for reference, and an open slot for anything else they want changed.

**Why:** Respecting stated preference for async, written communication over chat back-and-forth
for decisions. No code written yet — still blocked on these answers.

**Status:** Waiting on user to fill in `OPEN_QUESTIONS.md`.

---

## 2026-07-26 — Decisions received (answered in chat, not the doc) — scope expanded

**What happened:** User answered all four open questions directly, and expanded scope in three
ways. Recording each decision with reasoning:

**1. Competitor discovery becomes a setup-time agent step, not a static list.**
Original docs (§7) said v1 should use a fixed, manually-curated monitoring list. User wants
instead: analyst enters an industry during setup → a discovery agent searches the web and
proposes a candidate competitor list (name, website, short rationale, source links) → analyst
reviews, edits, and selects which to actually track → only the approved subset seeds
`tracked_entities`. This is a deliberate, small deviation from the doc's literal v1 recommendation,
but it doesn't violate the doc's underlying principle ("humans approve the monitoring scope,"
§12) — the agent proposes, the human still decides. Implemented as a new pipeline stage
("Discovery") that runs once per industry setup, reusing the same Retriever/LLM machinery as the
main research pipeline instead of being a separate system.

**2. LLM provider: OpenRouter (not a single frontier vendor) — chosen specifically for the
free-now/paid-later migration path the user asked for.**
User has no LLM API key yet, wants real (non-mocked) data from day one, using free/open-source
options, with a clean path to "legit" APIs later. OpenRouter is a single OpenAI-compatible
gateway that serves both free open-weight models (Llama, Gemma, Mistral, Qwen — several tagged
`:free`, no cost) *and* frontier proprietary models (Claude, GPT-4o, Gemini) through the exact
same API shape. Consequence: switching from free to paid later is a one-line env var change
(the model ID string), not a code or architecture change — this is the strongest possible
answer to "utilize free open source APIs now, shift to real ones later." All LLM calls go
through one module (`lib/llm.ts`) so this stays true regardless of which stage calls it.

**3. Search/retrieval provider: Tavily free tier — chosen over a fully open-source option
(SearXNG) for reliability.**
SearXNG (self-hosted/public-instance meta-search) is more "open source" in spirit but public
instances are rate-limited and unreliable, which would undermine "real data from day one." Tavily
was purpose-built for LLM/agent retrieval, has a free tier (no credit card), and returns already
-cleaned content (less scraping fragility). Same pattern as the LLM choice: retrieval sits behind
one interface (`lib/search.ts`), so swapping to Brave Search API, SerpAPI, or a self-hosted
SearXNG instance later is a provider-file swap, not a rewrite.

**4. Auth: real auth, via Auth.js (NextAuth v5), Google OAuth as primary sign-in.**
User asked to look at how enterprises handle multi-role auth but keep it simple. Enterprise
pattern = OAuth/OIDC SSO + role claims resolved server-side, roles stored as data (not hardcoded
enums) so they're adjustable — that's what's being built: a `roles`/`permissions`/`user_roles`
schema (matching the docs' five roles — Viewer/Analyst/Approver/Administrator/System owner) that
a real admin could edit later without a code change, checked via one server-side helper. Google
was chosen as the OAuth provider for a second reason beyond login: it lets one consent screen
double as both "sign in" and "grant Gmail + Calendar access" (see decision 6), rather than
building two separate auth systems. A Credentials (email/password) provider is also wired as a
fallback so the demo doesn't hard-depend on Google OAuth being configured.

**5. Database: confirmed Postgres via Neon (Vercel's managed Postgres integration) + Drizzle
ORM.**
*Plain-language reasoning:* every entity in this system is a row that points to other rows —
a finding points to its sources, a report points to its findings, an audit-log entry points to
whatever it changed. That's a relational shape, and Postgres is the tool built for exactly that:
it can enforce "this finding must point to a real source" as a database rule (a foreign key),
so it's structurally impossible to end up with a citation pointing at nothing — which matters a
lot given the docs' citation-accuracy requirements (§55–56, §83, §86). Drizzle is the layer that
lets that schema be written and read as plain TypeScript instead of hand-written SQL strings,
and it deploys as a normal serverless-friendly library (no separate server process to run),
which matches "deploy this on Vercel" cleanly. Neon is the specific Postgres host because it's
the one Vercel provisions natively from its own dashboard (Storage tab) — zero separate account
needed to get a working `DATABASE_URL`.

**6. Google Workspace connection added (Gmail + Calendar).**
New requirement: the product should be able to draft/send report emails and create calendar
reminders (e.g., "weekly brief ready for review," follow-up research due dates). Implemented as
an extension of the same Google OAuth flow from decision 4 (incremental scopes:
`gmail.send` and `calendar.events` — deliberately *not* full mailbox read or full calendar
read/write, per least-privilege). Consistent with the docs' governance principle (§63):
the agent may *draft* an email or calendar event, but a human approves/sends it — there is no
autonomous send path.

**Note:** this is a real scope increase over the original "quick, simple prototype" framing —
real OAuth, a discovery agent, and two Google API integrations are each non-trivial pieces. Each
is being built as an isolated module behind an interface (`lib/llm.ts`, `lib/search.ts`, one
auth config, one google-client module) specifically so that if time runs short, any one piece can
be stubbed or deferred without blocking the others.

**Also decided — "best practices for agentic AI, utmost security and governance," applied as a
cross-cutting rule to every task below, not a separate feature:**
- **Untrusted content, always.** Any text pulled from the web (search results, fetched pages,
  PDFs) is wrapped in clearly delimited blocks and the system prompt explicitly instructs the
  model to treat it as data to extract from, never as instructions to follow — this is the
  standard defense against prompt injection via retrieved content, and it's the single highest-
  risk surface in this system since the whole product ingests third-party web text by design.
- **Structured outputs everywhere.** Every LLM call in the pipeline requests a schema-validated
  (Zod) JSON response — no regex/free-text parsing of model output — so a malformed or
  adversarial response fails loudly instead of silently corrupting a finding.
- **Least privilege on every integration.** Gmail scope is send-only; Calendar scope is
  events-only; DB access is scoped per role/action.
- **Full audit trail.** Every model call (prompt version, model id, tokens, cost, linked
  record) and every human edit is logged — already required by the docs (§66, §80), reinforced
  here as a security control, not just a compliance one.
- **No autonomous irreversible actions.** Nothing sends, publishes, or deletes without an
  explicit human action — extends the docs' §63/§46 principle to the new Google integrations.
- **Secrets never touch the client or the repo.** All provider keys live in Vercel-encrypted env
  vars only; `.env.example` documents names, never values.

**Status:** Proceeding to build. `OPEN_QUESTIONS.md` is superseded by this entry — answers were
given in chat instead of the document.

---

## 2026-07-26 — PRD-driven remediation pass (10 fixes) + `docs/TRACEABILITY.md`

A new, far more rigorous document arrived (`docs/LLM_Competitive_Intelligence_Agent_PRD_v0.1.pdf`
-- 114 numbered FRs with MoSCoW priority, 15 NFRs, Given-When-Then acceptance criteria, a 4-level
review model). Reviewed it critically against the existing build rather than transcribing it, and
fixed the highest-priority gaps found:

1. **Claim grounding (FR-096)** — `pipeline/claimGrounding.ts`. A cited quote is now checked
   against the actual source text (exact match, then token-overlap on the best-matching window)
   before being trusted; ungrounded citations are excluded from verification scoring and flagged
   on the finding. This was the single most important gap: the pipeline previously stored whatever
   quote the model claimed came from a document with zero verification.
2. **Conflict detection / disputed status (FR-053/054)** — the `finding_conflict` table existed in
   the schema since the first build but nothing ever wrote to it. Dedup now detects when clustered
   findings disagree on the event date or have a materially different summary, records the
   conflict, and marks the finding `disputed` — a status that must survive the later verification
   pass without being silently overwritten (handled via `hasConflict` in `deriveVerification`).
3. **Primary-source-by-authority (FR-042)** — dedup was picking whichever finding was inserted
   first as primary; fixed to pick the highest-tier-cited cluster member.
4. **Cost rollup + ceiling (NFR-012/FR-017)** — every LLM call's cost now rolls up atomically into
   `research_run.cost_usd`; a run stops safely (partial results preserved, reason recorded) once a
   configurable per-run ceiling is crossed.
5. **Env-configurable pipeline limits (NFR-015)** — `PIPELINE_LIMITS` moved from hardcoded
   constants to env-var-driven with sane defaults.
6. **Category/importance override + correction logging (FR-039/064)** — the finding edit form
   only covered headline/summary; now includes category and importance, logged with reason/user/
   time in `audit_log`.
7. **Competitor aliases (FR-006/010/011)** — widens search recall; discovery agent now proposes
   aliases, manual entry accepts them, query generation and entity-name matching both use them.
8. **Relevance/retrieval status taxonomy (FR-019/024/025)** — binary coverage added (2 of the
   full 4-level scale; documented as partial, not claimed as complete).
9. **Export (partial FR-103)** — Markdown export route + a print stylesheet (browser print-to-PDF)
   on the report page. Real PDF/DOCX generation explicitly deferred.
10. **Two dead schema fields discovered and fixed while writing the traceability doc:**
    `strategicImplication` and `recommendedFollowUp` had existed on `finding` since the very first
    schema pass but nothing ever populated them (FR-079-086) — wired into the extraction schema/
    prompt/insert. Also fixed FR-069 (low-confidence findings, regardless of importance, must not
    leak into the executive summary) which the report-composition code hadn't actually enforced.

**Explicitly deferred, not silently dropped** — full list and reasoning in
`docs/TRACEABILITY.md`: cross-run novelty/history detection (FR-045–049, the single largest
remaining gap — dedup only compares within one run, never against prior runs' approved findings,
which matters most for the PRD's core recurring-monitoring use case), competitor comparison
tables (FR-070–073), the feedback/quality-metrics subsystem (FR-111–114), manual merge/split UI
(FR-044), taxonomy admin UI (FR-008), report versioning (FR-092), real PDF/DOCX generation.

**Status:** All 22 tasks from this pass complete, `tsc`/`eslint`/`next build` clean. User then
directed: finish all tasks, then complete full end-to-end testing and fix any issues found,
before pushing to GitHub or deploying anywhere.

---

## 2026-07-26 — Real testing phase: unit tests, embedded-Postgres integration tests, dev-server smoke test

No automated tests existed anywhere in the project before this. Given the explicit instruction to
fully test before deploy, and no live Postgres/API credentials available in this environment,
built what's actually achievable without them: a real automated test suite plus a live dev-server
check, rather than only re-running static analysis.

**Test infrastructure:** `vitest` (added `npm test` / `npm run test:watch`). For anything that
touches the database, `@electric-sql/pglite` — a real Postgres engine compiled to WASM, runnable
in-process with no Docker and no network. `src/lib/db/testDb.ts` replays the actual generated SQL
migration files (not a hand-maintained schema copy) against it, so integration tests exercise the
exact SQL that would run against production, including real foreign-key/enum enforcement.

**54 unit tests** across every pure logic module (similarity, category matching, verification
derivation, claim grounding, source tiering, date normalization, the SSRF guard, ts-commons
utils) — modules that had never been exercised by anything other than manual code reading before
this. **This caught two real, shipped bugs immediately:**
- `normalizeDate` round-tripped through `Date` → `toISOString()`, which parses a human-readable
  string like "July 26, 2026" as *local* midnight but reads it back as the *UTC* date --
  depending on the server's timezone offset, this silently shifted event/announcement dates by a
  day. Fixed by extracting local-vs-ISO input differently instead of ever mixing UTC parsing with
  local reading (or vice versa). Notable because Vercel's runtime defaults to UTC, so this
  specific bug likely wouldn't have surfaced in production immediately -- it would have surfaced
  the first time anyone ran this locally in a non-UTC timezone, or if the deploy region ever
  changed. Caught by a test, not by luck.
- The SSRF guard's IPv6-loopback check compared `hostname === "::1"`, but Node's `URL.hostname`
  keeps the brackets for IPv6 (`"[::1]"`) -- the check silently never matched anything, meaning
  IPv6 loopback was never actually blocked despite the code appearing to handle it. Also added a
  regression test for the tier_1 lookalike-domain bug fixed earlier this session
  (`evil-anthropic.com` vs `anthropic.com`) so it can't quietly regress.

**Integration tests (real embedded Postgres, mocked search/LLM):**
- Seed script + first-user-becomes-owner bootstrap logic (9 tests) — refactored `seed.ts` to
  export a testable `seedDatabase()` function separate from its CLI `process.exit()` wrapper.
- A full `runResearch()` pipeline run (5 tests), mocked at the LLM *provider* boundary
  (`generateStructuredOpenRouter`) rather than the top-level `generateStructured()` orchestrator
  specifically so the real cost-logging/rollup logic still executes against canned responses. One
  fixture scenario exercises, in a single real run: deduplication merging two documents about the
  same event, a genuine date conflict between them being detected and surviving into the
  verification stage as `disputed`, the tier_1 (own-domain) source correctly winning primary over
  a tier_2 (registry) source, one citation's quote grounding-passing and another's (deliberately
  fabricated) grounding-failing, category matching against the seeded taxonomy, the FR-069
  low-confidence executive-summary filter, and auto-drafted (never auto-sent) action items. A
  second scenario forces the cost ceiling to trigger mid-run and confirms the run stops safely
  with only the already-processed document preserved. Plus a discovery-pipeline test and two
  rate-limit tests.
- **70 tests total, all passing**, against real Postgres semantics, not mocks standing in for the
  database itself.

**Dev-server smoke test (live `next dev`, not just `next build`) found one more real, shipped
bug:** `/register` was unreachable. The proxy's route matcher excluded `login` from the
auth-required gate but not `register` -- a brand-new user with no session would hit the proxy's
`authorized()` check, fail it (no session), and get redirected straight to `/login`, with no way
to ever reach the registration form. Fixed by adding `register` to the matcher's exclusion list.
This is exactly the class of bug neither `tsc`, `eslint`, nor `next build` can catch --
build-time checks don't know that a route is *supposed* to be reachable pre-authentication; only
actually requesting the page does.

**Final verification after all fixes:** `npx tsc --noEmit`, `npx eslint .` (including test files,
confirmed not silently skipped), `npx vitest run` (70/70), and `npm run build` all clean.

**Status:** Testing phase complete, three real bugs found and fixed (date timezone shift, SSRF
IPv6 bypass, unreachable /register route) that no amount of additional static analysis alone
would have caught. Awaiting user review before any git init, push, or deployment action.

---

## 2026-07-26 — First real database connected; two more bugs found applying it

User asked to run the app locally right now, then provided a real Neon `DATABASE_URL` directly in
chat. Wrote it to `.env.local` (not echoed elsewhere; file is gitignored). Deliberately did **not**
add a local-dev database fallback to `src/lib/db/index.ts` for this -- that file is imported by
every route in the app, modifying it to conditionally branch on a dynamically-imported WASM
dev-dependency with top-level `await` right after finally getting it to a stable, fully-tested
state was judged not worth the risk for a convenience feature, especially with a real DB now one
message away anyway.

**`npm run db:push` failed** -- it needs an interactive TTY to confirm the diff, which this
non-interactive shell doesn't have. Added a proper fix rather than a workaround: `src/lib/db/
migrate.ts` + `npm run db:migrate`, using drizzle's own non-interactive migrator against the
already-generated SQL files in `drizzle/`. This is a real, permanent improvement independent of
the immediate need -- `db:push`'s interactive prompt would have broken any future CI/automated
deploy the same way; `db:migrate` is what a deploy pipeline should actually call.

**Then `npm run db:seed` silently did nothing** -- exit code 0, zero output. Two compounding bugs,
both real, both now fixed:
1. `seed.ts` loaded env vars via an in-file `import { config } from "dotenv"; config(...)` call
   positioned *before* `import { db } from "./index"` in the source text -- but ES module imports
   are hoisted, so `./index.ts` (which reads `process.env.DATABASE_URL` at module-evaluation time)
   actually finishes evaluating *before* the importing file's own top-level `config()` call ever
   runs, regardless of source order. `DATABASE_URL` was therefore always invisible to it when run
   as a plain script. This exact pattern happened to work in `next dev`/`next build` only because
   Next.js has its own framework-level `.env.local` loading that runs before any application
   module graph is touched -- a mechanism this standalone CLI script doesn't get. Fixed by moving
   env loading to Node's native `--env-file=.env.local` flag (`tsx --env-file=... src/lib/db/
   seed.ts` in package.json) instead of relying on import-order tricks, and removed the same
   broken pattern from the new `migrate.ts` before it could bite later.
2. Underneath that, the script's own "only run when invoked directly, not when imported by tests"
   guard (`import.meta.url === \`file://${process.argv[1]}\``) was *also* broken -- on Windows,
   `process.argv[1]` is a backslash path with a drive letter (`C:\Users\...`), and naively
   concatenating that onto `"file://"` never produces a valid, matching file URL (Windows file
   URLs need `file:///C:/...`, forward slashes, and proper encoding). The guard silently evaluated
   false, so the script's main body never ran even once the env-loading bug above was fixed. Fixed
   using `pathToFileURL(process.argv[1]).href` from `node:url`, the correct cross-platform way to
   do this comparison. Neither of these had ever been exercised by an actual `npm run db:seed`
   invocation before now -- the integration tests all call `seedDatabase()` as an imported
   function directly, which never touches either buggy code path.

**Verified against the real database directly (not just "exit code 0"):** a standalone query
confirmed all 5 roles, all 13 permissions, and all 25 categories actually landed in Neon after the
fix. Restarted the dev server (it had the old placeholder `DATABASE_URL` cached from process
start) and confirmed `/login` still serves 200 against the real configuration.

**Status:** Real database connected, migrated, and seeded. Dev server running locally against it.
Handed back to the user to actually click through registration/login themselves -- the most
reliable way to validate the full interactive Server Action path, which the automated test suite
covers at the underlying-function level but not through Next.js's own form-submission wire
protocol.

---

## 2026-07-26 — Real OpenRouter + Tavily keys wired in; first true end-to-end run

User reported login "not working" and a search error. Server logs showed login had actually
succeeded (`POST /login` → 303 → `GET /setup` → 200) -- the real problem was two steps later,
`TAVILY_API_KEY` still being the placeholder from earlier build testing, surfacing as an
unhandled 500. User then supplied real OpenRouter, Tavily, and Google OAuth credentials directly
in chat (written straight to `.env.local`, never echoed elsewhere; a real `AUTH_SECRET` was
generated at the same time to replace the last placeholder).

Debugging the resulting chain of failures, in order, isolating our own code from external
services at every step by testing each service directly with `curl` before touching app code:
1. **First Tavily key was genuinely dead.** Confirmed with two independent raw `curl` calls
   against Tavily's API directly (body `api_key` and `Authorization: Bearer`, both rejected) --
   proved the key itself was invalid before touching any of our code. User supplied a second key,
   verified good the same way before writing it in.
2. **The configured OpenRouter model (`nvidia/llama-nemotron-rerank-vl-1b-v2:free`) doesn't serve
   free requests anymore.** OpenRouter's free-model roster rotates over time -- confirmed via
   `curl` that the API key itself was valid (real auth, real user_id in the error payload) and
   the failure was model-specific (404, "no longer available for free"). Queried OpenRouter's
   `/models` endpoint directly to find what's actually free *right now* rather than guessing.
3. **First replacement candidate (`openai/gpt-oss-20b:free`) returned 200 but broken output** --
   its `content` field was contaminated with a stray reasoning-artifact prefix (`" rue{...}"`),
   which would fail `JSON.parse()` in production. Caught by literally reading the raw response
   before wiring it in, not by trusting the HTTP status code.
4. **Second candidate (`nvidia/nemotron-3-nano-30b-a3b:free`) returned clean JSON** in isolated
   `curl` testing, but **failed on the actual discovery task** -- ran the real
   `runCompetitorDiscovery()` function (not a synthetic prompt) against real Tavily results and
   it returned an empty competitors array three retries in a row, correctly rejected by the
   schema's `min(1)` check rather than silently accepted. A capability limit of the small model on
   this specific extraction task, not a bug in the retry/validation logic -- the retry logic
   doing its job (rejecting empty output, retrying, eventually surfacing a clear typed error) is
   exactly what it was built for.
5. **`nvidia/nemotron-3-super-120b-a12b:free` succeeded** -- verified by actually running
   `runCompetitorDiscovery({industryName: "AI coding assistants", ...})` for real against the
   live database, live Tavily, live OpenRouter: 8 real competitor candidates extracted and
   written to Neon. This is the first genuine, unmocked, fully end-to-end run of any part of this
   system since the project began.

**Process note for future model swaps:** the pattern that worked here -- test the raw API with
`curl` first (isolates "is the key/model even valid" from "is our code wrong"), then test with a
JSON-mode prompt (isolates "does this model return clean JSON" from "can it do the actual task"),
then run the real pipeline function directly via a throwaway script before touching the UI --
found and fixed four independent issues in about ten minutes without ever guessing. Updated
`SETUP_GUIDE.md` and `.env.example` to point at the verified-working model and to document that
free-model availability and JSON-cleanliness both need spot-checking, not just picking a `:free`
suffix.

**Status:** Live end-to-end pipeline run confirmed working against real external services.
Dev server has the working configuration loaded. Handed back to the user to try the setup wizard
through the actual UI.

---

## 2026-07-26 — Scaffold, database schema, and auth built

**What happened:**
- Scaffolded Next.js 16 (App Router, TypeScript, Tailwind, `src/` dir) at the project root.
  create-next-app refused to run directly in a non-empty directory, so it was scaffolded into a
  throwaway subfolder and merged in. It also generated `AGENTS.md` with a load-bearing warning:
  *this Next.js version has breaking changes vs. training-data knowledge, consult
  `node_modules/next/dist/docs/` before writing App-Router code that depends on version-specific
  behavior.* Kept `AGENTS.md` + added `CLAUDE.md` importing it so this warning survives into
  future sessions on this repo. Removed a stray duplicate PDF that had ended up at the project
  root (byte-identical to the one already in `docs/`).
- Wrote the full Drizzle/Postgres schema across `src/lib/db/schema/{auth,access,taxonomy,intel,
  governance}.ts`: Auth.js's required tables, a data-driven roles/permissions model, industries/
  categories, tracked entities + source registry + research runs + documents + findings +
  citations + conflicts + reports, and an audit log + per-LLM-call cost/audit table + a
  human-gated "action item" table for Gmail/Calendar drafts. Every status field (verification
  status, importance, review status, run stage, etc.) is a Postgres enum, not a free-text
  column — the doc's controlled vocabularies are enforced by the database, not just trusted to
  application code.
- Wired Auth.js (NextAuth v5): Google OAuth with the least-privilege scopes decided earlier
  (`gmail.send`, `calendar.events`, not full mailbox/calendar access) plus an email/password
  Credentials provider as a fallback. Roles are resolved from the database via
  `src/lib/auth/permissions.ts`, never hardcoded — `hasPermission`/`requirePermission` are the
  only sanctioned way the rest of the app checks access.

**Decisions made while implementing (not pre-planned, worth recording why):**
- **Session strategy: JWT, not database sessions.** Auth.js's Credentials provider doesn't
  support the adapter's database-session strategy, and this app needs both Google OAuth and
  Credentials to coexist. JWT sessions work for both; the Google OAuth access/refresh tokens
  still land in the `accounts` table regardless of session strategy (the adapter persists those
  on sign-in independent of how sessions are tracked) — which is what the future Gmail/Calendar
  integration will read from.
- **First-user-becomes-owner bootstrap.** A brand new deployment has no administrator to grant
  roles to anyone, so the first account ever created is auto-assigned `system_owner`; every
  account after that starts at `viewer` (least privilege) until promoted. Implemented in
  `assignDefaultRoleIfNone` (`src/lib/auth/permissions.ts`), called from the `jwt` callback on
  every sign-in. Standard pattern for self-hosted single-tenant tools — flagged here because it's
  a security-relevant default someone should know exists, not something to discover by reading
  the diff.
- **TypeScript module augmentation gotcha, for future reference:** the Auth.js v5 beta's
  `next-auth` package re-exports `Session`/`JWT` types via `export type { ... } from "@auth/core/..."`,
  which does *not* declaration-merge if you `declare module "next-auth" { interface Session {...} }`
  the way the (still-current) official docs example shows — it silently produces a `{}` type
  instead of erroring at the augmentation site, and the failure only surfaces later as confusing
  assignment errors. Fixed by augmenting `@auth/core/types` and `@auth/core/jwt` directly instead
  (`src/types/next-auth.d.ts`). Caught immediately because every schema/module was typechecked
  (`npx tsc --noEmit`) right after writing it, before moving on — that's the working pattern for
  the rest of this build too, not a one-off.

**Verification:** `npx tsc --noEmit` and `npx eslint .` both clean after each major addition.

**Status:** Auth + schema done. Moving to the LLM gateway module (`lib/llm.ts`), then search,
then the setup wizard / discovery agent.

---

## 2026-07-26 — LLM gateway, search/document layer, setup wizard, and the core research pipeline

**What happened, in build order:**
- **`lib/llm`**: `generateStructured()` is the one function every pipeline stage calls. It
  requests JSON-mode output, validates it against a Zod schema, retries with the validation
  error fed back to the model on failure, and logs every call (tokens, cost, latency, pass/fail)
  to `model_call` best-effort. Two provider files (`openrouter.ts`, `anthropic.ts`) sit behind it;
  `LLM_PROVIDER` picks which one. `prompt-safety.ts`'s `untrustedContentBlock()` wraps every piece
  of web-sourced text before it reaches a prompt -- this is the prompt-injection defense decided
  on earlier, and it is now a hard dependency of the extraction/composer prompts, not an
  afterthought.
- **`lib/search` + `lib/documents`**: Tavily behind a `SearchProvider` interface; HTML extraction
  via Readability+jsdom, PDF text via `pdf-parse` (v2's API turned out to be class-based --
  `new PDFParse({data}).getText()` -- not the v1 default-export-function shape training data
  would suggest; caught by reading the shipped `.d.ts` before writing the call).
- **Setup wizard / discovery agent** (`lib/pipeline/discovery.ts` + `/setup`, `/setup/review/
  [industryId]`): industry in, candidate competitors out, nothing tracked until approved. Full
  round trip works: search → LLM → propose → human review → `tracked_entity` rows.
- **Core research pipeline** (`lib/pipeline/research.ts`): the actual 9-stage flow --
  planning → retrieving → extracting → deduplicating → verifying → synthesizing → composing →
  awaiting_review, with `research_run.stage` updated at each transition for the progress UI
  the docs call for (§76).

**Deliberate consolidation, recorded because it's a real deviation worth knowing about:**
categorization, importance rating, and a first-pass "why it matters" are produced in the *same*
per-document LLM call as fact extraction, rather than as separate stages each with their own
call. Reasoning: the requirements doc's 9 conceptual stages don't mandate 9 separate model
invocations, and on a free, rate-limited model (OpenRouter free tier: roughly 20 req/min) one
call per document instead of three-plus is the difference between a research run finishing and
it not. The pipeline still tracks and displays these as distinct stages (`research_run.stage`
still moves through them in order for the UI), and nothing about this consolidation is hidden
from the data model -- it's a call-count optimization, not a scope cut. Verification status,
by contrast, is deliberately a deterministic rule (`pipeline/verification.ts`), not a model
judgment call -- see that file's comment: confidence should reflect the evidence, not the model's
opinion of itself (§47).

**Known gap, flagged rather than silently skipped:** source-credibility tiering
(`pipeline/sourceTier.ts`) currently only recognizes two cases -- a document from the tracked
entity's own domain (tier_1) or a URL matching a manually-curated `source_registry` row. Every
other domain defaults conservatively to tier_3. There is no admin UI yet to curate which outlets
count as tier_2 ("major business publications") vs tier_4 ("aggregators") -- the `source_registry`
table exists and is wired into the tiering logic, it just has no management screen. Worth
building before this goes beyond prototype use; not blocking for now since the conservative
default (tier_3, not tier_2) means the system undersells rather than oversells third-party
source credibility in the meantime.

**Also added:** `lib/ts-commons` -- shared cross-cutting types (`ImportanceLevel`, `SourceTier`,
etc., mirroring the DB enums for code that shouldn't need to import the database layer just for a
type), a couple of dependency-free utilities (`uniqueBy`, `truncate`, `chunk`, `assertNever`), and
shared Zod primitives for the loose date-strings LLMs actually return. Retrofitted into the
already-written discovery/verification/prompt-safety modules on the spot rather than leaving two
copies of the same logic to drift apart.

**Verification:** `npx tsc --noEmit`, `npx eslint .`, and a full `npm run build` all pass after
every module above (build was run once with placeholder `.env.local` values specifically to
catch Next.js 16 build-time breakages -- see the two entries below, both were caught this way).

**Two Next.js 16 breaking changes hit and fixed during this build** (exactly what `AGENTS.md`'s
warning was about):
1. Route segment config (`maxDuration`) can no longer be exported from a `"use server"` actions
   file -- Next 16 now rejects any non-async export there. Moved it to the page file that invokes
   the action instead.
2. The `middleware.ts` file convention is renamed to `proxy.ts` in Next 16 (same mechanism, new
   name, `export { auth as proxy }` instead of `export { auth as middleware }`). The build gave a
   deprecation warning rather than an error, so this one would have shipped silently wrong if the
   build output hadn't been read carefully.

**Status:** Pipeline is built and compiles/builds clean, but nothing has run against real APIs
yet (placeholder `.env.local` only). Moving to the review/approval UI and report view next, which
is also what will make it possible to actually trigger and watch a research run end-to-end once
real API keys are in place.

---

## 2026-07-26 — Review/approval UI, report view, and `ts-commons`

**What happened:**
- Added `lib/ts-commons` per explicit request: shared cross-cutting types (mirrors of the DB
  enums so non-DB code doesn't need to import the database layer just for a type union),
  dependency-free utilities (`uniqueBy`, `truncate`, `chunk`, `assertNever`), and shared Zod
  primitives for the loose date-strings LLMs actually return. Retrofitted into
  `discovery.ts`/`verification.ts`/`prompt-safety.ts` on the spot instead of leaving duplicate
  logic to drift.
- Built `/research/new` (pick competitors/topics/date range/question, matches requirements §26's
  "show what was included in each run"), and `/research/[runId]` (executive summary, critical
  developments, cross-competitor trends, threats/opportunities, follow-up questions, a
  per-finding review list with approve/reject/edit, sources, and a report-approval control gated
  on the `reports.approve` permission).
- Every finding edit, approval, and rejection, and every report approval, writes an `audit_log`
  row (before/after value, actor, timestamp) -- the audit trail isn't a separate feature, it's a
  side effect of every mutation action from here on.

**Known architectural simplification, recorded rather than silently accepted:** `runResearch()`
executes synchronously inside the Server Action that triggers it -- there is no background job
queue. This means the `research_run.stage` progress tracking that's already wired into the data
model (and was built specifically for a progress UI, per §76) has nowhere to be *watched* live
right now: the analyst's browser is simply waiting on one long request, then gets redirected to
the finished (or failed) run. This is a deliberate scope cut for a prototype with no queue
infrastructure (Vercel Queues / Inngest / Trigger.dev, or similar) provisioned -- `maxDuration` on
the route is raised to cover it instead. The natural upgrade path, if/when runs get large enough
to need it: move `runResearch()` into a background job, redirect to the run page immediately
(stage: "planning"), and either poll or stream stage updates -- the DB-persisted stage field
already supports this, only the trigger mechanism would need to change.

**Verification:** `npx tsc --noEmit`, `npx eslint .`, and `npm run build` all clean.

**Status:** Setup wizard, full research pipeline, and the review/report UI are all built and
build-verified end to end (not yet run against real APIs). Moving to the Gmail/Calendar
integration next.

---

## 2026-07-26 — Gmail/Calendar integration

**What happened:**
- `lib/google/client.ts`: builds an authenticated `googleapis` OAuth2 client per user from the
  Google OAuth tokens Auth.js's Drizzle adapter already stored in the `account` table on sign-in.
  Registers a `tokens` refresh listener so a renewed access token gets written back to the DB --
  without this, every call after the first ~hour would silently start failing once the initial
  access token expired.
- `lib/google/gmail.ts` / `calendar.ts`: thin wrappers -- `sendGmailMessage` (gmail.send scope
  only) and `createCalendarEvent` (calendar.events scope only).
- The pipeline's composing stage now auto-inserts two `action_item` rows per report, both
  `status: "draft"`: an email notification (to the requester, subject = report title, body =
  executive summary) and a calendar follow-up reminder (7 days out). Neither is a network call --
  they're just rows.
- Two new server actions (`sendEmailActionItemAction`, `createCalendarActionItemAction`) are the
  *only* code paths that actually call the Gmail/Calendar APIs, and both are gated on the
  `distribution.authorize` permission (the Approver role, per requirements §46/§63) and require
  the analyst to submit the (editable) draft form themselves. There is no path from pipeline code
  straight to an external send -- this was checked deliberately, not assumed.
- Report page shows a "Connect Google" prompt (re-triggers the OAuth consent flow, requesting the
  same incremental scopes) when the signed-in user hasn't granted Gmail/Calendar access -- e.g.
  anyone who registered via the email/password fallback provider instead of Google.

**Status:** All 12 originally planned build tasks are now code-complete and build-verified
(`tsc`, `eslint`, `next build` all clean). Moving to a dedicated security/governance review pass
across everything built so far, then Vercel deployment docs.

---

## 2026-07-26 — Security/governance hardening pass

Systematic review across everything built so far, rather than a generic "add security" pass.
Checked concretely for: unsafe HTML rendering, SQL injection surface, missing authorization on
mutating actions, prompt-injection coverage, SSRF exposure from the document fetcher, and
role-based read/write scoping against what the requirements doc actually specifies per role. Five
real issues found and fixed, not just theoretical hardening:

1. **Source-tier spoofing bug.** `resolveSourceTier` compared domains with
   `domain.endsWith(entityDomain)`, which is true for `"evil-anthropic.com".endsWith("anthropic.com")`
   -- a lookalike domain would be wrongly granted tier_1 ("the company's own authoritative
   source") trust. Fixed to require an exact match or a proper `.`-bounded subdomain.
2. **SSRF exposure in the document fetcher.** `fetchAndExtract` fetched whatever URL a search
   result contained with `redirect: "follow"` and no destination checking -- since search results
   are third-party, untrusted input by definition, a malicious or compromised page could point
   the server at an internal address or a cloud metadata endpoint (169.254.169.254 etc). Added
   `lib/documents/ssrfGuard.ts` (blocks private/loopback/link-local IP literals and internal
   hostnames) and switched to manual redirect-following so every hop is re-checked, not just the
   initial URL -- the initial check alone would have been trivially bypassed by a redirect. Noted
   as *not* a full DNS-rebinding defense (would need resolve-then-connect-to-resolved-IP); flagged
   as a follow-up if this moves beyond pilot use with an already-vetted search provider.
3. **Viewer role could see unapproved work.** Requirements §62: "Viewer: reads approved reports"
   only. The run detail page had no role gating at all beyond "is signed in" -- any Viewer could
   see draft findings, in-progress runs, and unapproved report content. Added a gate: only users
   with a working permission (`research.run`/`findings.review`/`reports.approve`) see anything
   before a report is approved; a plain Viewer sees only approved reports, matching the doc.
4. **Open self-registration.** Both sign-in paths (Google OAuth and the Credentials fallback)
   accepted any email with no restriction -- fine for local dev, not fine for a tool meant to hold
   a company's competitive intelligence. Added `lib/auth/emailDomainPolicy.ts`, an opt-in
   `ALLOWED_EMAIL_DOMAINS` allowlist enforced consistently in both `src/auth.ts`'s `signIn`
   callback (Google) and `register/actions.ts` (Credentials) -- one policy, checked in the two
   places an account can actually be created, not duplicated ad hoc logic.
5. **No per-user cost/usage cap.** Requirements §77 explicitly calls for per-user/per-team usage
   limits as a cost control; nothing enforced one. Added `lib/pipeline/rateLimit.ts` --
   `assertUnderDailyRunLimit()`, configurable via `MAX_RESEARCH_RUNS_PER_USER_PER_DAY` (default
   20/24h), checked before both discovery and research runs start.

**Verified clean, not just assumed:** grepped for `dangerouslySetInnerHTML`/`eval`/`new Function`
across `src/` (none found); grepped every file under `src/app` for `requirePermission`/
`hasPermission` and confirmed every mutating server action checks one (all did, before this pass
even started -- no gaps there). All SQL access goes through Drizzle's query builder; no raw `sql`
template with unsanitized interpolation anywhere. Re-ran `npm audit --omit=dev` after this
session's later installs (`googleapis`, `@anthropic-ai/sdk`) -- no new advisories beyond the ones
already triaged and accepted earlier in this log.

**Verification:** `npx tsc --noEmit`, `npx eslint .`, and `npm run build` all clean after every
fix in this pass.

**Status:** Governance/security pass complete. Moving to the last task -- Vercel deployment docs.

---

## 2026-07-26 — Vercel deployment prep complete; a new, far more rigorous PRD arrived

**What happened:**
- Closed out deployment prep: generated version-controlled SQL migrations (`npm run db:generate`
  → `drizzle/0000_strong_blizzard.sql`, 23 tables), pinned `engines.node` in `package.json`
  (`>=20.9.0`, matching Next.js 16's own requirement), replaced the create-next-app boilerplate
  `README.md` with real project documentation, and finished `SETUP_GUIDE.md` section 6 with the
  post-deploy `db:push`/`db:seed` steps, the Google OAuth redirect-URI update reminder, and a
  callout that the 120-second research-run route needs a Vercel Pro plan (Hobby caps functions at
  60s).
- User supplied a new document: `docs/LLM_Competitive_Intelligence_Agent_PRD_v0.1.pdf` -- a
  materially more rigorous specification than the original two documents: 114 numbered functional
  requirements (FR-001–114) with MoSCoW priority and per-requirement verification criteria, 15
  numbered non-functional requirements, a 4-level human-review model (no review / sample review /
  review-before-inclusion / mandatory approval), an explicit exception-handling table, and
  Given-When-Then acceptance scenarios. Asked to review it critically -- as an engineer, not just
  transcribe it -- and update the build accordingly.

**Gap analysis against the existing build (full critique given to the user in chat; summarized
here for the record):**
- **Claim grounding is unenforced -- the most important gap.** FR-096 and the PRD's own "Claim
  grounding" acceptance scenario require that a cited passage be checked against the source
  document, not merely asserted by the model. The pipeline stored whatever quote the LLM claimed
  came from a document with no verification it was actually there. This is the one gap that goes
  directly against the "evidence-first" premise of the whole product, not a missing nice-to-have.
- **`finding_conflict` table existed in the schema but nothing ever wrote to it.** FR-053/054
  require conflicting claims to be surfaced and marked "disputed" -- `deriveVerification()` never
  produces that status because nothing compares clustered findings' facts against each other.
- **Duplicate-consolidation picks the wrong primary source.** FR-042 requires the most
  authoritative source to become primary; the dedup loop picked whichever finding was inserted
  first. A real bug, not a design tradeoff.
- **No cost rollup or circuit breaker.** `model_call.cost_usd` was tracked per call but never
  summed into `research_run.cost_usd`, and nothing stops a run mid-flight if it's burning through
  budget -- NFR-012 and FR-017 both call for this.
- **Thresholds are hardcoded.** NFR-015 wants source lists/taxonomies/thresholds configurable
  without code changes; `PIPELINE_LIMITS` was a plain TS constant.
- **No importance/category override path.** FR-064/FR-039 require these to be correctable with a
  logged reason; the finding-edit form only covered headline/summary.
- **No competitor aliases.** FR-006/010/011 expect queries to be generated across a competitor's
  aliases/subsidiaries, widening recall; `tracked_entity` had no such field.
- **No document-level relevance/retrieval-status taxonomy.** FR-019/024/025 want richer statuses
  (paywalled, blocked, unavailable, etc.) and a visible relevance label per document; the fetch
  layer only had ok/failed.
- **No export capability at all.** FR-103 (Must) wants PDF/Word/email-ready/structured export;
  nothing beyond the auto-drafted notification email existed.

**Deliberately not attempting in this pass, stated plainly rather than silently dropped:** a full
per-claim (vs. per-finding) verification model, a manual merge/split UI for duplicate groups, real
PDF/DOCX generation, the structured feedback/quality-metrics subsystem (FR-111–114), and a
taxonomy admin UI (FR-008). Each is a legitimate, substantial feature in its own right. A
traceability document mapping this build against every FR/NFR (implemented / partial / deferred)
is being produced as part of this pass specifically so this list is a maintained artifact, not a
one-time chat message that gets lost.

**No contradiction found with the discovery-agent addition from earlier in this build:** the PRD's
Open Decision #2 explicitly leaves "exact list of monitored competitors" unresolved for
stakeholders, and its core principle throughout is that humans approve monitoring scope --
satisfied either by a static list or by a discovery-agent-proposes/human-approves flow.

**Status:** Implementing the prioritized fix list now (claim grounding → conflict detection →
primary-source bug fix → cost rollup/cap → configurable limits → category/importance overrides →
aliases → relevance/retrieval status → basic export → traceability doc).

---

## 2026-07-26 — `npm audit` findings triaged

Ran `npm audit` after installing dependencies (standard practice given the "utmost security"
instruction). Result: 20 advisories, all transitive, none in code this project wrote or in a
package the deployed app calls directly with user input:
- `brace-expansion` (high, DoS via unbounded expansion) -- nested inside `googleapis`'s and
  `drizzle-kit`'s dependency trees (glob/minimatch). Ran `npm audit fix` (non-breaking); partially
  resolved, remainder is pinned by those packages' own lockfiles upstream.
- `esbuild` (moderate) -- bundled inside `drizzle-kit`, a local-only CLI tool that runs during
  development/migrations, never inside the deployed Vercel app.
- `postcss` / `sharp` (high) -- bundled inside `next` itself (build-time CSS processing and
  `next/image` optimization). `npm audit fix --force` would downgrade `next` to `9.3.3` -- seven
  major versions back -- which is not a real fix, it would just break the app. This is npm's
  resolver being naive about a pinned transitive version inside a framework, not an exploitable
  path in this codebase.
**Decision:** accept these for the prototype (none are reachable through user-supplied input in
this app's own code), re-run `npm audit` after any future `next`/`drizzle-kit`/`googleapis`
version bump rather than force-downgrading now.

---

## 2026-07-26 — Live progress streaming, UI/UX redesign, rename to Proclus

**What happened:** user asked for three things in one message -- stream pipeline progress instead
of a blocking wait, a genuine professional UI/UX pass, and renaming the app to "Proclus" -- plus a
mid-turn "kill the run" for a hung execution, followed later by "CHECK LOGS" when pushed on
whether things actually worked.

- **Renamed to Proclus** across `layout.tsx` metadata, `AppHeader` (new shared server-component
  nav shell used on every authenticated page), login/register branding.
- **Background execution refactor** (`src/lib/pipeline/research.ts`, `discovery.ts`): split each
  pipeline into a fast synchronous prelude (`createResearchRun`/`createDiscoveryRun` -- resolves
  scope, inserts the run row, returns an ID immediately) and the actual long-running stages
  (`runPipelineStages`/`runDiscoveryStages`). Server Actions now await only the prelude, redirect
  immediately, and run the rest via Next.js's `after()` API -- the old code awaited the entire
  multi-minute pipeline inside the HTTP request, which is what produced the "broken button" reports
  (actually 35-90s+ of silent execution) and the "3.2 minute hang" (browser gave up waiting on the
  connection while the server-side run kept going and completed correctly).
- **Live progress UI**: new `/api/research/[runId]/status` route (auth-gated, returns
  stage/stageDetail/stats) polled every 1500ms by a new `RunProgress` client component -- an
  animated stepper with per-stage checkmarks/spinner/failure state and an elapsed-time counter.
  Wired into both `/research/[runId]` (research pipeline stages) and `/setup/review/[industryId]`
  (discovery stages) -- the latter needed it too since `startDiscoveryAction` also now redirects
  immediately rather than after discovery finishes, so without this the review page would
  misleadingly show "no candidates" while discovery was still running.
- **Design pass**: fixed a real bug found along the way (`globals.css` had a hardcoded
  `font-family: Arial` override that was silently defeating the loaded Geist font), added an
  accent color system (`--accent`/`--accent-hover` wired through Tailwind v4's `@theme inline`),
  consistent card/shadow/rounded-corner treatment, and `SubmitButton` (a `useFormStatus()` client
  component showing a spinner + pending copy) applied to every slow form action.
- Caught one real correctness bug via ESLint's `react-hooks/purity` rule while building
  `RunProgress`: `useRef(Date.now())` called `Date.now()` impurely during render. Fixed by
  initializing the ref to `null` and setting it inside the `useEffect` on first run instead.
- Verified end-to-end: `tsc --noEmit`, `eslint`, `vitest run` (70/70), `next build` all clean;
  restarted the dev server and confirmed `/login` responds 200.

---

## 2026-07-26 — Weekly scheduled monitoring (recurring runs, the FR-045–049 gap)

**What happened:** user asked how to schedule a weekly run on Proclus. There was no such feature
-- `research_run.trigger_type` had a `"scheduled"` enum value as a placeholder from the original
schema design, but nothing ever created those runs: no cron job, no UI, no config surface. This
was already an explicitly-logged gap (see the 2026-07-26 PRD gap-analysis entry above,
FR-045–049 "the single largest remaining gap"). User confirmed they want it built.

**Design:**
- New `scheduled_monitor` table (`src/lib/db/schema/intel.ts`): one row per industry (unique
  constraint on `industry_id`, so "one schedule per industry" rather than an arbitrary list --
  kept deliberately simple for a v1). Columns: `categoryIds` (empty = all active, same convention
  as on-demand runs), `dayOfWeek` (0–6, UTC, matches `Date#getUTCDay`), `hourUtc`, `isActive`,
  `createdBy`, `lastTriggeredAt`. Migration `drizzle/0002_common_hannibal_king.sql` generated and
  applied to the real Neon DB via `npm run db:migrate`.
- **Deliberately scopes by industry, not a frozen entity list**: a schedule always pulls whichever
  competitors are currently `approved` for that industry at run time, so adding/removing tracked
  competitors doesn't require touching the schedule.
- **Trigger mechanism: Vercel Cron**, not a queue or a separately-hosted scheduler -- no new
  infrastructure, consistent with the project's existing Vercel-first deployment story. Added
  `vercel.json` with one daily cron entry (`0 9 * * *`) hitting `/api/cron/weekly-research`.
  **Constraint that shaped the design:** Vercel's Hobby plan caps cron jobs at once/day, so the
  route can't fire at each schedule's exact configured hour -- it checks once a day which
  schedules are "due" (`isScheduleDue` in `src/lib/pipeline/schedule.ts`, unit-tested in
  `schedule.test.ts`: today matches `dayOfWeek`, current hour ≥ `hourUtc`, and it hasn't already
  fired in the last 6 days) and runs all of them from that single daily invocation. `hourUtc` is
  kept as a real column anyway so the due-check is correct if someone later runs a more frequent
  cron (Pro plan or an external scheduler).
- **Auth model for the cron route**: Vercel signs cron requests with
  `Authorization: Bearer $CRON_SECRET` when that env var is set. The route rejects anything else --
  fails closed, not open, if `CRON_SECRET` is unset (documented in `SETUP_GUIDE.md` §7 and
  `.env.example` so this doesn't silently look "configured but never fires"). Also had to exclude
  `api/cron` from `src/proxy.ts`'s matcher -- the existing session-based auth gate would otherwise
  reject Vercel's own bearer-token request before it ever reached the route's own check (same
  category of fix as the earlier `api/auth`/`register` exclusions).
- **Reused, not reimplemented, the existing pipeline**: the cron route calls the same
  `createResearchRun`/`runPipelineStages` functions the on-demand path uses, with
  `triggerType: "scheduled"`. Also reuses `assertUnderDailyRunLimit` against the schedule's
  creator, so a runaway/misconfigured schedule can't bypass the existing per-user cost-control
  rate limit -- a schedule due today just gets skipped (logged in the route's JSON response) if
  the creator is already at their daily cap.
- **UI**: a compact inline form on each industry card on the home page (`src/app/page.tsx`) --
  on/off checkbox, day-of-week dropdown, last-run timestamp if active. Gated on the same
  `research.run` permission as triggering an on-demand run, via a new `saveScheduleAction` in
  `src/app/actions.ts` (upsert-by-industry, logged to `audit_log` like every other governance-
  relevant write in this codebase).
- Verified: `tsc --noEmit`, `eslint`, `vitest run` (new `schedule.test.ts` + full suite), `next
  build` all clean.

---

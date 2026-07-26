# Setup Guide — External Accounts & API Keys

Everything the app talks to outside itself, in the order you'll need them, with exact steps.
Every provider here is free to start. Each section ends with **"Swap to a paid provider
later"** so you know exactly what to change when you're ready — in every case it's an env var,
never a code change, because each provider sits behind one interface in the code
(`lib/llm.ts` for the model, `lib/search.ts` for search).

Don't put real key values in any file that gets committed. Everything below goes into a local
`.env.local` file (already git-ignored) and, for production, into Vercel's encrypted
environment-variable settings.

---

## 1. OpenRouter — the LLM (extraction, classification, synthesis, the brief itself)

**What it is:** one API that speaks to hundreds of models — including several genuinely free,
open-weight models (Llama, Gemma, Mistral, Qwen, DeepSeek) — using the same request format
OpenAI popularized. Because Claude and GPT-4o are *also* available through this same API, moving
from free to frontier-grade later is a one-line change.

**Steps:**
1. Go to `openrouter.ai` and sign up (Google or GitHub sign-in is fastest).
2. Go to **Keys** (top-right account menu → "Keys", or `openrouter.ai/keys`).
3. Click **Create Key**, name it something like `competitive-intel-dev`, copy the value —
   it's shown once.
4. In the project's `.env.local`:
   ```
   OPENROUTER_API_KEY=sk-or-v1-...
   OPENROUTER_MODEL=nvidia/nemotron-3-super-120b-a12b:free
   ```
   The `:free` suffix on a model id is what makes it free — OpenRouter's model list
   (`openrouter.ai/models?max_price=0`) shows every currently-free model; **which specific model
   is free changes often** as providers rotate promos and capacity (confirmed during this
   project's own testing: the originally-documented default, `meta-llama/llama-3.3-70b-instruct:free`,
   had stopped being served for free by the time of writing). If the configured model starts
   returning a 404 "no longer free" or persistent 429 rate-limit error, check that page for a
   current replacement. Two things worth spot-checking before trusting a replacement, both found
   during this project's own testing:
   - **Clean JSON.** Not every free model returns clean JSON in `response_format: json_object`
     mode — some "reasoning" models (e.g. `openai/gpt-oss-20b:free` at time of writing) leak
     reasoning text into the actual response content, breaking JSON parsing.
   - **Actually capable of the task, not just clean output.** A smaller model can return
     perfectly well-formed JSON on a simple test prompt and still fail the real extraction task --
     `nvidia/nemotron-3-nano-30b-a3b:free` did exactly this in testing (clean JSON on a toy
     prompt, but reliably returned an empty result on the real competitor-extraction task, 3
     retries in a row). `nvidia/nemotron-3-super-120b-a12b:free` (a much larger model) handled
     the same real task correctly. If a run keeps failing with a schema validation error like
     "expected array to have >=1 items" after several retries, that's this failure mode, not a
     bug -- try a larger free model.
5. Free tier is rate-limited (roughly 20 requests/minute, ~200/day per free model as of writing,
   enforced by OpenRouter not by us) — fine for a prototype, not for production volume. Larger
   free models are also often noticeably *slower* per request; `pipeline/config.ts`'s
   `PIPELINE_MAX_DOCUMENTS_PER_RUN` default is deliberately conservative (8) because research runs
   process documents sequentially, one LLM call each, and a slow free model times 20 documents
   easily exceeds both a browser's patience and Vercel's function duration limit.

**Swap to a paid provider later:** change `OPENROUTER_MODEL` to `anthropic/claude-sonnet-4.5`
or `openai/gpt-4o` and add billing to the OpenRouter account (or, if you'd rather bill Anthropic
directly instead of through OpenRouter, `lib/llm.ts` has a second code path for the native
Anthropic SDK — flip `LLM_PROVIDER=anthropic` and set `ANTHROPIC_API_KEY` instead). No other file
changes.

---

## 2. Tavily — web search / source discovery

**What it is:** a search API built specifically for feeding LLM agents — it returns already-
cleaned page content and snippets instead of raw search-engine HTML, which cuts out a lot of
scraping fragility.

**Steps:**
1. Go to `tavily.com`, click **Sign Up** (Google sign-in available), no credit card required for
   the free tier.
2. On the dashboard, your API key is shown under **Overview** / **API Keys**.
3. Copy it into `.env.local`:
   ```
   TAVILY_API_KEY=tvly-...
   ```
4. Free tier: 1,000 searches/month. The app logs how many searches a research run consumes
   (§77/§80 of the requirements — cost visibility is a governance requirement, not just a nice-
   to-have) so you can watch usage against that cap.

**Swap to a paid/alternative provider later:** `lib/search.ts` defines a `SearchProvider`
interface with one method (`search(query, options)`). Alternatives that fit the same shape:
- **Brave Search API** (`brave.com/search/api`) — free tier 2,000 queries/month, then paid tiers.
- **SerpAPI** (`serpapi.com`) — paid, closest to literal Google results.
- **Self-hosted SearXNG** — fully open-source, no per-query cost, but you run the server and
  reliability is on you; good option once this moves past prototype stage if avoiding any
  per-query billing matters more than reliability.
Add a new file implementing the same interface, set `SEARCH_PROVIDER=<name>`, done.

---

## 3. Neon Postgres (via Vercel) — the database

**What it is:** managed Postgres. Using it through Vercel's own dashboard means one less account
to create and the connection string is wired up for you.

**Steps (via Vercel — recommended):**
1. Create/log into a Vercel account at `vercel.com` (GitHub sign-in is easiest since you'll
   connect this repo to Vercel for deployment anyway — see §6).
2. From the Vercel dashboard: **Storage** tab → **Create Database** → choose **Postgres**
   (this is Neon under the hood) → pick a region close to you → Create.
3. Vercel shows a **Connect** step that lets you copy environment variables directly, or (once
   the project is linked, see §6) it injects them automatically. For local dev, copy the
   `DATABASE_URL` value shown into `.env.local`:
   ```
   DATABASE_URL=postgres://...
   ```
4. Run the schema migration (once the project is scaffolded):
   ```
   npm run db:push
   ```

**Steps (standalone Neon, if you'd rather not go through Vercel yet):**
1. `neon.tech` → sign up → **Create a project**.
2. Copy the **pooled connection string** (Neon shows both pooled and direct — use the pooled one
   for serverless) into `DATABASE_URL` as above.

**Swap later:** any Postgres works — RDS, Supabase, self-hosted. Just change `DATABASE_URL`;
Drizzle doesn't care who's hosting it.

---

## 4. Google Cloud — OAuth sign-in + Gmail + Calendar

This is the biggest setup because it covers three things at once: how users log in, how the app
drafts/sends report emails, and how it creates calendar reminders. One OAuth app handles all
three.

**Steps:**
1. Go to `console.cloud.google.com`, sign in, create a new project (top-left project
   dropdown → **New Project**) — name it e.g. `competitive-intel-agent`.
2. **Enable the APIs.** In the left sidebar: **APIs & Services → Library**. Search for and
   enable, one at a time:
   - **Gmail API**
   - **Google Calendar API**
3. **Configure the OAuth consent screen.** **APIs & Services → OAuth consent screen**:
   - User type: **External** (unless you have a Google Workspace org and want Internal).
   - Fill in app name, support email.
   - **Scopes** → add:
     - `.../auth/gmail.send` (send email on the user's behalf — *not* full mailbox access)
     - `.../auth/calendar.events` (create/manage events — *not* full calendar read)
     - the default `openid`, `email`, `profile` (needed for sign-in itself)
   - **Test users**: while the app is in "Testing" publishing status (fine for a prototype),
     add your own Google account email here, or nobody but you can log in.
4. **Create the OAuth Client ID.** **APIs & Services → Credentials → Create Credentials →
   OAuth client ID**:
   - Application type: **Web application**.
   - **Authorized redirect URIs**, add both (you'll need the second once deployed):
     - `http://localhost:3000/api/auth/callback/google`
     - `https://<your-vercel-domain>.vercel.app/api/auth/callback/google`
   - Create → copy the **Client ID** and **Client secret**.
5. In `.env.local`:
   ```
   GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=...
   ```

**Note on "Testing" vs "Production" publishing status:** Google caps Testing apps at 100 test
users and test-user grants can expire after 7 days for sensitive scopes. That's irrelevant for a
prototype used by you and a small pilot group, but if this goes to a wider rollout later, the
app needs to go through Google's verification process for the `gmail.send` scope (a review, not
just a form) — worth knowing about now so it isn't a surprise later, not something to solve
today.

---

## 5. Auth.js session secret

**Steps:**
1. From the project directory, once scaffolded:
   ```
   npx auth secret
   ```
   (or, without the CLI: `openssl rand -base64 33`)
2. Copy the output into `.env.local`:
   ```
   AUTH_SECRET=...
   ```

---

## 5b. Restricting who can sign in (recommended before real use)

By default, anyone can register an account (via email/password) or sign in with any Google
account. That's fine for local development, but before this is used for real, set:
```
ALLOWED_EMAIL_DOMAINS=yourcompany.com
```
(comma-separate multiple domains if needed). Both sign-in paths check it. Leave it blank to keep
the current wide-open behavior.

---

## 6. Vercel deployment

**Steps:**
1. Push the project to a GitHub repo (create one if you haven't: `gh repo create` or via
   github.com).
2. In Vercel: **Add New → Project**, import that GitHub repo.
3. Vercel auto-detects Next.js — no build-command changes needed.
4. If you provisioned the database through Vercel's own **Storage** tab (§3), `DATABASE_URL` is
   already wired up for this project. Otherwise, **Settings → Environment Variables**: add every
   variable listed in `.env.example` for the **Production** and **Preview** environments.
5. **Apply the database schema before the first real use.** From your machine, pointed at the
   *production* `DATABASE_URL` (e.g. via `vercel env pull .env.production.local` then loading
   that file), run:
   ```
   npm run db:push
   npm run db:seed
   ```
   `db:push` applies the schema (a version-controlled SQL migration also lives in `drizzle/` from
   `npm run db:generate`, if you'd rather run that through a migration tool instead). `db:seed`
   populates the default roles/permissions and category taxonomy — the app has no working
   sign-in without this, since first-login role assignment depends on the `role` table existing.
6. Deploy. Then update the Google OAuth redirect URI (§4, step 4) to match the real
   `*.vercel.app` domain (or custom domain) Vercel assigned — the placeholder guess from step 4
   won't match until you do this, and Google sign-in will fail with a redirect_uri_mismatch error
   until it's corrected.

**Function duration note:** the research-run route (`/research/new`) and the weekly-monitoring
cron route both request up to 300 seconds (`maxDuration`) to cover live search + multiple LLM
calls. Vercel's **Hobby** plan caps serverless function duration at 60 seconds — research runs
involving several competitors/documents may hit that ceiling and fail with a timeout on Hobby.
The **Pro** plan (or higher) is recommended for real use; Hobby is fine for exploring the setup
wizard and smaller runs.

---

## 7. Weekly scheduled monitoring (optional)

**What it is:** an industry can be set to auto-run a research brief once a week (same pipeline as
an on-demand run, `triggerType: "scheduled"`) against whichever competitors are currently
approved for it. Configured from a small form on the home page under each tracked industry.

**How it's triggered:** `vercel.json` at the repo root declares a Vercel Cron job that calls
`/api/cron/weekly-research` once a day. That route checks which schedules are due (today matches
their configured weekday) and runs them — it does not run on a schedule's exact hour, since
Vercel's **Hobby** plan cron jobs can only fire once a day; the cron time in `vercel.json`
(`0 9 * * *` = 9am UTC by default) is effectively when all weekly runs actually execute.

**Setup:**
1. Generate a secret: `openssl rand -base64 32`.
2. Set it as `CRON_SECRET` in Vercel's **Settings → Environment Variables** (Production).
   Vercel automatically sends this as a bearer token on every cron request once it's set — no
   other configuration is needed for Vercel to authenticate itself.
3. Deploy. Cron jobs only activate on deployments to **Production**, not preview deployments.
4. From the home page, toggle "Weekly monitoring" on for an industry and pick a day.

**Without `CRON_SECRET` set**, the route rejects every request (including Vercel's own), so
schedules will show as configured but will never actually fire — nothing breaks, but nothing runs
either. This is deliberate fail-closed behavior, not a bug.

---

## Full environment variable reference

| Variable | Where it comes from | Required for |
|---|---|---|
| `OPENROUTER_API_KEY` | §1 | All LLM calls |
| `OPENROUTER_MODEL` | §1 | Which model is used |
| `TAVILY_API_KEY` | §2 | Search/retrieval |
| `DATABASE_URL` | §3 | All persistence |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | §4 | Login, Gmail, Calendar |
| `AUTH_SECRET` | §5 | Session encryption |
| `ALLOWED_EMAIL_DOMAINS` | §5b | Restricting sign-up/sign-in (optional but recommended) |
| `CRON_SECRET` | §7 | Weekly scheduled monitoring (optional) |

`.env.example` (added to the repo) lists these same names with empty values as a template —
copy it to `.env.local` and fill in real values, which `.gitignore` keeps out of version control.

## Cheat sheet: free → paid, later

| Piece | Free (today) | Paid swap | What changes |
|---|---|---|---|
| LLM | OpenRouter free model | Claude / GPT-4o | `OPENROUTER_MODEL` env var only |
| Search | Tavily free tier | Brave / SerpAPI | New file behind `SearchProvider`, one env var |
| Database | Neon free tier | Neon paid tier / RDS | `DATABASE_URL` only |
| Google APIs | Free (Google doesn't charge for Gmail/Calendar API calls at this volume) | — | N/A |

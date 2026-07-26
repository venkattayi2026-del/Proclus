# Proclus

An LLM-powered competitive intelligence research agent that monitors a set of competitors, searches approved sources,
extracts and classifies findings, and produces a source-linked, human-reviewed
competitive-intelligence brief. Built from a detailed requirements spec in `docs/`.

## What's here

- **Setup wizard** — name an industry, a discovery agent proposes competitors, you approve which
  ones to actually track.
- **Research pipeline** — a 9-stage flow (plan → search → extract → deduplicate → classify →
  verify → synthesize → compose → human review) that turns a research question into a cited
  executive brief. Nothing is ever auto-published; every stage's output is reviewable and every
  finding carries its sources and a confidence/verification status.
- **Google integration** — the agent can *draft* a notification email and a follow-up calendar
  reminder; sending/creating them always requires an explicit human approval action.
- **Full audit trail** — every AI-authored field and every human edit/approval is logged.

## Quick start

1. Read `SETUP_GUIDE.md` and get the four required accounts (all free to start): OpenRouter
   (LLM), Tavily (search), a Postgres database (Neon, via Vercel or standalone), and a Google
   Cloud OAuth app (login + Gmail/Calendar).
2. Copy `.env.example` to `.env.local` and fill in the values `SETUP_GUIDE.md` walks you through.
3. Install dependencies and set up the database:
   ```
   npm install
   npm run db:push
   npm run db:seed
   ```
4. Run it:
   ```
   npm run dev
   ```
   Open http://localhost:3000 — the first account you sign in with becomes the system owner.

## Project structure

- `src/app/` — pages and server actions (Next.js App Router).
- `src/lib/pipeline/` — the research pipeline itself (discovery + the 9-stage research flow).
- `src/lib/llm/` — the LLM gateway (`generateStructured()`), provider-agnostic (OpenRouter by
  default, swap to Anthropic/OpenAI natively via env vars — see `SETUP_GUIDE.md`).
- `src/lib/search/` — search/retrieval, provider-agnostic (Tavily by default).
- `src/lib/documents/` — fetching and extracting text from web pages and PDFs.
- `src/lib/google/` — Gmail/Calendar API clients.
- `src/lib/db/schema/` — the full Postgres/Drizzle schema.
- `src/lib/auth/` — role/permission resolution (Auth.js config lives at `src/auth.ts`).

## Documentation

- `SETUP_GUIDE.md` — step-by-step account setup for every external service, plus Vercel
  deployment steps and the full environment-variable reference.
- `process.md` — the running build/decision log: every architecture choice made while building
  this, and why. Read this before making a significant change — it explains tradeoffs that aren't
  obvious from the code alone.
- `docs/` — the original requirements documents this project was built against.

## Deploying

See `SETUP_GUIDE.md` section 6. In short: push to GitHub, import into Vercel, set the environment
variables, run `npm run db:push && npm run db:seed` against the production database once, and
update the Google OAuth redirect URI to match the deployed domain.

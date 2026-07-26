> **Superseded** — answered directly in chat on 2026-07-26. See `process.md` for the recorded
> decisions and reasoning. Kept here for reference only.

# Open Questions Before Development Starts

Fill in your answer under each question (delete the options you're not picking, or just write
free text — either works). Save the file and let me know when it's done.

---

## 1. Pilot vertical & competitor list

The requirements docs say the pilot should focus on one clearly-scoped industry with a fixed,
named competitor list (not auto-discovered).

**Option A — I'll specify it myself:**
Industry/category: ______________________
Competitors to track (3–8 names): ______________________
Any specific products/topics to focus on: ______________________

**Option B — Use the recommended demo vertical:**
AI coding/dev-tools (Anthropic/Claude, OpenAI, Cursor, GitHub Copilot, Replit, etc.) — chosen
because it has frequent public announcements, is easy to source-verify, and is a natural fit to
demo live.

**Your answer:**


---

## 2. API access for search + LLM

The pipeline needs two external APIs: an LLM API (for extraction/classification/synthesis) and
a web-search API (for source discovery).

- [ ] I have both and will provide keys (Anthropic API key + a search API key — Brave Search,
  Tavily, or Exa). Real data from day one.
- [ ] I have the LLM key but not a search API key yet — build the pipeline against a pluggable
  search interface, stub retrieval with a small fixture set of real articles for now, wire in a
  live search API later.
- [ ] I have neither yet — build the full pipeline and UI against fixture/mock data first so the
  product shape is provable end-to-end, then swap in real APIs once keys are ready.

**Your answer:**


(If you're providing keys: don't paste the actual key values into this file — just confirm which
option, and we'll set them as environment variables separately, never committed to the repo.)

---

## 3. Auth / role depth for the prototype

The requirements docs specify 5 permission roles (Viewer / Analyst / Approver / Administrator /
System owner) with full role-based access control. For a quick prototype, how much of that
should exist now?

- [ ] **Single-user, no auth (fastest).** Everyone acts as Analyst+Approver. A role field still
  exists on the data model (so it's a real concept, not faked), but there's no login screen or
  access control yet.
- [ ] **Simple role switcher, no real login.** A dropdown to act as Viewer/Analyst/Approver so
  the review-gate and permission logic are actually exercised in the demo, but still no real
  authentication.
- [ ] **Real auth now.** Wire up real login (e.g. NextAuth) and enforce roles server-side from
  the start. More setup time before the core pipeline is visible.

**Your answer:**


---

## 4. Database confirmation

Proposed: Vercel Postgres (via Neon) + Drizzle ORM, deployed alongside the app on Vercel. This
matches the relational shape of findings → sources → citations → reports → audit log, and
deploys natively with Vercel.

- [ ] Yes, use Postgres/Neon + Drizzle as proposed.
- [ ] I already have a database (Supabase / other Postgres) — I'll give connection details
  instead of provisioning a new one.

**Your answer:**


---

## 5. (Optional) Anything else you want different from the proposed architecture?

Recap of the proposed architecture, for reference:
- Next.js (App Router) + TypeScript + React, single deployable to Vercel.
- Postgres (Neon) + Drizzle ORM.
- Anthropic Claude API, tiered by task (cheap model for extraction/classification, stronger
  model for synthesis and the executive brief).
- Web-search API + HTML/PDF parsing for retrieval.
- A 9-stage persisted pipeline (Planner → Retriever → Extractor → Deduplicator → Classifier →
  Verifier → Synthesizer → Composer → human Review gate) instead of a free-form multi-agent chat
  loop — every stage's input/output is saved to the database, which gives resumability, the
  progress UI the docs ask for, and the audit trail, all for free.
- Weekly scheduled monitoring + on-demand research (event-based alerts postponed, per the docs'
  own MVP scope).
- Nothing auto-publishes; every finding carries a source, confidence, and verification status;
  conflicts are flagged, not resolved.

**Your answer:**


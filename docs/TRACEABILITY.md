# Requirements Traceability

Maps this build against `docs/LLM_Competitive_Intelligence_Agent_PRD_v0.1.pdf`'s 114 functional
requirements (FR) and 15 non-functional requirements (NFR). Mirrors the PRD's own Appendix A in
spirit: a maintained record of what's actually true, not a one-time summary.

**Status key:**
- ✅ **Implemented** — behavior matches the requirement.
- 🟡 **Partial** — some real coverage, but not the full requirement as written.
- ⬜ **Deferred** — not built. Reason given; not silently dropped.

Unmarked FR/NFR IDs within a covered range share the status of the group unless called out.

---

## 1. Research-request intake

| ID | Status | Notes |
|---|---|---|
| FR-001 | 🟡 | `/research/new` captures competitors/topics/date range/question, not title/audience/output-format/priority/deadline as distinct fields; not saved as a standalone object before running. |
| FR-002 | ✅ | Blocks submission with zero competitors selected. |
| FR-003 | 🟡 | Flags empty selection only, not "overly broad" scope. |
| FR-004 | ⬜ | No saved/cloned recurring configurations — every run is entered fresh. |
| FR-005 | ✅ | Only `status = approved` tracked entities are selectable. |

## 2. Competitor and topic configuration

| ID | Status | Notes |
|---|---|---|
| FR-006 | 🟡 | Name, aliases, website, description exist. No subsidiaries, per-entity priority, or exclusions field. |
| FR-007 | ✅ | `category` table, seeded with the PRD's default taxonomy. |
| FR-008 | ⬜ | No admin UI to add/rename/deactivate/exemplify categories — requires a DB edit. |
| FR-009 | ⬜ | No inclusion/exclusion term or domain rule set. |

## 3. Search-query generation

| ID | Status | Notes |
|---|---|---|
| FR-010 | ✅ | One query per entity×topic, plus a question-based query. |
| FR-011 | 🟡 | Topic and one alias variant per entity; not a full company/product/domain-focused matrix. |
| FR-012 | ⬜ | Queries aren't exposed for pre-run editing. |
| FR-013 | ⬜ | Query strings used aren't persisted anywhere queryable (only the resulting documents are). |

## 4. Source search and retrieval

| ID | Status | Notes |
|---|---|---|
| FR-014 | 🟡 | Searches the open web via Tavily; not restricted to a curated approved-domain allowlist at search time (the source registry informs credibility tiering after the fact, not search scope). |
| FR-015 | 🟡 | Tiering happens for citation/primary-source selection, not to bias which search results get opened first. |
| FR-016 | ✅ | HTML + PDF via `lib/documents/fetch.ts`. |
| FR-017 | ✅ | Document/query/cost ceilings enforced and configurable (`pipeline/config.ts`); no independent wall-clock cutoff beyond the platform's request timeout. |
| FR-018 | ⬜ | No link-following beyond the fetched page itself. |
| FR-019 | ✅ | Retrieval-status taxonomy (`retrieved`/`blocked`/`paywalled`/`unavailable`/`unsupported`/`failed`) added this pass. |

## 5. Source metadata extraction

| ID | Status | Notes |
|---|---|---|
| FR-020 | 🟡 | Title/URL/dates captured; no publisher/author/language/format fields. |
| FR-021 | 🟡 | Findings distinguish announcement/event/publication dates; documents don't separately track an "effective date." |
| FR-022 | 🟡 | Never fabricates a missing value; no distinct "material gap, route for review" flag beyond the general review queue. |
| FR-023 | ✅ | Every citation always carries its original URL/title. |

## 6. Relevance assessment

| ID | Status | Notes |
|---|---|---|
| FR-024 | 🟡 | Binary relevance judgment per document, not a numeric score. |
| FR-025 | 🟡 | Two of the four statuses used (`highly_relevant`/`irrelevant`); `potentially_relevant`/`low_relevance` would need a graded model judgment not yet collected. |
| FR-026 | ⬜ | No stated rationale stored for a relevance call. |
| FR-027 | 🟡 | Irrelevant documents aren't deleted (queryable via `document.relevance_status`), but there's no dedicated review-queue view surfacing them. |
| FR-028 | ⬜ | No UI to correct a relevance judgment. |

## 7. Information extraction

| ID | Status | Notes |
|---|---|---|
| FR-029 | ✅ | Broad structured-field extraction per document. |
| FR-030 | ✅ | `quotedPassage` + **grounding-checked against the source text** (added this pass — see `pipeline/claimGrounding.ts`). |
| FR-031 | 🟡 | Fact vs. interpretation separated in the report (executive summary vs. per-finding `strategicImplication`), not tagged field-by-field at the data model level. |
| FR-032 | ✅ | Nulls used for anything unstated; grounding check catches fabricated quotes specifically. |
| FR-033 | ⬜ | No distinct "enhanced review" flag for financial/legal/regulatory claims beyond normal verification status. |

## 8. Classification

| ID | Status | Notes |
|---|---|---|
| FR-034 | ✅ | One primary category per finding. |
| FR-035 | ✅ | `secondaryCategoryIds`. |
| FR-036 | 🟡 | Entity/category/geography/technology tagged; no separate "segment" tag. |
| FR-037 | ⬜ | No stored per-category confidence score. |
| FR-038 | ⬜ | Unmatched category guesses are left null, not specifically routed for review. |
| FR-039 | ✅ | Category/importance overrides logged with before/after/reason/user/time (added this pass). |

## 9. Duplicate detection and event consolidation

| ID | Status | Notes |
|---|---|---|
| FR-040 | ✅ | Heuristic clustering (entity + date + headline similarity); no stored confidence score per pair. |
| FR-041 | ✅ | One finding per clustered event. |
| FR-042 | ✅ | **Fixed this pass** — primary is now the highest-tier-cited cluster member, not first-inserted. |
| FR-043 | ✅ | Non-primary citations are re-parented, not discarded. |
| FR-044 | ⬜ | No manual merge/split UI. |

## 10. Research history and novelty detection — the largest real gap

| ID | Status | Notes |
|---|---|---|
| FR-045 | 🟡 | All findings persist indefinitely and are queryable; no dedicated cross-run search/browse UI. |
| FR-046 | ⬜ | **Deduplication only compares findings within the same run**, never against findings from earlier runs. |
| FR-047 | ⬜ | No novelty status (new/update/previously-reported/contradiction/follow-up). |
| FR-048 | ⬜ | `previousRelatedFindingId` column exists in the schema; nothing populates it. |
| FR-049 | ⬜ | Previously-reported items are not excluded from a new run — the same event could reappear as "new" in next week's run. |

**Why this matters and why it's not fixed in this pass:** recurring/scheduled monitoring is a core
use case in the PRD, and this is exactly what makes a weekly brief non-repetitive. It requires
comparing each new candidate finding against the full history of previously-approved findings for
the same entity — a real feature (cross-run similarity search, a novelty-status pipeline stage),
not a quick fix. Flagged here as the single most important gap to close next.

## 11. Source credibility and claim verification

| ID | Status | Notes |
|---|---|---|
| FR-050 | ✅ | `resolveSourceTier` (own-domain → tier_1, curated registry → its tier, else tier_3). |
| FR-051 | ⬜ | No distinct flag for "this specific claim type (pricing/M&A/etc.) requires corroboration" — verification logic is uniform across claim types. |
| FR-052 | 🟡 | Corroboration comes from whatever the same run's search already surfaced; no dedicated follow-up "go find a second source for this claim" step. |
| FR-053 | ✅ | confirmed/corroborated/single_source/unverified/**disputed** (disputed added this pass). |
| FR-054 | ✅ | Conflicting claims stored in `finding_conflict` and shown in the UI (added this pass). |
| FR-055 | 🟡 | Disputed findings are visually flagged (red badge) but not hard-blocked from report inclusion pending review the way report approval itself is gated. |

## 12. Summary generation

All ✅ except:

| ID | Status | Notes |
|---|---|---|
| FR-059 | 🟡 | Enforced via prompt instruction, not a structural guarantee that no assumption-language ever appears inside `factualSummary`. |

## 13. Importance and priority scoring

All ✅ (including override UI, added this pass) except:

| ID | Status | Notes |
|---|---|---|
| FR-065 | 🟡 | Critical findings are visually prominent; not hard-blocked from appearing in a still-unreviewed report the way disputed/low-confidence content now is (FR-069). |

## 14. Confidence assessment

| ID | Status | Notes |
|---|---|---|
| FR-066–068 | ✅ | Deterministic derivation from citation count/tier (`pipeline/verification.ts`); rationale is implicit in the status itself, not a separate free-text explanation. |
| FR-069 | ✅ | **Fixed this pass** — low-confidence findings are now excluded from `criticalDevelopments` regardless of importance level. |

## 15. Competitor comparison

| ID | Status | Notes |
|---|---|---|
| FR-070–073 | ⬜ | **Not built.** No side-by-side comparison table feature exists. A real feature, not a quick add — deferred. |

## 16. Trend and pattern identification

| ID | Status | Notes |
|---|---|---|
| FR-074 | ✅ | Composer LLM call identifies cross-competitor trends from the run's findings. |
| FR-075 | 🟡 | Enforced via prompt instruction ("only if 2+ findings support it"), not verified programmatically. |
| FR-076 | ⬜ | Trends are free-text strings, not linked to the specific finding IDs that support them. |
| FR-077 | ✅ | Rendered in its own report section, visually separate from facts. |
| FR-078 | ⬜ | Trends flow into the draft report without a distinct pre-executive-summary approval step (only the whole-report approval gate applies). |

## 17. Strategic implications

| ID | Status | Notes |
|---|---|---|
| FR-079 | ✅ | **Fixed this pass** — `strategicImplication` is now generated per finding (the schema column existed since the first build but was never populated until this pass). |
| FR-080 | ✅ | Rendered as a separate, italicized "Interpretation" line, never merged into the factual summary. |
| FR-081 | ✅ | Tied to the finding it was generated from (same row), so the evidence trail is intact. |
| FR-082 | ⬜ | No separate field for analyst-added internal business context. |
| FR-083 | 🟡 | Implications go through the same review flow as the rest of the finding; no distinct approval step specific to implications. |

## 18. Recommended follow-up actions

| ID | Status | Notes |
|---|---|---|
| FR-084 | ✅ | **Fixed this pass** — per-finding `recommendedFollowUp`, same fix as FR-079. |
| FR-085 | ✅ | Labeled "Suggested follow-up (optional)" in the UI, framed as a suggestion. |
| FR-086 | ✅ | Purely informational text; no code path turns a suggestion into an action on its own. |

## 19. Report generation

| ID | Status | Notes |
|---|---|---|
| FR-087–089 | ✅ | Standard sections generated; critical developments ordered first. |
| FR-090 | 🟡 | One combined view today; no distinct condensed "executive-only" render mode. |
| FR-091 | ⬜ | No configurable branding/terminology/template system. |
| FR-092 | ⬜ | Findings are editable with audit history; the report document itself has no separate edit/version history. |

## 20. Citation generation

| ID | Status | Notes |
|---|---|---|
| FR-093–095 | ✅ | Every finding's citations include title/publisher/date/URL/type, and link out from the UI. |
| FR-096 | ✅ | **Added this pass** — the quoted passage is checked against the actual source text, not trusted from the model's claim. |
| FR-097 | ⬜ | No post-hoc link-liveness check (broken-link detection) run before report approval. |

## 21. Human review and approval

| ID | Status | Notes |
|---|---|---|
| FR-098 | 🟡 | Findings needing review are visible per-run; no unified cross-run review queue. |
| FR-099 | 🟡 | Approve/reject/edit implemented; no distinct "return for research" or "mark irrelevant" actions. |
| FR-100 | ✅ | Gmail/Calendar sends require an explicit approval action and the `distribution.authorize` permission — see note below on export. |
| FR-101 | ✅ | Reviewer reason/comment stored on every finding edit and audit log entry. |
| FR-102 | ⬜ | No report version history (finding-level edit history exists via `audit_log`). |

*Note on FR-100/FR-104 vs. the new export feature:* the Markdown/print export (§22 below) is
available to any user with a working role even before report approval — this is a self-service
download, not distribution to a third party, so it doesn't violate "no unapproved distribution,"
but it's worth knowing the export button isn't itself approval-gated the way sending an email is.

## 22. Distribution and export

| ID | Status | Notes |
|---|---|---|
| FR-103 | 🟡 | Markdown export + browser print-to-PDF added this pass (`renderReportMarkdown.ts`, `/research/[id]/export`). No native PDF/DOCX generation, no structured-data (JSON/CSV) export. |
| FR-104 | ✅ | Gmail/Calendar actions require prior report/action-item approval. |
| FR-105 | 🟡 | `action_item` records what was sent/created and when; no unified distribution-history view across a report's full lifecycle. |
| FR-106 | 🟡 | Search/LLM providers are swappable by design; Google is the only third-party integration actually built. Slack/Teams/SharePoint/Drive are not started. |

## 23. Audit trail

| ID | Status | Notes |
|---|---|---|
| FR-107–110 | ✅ | `audit_log` (human actions) + `model_call` (every LLM invocation, cost, tokens) together cover request→source→evidence→edit→approval reconstruction. |

## 24. Feedback and continuous improvement

| ID | Status | Notes |
|---|---|---|
| FR-111–114 | ⬜ | **Not built.** No relevant/irrelevant/misclassified feedback capture, no edit-rate metrics, no quality-report dashboard. A real subsystem, deferred. |

---

## Non-functional requirements

| ID | Area | Status | Notes |
|---|---|---|---|
| NFR-001 | Accuracy/grounding | 🟡 | Grounding check added; ungrounded quotes are flagged, not hard-blocked from the report. |
| NFR-002 | Citation validity (95% target) | ⬜ | Unmeasured — no benchmark/audit run yet. |
| NFR-003 | Coverage (85-90% target) | ⬜ | Unmeasured. |
| NFR-004 | Relevance precision | ⬜ | Unmeasured. |
| NFR-005 | Response time | 🟡 | Targeted via `PIPELINE_LIMITS`, not load-tested. |
| NFR-006 | Security | ✅ | Auth, RBAC, HTTPS (Vercel-provided), env-var secrets, SSRF guard, audit logging — see process.md's governance pass. |
| NFR-007 | Privacy | 🟡 | Minimizes personal data by scope/design; no automated retention/deletion job. |
| NFR-008 | Auditability | ✅ | See §23. |
| NFR-009 | Scalability | 🟡 | Default limits deliberately smaller than the PRD's range, configurable up via env vars. |
| NFR-010 | Availability/recovery | ⬜ | No defined SLA, retry policy, or backup strategy beyond Vercel/Neon platform defaults. |
| NFR-011 | Usability | 🟡 | Built for non-technical use; not validated with real analysts yet. |
| NFR-012 | Cost control | ✅ | Per-call cost logged, rolled up per run, per-run ceiling enforced (added this pass). |
| NFR-013 | Legal/copyright | 🟡 | Respects robots-style intent via UA string, no paywall bypass, no SSRF into internal/paid systems; no formal legal review performed. |
| NFR-014 | Explainability | ✅ | Importance/verification rationale surfaced; raw model reasoning never exposed. |
| NFR-015 | Maintainability | 🟡 | Pipeline thresholds are env-configurable (added this pass); taxonomy/source registry still need direct DB access, no admin UI. |

---

## Summary

Of the gaps found, the highest-priority ones **fixed in this pass**: claim grounding (FR-096),
conflict/disputed detection (FR-053/054), primary-source-by-authority (FR-042), cost rollup and
ceiling (NFR-012/FR-017), category/importance override logging (FR-039/064), competitor aliases
(FR-006/010/011), a richer relevance/retrieval taxonomy (FR-019/024/025), a basic export path
(FR-103), and — found *while writing this document* — two schema fields that had existed since
the first build but were never actually populated (`strategicImplication`, `recommendedFollowUp`)
and a low-confidence executive-summary leak (FR-069).

**The largest remaining gap is cross-run novelty detection (§10, FR-045–049).** Everything else
deferred is either a standalone feature (comparison tables §15, feedback/quality metrics §24,
manual merge UI FR-044, taxonomy admin UI FR-008) or requires real usage data to validate
(NFR-002–004's numeric targets).

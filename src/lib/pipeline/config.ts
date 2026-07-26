/**
 * Prototype-scale limits, overridable via env vars without a code change or
 * redeploy (PRD NFR-015: thresholds should be configurable). Defaults are
 * deliberately smaller than the requirements doc's recommended MVP ranges
 * (50-300 search results reviewed, up to 100 documents processed, §75/NFR-009)
 * to fit comfortably inside free-tier search quotas (Tavily: 1,000/mo) and
 * free-tier LLM rate limits (OpenRouter free models: ~20 req/min). Raise these
 * via env vars once real metered API keys are in use -- no code change needed.
 */
function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function envFloat(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const PIPELINE_LIMITS = {
  maxQueriesPerEntity: envInt("PIPELINE_MAX_QUERIES_PER_ENTITY", 2),
  maxResultsPerQuery: envInt("PIPELINE_MAX_RESULTS_PER_QUERY", 4),
  // Extraction calls run sequentially, one per document, awaited in order
  // (see research.ts) -- on a free-tier model that can take 20-40s each, a
  // run of 20 documents can take 6+ minutes wall-clock, long enough to
  // exceed a browser's own connection patience even when the server finishes
  // successfully in the background. 8 keeps a real run's total time
  // reasonable on free-tier infra; raise via env var once on faster/paid
  // models, or once the extraction loop is parallelized (tracked as a
  // follow-up, not done here to avoid touching well-tested pipeline logic
  // under time pressure).
  maxDocumentsPerRun: envInt("PIPELINE_MAX_DOCUMENTS_PER_RUN", 8),
  maxDocumentTextChars: envInt("PIPELINE_MAX_DOCUMENT_TEXT_CHARS", 6000),
  // FR-017/NFR-012: a run stops (safely, preserving partial results) once its
  // rolled-up cost crosses this. $0 on free-tier models regardless, but this
  // is what actually protects the budget once a paid model is configured.
  maxCostUsdPerRun: envFloat("PIPELINE_MAX_COST_USD_PER_RUN", 2.0),
};

import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { modelCalls, researchRuns } from "@/lib/db/schema";
import { generateStructuredOpenRouter } from "./openrouter";
import { generateStructuredAnthropic } from "./anthropic";
import type { GenerateStructuredOptions } from "./types";

export { LLMGenerationError } from "./types";
export { untrustedContentBlock } from "./prompt-safety";

/**
 * The single entry point every pipeline stage uses to call an LLM. Swapping
 * providers (free open-source today, a frontier model later) is one env var
 * (`LLM_PROVIDER`) -- no call site in the pipeline changes. See
 * SETUP_GUIDE.md section 1 and process.md's provider decision.
 *
 * Every call is logged to `model_call` best-effort (a logging failure never
 * breaks the actual research pipeline) for the cost/audit visibility the
 * requirements docs call for (§77, §80).
 */
export async function generateStructured<T>(opts: GenerateStructuredOptions<T>): Promise<T> {
  const provider = process.env.LLM_PROVIDER ?? "openrouter";

  let succeeded = true;
  let errorMessage: string | undefined;
  let result: Awaited<ReturnType<typeof generateStructuredOpenRouter<T>>> | undefined;

  try {
    result =
      provider === "anthropic"
        ? await generateStructuredAnthropic(opts)
        : await generateStructuredOpenRouter(opts);
    return result.data;
  } catch (err) {
    succeeded = false;
    errorMessage = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    try {
      await db.insert(modelCalls).values({
        researchRunId: opts.researchRunId ?? null,
        stage: opts.stage,
        provider,
        model: result?.model ?? process.env.OPENROUTER_MODEL ?? "unknown",
        promptTokens: result?.promptTokens ?? null,
        completionTokens: result?.completionTokens ?? null,
        costUsd: result?.costUsd ?? null,
        latencyMs: result?.latencyMs ?? null,
        promptSummary: `${opts.schemaName} (${opts.stage})`,
        succeeded: String(succeeded),
        errorMessage: errorMessage ?? null,
      });
    } catch (logErr) {
      // Never let audit logging take down the pipeline itself.
      console.error("Failed to record model_call audit row:", logErr);
    }

    // Roll this call's cost into the run total (NFR-012 requires cost be
    // trackable per run, not just per call). Atomic SQL increment, not a
    // read-modify-write, so concurrent calls within the same run can't race
    // and clobber each other's contribution.
    if (opts.researchRunId && result?.costUsd) {
      try {
        await db
          .update(researchRuns)
          .set({ costUsd: sql`${researchRuns.costUsd} + ${result.costUsd}` })
          .where(eq(researchRuns.id, opts.researchRunId));
      } catch (costErr) {
        console.error("Failed to roll up run cost:", costErr);
      }
    }
  }
}

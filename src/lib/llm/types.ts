import type { z } from "zod";

export interface GenerateStructuredOptions<T> {
  schema: z.ZodType<T>;
  /** Short identifier for the schema, used in logs -- not sent verbatim to the model. */
  schemaName: string;
  systemPrompt: string;
  userPrompt: string;
  /** Pipeline stage this call belongs to, e.g. "extractor", "classifier" -- for cost/audit logging. */
  stage: string;
  researchRunId?: string | null;
  maxRetries?: number;
}

export interface RawGenerateResult<T> {
  data: T;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  latencyMs: number;
  model: string;
  provider: string;
}

export class LLMGenerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LLMGenerationError";
  }
}

import OpenAI from "openai";
import { z } from "zod";
import type { GenerateStructuredOptions, RawGenerateResult } from "./types";
import { LLMGenerationError } from "./types";

let client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error("OPENROUTER_API_KEY is not set. See SETUP_GUIDE.md section 1.");
  }
  if (!client) {
    client = new OpenAI({
      apiKey: process.env.OPENROUTER_API_KEY,
      baseURL: "https://openrouter.ai/api/v1",
    });
  }
  return client;
}

/**
 * Rough per-million-token pricing used only to populate `cost_usd` on paid
 * OpenRouter models for visibility (requirements §77/§80). Free (":free"
 * suffix) models are always $0. Not exact -- refine once real metered usage
 * starts; see SETUP_GUIDE.md's swap-to-paid guidance.
 */
function estimateCost(model: string, promptTokens: number, completionTokens: number): number {
  if (model.endsWith(":free")) return 0;
  const pricePerMillionIn = 0.5;
  const pricePerMillionOut = 1.5;
  return (
    (promptTokens / 1_000_000) * pricePerMillionIn +
    (completionTokens / 1_000_000) * pricePerMillionOut
  );
}

export async function generateStructuredOpenRouter<T>(
  opts: GenerateStructuredOptions<T>
): Promise<RawGenerateResult<T>> {
  const model = process.env.OPENROUTER_MODEL ?? "meta-llama/llama-3.3-70b-instruct:free";
  const maxRetries = opts.maxRetries ?? 2;
  const jsonSchema = z.toJSONSchema(opts.schema as z.ZodType);

  const start = Date.now();
  let promptTokens = 0;
  let completionTokens = 0;
  let lastError: string | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: "system", content: opts.systemPrompt },
      {
        role: "user",
        content: `${opts.userPrompt}\n\nRespond with ONLY a single valid JSON object (no markdown fences, no commentary) matching this JSON Schema:\n${JSON.stringify(jsonSchema)}`,
      },
    ];
    if (lastError) {
      messages.push({
        role: "user",
        content: `Your previous response failed validation with this error:\n${lastError}\nReturn corrected JSON only, nothing else.`,
      });
    }

    let response;
    try {
      response = await getClient().chat.completions.create({
        model,
        messages,
        response_format: { type: "json_object" },
        temperature: 0.2,
      });
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      continue;
    }

    promptTokens += response.usage?.prompt_tokens ?? 0;
    completionTokens += response.usage?.completion_tokens ?? 0;

    const raw = response.choices[0]?.message?.content ?? "";
    try {
      const parsed = JSON.parse(raw);
      const validated = opts.schema.parse(parsed);
      return {
        data: validated,
        promptTokens,
        completionTokens,
        costUsd: estimateCost(model, promptTokens, completionTokens),
        latencyMs: Date.now() - start,
        model,
        provider: "openrouter",
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  throw new LLMGenerationError(
    `OpenRouter structured generation ("${opts.schemaName}") failed after ${maxRetries + 1} attempt(s): ${lastError}`
  );
}

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { GenerateStructuredOptions, RawGenerateResult } from "./types";
import { LLMGenerationError } from "./types";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error(
      "ANTHROPIC_API_KEY is not set. Only needed when LLM_PROVIDER=anthropic -- see SETUP_GUIDE.md."
    );
  }
  if (!client) {
    client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return client;
}

// Approximate Claude pricing per million tokens (Sonnet-tier). Refine per exact
// model once this path is actually in use -- it's the documented "paid swap"
// target, not exercised by default (OpenRouter free tier is the default provider).
function estimateCost(promptTokens: number, completionTokens: number): number {
  const pricePerMillionIn = 3;
  const pricePerMillionOut = 15;
  return (
    (promptTokens / 1_000_000) * pricePerMillionIn +
    (completionTokens / 1_000_000) * pricePerMillionOut
  );
}

export async function generateStructuredAnthropic<T>(
  opts: GenerateStructuredOptions<T>
): Promise<RawGenerateResult<T>> {
  // Verify this is still the correct current model id in the Anthropic docs
  // before relying on this path -- see SETUP_GUIDE.md section 1's swap notes.
  const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5";
  const jsonSchema = z.toJSONSchema(opts.schema as z.ZodType);

  const start = Date.now();
  const response = await getClient().messages.create({
    model,
    max_tokens: 4096,
    system: opts.systemPrompt,
    messages: [{ role: "user", content: opts.userPrompt }],
    tools: [
      {
        name: opts.schemaName,
        description: `Return the result matching the ${opts.schemaName} schema.`,
        input_schema: jsonSchema as Anthropic.Tool["input_schema"],
      },
    ],
    tool_choice: { type: "tool", name: opts.schemaName },
  });

  const toolUse = response.content.find((block) => block.type === "tool_use");
  if (!toolUse || toolUse.type !== "tool_use") {
    throw new LLMGenerationError(
      `Anthropic structured generation ("${opts.schemaName}") returned no tool_use block.`
    );
  }

  const validated = opts.schema.parse(toolUse.input);
  const promptTokens = response.usage.input_tokens;
  const completionTokens = response.usage.output_tokens;

  return {
    data: validated,
    promptTokens,
    completionTokens,
    costUsd: estimateCost(promptTokens, completionTokens),
    latencyMs: Date.now() - start,
    model,
    provider: "anthropic",
  };
}

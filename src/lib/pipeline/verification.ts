import type { SourceTier } from "@/lib/ts-commons";

export interface VerificationInput {
  citationCount: number;
  tiers: SourceTier[];
  /** True when the dedup stage found a clustered finding that disagrees with
   * this one on a key fact (date, or a materially different summary) --
   * takes precedence over the tier-based rule below. */
  hasConflict?: boolean;
}

export interface VerificationOutput {
  verificationStatus: "confirmed" | "corroborated" | "single_source" | "unverified" | "disputed";
  confidenceLevel: "high" | "medium" | "low";
}

/**
 * Deterministic version of requirements §22-23's verification rule: one
 * authoritative (tier_1) source, OR 2+ independent sources, is enough to call
 * a claim corroborated/confirmed. A single non-primary source is flagged, not
 * hidden. This is intentionally a rule, not another LLM call -- verification
 * status should be reproducible from the evidence, not a model's opinion of
 * its own confidence (per §47: "confidence should reflect the evidence... not
 * the confidence of the language model alone").
 */
export function deriveVerification(input: VerificationInput): VerificationOutput {
  if (input.hasConflict) {
    return { verificationStatus: "disputed", confidenceLevel: "low" };
  }

  if (input.citationCount === 0) {
    return { verificationStatus: "unverified", confidenceLevel: "low" };
  }

  const hasTier1 = input.tiers.includes("tier_1");
  const hasTier2 = input.tiers.includes("tier_2");
  const distinctCount = input.citationCount;

  if (hasTier1) {
    return { verificationStatus: "confirmed", confidenceLevel: "high" };
  }
  if (distinctCount >= 2) {
    return {
      verificationStatus: "corroborated",
      confidenceLevel: hasTier2 ? "high" : "medium",
    };
  }
  return {
    verificationStatus: "single_source",
    confidenceLevel: hasTier2 ? "medium" : "low",
  };
}

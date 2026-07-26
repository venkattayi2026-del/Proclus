import { describe, it, expect } from "vitest";
import { deriveVerification } from "./verification";

describe("deriveVerification", () => {
  it("marks zero citations as unverified/low", () => {
    expect(deriveVerification({ citationCount: 0, tiers: [] })).toEqual({
      verificationStatus: "unverified",
      confidenceLevel: "low",
    });
  });

  it("marks any tier_1 citation as confirmed/high, regardless of count", () => {
    expect(deriveVerification({ citationCount: 1, tiers: ["tier_1"] })).toEqual({
      verificationStatus: "confirmed",
      confidenceLevel: "high",
    });
  });

  it("marks 2+ non-tier_1 citations as corroborated", () => {
    const result = deriveVerification({ citationCount: 2, tiers: ["tier_3", "tier_4"] });
    expect(result.verificationStatus).toBe("corroborated");
  });

  it("gives higher confidence to corroboration that includes a tier_2 source", () => {
    const withTier2 = deriveVerification({ citationCount: 2, tiers: ["tier_2", "tier_3"] });
    const withoutTier2 = deriveVerification({ citationCount: 2, tiers: ["tier_3", "tier_4"] });
    expect(withTier2.confidenceLevel).toBe("high");
    expect(withoutTier2.confidenceLevel).toBe("medium");
  });

  it("marks exactly one non-tier_1 citation as single_source", () => {
    const tier2 = deriveVerification({ citationCount: 1, tiers: ["tier_2"] });
    const tier4 = deriveVerification({ citationCount: 1, tiers: ["tier_4"] });
    expect(tier2).toEqual({ verificationStatus: "single_source", confidenceLevel: "medium" });
    expect(tier4).toEqual({ verificationStatus: "single_source", confidenceLevel: "low" });
  });

  it("hasConflict takes precedence over everything else, even a tier_1 citation", () => {
    const result = deriveVerification({ citationCount: 1, tiers: ["tier_1"], hasConflict: true });
    expect(result).toEqual({ verificationStatus: "disputed", confidenceLevel: "low" });
  });
});

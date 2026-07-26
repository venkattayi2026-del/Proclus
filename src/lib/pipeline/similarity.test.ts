import { describe, it, expect } from "vitest";
import { jaccardSimilarity } from "./similarity";

describe("jaccardSimilarity", () => {
  it("returns 1 for identical strings", () => {
    expect(jaccardSimilarity("Acme launches new pricing", "Acme launches new pricing")).toBe(1);
  });

  it("returns 0 for completely different strings", () => {
    expect(jaccardSimilarity("apple banana cherry", "xyz uvw rst")).toBe(0);
  });

  it("returns 0 for empty input", () => {
    expect(jaccardSimilarity("", "something")).toBe(0);
    expect(jaccardSimilarity("something", "")).toBe(0);
    expect(jaccardSimilarity("", "")).toBe(0);
  });

  it("is case-insensitive and ignores punctuation", () => {
    const a = "Acme, launches: new-pricing!";
    const b = "acme launches new pricing";
    expect(jaccardSimilarity(a, b)).toBe(1);
  });

  it("scores partial overlap between 0 and 1", () => {
    const score = jaccardSimilarity("Acme launches new pricing tier", "Acme announces new pricing plan");
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(1);
  });

  it("is symmetric", () => {
    const a = "Acme launches product X in Europe";
    const b = "Acme expands product X to Europe";
    expect(jaccardSimilarity(a, b)).toBeCloseTo(jaccardSimilarity(b, a));
  });
});

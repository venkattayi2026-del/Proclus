import { describe, it, expect } from "vitest";
import { normalizeDate } from "./dates";

describe("normalizeDate", () => {
  it("returns null for null/undefined input", () => {
    expect(normalizeDate(null)).toBeNull();
    expect(normalizeDate(undefined)).toBeNull();
  });

  it("returns null for an empty string", () => {
    expect(normalizeDate("")).toBeNull();
  });

  it("normalizes a clean ISO date to itself", () => {
    expect(normalizeDate("2026-07-26")).toBe("2026-07-26");
  });

  it("normalizes a human-readable date string", () => {
    expect(normalizeDate("July 26, 2026")).toBe("2026-07-26");
  });

  it("returns null for unparseable garbage rather than throwing", () => {
    expect(normalizeDate("not a date at all")).toBeNull();
  });
});

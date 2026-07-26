import { describe, it, expect } from "vitest";
import { chunk, truncate, uniqueBy, assertNever } from "./utils";

describe("chunk", () => {
  it("splits an array into chunks of the given size", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("returns an empty array for empty input", () => {
    expect(chunk([], 3)).toEqual([]);
  });

  it("returns one chunk when size >= length", () => {
    expect(chunk([1, 2], 10)).toEqual([[1, 2]]);
  });
});

describe("truncate", () => {
  it("leaves short text unchanged", () => {
    expect(truncate("hello", 100)).toBe("hello");
  });

  it("truncates long text and appends a marker", () => {
    const result = truncate("a".repeat(20), 5);
    expect(result.startsWith("aaaaa")).toBe(true);
    expect(result).toContain("truncated");
  });
});

describe("uniqueBy", () => {
  it("keeps the first occurrence for each key", () => {
    const items = [
      { id: "a", v: 1 },
      { id: "b", v: 2 },
      { id: "a", v: 3 },
    ];
    expect(uniqueBy(items, (i) => i.id)).toEqual([
      { id: "a", v: 1 },
      { id: "b", v: 2 },
    ]);
  });

  it("returns an empty array for empty input", () => {
    expect(uniqueBy([], (i: { id: string }) => i.id)).toEqual([]);
  });
});

describe("assertNever", () => {
  it("throws with the unexpected value in the message", () => {
    // @ts-expect-error -- deliberately passing a value to test the runtime guard
    expect(() => assertNever("unexpected")).toThrow(/unexpected/);
  });
});

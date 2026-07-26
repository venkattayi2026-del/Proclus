import { describe, it, expect } from "vitest";
import { matchCategory } from "./categoryMatch";

const options = [
  { id: "1", label: "Product launch" },
  { id: "2", label: "Pricing change" },
  { id: "3", label: "Partnership" },
  { id: "4", label: "Acquisition or merger" },
];

describe("matchCategory", () => {
  it("matches an exact label case-insensitively", () => {
    expect(matchCategory("pricing change", options)).toBe("2");
    expect(matchCategory("Partnership", options)).toBe("3");
  });

  it("matches a close paraphrase above the similarity threshold", () => {
    expect(matchCategory("Product Launch", options)).toBe("1");
  });

  it("returns null rather than guessing when nothing is close enough", () => {
    expect(matchCategory("Completely unrelated topic about weather", options)).toBeNull();
  });

  it("returns null for an empty guess", () => {
    expect(matchCategory("", options)).toBeNull();
  });

  it("returns null when there are no options to match against", () => {
    expect(matchCategory("Pricing change", [])).toBeNull();
  });
});

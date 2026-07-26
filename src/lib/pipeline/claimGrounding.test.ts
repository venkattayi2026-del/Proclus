import { describe, it, expect } from "vitest";
import { isQuoteGrounded } from "./claimGrounding";

const doc = `
Acme Corporation today announced the launch of Acme Cloud Pro, a new tier of its
flagship product aimed at enterprise customers. "This is our biggest release of the
year," said Jane Smith, VP of Product, in a statement. The new tier will be
available starting next month at a price of $49 per seat per month.
`;

describe("isQuoteGrounded", () => {
  it("treats a null quote as trivially grounded", () => {
    expect(isQuoteGrounded(null, doc)).toBe(true);
  });

  it("treats a very short quote as trivially grounded (too short to meaningfully check)", () => {
    expect(isQuoteGrounded("Acme", doc)).toBe(true);
  });

  it("grounds an exact verbatim quote", () => {
    expect(isQuoteGrounded("This is our biggest release of the year", doc)).toBe(true);
  });

  it("grounds a quote despite whitespace/case differences", () => {
    expect(isQuoteGrounded("this is our BIGGEST release   of the year", doc)).toBe(true);
  });

  it("rejects a fabricated quote that never appeared in the document", () => {
    expect(
      isQuoteGrounded(
        "We expect to triple revenue within eighteen months of this launch",
        doc
      )
    ).toBe(false);
  });

  it("rejects a quote about an unrelated topic entirely", () => {
    expect(isQuoteGrounded("The weather in Paris was unusually cold this spring", doc)).toBe(false);
  });
});

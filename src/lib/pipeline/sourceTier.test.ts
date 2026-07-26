import { describe, it, expect } from "vitest";
import { resolveSourceTier } from "./sourceTier";
import type { SourceTier } from "@/lib/ts-commons";

describe("resolveSourceTier", () => {
  const emptyRegistry = new Map<string, SourceTier>();

  it("classifies the entity's own exact domain as tier_1", () => {
    expect(
      resolveSourceTier("https://anthropic.com/news/launch", "https://anthropic.com", emptyRegistry)
    ).toBe("tier_1");
  });

  it("classifies a real subdomain of the entity's domain as tier_1", () => {
    expect(
      resolveSourceTier("https://news.anthropic.com/launch", "https://anthropic.com", emptyRegistry)
    ).toBe("tier_1");
  });

  // Regression test: resolveSourceTier used to compare domains with
  // `domain.endsWith(entityDomain)`, which is true for
  // "evil-anthropic.com".endsWith("anthropic.com") -- a lookalike domain
  // would have been wrongly granted tier_1 trust. Fixed to require an exact
  // match or a proper `.`-bounded subdomain.
  it("does NOT classify a lookalike domain (bare suffix match) as tier_1", () => {
    expect(
      resolveSourceTier("https://evil-anthropic.com/fake-news", "https://anthropic.com", emptyRegistry)
    ).not.toBe("tier_1");
  });

  it("does NOT classify an unrelated domain that happens to share a suffix as tier_1", () => {
    expect(
      resolveSourceTier("https://notanthropic.com/rumor", "https://anthropic.com", emptyRegistry)
    ).not.toBe("tier_1");
  });

  it("uses the registry's assigned tier for a known domain", () => {
    const registry = new Map<string, SourceTier>([["techcrunch.com", "tier_2"]]);
    expect(
      resolveSourceTier("https://techcrunch.com/2026/article", null, registry)
    ).toBe("tier_2");
  });

  it("defaults unknown domains to tier_3, not tier_2", () => {
    expect(resolveSourceTier("https://some-random-blog.example", null, emptyRegistry)).toBe("tier_3");
  });

  it("handles a malformed URL by defaulting to tier_3 rather than throwing", () => {
    expect(resolveSourceTier("not a url at all", "https://anthropic.com", emptyRegistry)).toBe("tier_3");
  });

  it("handles a missing entity website without throwing", () => {
    expect(resolveSourceTier("https://anthropic.com/news", undefined, emptyRegistry)).toBe("tier_3");
  });
});

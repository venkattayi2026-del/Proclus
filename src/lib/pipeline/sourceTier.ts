import type { SourceTier } from "@/lib/ts-commons";

function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * MVP source-credibility heuristic (requirements §22's tiers, simplified):
 * a document from the tracked entity's own domain is treated as primary/
 * authoritative (tier_1, e.g. their newsroom or product docs). A document
 * matching a curated `source_registry` entry uses that entry's assigned
 * tier. Anything else defaults to tier_3 (specialist/supporting) rather than
 * tier_2 -- conservative on purpose: an unrecognized domain shouldn't get
 * "highly credible secondary source" trust by default. Known gap tracked in
 * process.md: a source-registry admin UI to curate tier_2/tier_4
 * classifications for specific outlets is the natural next increment.
 */
export function resolveSourceTier(
  url: string,
  entityWebsite: string | null | undefined,
  registryTierByDomain: Map<string, SourceTier>
): SourceTier {
  const domain = hostnameOf(url);
  if (!domain) return "tier_3";

  if (entityWebsite) {
    const entityDomain = hostnameOf(entityWebsite);
    // Exact match or a proper subdomain (news.anthropic.com) -- NOT a bare
    // suffix match, which would let "evil-anthropic.com" masquerade as
    // "anthropic.com" and be wrongly granted tier_1 (the entity's own
    // authoritative source) trust.
    if (entityDomain && (domain === entityDomain || domain.endsWith(`.${entityDomain}`))) {
      return "tier_1";
    }
  }

  const registryTier = registryTierByDomain.get(domain);
  if (registryTier) return registryTier;

  return "tier_3";
}

import type { SearchProvider, SearchOptions, SearchResultItem } from "./types";
import { tavilyProvider } from "./tavily";

export * from "./types";

const providers: Record<string, SearchProvider> = {
  tavily: tavilyProvider,
  // Add Brave/SerpAPI/SearXNG here later -- same SearchProvider shape, one new
  // file, one new entry. See SETUP_GUIDE.md section 2's "swap later" notes.
};

export function getSearchProvider(): SearchProvider {
  const key = process.env.SEARCH_PROVIDER ?? "tavily";
  const provider = providers[key];
  if (!provider) {
    throw new Error(
      `Unknown SEARCH_PROVIDER "${key}". Available: ${Object.keys(providers).join(", ")}`
    );
  }
  return provider;
}

export async function search(
  query: string,
  options?: SearchOptions
): Promise<SearchResultItem[]> {
  return getSearchProvider().search(query, options);
}

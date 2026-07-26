import type { SearchProvider, SearchResultItem, SearchOptions } from "./types";

interface TavilyResultRaw {
  title: string;
  url: string;
  content?: string;
  raw_content?: string;
  published_date?: string;
}

export const tavilyProvider: SearchProvider = {
  name: "tavily",
  async search(query: string, options: SearchOptions = {}): Promise<SearchResultItem[]> {
    if (!process.env.TAVILY_API_KEY) {
      throw new Error("TAVILY_API_KEY is not set. See SETUP_GUIDE.md section 2.");
    }

    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: process.env.TAVILY_API_KEY,
        query,
        max_results: options.maxResults ?? 10,
        include_domains: options.domains,
        exclude_domains: options.excludeDomains,
        include_raw_content: true,
        search_depth: "advanced",
      }),
    });

    if (!res.ok) {
      throw new Error(`Tavily search failed (${res.status}): ${await res.text()}`);
    }

    const json = (await res.json()) as { results?: TavilyResultRaw[] };
    return (json.results ?? []).map((r) => ({
      title: r.title,
      url: r.url,
      snippet: r.content,
      publishedDate: r.published_date,
      rawContent: r.raw_content,
    }));
  },
};

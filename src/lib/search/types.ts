export interface SearchResultItem {
  title: string;
  url: string;
  snippet?: string;
  publishedDate?: string;
  /** Some providers (Tavily) return already-extracted page content inline. */
  rawContent?: string;
}

export interface SearchOptions {
  maxResults?: number;
  /** Restrict results to these domains -- used when searching a specific approved source. */
  domains?: string[];
  excludeDomains?: string[];
}

export interface SearchProvider {
  name: string;
  search(query: string, options?: SearchOptions): Promise<SearchResultItem[]>;
}

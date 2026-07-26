import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import { PDFParse } from "pdf-parse";
import { assertSafeToFetch } from "./ssrfGuard";

export interface ExtractedDocument {
  title: string | null;
  text: string;
  contentType: "html" | "pdf";
}

// Requirements §27: file-size limits are part of the MVP's controlled-crawl
// rules. 15MB comfortably covers investor-deck PDFs and long transcripts
// without letting one document dominate a research run's time/cost budget.
const MAX_BYTES = 15 * 1024 * 1024;

/** PRD FR-019's retrieval-status taxonomy, minus "excluded" (that's a
 * pre-fetch domain-rule decision, not an outcome of attempting a fetch). */
export type RetrievalStatus = "blocked" | "paywalled" | "unavailable" | "unsupported" | "failed";

export class DocumentFetchError extends Error {
  retrievalStatus: RetrievalStatus;
  constructor(message: string, retrievalStatus: RetrievalStatus = "failed") {
    super(message);
    this.retrievalStatus = retrievalStatus;
  }
}

function classifyHttpStatus(status: number): RetrievalStatus {
  if (status === 401 || status === 403) return "blocked";
  if (status === 402) return "paywalled";
  if (status === 404 || status === 410) return "unavailable";
  return "failed";
}

/** Best-effort classification for callers catching a thrown error of
 * unknown origin (e.g. the SSRF guard, which throws a plain Error). */
export function classifyFetchError(err: unknown): RetrievalStatus {
  if (err instanceof DocumentFetchError) return err.retrievalStatus;
  return "unavailable";
}

const MAX_REDIRECTS = 5;

/**
 * Follows redirects manually (rather than `redirect: "follow"`) so each hop
 * is re-validated by the SSRF guard -- a page could otherwise pass the
 * initial check and then redirect to an internal address, bypassing it
 * entirely.
 */
async function fetchFollowingRedirects(url: string, depth = 0): Promise<Response> {
  assertSafeToFetch(url);

  const res = await fetch(url, {
    headers: {
      "User-Agent": "CompetitiveIntelligenceAgent/0.1 (+research bot; respects robots.txt intent)",
    },
    redirect: "manual",
  });

  const isRedirect = res.status >= 300 && res.status < 400;
  if (isRedirect) {
    const location = res.headers.get("location");
    if (!location) return res;
    if (depth >= MAX_REDIRECTS) {
      throw new DocumentFetchError(`Too many redirects fetching ${url}`, "failed");
    }
    const nextUrl = new URL(location, url).toString();
    return fetchFollowingRedirects(nextUrl, depth + 1);
  }

  return res;
}

/**
 * Fetches a URL and extracts readable text -- HTML via Readability (same
 * technique browsers' reader-mode uses, strips nav/ads/boilerplate), PDFs via
 * pdf-parse. Callers MUST treat the returned text as untrusted content when
 * building prompts -- wrap it with `untrustedContentBlock` from lib/llm.
 */
export async function fetchAndExtract(url: string): Promise<ExtractedDocument> {
  const res = await fetchFollowingRedirects(url);

  if (!res.ok) {
    throw new DocumentFetchError(
      `Fetch failed (${res.status} ${res.statusText}) for ${url}`,
      classifyHttpStatus(res.status)
    );
  }

  const contentLength = Number(res.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BYTES) {
    throw new DocumentFetchError(`Document exceeds size limit (${contentLength} bytes): ${url}`, "unsupported");
  }

  const contentType = res.headers.get("content-type") ?? "";
  const isPdf = contentType.includes("application/pdf") || url.toLowerCase().endsWith(".pdf");

  if (isPdf) {
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength > MAX_BYTES) {
      throw new DocumentFetchError(`PDF exceeds size limit (${buffer.byteLength} bytes): ${url}`, "unsupported");
    }
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      return { title: null, text: result.text, contentType: "pdf" };
    } finally {
      await parser.destroy();
    }
  }

  const html = await res.text();
  if (html.length > MAX_BYTES) {
    throw new DocumentFetchError(`Document exceeds size limit (${html.length} bytes): ${url}`, "unsupported");
  }

  const dom = new JSDOM(html, { url });
  const article = new Readability(dom.window.document).parse();
  if (article?.textContent) {
    return { title: article.title ?? null, text: article.textContent.trim(), contentType: "html" };
  }

  // Readability declines to parse non-article pages (listing pages, etc.) --
  // fall back to raw body text rather than failing the whole document.
  const fallbackText = dom.window.document.body?.textContent?.replace(/\s+/g, " ").trim() ?? "";
  return {
    title: dom.window.document.title || null,
    text: fallbackText,
    contentType: "html",
  };
}

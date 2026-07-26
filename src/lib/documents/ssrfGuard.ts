/**
 * Basic SSRF defense for `fetchAndExtract`: this pipeline fetches URLs that
 * came back from a third-party search API, which is untrusted input by
 * definition. Without this, a search result (or a redirect target on a page
 * we fetch) pointing at an internal address or a cloud metadata endpoint
 * would be fetched by the server exactly like any public page.
 *
 * This covers the common/cheap cases (literal private/loopback/link-local IPs,
 * localhost, cloud metadata hosts, non-http(s) schemes). It does NOT protect
 * against DNS rebinding (a public hostname that resolves to a private IP at
 * request time) -- that needs resolve-then-connect-to-resolved-IP, which is
 * more involved with the platform fetch API. Flagged as a follow-up hardening
 * step in process.md if this moves beyond prototype/pilot use.
 */
export function assertSafeToFetch(rawUrl: string): void {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`Refusing to fetch: not a valid URL (${rawUrl})`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Refusing to fetch: unsupported protocol (${url.protocol})`);
  }

  const hostname = url.hostname.toLowerCase();

  const blockedHostnames = new Set(["localhost", "metadata.google.internal"]);
  if (blockedHostnames.has(hostname) || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    throw new Error(`Refusing to fetch: blocked host (${hostname})`);
  }

  if (isPrivateOrReservedIpLiteral(hostname)) {
    throw new Error(`Refusing to fetch: private/reserved IP address (${hostname})`);
  }
}

function isPrivateOrReservedIpLiteral(hostname: string): boolean {
  // IPv4 literal check.
  const ipv4 = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127) return true; // loopback
    if (a === 10) return true; // private
    if (a === 172 && b >= 16 && b <= 31) return true; // private
    if (a === 192 && b === 168) return true; // private
    if (a === 169 && b === 254) return true; // link-local incl. cloud metadata (169.254.169.254)
    if (a === 0) return true; // "this network"
    return false;
  }

  // IPv6 loopback / unique-local / link-local literals. Node's URL.hostname
  // keeps the brackets for IPv6 (e.g. "[::1]"), unlike a bare IPv6 string --
  // strip them before comparing, or every one of these checks silently never
  // matches.
  const ipv6 = hostname.replace(/^\[|\]$/g, "");
  if (ipv6 === "::1" || ipv6.startsWith("fe80:") || ipv6.startsWith("fc") || ipv6.startsWith("fd")) {
    return true;
  }

  return false;
}

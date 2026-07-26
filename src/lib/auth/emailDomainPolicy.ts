/**
 * Optional org-domain allowlist for both sign-in paths (Google OAuth and the
 * Credentials fallback). Unset by default -- this is a company-internal tool,
 * and leaving self-registration wide open to any email on the public internet
 * isn't a sensible default once real deployment starts. Set
 * ALLOWED_EMAIL_DOMAINS (comma-separated, e.g. "acme.com,acme.io") to
 * restrict it; leaving it unset keeps current prototype behavior (anyone can
 * sign up) so this doesn't block local development.
 */
export function isEmailDomainAllowed(email: string | null | undefined): boolean {
  const allowedDomains = process.env.ALLOWED_EMAIL_DOMAINS?.split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

  if (!allowedDomains || allowedDomains.length === 0) return true;
  if (!email) return false;

  const domain = email.toLowerCase().split("@")[1];
  return Boolean(domain && allowedDomains.includes(domain));
}

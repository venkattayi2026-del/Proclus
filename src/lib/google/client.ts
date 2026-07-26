import { google } from "googleapis";
import { eq, and } from "drizzle-orm";
import { db } from "@/lib/db";
import { accounts } from "@/lib/db/schema";

export type GoogleAuthClient = InstanceType<typeof google.auth.OAuth2>;

export interface GoogleClientResult {
  auth: GoogleAuthClient;
  hasGmailScope: boolean;
  hasCalendarScope: boolean;
}

/**
 * Builds an authenticated Google API client for a user from the OAuth tokens
 * Auth.js's Drizzle adapter already stored in `account` on sign-in (see
 * src/auth.ts's Google provider config for the requested scopes). Registers
 * a `tokens` listener so a refreshed access token is persisted back --
 * without this, every call after the first ~hour would silently start
 * failing once the initial access token expires.
 */
export async function getGoogleClient(userId: string): Promise<GoogleClientResult | null> {
  const account = await db.query.accounts.findFirst({
    where: and(eq(accounts.userId, userId), eq(accounts.provider, "google")),
  });
  if (!account) return null;
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return null;

  const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );
  oauth2Client.setCredentials({
    access_token: account.access_token ?? undefined,
    refresh_token: account.refresh_token ?? undefined,
    expiry_date: account.expires_at ? account.expires_at * 1000 : undefined,
  });

  oauth2Client.on("tokens", (tokens) => {
    void db
      .update(accounts)
      .set({
        access_token: tokens.access_token ?? account.access_token,
        expires_at: tokens.expiry_date
          ? Math.floor(tokens.expiry_date / 1000)
          : account.expires_at,
      })
      .where(
        and(eq(accounts.provider, "google"), eq(accounts.providerAccountId, account.providerAccountId))
      );
  });

  const scope = account.scope ?? "";
  return {
    auth: oauth2Client,
    hasGmailScope: scope.includes("gmail.send"),
    hasCalendarScope: scope.includes("calendar.events"),
  };
}

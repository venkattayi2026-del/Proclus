import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users, accounts, sessions, verificationTokens } from "@/lib/db/schema";
import { verifyPassword } from "@/lib/auth/password";
import { assignDefaultRoleIfNone, getPermissionKeysForRoles } from "@/lib/auth/permissions";
import { isEmailDomainAllowed } from "@/lib/auth/emailDomainPolicy";

// Least-privilege Google scopes: gmail.send (draft/send on the user's behalf, NOT
// full mailbox read) and calendar.events (create/manage events, NOT full calendar
// read). See SETUP_GUIDE.md section 4 and process.md's governance decisions.
const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar.events",
].join(" ");

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: DrizzleAdapter(db, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  }),
  // JWT sessions are required because the Credentials provider (the no-Google
  // fallback) can't use the adapter's database session strategy. OAuth
  // access/refresh tokens still land in the `accounts` table regardless of
  // session strategy -- that's what the Gmail/Calendar integration reads.
  session: { strategy: "jwt" },
  providers: [
    Google({
      // Explicit, not relying on Auth.js's default AUTH_GOOGLE_ID/AUTH_GOOGLE_SECRET
      // env var names -- this project's documented names (SETUP_GUIDE.md section 4,
      // .env.example) are GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET, which Auth.js does
      // NOT pick up automatically. Without this, the provider silently sends an
      // empty client_id and Google's authorization endpoint returns
      // "Error 401: invalid_client".
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: {
        params: {
          scope: GOOGLE_SCOPES,
          access_type: "offline",
          // Forces the consent screen (and a fresh refresh_token) on every
          // sign-in. Deliberate for a prototype -- guarantees we always have a
          // refresh token to work with rather than only on first-ever login.
          prompt: "consent",
        },
      },
    }),
    Credentials({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (credentials) => {
        const email = credentials?.email as string | undefined;
        const password = credentials?.password as string | undefined;
        if (!email || !password) return null;

        const user = await db.query.users.findFirst({ where: eq(users.email, email) });
        if (!user?.password) return null; // no password set = Google-only account

        const valid = await verifyPassword(password, user.password);
        if (!valid) return null;

        return { id: user.id, email: user.email, name: user.name, image: user.image };
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account }) {
      // Only gate the OAuth path here -- Credentials sign-in only ever
      // succeeds for an account that already passed this check at
      // registration time (see src/app/register/actions.ts).
      if (account?.provider === "google" && !isEmailDomainAllowed(user.email)) {
        return false;
      }
      return true;
    },
    async jwt({ token, user }) {
      if (user?.id) {
        token.id = user.id;
        // Returns the user's existing roles, or assigns+returns the default
        // (system_owner for the very first user, viewer otherwise) if they
        // have none yet -- see permissions.ts for the bootstrap rationale.
        const roleKeys = await assignDefaultRoleIfNone(user.id);
        token.roles = roleKeys;
        token.permissions = await getPermissionKeysForRoles(roleKeys);
      }
      return token;
    },
    async session({ session, token }) {
      if (token.id) session.user.id = token.id;
      session.user.roles = token.roles ?? [];
      session.user.permissions = token.permissions ?? [];
      return session;
    },
    // Gate for middleware.ts: this is an internal tool, not a public site, so
    // every route requires a session except the ones middleware's matcher
    // already excludes (login page, auth API, static assets).
    authorized({ auth: sessionAuth }) {
      return !!sessionAuth?.user;
    },
  },
  pages: {
    signIn: "/login",
  },
});

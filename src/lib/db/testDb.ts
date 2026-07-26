/**
 * Test-only. NEVER imported by production code -- a real (WASM-compiled)
 * Postgres engine running in-process, so integration tests exercise the
 * actual generated SQL migrations (enums, foreign keys, jsonb, everything)
 * rather than a hand-waved mock. This is what makes it possible to test
 * database-backed logic (seeding, role bootstrap, the pipeline) without
 * Docker or a live Neon connection.
 *
 * Usage in a test file:
 *   vi.mock("@/lib/db", async () => {
 *     const { getSharedTestDb } = await import("@/lib/db/testDb");
 *     const { db } = await getSharedTestDb();
 *     return { db };
 *   });
 */
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

async function buildTestDb() {
  const client = new PGlite();
  const db = drizzle(client, { schema });

  const migrationsDir = path.resolve(process.cwd(), "drizzle");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const sqlText = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
    // drizzle-kit separates statements with this marker rather than relying
    // on semicolon-splitting (which would break on semicolons inside a
    // statement, e.g. within a default value).
    const statements = sqlText.split("--> statement-breakpoint");
    for (const statement of statements) {
      const trimmed = statement.trim();
      if (trimmed) await client.exec(trimmed);
    }
  }

  return { db, client };
}

let cached: ReturnType<typeof buildTestDb> | null = null;

/** Memoized per test-file module registry (vitest isolates modules per file
 * by default), so each test file gets one fresh database, shared across the
 * tests within that file. */
export function getSharedTestDb() {
  if (!cached) cached = buildTestDb();
  return cached;
}

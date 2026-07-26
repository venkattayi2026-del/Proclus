/**
 * Non-interactive migration runner -- applies the generated SQL files in
 * `drizzle/` in order, tracked via drizzle's own `__drizzle_migrations`
 * table. This is what CI/automated deploys should use; `db:push`'s live
 * schema diffing needs a TTY to confirm ambiguous changes and will fail
 * outside an interactive terminal.
 *
 * Run with: npm run db:migrate
 * (env vars loaded via `tsx --env-file=.env.local` in package.json -- see
 * seed.ts's comment for why an in-file dotenv call is the wrong approach.)
 */
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { migrate } from "drizzle-orm/neon-http/migrator";

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set. See SETUP_GUIDE.md section 3.");
  }
  const sql = neon(process.env.DATABASE_URL);
  const db = drizzle(sql);
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("Migrations applied.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

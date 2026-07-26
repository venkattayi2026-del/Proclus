/**
 * Idempotent seed script -- safe to re-run. Populates the configurable-but-needs-
 * sane-defaults data: the five roles from the requirements doc (§73), the
 * permission matrix behind them, and the default finding taxonomy (§33).
 *
 * Run with: npm run db:seed
 *
 * Env vars are loaded via `tsx --env-file=.env.local` (see package.json),
 * not an in-file dotenv call -- ES module imports are hoisted, so a
 * `config()` call written before `import { db } from "./index"` still runs
 * AFTER index.ts has already evaluated (and read `process.env.DATABASE_URL`
 * while loading its module graph). `--env-file` sets the process environment
 * before any module code runs at all, sidestepping that entirely.
 */
import { pathToFileURL } from "node:url";
import { db } from "./index";
import { roles, permissions, rolePermissions, categories } from "./schema";

const PERMISSIONS = [
  { key: "reports.view", label: "View approved reports" },
  { key: "research.run", label: "Run research" },
  { key: "findings.review", label: "Review findings" },
  { key: "findings.edit", label: "Edit findings/summaries" },
  { key: "reports.create", label: "Create reports" },
  { key: "reports.approve", label: "Approve or reject reports" },
  { key: "distribution.authorize", label: "Authorize report distribution/sending" },
  { key: "users.manage", label: "Manage users and role assignments" },
  { key: "sources.manage", label: "Manage the approved source registry" },
  { key: "taxonomy.manage", label: "Manage the category taxonomy" },
  { key: "templates.manage", label: "Configure report templates" },
  { key: "audit.view", label: "View the audit log" },
  { key: "governance.oversee", label: "Oversee governance, security, cost, performance" },
] as const;

const ROLES: { key: string; label: string; description: string; permissionKeys: string[] }[] = [
  {
    key: "viewer",
    label: "Viewer",
    description: "Reads approved reports only.",
    permissionKeys: ["reports.view"],
  },
  {
    key: "analyst",
    label: "Analyst",
    description: "Runs research, reviews findings, edits summaries, creates reports.",
    permissionKeys: [
      "reports.view",
      "research.run",
      "findings.review",
      "findings.edit",
      "reports.create",
    ],
  },
  {
    key: "approver",
    label: "Approver",
    description: "Approves or rejects reports and authorizes distribution.",
    permissionKeys: ["reports.view", "reports.approve", "distribution.authorize"],
  },
  {
    key: "administrator",
    label: "Administrator",
    description: "Manages users, source lists, taxonomies, templates; reviews audit logs.",
    permissionKeys: [
      "reports.view",
      "users.manage",
      "sources.manage",
      "taxonomy.manage",
      "templates.manage",
      "audit.view",
    ],
  },
  {
    key: "system_owner",
    label: "System owner",
    description: "Oversees governance, security, performance, and cost. Full access.",
    permissionKeys: PERMISSIONS.map((p) => p.key),
  },
];

const DEFAULT_CATEGORIES = [
  "Product launch",
  "Product update",
  "Product discontinuation",
  "Pricing change",
  "New feature or capability",
  "Technology development",
  "Partnership",
  "Acquisition or merger",
  "Investment or funding",
  "Market entry",
  "Geographic expansion",
  "Customer announcement",
  "Distribution-channel change",
  "Manufacturing development",
  "Supply-chain development",
  "Regulatory development",
  "Legal development",
  "Leadership change",
  "Workforce change",
  "Financial performance",
  "Sustainability development",
  "Patent or intellectual-property development",
  "Strategic repositioning",
  "Research and development",
  "Sales or marketing initiative",
];

function slugify(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

/** Exported separately from the CLI entrypoint below so tests can call this
 * directly against a test database without going through `process.exit()`. */
export async function seedDatabase(): Promise<void> {
  console.log("Seeding permissions...");
  for (const p of PERMISSIONS) {
    await db.insert(permissions).values(p).onConflictDoNothing({ target: permissions.key });
  }

  console.log("Seeding roles...");
  for (const r of ROLES) {
    await db
      .insert(roles)
      .values({ key: r.key, label: r.label, description: r.description, isSystemRole: true })
      .onConflictDoNothing({ target: roles.key });
  }

  console.log("Wiring role -> permission grants...");
  const allRoles = await db.select().from(roles);
  const allPermissions = await db.select().from(permissions);
  for (const r of ROLES) {
    const roleRow = allRoles.find((row) => row.key === r.key);
    if (!roleRow) continue;
    for (const permKey of r.permissionKeys) {
      const permRow = allPermissions.find((row) => row.key === permKey);
      if (!permRow) continue;
      await db
        .insert(rolePermissions)
        .values({ roleId: roleRow.id, permissionId: permRow.id })
        .onConflictDoNothing();
    }
  }

  console.log("Seeding default category taxonomy...");
  for (const label of DEFAULT_CATEGORIES) {
    await db
      .insert(categories)
      .values({ key: slugify(label), label })
      .onConflictDoNothing({ target: categories.key });
  }

  console.log("Seed complete.");
}

// Only run as a CLI script (`npm run db:seed`), not when imported by tests.
// Compares via pathToFileURL rather than a plain `file://${...}` string
// concatenation -- the naive version breaks on Windows (backslashes, drive
// letters, and missing percent-encoding all make the strings never match),
// which silently no-op'd this entire script until caught by an actual run.
const isMainModule = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
if (isMainModule) {
  seedDatabase()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

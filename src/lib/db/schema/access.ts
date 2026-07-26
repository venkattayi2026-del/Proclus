import { pgTable, text, timestamp, primaryKey, boolean } from "drizzle-orm/pg-core";
import { users } from "./auth";

/**
 * Roles and permissions are DATA, not hardcoded enums/constants in application code.
 * This is what "configurable RBAC" means here: an administrator can rename a role,
 * add a permission, or change which permissions a role grants, without a deploy.
 *
 * Seeded defaults match the five roles in the requirements doc (Viewer / Analyst /
 * Approver / Administrator / System owner) -- see src/lib/db/seed.ts.
 */
export const roles = pgTable("role", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  key: text("key").notNull().unique(), // e.g. "analyst" -- stable, code may reference this
  label: text("label").notNull(), // e.g. "Analyst" -- display name, editable
  description: text("description"),
  isSystemRole: boolean("is_system_role").notNull().default(false), // seeded roles; guard against deletion
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const permissions = pgTable("permission", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  key: text("key").notNull().unique(), // e.g. "research.run", "reports.approve"
  label: text("label").notNull(),
  description: text("description"),
});

export const rolePermissions = pgTable(
  "role_permission",
  {
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: text("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })]
);

export const userRoles = pgTable(
  "user_role",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] })]
);

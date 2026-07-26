import { describe, it, expect, vi, beforeAll } from "vitest";

vi.mock("@/lib/db", async () => {
  const { getSharedTestDb } = await import("@/lib/db/testDb");
  const { db } = await getSharedTestDb();
  return { db };
});

import { db } from "@/lib/db";
import { roles, permissions, rolePermissions, categories, users } from "@/lib/db/schema";
import { seedDatabase } from "@/lib/db/seed";
import { assignDefaultRoleIfNone, getUserRoleKeys, getPermissionKeysForRoles } from "@/lib/auth/permissions";
import { eq } from "drizzle-orm";

describe("seedDatabase", () => {
  beforeAll(async () => {
    await seedDatabase();
  });

  it("creates all five roles from the requirements doc", async () => {
    const rows = await db.select().from(roles);
    const keys = rows.map((r) => r.key).sort();
    expect(keys).toEqual(["administrator", "analyst", "approver", "system_owner", "viewer"]);
  });

  it("creates the full permission set", async () => {
    const rows = await db.select().from(permissions);
    expect(rows.length).toBe(13);
  });

  it("grants system_owner every permission", async () => {
    const [systemOwner] = await db.select().from(roles).where(eq(roles.key, "system_owner"));
    const grants = await db
      .select()
      .from(rolePermissions)
      .where(eq(rolePermissions.roleId, systemOwner.id));
    const allPermissions = await db.select().from(permissions);
    expect(grants.length).toBe(allPermissions.length);
  });

  it("grants viewer only reports.view", async () => {
    const permissionKeys = await getPermissionKeysForRoles(["viewer"]);
    expect(permissionKeys).toEqual(["reports.view"]);
  });

  it("seeds the default 25-category taxonomy", async () => {
    const rows = await db.select().from(categories);
    expect(rows.length).toBe(25);
    expect(rows.some((c) => c.key === "product_launch")).toBe(true);
  });

  it("is idempotent -- running it twice does not duplicate rows", async () => {
    await seedDatabase();
    const rows = await db.select().from(roles);
    expect(rows.length).toBe(5);
  });
});

describe("assignDefaultRoleIfNone (first-user-becomes-owner bootstrap)", () => {
  it("assigns system_owner to the very first user created", async () => {
    const [firstUser] = await db
      .insert(users)
      .values({ email: "first-user@example.com" })
      .returning();

    const roleKeys = await assignDefaultRoleIfNone(firstUser.id);
    expect(roleKeys).toEqual(["system_owner"]);

    const stored = await getUserRoleKeys(firstUser.id);
    expect(stored).toEqual(["system_owner"]);
  });

  it("assigns viewer (least privilege) to every subsequent user", async () => {
    const [secondUser] = await db
      .insert(users)
      .values({ email: "second-user@example.com" })
      .returning();

    const roleKeys = await assignDefaultRoleIfNone(secondUser.id);
    expect(roleKeys).toEqual(["viewer"]);
  });

  it("does not reassign or duplicate a role for a user who already has one", async () => {
    const [user] = await db.insert(users).values({ email: "third-user@example.com" }).returning();

    const first = await assignDefaultRoleIfNone(user.id);
    const second = await assignDefaultRoleIfNone(user.id);
    expect(first).toEqual(second);

    const stored = await getUserRoleKeys(user.id);
    expect(stored.length).toBe(1);
  });
});

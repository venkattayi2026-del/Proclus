import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { users, roles, permissions, rolePermissions, userRoles } from "@/lib/db/schema";

/**
 * Roles/permissions are resolved from the database (not hardcoded), per the
 * "configurable RBAC" decision in process.md. This module is the ONLY place
 * that resolves them -- server actions and route handlers call `hasPermission`,
 * they never query role tables directly.
 */

export async function getUserRoleKeys(userId: string): Promise<string[]> {
  const rows = await db
    .select({ key: roles.key })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, userId));
  return rows.map((r) => r.key);
}

export async function getPermissionKeysForRoles(roleKeys: string[]): Promise<string[]> {
  if (roleKeys.length === 0) return [];
  const rows = await db
    .select({ key: permissions.key })
    .from(rolePermissions)
    .innerJoin(roles, eq(rolePermissions.roleId, roles.id))
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(inArray(roles.key, roleKeys));
  return Array.from(new Set(rows.map((r) => r.key)));
}

/**
 * First-user-is-owner bootstrap: a brand new deployment has no administrator to
 * grant roles, so the very first account to sign in becomes "system_owner" and
 * every account after that starts as "viewer" (least privilege) until an
 * administrator promotes them. Standard pattern for self-hosted single-tenant
 * tools; documented here because it's a security-relevant default, not an
 * accident.
 */
export async function assignDefaultRoleIfNone(userId: string): Promise<string[]> {
  const existing = await getUserRoleKeys(userId);
  if (existing.length > 0) return existing;

  const allUsers = await db.select({ id: users.id }).from(users);
  const isFirstUser = allUsers.length <= 1;
  const defaultRoleKey = isFirstUser ? "system_owner" : "viewer";

  const role = await db.query.roles.findFirst({ where: eq(roles.key, defaultRoleKey) });
  if (!role) {
    // Seed hasn't run yet -- fail safe to no roles rather than guessing.
    console.error(
      `assignDefaultRoleIfNone: role "${defaultRoleKey}" not found. Did you run "npm run db:seed"?`
    );
    return [];
  }

  await db.insert(userRoles).values({ userId, roleId: role.id }).onConflictDoNothing();
  return [defaultRoleKey];
}

export type SessionLike = {
  user?: { permissions?: string[] } | null;
} | null;

export function hasPermission(session: SessionLike, permissionKey: string): boolean {
  return session?.user?.permissions?.includes(permissionKey) ?? false;
}

export class PermissionError extends Error {
  constructor(permissionKey: string) {
    super(`Missing required permission: ${permissionKey}`);
    this.name = "PermissionError";
  }
}

export function requirePermission(session: SessionLike, permissionKey: string): void {
  if (!hasPermission(session, permissionKey)) {
    throw new PermissionError(permissionKey);
  }
}

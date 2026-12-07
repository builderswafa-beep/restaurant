/**
 * Permission keys. Must match rows in public.permissions (see migration 0002).
 * tests/unit/permissions.test.ts asserts the two stay in sync.
 */
export const PERMISSIONS = [
  "dashboard.view",
  "orders.view",
  "orders.manage",
  "kitchen.view",
  "kitchen.update",
  "tables.view",
  "tables.manage",
  "tables.sessions",
  "service.handle",
  "menu.view",
  "menu.manage",
  "menu.publish",
  "menu.availability",
  "billing.view",
  "billing.manage",
  "billing.discount",
  "billing.approve_discount",
  "billing.refund",
  "cash.manage",
  "reservations.view",
  "reservations.manage",
  "inventory.view",
  "inventory.manage",
  "purchasing.manage",
  "customers.view",
  "customers.manage",
  "staff.view",
  "staff.manage",
  "roles.manage",
  "branches.manage",
  "settings.manage",
  "analytics.view",
  "reports.export",
  "feedback.view",
  "audit.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

export type MembershipGrant = {
  branchId: string | null;
  isOwner: boolean;
  permissions: ReadonlySet<string>;
};

/**
 * Mirrors app.has_permission() for UI decisions. The database remains the
 * source of truth: hiding a button is never the only protection.
 */
export function hasPermission(
  grants: readonly MembershipGrant[],
  permission: Permission,
  branchId?: string | null,
): boolean {
  return grants.some(
    (g) =>
      (branchId == null || g.branchId === null || g.branchId === branchId) &&
      (g.isOwner || g.permissions.has(permission)),
  );
}

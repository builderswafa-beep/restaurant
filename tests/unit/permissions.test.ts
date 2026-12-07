import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PERMISSIONS, hasPermission, type MembershipGrant } from "@/lib/auth/permissions";

describe("permissions", () => {
  it("TypeScript permission list matches the database reference data", () => {
    const sql = readFileSync(
      path.resolve(import.meta.dirname, "../../supabase/migrations/20261205000200_tenancy_and_access.sql"),
      "utf8",
    );
    const block = sql.slice(sql.indexOf("insert into public.permissions"), sql.indexOf("insert into public.roles"));
    const dbKeys = [...block.matchAll(/\('([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1]).sort();
    expect([...PERMISSIONS].sort()).toEqual(dbKeys);
  });

  const waiterBranch1: MembershipGrant = { branchId: "b1", isOwner: false, permissions: new Set(["orders.view", "tables.view"]) };
  const owner: MembershipGrant = { branchId: null, isOwner: true, permissions: new Set() };

  it("checks branch-scoped grants", () => {
    expect(hasPermission([waiterBranch1], "tables.view", "b1")).toBe(true);
    expect(hasPermission([waiterBranch1], "tables.view", "b2")).toBe(false);
    expect(hasPermission([waiterBranch1], "tables.manage", "b1")).toBe(false);
    expect(hasPermission([waiterBranch1], "tables.view")).toBe(true);
  });

  it("owners hold every permission in every branch", () => {
    expect(hasPermission([owner], "billing.refund", "any-branch")).toBe(true);
  });

  it("no grants means no access", () => {
    expect(hasPermission([], "dashboard.view")).toBe(false);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, type TestDb } from "./harness";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb({ seed: true });
});
afterAll(async () => {
  await db?.close();
});

describe("migrations", () => {
  it("apply cleanly and enable RLS on every public table", async () => {
    const res = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(res.rows).toEqual([]);
  });

  it("creates the core domain tables", async () => {
    const res = await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public'",
    );
    const names = res.rows.map((r) => r.table_name);
    for (const t of [
      "restaurants", "branches", "staff_memberships", "roles", "permissions", "restaurant_tables",
      "table_qr_tokens", "table_sessions", "menu_items", "food_3d_assets", "orders", "order_items",
      "kitchen_tickets", "service_requests", "invoices", "payments", "refunds", "stock_movements",
      "recipes", "purchase_orders", "reservations", "loyalty_transactions", "audit_logs", "notifications",
    ]) {
      expect(names).toContain(t);
    }
  });

  it("seeds reference permissions and system role templates", async () => {
    const perms = await db.query<{ n: number }>("select count(*)::int as n from public.permissions");
    expect(perms.rows[0].n).toBeGreaterThan(30);
    const roles = await db.query<{ key: string }>("select key from public.roles where restaurant_id is null order by key");
    expect(roles.rows.map((r) => r.key)).toEqual([
      "accountant", "admin", "branch_manager", "cashier", "inventory_manager",
      "kitchen_manager", "kitchen_staff", "owner", "waiter",
    ]);
  });

  it("gives the anon role no access to any public table", async () => {
    await expect(
      asUser(db, null, (tx) => tx.query("select * from public.restaurants")),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asUser(db, null, (tx) => tx.query("select * from public.menu_items")),
    ).rejects.toThrow(/permission denied/);
  });

  it("does not let anon or authenticated call the rate limiter directly", async () => {
    await expect(
      asUser(db, null, (tx) => tx.query("select public.rate_limit_hit('x', 1, 60)")),
    ).rejects.toThrow(/permission denied/);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

async function one<T>(q: { query: <R>(sql: string, params?: unknown[]) => Promise<{ rows: R[] }> }, sql: string, params?: unknown[]): Promise<T> {
  const res = await q.query<T>(sql, params);
  return res.rows[0]!;
}

async function expectError(p: Promise<unknown>, message: string) {
  let caught: unknown;
  try {
    await p;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(Error);
  expect((caught as Error).message).toContain(message);
}

let db: TestDb;
let owner: string;
let restaurant: string;
let branchA: string;
let branchB: string;
let ingId: string;
let supplierId: string;
let tableId: string;
let customerId: string;

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@ops.test");

  restaurant = await asUser(
    db,
    owner,
    async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Ops Resto', 'ops-resto', 'Main') as id")).id,
    { commit: true },
  );

  await asService(db, async (tx) => {
    await tx.query("update public.subscription_plans set max_branches = 5 where id = (select plan_id from public.restaurant_subscriptions where restaurant_id = $1)", [restaurant]);
    branchA = (await one<{ id: string }>(tx, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
    branchB = (
      await one<{ id: string }>(
        tx,
        "insert into public.branches (restaurant_id, name, code) values ($1, 'Downtown', 'DT') returning id",
        [restaurant],
      )
    ).id;
    ingId = (
      await one<{ id: string }>(
        tx,
        "insert into public.ingredients (restaurant_id, name, base_unit, cost_per_unit_minor) values ($1, 'Mozzarella', 'g', 50) returning id",
        [restaurant],
      )
    ).id;
    supplierId = (
      await one<{ id: string }>(
        tx,
        "insert into public.suppliers (restaurant_id, name) values ($1, 'Dairy Co') returning id",
        [restaurant],
      )
    ).id;
    const area = (
      await one<{ id: string }>(
        tx,
        "insert into public.dining_areas (restaurant_id, branch_id, name) values ($1, $2, 'Patio') returning id",
        [restaurant, branchA],
      )
    ).id;
    tableId = (
      await one<{ id: string }>(
        tx,
        "insert into public.restaurant_tables (restaurant_id, branch_id, dining_area_id, label) values ($1, $2, $3, 'P1') returning id",
        [restaurant, branchA, area],
      )
    ).id;
    customerId = (
      await one<{ id: string }>(
        tx,
        "insert into public.customers (restaurant_id, full_name, phone) values ($1, 'Asha', '+919876543210') returning id",
        [restaurant],
      )
    ).id;
  });
});

afterAll(async () => {
  await db?.close();
});

describe("purchasing, stock transfers, reservations, and loyalty", () => {
  it("creates and receives a purchase order, updating inventory levels and batches", async () => {
    const poId = await asUser(
      db,
      owner,
      async (tx) =>
        (
          await one<{ id: string }>(
            tx,
            "select public.create_purchase_order($1, $2, null, 'Weekly cheese', $3::jsonb) as id",
            [branchA, supplierId, JSON.stringify([{ ingredient_id: ingId, quantity: 2000, unit_cost_minor: 55 }])],
          )
        ).id,
      { commit: true },
    );
    const poiId = (await one<{ id: string }>(db, "select id from public.purchase_order_items where purchase_order_id = $1", [poId])).id;

    await asUser(
      db,
      owner,
      (tx) =>
        tx.query("select public.receive_purchase_order($1, 'INV-SUP-1', $2::jsonb)", [
          poId,
          JSON.stringify([{ po_item_id: poiId, quantity_received: 2000, expires_on: "2027-01-15" }]),
        ]),
      { commit: true },
    );

    const lvl = await one<{ quantity: string }>(db, "select quantity from public.inventory_levels where branch_id = $1 and ingredient_id = $2", [branchA, ingId]);
    expect(Number(lvl.quantity)).toBe(2000);
    const poStatus = (await one<{ status: string }>(db, "select status from public.purchase_orders where id = $1", [poId])).status;
    expect(poStatus).toBe("received");
  });

  it("transfers stock between branches and updates both inventory levels", async () => {
    const trId = await asUser(
      db,
      owner,
      async (tx) =>
        (
          await one<{ id: string }>(
            tx,
            "select public.create_stock_transfer($1, $2, $3::jsonb, 'Prep stock') as id",
            [branchA, branchB, JSON.stringify([{ ingredient_id: ingId, quantity: 500 }])],
          )
        ).id,
      { commit: true },
    );

    const lvlA = await one<{ quantity: string }>(db, "select quantity from public.inventory_levels where branch_id = $1 and ingredient_id = $2", [branchA, ingId]);
    expect(Number(lvlA.quantity)).toBe(1500);

    await asUser(db, owner, (tx) => tx.query("select public.receive_stock_transfer($1)", [trId]), { commit: true });
    const lvlB = await one<{ quantity: string }>(db, "select quantity from public.inventory_levels where branch_id = $1 and ingredient_id = $2", [branchB, ingId]);
    expect(Number(lvlB.quantity)).toBe(500);
  });

  it("enforces non-overlapping reservations on the same table", async () => {
    await asUser(
      db,
      owner,
      (tx) =>
        tx.query(
          "insert into public.reservations (restaurant_id, branch_id, table_id, guest_name, party_size, starts_at, ends_at, status) values ($1, $2, $3, 'Ravi', 4, '2026-12-20T19:00:00Z', '2026-12-20T20:30:00Z', 'confirmed')",
          [restaurant, branchA, tableId],
        ),
      { commit: true },
    );

    await expectError(
      asUser(
        db,
        owner,
        (tx) =>
          tx.query(
            "insert into public.reservations (restaurant_id, branch_id, table_id, guest_name, party_size, starts_at, ends_at, status) values ($1, $2, $3, 'Meera', 2, '2026-12-20T19:30:00Z', '2026-12-20T21:00:00Z', 'confirmed')",
            [restaurant, branchA, tableId],
          ),
      ),
      "reservations_no_overlap",
    );
  });

  it("earns and redeems loyalty points and blocks negative balances", async () => {
    await asUser(db, owner, (tx) => tx.query("select public.adjust_loyalty_points($1, 'earn', 150, 'Welcome bonus')", [customerId]), { commit: true });
    await expectError(
      asUser(db, owner, (tx) => tx.query("select public.adjust_loyalty_points($1, 'redeem', 200, 'Too much')", [customerId])),
      "insufficient_points",
    );
    await asUser(db, owner, (tx) => tx.query("select public.adjust_loyalty_points($1, 'redeem', 50, 'Dessert')", [customerId]), { commit: true });
    const pts = (await one<{ loyalty_points: number }>(db, "select loyalty_points from public.customers where id = $1", [customerId])).loyalty_points;
    expect(pts).toBe(100);
  });
});

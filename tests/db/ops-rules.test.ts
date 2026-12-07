import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asService,
  asUser,
  createTestDb,
  createUser,
  type TestDb,
} from "./harness";

/** Purchasing, stock transfers and loyalty edge cases (migration 20261207000500_ops_and_loyalty). */
type Q = {
  query: <R>(sql: string, params?: unknown[]) => Promise<{ rows: R[] }>;
};
async function one<T>(q: Q, sql: string, params?: unknown[]): Promise<T> {
  return (await q.query<T>(sql, params)).rows[0]!;
}
async function expectError(p: Promise<unknown>, message: string) {
  let caught: unknown;
  try {
    await p;
  } catch (err) {
    caught = err;
  }
  expect(caught, `expected error containing "${message}"`).toBeInstanceOf(
    Error,
  );
  expect((caught as Error).message).toContain(message);
}

let db: TestDb;
let owner: string;
let stockist: string; // inventory_manager template
let chef: string; // kitchen_manager template (no purchasing, no inventory.manage)
let cashier: string; // customers.manage
let branchManagerB: string; // inventory_manager limited to branch B
let outsider: string;
let restaurant: string;
let branchA: string;
let branchB: string;
let flour: string;
let oil: string;
let supplier: string;
let foreignIngredient: string;
let foreignSupplier: string;
let customer: string;

const call = <T>(uid: string, sql: string, params: unknown[] = []) =>
  asUser(
    db,
    uid,
    async (tx) => (await one<{ r: T }>(tx, `select ${sql} as r`, params)).r,
    { commit: true },
  );
const level = async (branch: string, ingredient: string) =>
  Number(
    (
      await db.query<{ quantity: string }>(
        "select quantity from public.inventory_levels where branch_id = $1 and ingredient_id = $2",
        [branch, ingredient],
      )
    ).rows[0]?.quantity ?? 0,
  );

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@opsrules.test");
  stockist = await createUser(db, "stock@opsrules.test");
  chef = await createUser(db, "chef@opsrules.test");
  cashier = await createUser(db, "cashier@opsrules.test");
  branchManagerB = await createUser(db, "stock-b@opsrules.test");
  outsider = await createUser(db, "outsider@opsrules.test");

  restaurant = await call<string>(
    owner,
    "public.create_restaurant('Ops Rules', 'ops-rules', 'Main')",
  );
  const other = await call<string>(
    outsider,
    "public.create_restaurant('Elsewhere', 'elsewhere', 'Main')",
  );

  await asService(db, async (tx) => {
    await tx.query(
      "update public.subscription_plans set max_branches = 5 where id = (select plan_id from public.restaurant_subscriptions where restaurant_id = $1)",
      [restaurant],
    );
    branchA = (
      await one<{ id: string }>(
        tx,
        "select id from public.branches where restaurant_id = $1",
        [restaurant],
      )
    ).id;
    branchB = (
      await one<{ id: string }>(
        tx,
        "insert into public.branches (restaurant_id, name, code) values ($1, 'Second', 'SEC') returning id",
        [restaurant],
      )
    ).id;
    const role = async (key: string) =>
      (
        await one<{ id: string }>(
          tx,
          "select id from public.roles where restaurant_id = $1 and key = $2",
          [restaurant, key],
        )
      ).id;
    await tx.query(
      `insert into public.staff_memberships (restaurant_id, branch_id, user_id, role_id, status) values
         ($1, null, $2, $3, 'active'), ($1, null, $4, $5, 'active'), ($1, null, $6, $7, 'active'), ($1, $8, $9, $3, 'active')`,
      [
        restaurant,
        stockist,
        await role("inventory_manager"),
        chef,
        await role("kitchen_manager"),
        cashier,
        await role("cashier"),
        branchB,
        branchManagerB,
      ],
    );
    [flour, oil] = (
      await tx.query<{ id: string }>(
        "insert into public.ingredients (restaurant_id, name, base_unit, cost_per_unit_minor) values ($1, 'Flour', 'g', 2), ($1, 'Oil', 'ml', 3) returning id",
        [restaurant],
      )
    ).rows.map((r) => r.id);
    supplier = (
      await one<{ id: string }>(
        tx,
        "insert into public.suppliers (restaurant_id, name) values ($1, 'Mill Co') returning id",
        [restaurant],
      )
    ).id;
    foreignIngredient = (
      await one<{ id: string }>(
        tx,
        "insert into public.ingredients (restaurant_id, name, base_unit) values ($1, 'Their salt', 'g') returning id",
        [other],
      )
    ).id;
    foreignSupplier = (
      await one<{ id: string }>(
        tx,
        "insert into public.suppliers (restaurant_id, name) values ($1, 'Their supplier') returning id",
        [other],
      )
    ).id;
    customer = (
      await one<{ id: string }>(
        tx,
        "insert into public.customers (restaurant_id, full_name, phone) values ($1, 'Devi', '+919800000002') returning id",
        [restaurant],
      )
    ).id;
  });
});

afterAll(async () => {
  await db?.close();
});

const poItems = (
  lines: {
    ingredient_id: string;
    quantity: number;
    unit_cost_minor?: number;
  }[],
) => JSON.stringify(lines);

describe("purchase orders", () => {
  it("lets only purchasing staff create orders, with this restaurant's supplier and ingredients", async () => {
    await expectError(
      call(
        chef,
        "public.create_purchase_order($1, $2, null, null, $3::jsonb)",
        [branchA, supplier, poItems([{ ingredient_id: flour, quantity: 1 }])],
      ),
      "forbidden",
    );
    await expectError(
      call(
        outsider,
        "public.create_purchase_order($1, $2, null, null, $3::jsonb)",
        [branchA, supplier, poItems([{ ingredient_id: flour, quantity: 1 }])],
      ),
      "forbidden",
    );
    await expectError(
      call(
        stockist,
        "public.create_purchase_order($1, $2, null, null, $3::jsonb)",
        [
          branchA,
          foreignSupplier,
          poItems([{ ingredient_id: flour, quantity: 1 }]),
        ],
      ),
      "invalid_request",
    );
    await expectError(
      call(
        stockist,
        "public.create_purchase_order($1, $2, null, null, $3::jsonb)",
        [
          branchA,
          supplier,
          poItems([{ ingredient_id: foreignIngredient, quantity: 1 }]),
        ],
      ),
      "invalid_request",
    );
    await expectError(
      call(
        stockist,
        "public.create_purchase_order($1, $2, null, null, '[]'::jsonb)",
        [branchA, supplier],
      ),
      "invalid_request",
    );
    await expectError(
      call(
        stockist,
        "public.create_purchase_order($1, $2, null, null, $3::jsonb)",
        [branchA, supplier, poItems([{ ingredient_id: flour, quantity: 0 }])],
      ),
      "invalid_request",
    );
  });

  it("totals the order, receives it in parts and then refuses more receipts", async () => {
    const po = await call<string>(
      stockist,
      "public.create_purchase_order($1, $2, null, 'Weekly', $3::jsonb)",
      [
        branchA,
        supplier,
        poItems([
          { ingredient_id: flour, quantity: 10000, unit_cost_minor: 2 },
          { ingredient_id: oil, quantity: 5000 }, // falls back to the ingredient's cost (3)
        ]),
      ],
    );
    const order = await one<{ total_minor: string; status: string }>(
      db,
      "select total_minor, status from public.purchase_orders where id = $1",
      [po],
    );
    expect(Number(order.total_minor)).toBe(10000 * 2 + 5000 * 3);
    expect(order.status).toBe("sent");

    const lines = (
      await db.query<{ id: string; ingredient_id: string }>(
        "select id, ingredient_id from public.purchase_order_items where purchase_order_id = $1",
        [po],
      )
    ).rows;
    const flourLine = lines.find((l) => l.ingredient_id === flour)!.id;
    const oilLine = lines.find((l) => l.ingredient_id === oil)!.id;

    await expectError(
      call(chef, "public.receive_purchase_order($1, null, $2::jsonb)", [
        po,
        JSON.stringify([{ po_item_id: flourLine, quantity_received: 1 }]),
      ]),
      "forbidden",
    );
    await call(
      stockist,
      "public.receive_purchase_order($1, 'SUP-1', $2::jsonb)",
      [
        po,
        JSON.stringify([{ po_item_id: flourLine, quantity_received: 6000 }]),
      ],
    );
    expect(
      (
        await one<{ status: string }>(
          db,
          "select status from public.purchase_orders where id = $1",
          [po],
        )
      ).status,
    ).toBe("partially_received");
    expect(await level(branchA, flour)).toBe(6000);

    await call(
      stockist,
      "public.receive_purchase_order($1, 'SUP-2', $2::jsonb)",
      [
        po,
        JSON.stringify([
          { po_item_id: flourLine, quantity_received: 4000 },
          {
            po_item_id: oilLine,
            quantity_received: 5000,
            expires_on: "2027-03-01",
          },
        ]),
      ],
    );
    expect(
      (
        await one<{ status: string }>(
          db,
          "select status from public.purchase_orders where id = $1",
          [po],
        )
      ).status,
    ).toBe("received");
    expect(await level(branchA, flour)).toBe(10000);
    expect(await level(branchA, oil)).toBe(5000);
    const batch = await one<{ expires_on: string | Date }>(
      db,
      "select expires_on from public.stock_batches where ingredient_id = $1",
      [oil],
    );
    expect(new Date(batch.expires_on).toISOString().slice(0, 10)).toBe(
      "2027-03-01",
    );

    await expectError(
      call(stockist, "public.receive_purchase_order($1, null, $2::jsonb)", [
        po,
        JSON.stringify([{ po_item_id: flourLine, quantity_received: 1 }]),
      ]),
      "invalid_transition",
    );
  });

  it("rejects receipt lines that belong to a different purchase order", async () => {
    const a = await call<string>(
      stockist,
      "public.create_purchase_order($1, $2, null, null, $3::jsonb)",
      [branchA, supplier, poItems([{ ingredient_id: flour, quantity: 1 }])],
    );
    const b = await call<string>(
      stockist,
      "public.create_purchase_order($1, $2, null, null, $3::jsonb)",
      [branchA, supplier, poItems([{ ingredient_id: flour, quantity: 1 }])],
    );
    const lineOfB = (
      await one<{ id: string }>(
        db,
        "select id from public.purchase_order_items where purchase_order_id = $1",
        [b],
      )
    ).id;
    await expectError(
      call(stockist, "public.receive_purchase_order($1, null, $2::jsonb)", [
        a,
        JSON.stringify([{ po_item_id: lineOfB, quantity_received: 1 }]),
      ]),
      "invalid_request",
    );
  });
});

describe("stock transfers", () => {
  it("rejects transfers to the same branch, empty lists and other restaurants' ingredients", async () => {
    const items = (ingredient: string, quantity = 100) =>
      JSON.stringify([{ ingredient_id: ingredient, quantity }]);
    await expectError(
      call(stockist, "public.create_stock_transfer($1, $1, $2::jsonb)", [
        branchA,
        items(flour),
      ]),
      "invalid_request",
    );
    await expectError(
      call(stockist, "public.create_stock_transfer($1, $2, '[]'::jsonb)", [
        branchA,
        branchB,
      ]),
      "invalid_request",
    );
    await expectError(
      call(stockist, "public.create_stock_transfer($1, $2, $3::jsonb)", [
        branchA,
        branchB,
        items(flour, -5),
      ]),
      "invalid_request",
    );
    await expectError(
      call(stockist, "public.create_stock_transfer($1, $2, $3::jsonb)", [
        branchA,
        branchB,
        items(foreignIngredient),
      ]),
      "foreign key",
    );
    await expectError(
      call(chef, "public.create_stock_transfer($1, $2, $3::jsonb)", [
        branchA,
        branchB,
        items(flour),
      ]),
      "forbidden",
    );
  });

  it("only lets the receiving branch accept a transfer, once", async () => {
    const before = await level(branchA, flour);
    const tr = await call<string>(
      stockist,
      "public.create_stock_transfer($1, $2, $3::jsonb, 'Top-up')",
      [
        branchA,
        branchB,
        JSON.stringify([{ ingredient_id: flour, quantity: 250 }]),
      ],
    );
    expect(await level(branchA, flour)).toBe(before - 250);
    // A branch-B stock manager can't send from branch A ...
    await expectError(
      call(branchManagerB, "public.create_stock_transfer($1, $2, $3::jsonb)", [
        branchA,
        branchB,
        JSON.stringify([{ ingredient_id: flour, quantity: 1 }]),
      ]),
      "forbidden",
    );
    // ... but can receive into branch B, exactly once.
    await call(branchManagerB, "public.receive_stock_transfer($1)", [tr]);
    expect(await level(branchB, flour)).toBe(250);
    await expectError(
      call(branchManagerB, "public.receive_stock_transfer($1)", [tr]),
      "invalid_transition",
    );
    await expectError(
      call(outsider, "public.receive_stock_transfer($1)", [tr]),
      "forbidden",
    );
  });
});

describe("loyalty points", () => {
  it("needs customers.manage, a non-zero amount and a fresh dedupe key", async () => {
    await expectError(
      call(chef, "public.adjust_loyalty_points($1, 'earn', 10)", [customer]),
      "forbidden",
    );
    await expectError(
      call(outsider, "public.adjust_loyalty_points($1, 'earn', 10)", [
        customer,
      ]),
      "forbidden",
    );
    await expectError(
      call(cashier, "public.adjust_loyalty_points($1, 'earn', 0)", [customer]),
      "invalid_request",
    );

    await call(
      cashier,
      "public.adjust_loyalty_points($1, 'earn', 40, 'Visit', null, 'visit-001')",
      [customer],
    );
    await expectError(
      call(
        cashier,
        "public.adjust_loyalty_points($1, 'earn', 40, 'Visit again', null, 'visit-001')",
        [customer],
      ),
      "duplicate key",
    );
    // Redeem and expire always subtract, whatever sign is passed; adjust keeps its sign.
    await call(cashier, "public.adjust_loyalty_points($1, 'redeem', -10)", [
      customer,
    ]);
    await call(
      cashier,
      "public.adjust_loyalty_points($1, 'adjust', -5, 'Correction')",
      [customer],
    );
    await expectError(
      call(cashier, "public.adjust_loyalty_points($1, 'expire', 26)", [
        customer,
      ]),
      "insufficient_points",
    );
    const balance = (
      await one<{ loyalty_points: number }>(
        db,
        "select loyalty_points from public.customers where id = $1",
        [customer],
      )
    ).loyalty_points;
    expect(balance).toBe(25);
    const ledger = (
      await db.query<{ points: number }>(
        "select points from public.loyalty_transactions where customer_id = $1 order by created_at",
        [customer],
      )
    ).rows;
    expect(ledger.reduce((s, r) => s + r.points, 0)).toBe(balance);
  });
});

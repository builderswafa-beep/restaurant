import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Migration 20261209000100: floor plan items and table placement, with table permissions. */
let db: TestDb;
let owner: string;
let waiter: string;
let outsider: string;
let restaurant: string;
let branch: string;
let table: string;

type Row = Record<string, unknown>;
async function one<T = Row>(tx: Transaction | TestDb, sql: string, params: unknown[] = []): Promise<T> {
  return (await tx.query<T>(sql, params)).rows[0];
}
const addKitchen = (tx: Transaction) =>
  tx.query(
    "insert into public.floor_plan_elements (restaurant_id, branch_id, kind, label, x, y, width, height) values ($1, $2, 'kitchen', 'Kitchen', 0, 0, 300, 200)",
    [restaurant, branch],
  );

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@plan.test");
  waiter = await createUser(db, "waiter@plan.test");
  outsider = await createUser(db, "outsider@plan.test");
  restaurant = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Plan Co', 'plan-co', 'Main') as id")).id, { commit: true });
  branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
  const waiterRole = (await one<{ id: string }>(db, "select id from public.roles where restaurant_id = $1 and key = 'waiter'", [restaurant])).id;
  table = await asService(db, async (tx) => {
    await tx.query("insert into public.staff_memberships (restaurant_id, user_id, role_id, branch_id, status) values ($1, $2, $3, $4, 'active')", [restaurant, waiter, waiterRole, branch]);
    return (await one<{ id: string }>(tx, "insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, 'T1') returning id", [restaurant, branch])).id;
  });
});

afterAll(async () => {
  await db?.close();
});

describe("floor plan", () => {
  it("lets the owner place tables and add plan items", async () => {
    await asUser(db, owner, async (tx) => {
      await addKitchen(tx);
      await tx.query("update public.restaurant_tables set pos_x = 400, pos_y = 300, shape = 'round', rotation = 90 where id = $1", [table]);
      expect(await one(tx, "select count(*)::int n from public.floor_plan_elements where branch_id = $1", [branch])).toEqual({ n: 1 });
      expect(await one(tx, "select shape, rotation from public.restaurant_tables where id = $1", [table])).toEqual({ shape: "round", rotation: 90 });
    });
  });

  it("lets staff who can view tables see the plan but not change it", async () => {
    await asService(db, addKitchen);
    await asUser(db, waiter, async (tx) => {
      expect((await one<{ n: number }>(tx, "select count(*)::int n from public.floor_plan_elements where branch_id = $1", [branch])).n).toBeGreaterThan(0);
      await expect(addKitchen(tx)).rejects.toThrow();
    });
  });

  it("hides the plan from other restaurants", async () => {
    await asUser(db, outsider, async (tx) => {
      expect(await one(tx, "select count(*)::int n from public.floor_plan_elements")).toEqual({ n: 0 });
    });
  });

  it("rejects positions off the plan and unknown kinds", async () => {
    await expect(asService(db, (tx) => tx.query("update public.restaurant_tables set pos_x = 5000, pos_y = 10 where id = $1", [table]))).rejects.toThrow();
    await expect(asService(db, (tx) => tx.query("update public.restaurant_tables set pos_x = 10, pos_y = null where id = $1", [table]))).rejects.toThrow();
    await expect(
      asService(db, (tx) =>
        tx.query("insert into public.floor_plan_elements (restaurant_id, branch_id, kind, x, y, width, height) values ($1, $2, 'pool', 0, 0, 10, 10)", [restaurant, branch]),
      ),
    ).rejects.toThrow();
  });
});

describe("save_floor_plan", () => {
  const save = (user: string, tables: unknown[], elements: unknown[]) =>
    asUser(db, user, (tx) => tx.query("select public.save_floor_plan($1, $2::jsonb, $3::jsonb)", [branch, JSON.stringify(tables), JSON.stringify(elements)]), { commit: true });

  it("replaces the plan items and places tables in one go", async () => {
    await save(owner, [{ id: table, x: 100, y: 120, shape: "rectangle", rotation: 0 }], [
      { kind: "entrance", label: "Main door", x: 540, y: 760, width: 120, height: 40 },
      { kind: "cashier", label: null, x: 700, y: 640, width: 160, height: 60, rotation: 90 },
    ]);
    const items = await db.query<Row>("select kind, label, rotation, sort_order from public.floor_plan_elements where branch_id = $1 order by sort_order", [branch]);
    expect(items.rows).toEqual([
      { kind: "entrance", label: "Main door", rotation: 0, sort_order: 0 },
      { kind: "cashier", label: null, rotation: 90, sort_order: 1 },
    ]);
    expect(await one(db, "select pos_x::int x, pos_y::int y, shape from public.restaurant_tables where id = $1", [table])).toEqual({ x: 100, y: 120, shape: "rectangle" });

    await save(owner, [{ id: table, x: null, y: null, shape: "square", rotation: 0 }], []);
    expect(await one(db, "select count(*)::int n from public.floor_plan_elements where branch_id = $1", [branch])).toEqual({ n: 0 });
    expect(await one(db, "select pos_x from public.restaurant_tables where id = $1", [table])).toEqual({ pos_x: null });
  });

  it("refuses staff without tables.manage and bad items, changing nothing", async () => {
    await expect(save(waiter, [], [])).rejects.toThrow(/forbidden/);
    await save(owner, [], [{ kind: "bar", x: 10, y: 10, width: 100, height: 50 }]);
    await expect(save(owner, [], [{ kind: "bar", x: 10, y: 10, width: 100, height: 50 }, { kind: "pool", x: 0, y: 0, width: 10, height: 10 }])).rejects.toThrow();
    expect(await one(db, "select count(*)::int n from public.floor_plan_elements where branch_id = $1", [branch])).toEqual({ n: 1 });
  });
});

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
let cashier: string;
let waiter: string;
let restaurant: string;
let branch: string;
let tableId: string;
let itemId: string;

let sessionId: string;
let draftId: string;

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@add.test");
  cashier = await createUser(db, "cashier@add.test");
  waiter = await createUser(db, "waiter@add.test");
  restaurant = await asUser(
    db,
    owner,
    async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Add Bistro', 'add-bistro', 'Main') as id")).id,
    { commit: true },
  );
  await asService(db, async (tx) => {
    branch = (await one<{ id: string }>(tx, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
    const cashierRole = (await one<{ id: string }>(tx, "select id from public.roles where restaurant_id = $1 and key = 'cashier'", [restaurant])).id;
    const waiterRole = (await one<{ id: string }>(tx, "select id from public.roles where restaurant_id = $1 and key = 'waiter'", [restaurant])).id;
    await tx.query(
      "insert into public.staff_memberships (restaurant_id, branch_id, user_id, role_id, status) values ($1, $2, $3, $4, 'active'), ($1, $2, $5, $6, 'active')",
      [restaurant, branch, cashier, cashierRole, waiter, waiterRole],
    );
    const cat = (await one<{ id: string }>(tx, "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])).id;
    itemId = (
      await one<{ id: string }>(
        tx,
        "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status) values ($1, $2, 'Masala Tea', 'masala-tea', 2000, 'published') returning id",
        [restaurant, cat],
      )
    ).id;
    const area = (await one<{ id: string }>(tx, "insert into public.dining_areas (restaurant_id, branch_id, name) values ($1, $2, 'Main') returning id", [restaurant, branch])).id;
    tableId = (await one<{ id: string }>(tx, "insert into public.restaurant_tables (restaurant_id, branch_id, dining_area_id, label) values ($1, $2, $3, 'T1') returning id", [restaurant, branch, area])).id;
  });

  sessionId = await asUser(
    db,
    waiter,
    async (tx) => (await one<{ s: { session_id: string } }>(tx, "select public.open_table_session($1, 2) as s", [tableId])).s.session_id,
    { commit: true },
  );
  await asUser(
    db,
    cashier,
    (tx) => tx.query("select public.place_staff_order($1, 'add-ord-0001', $2::jsonb)", [sessionId, JSON.stringify([{ menu_item_id: itemId, quantity: 1 }])]),
    { commit: true },
  );
  draftId = await asUser(
    db,
    cashier,
    async (tx) => (await one<{ id: string }>(tx, "select public.create_session_invoice($1) as id", [sessionId])).id,
    { commit: true },
  );
});

afterAll(async () => {
  await db?.close();
});

const items = (qty: number) => JSON.stringify([{ menu_item_id: itemId, quantity: qty }]);
const addTo = (user: string, invoice: string, itemsJson: string, charges: string, key: string) =>
  asUser(
    db,
    user,
    async (tx) => (await one<{ id: string }>(tx, "select public.add_to_invoice($1, $2::jsonb, $3::jsonb, $4) as id", [invoice, itemsJson, charges, key])).id,
    { commit: true },
  );
const totals = (id: string) =>
  one<{ subtotal_minor: string; total_minor: string; status: string; n: string }>(
    db,
    "select subtotal_minor, total_minor, status, (select count(*) from public.invoice_items where invoice_id = i.id) as n from public.invoices i where id = $1",
    [id],
  );

describe("add_to_invoice", () => {
  it("adds counter items and an extra charge to a draft bill", async () => {
    const target = await addTo(cashier, draftId, items(2), JSON.stringify([{ description: "Packing", amount_minor: 1500 }]), "add-ord-0002");
    expect(target).toBe(draftId);
    const t = await totals(draftId);
    // 1 tea + 2 tea = 3 x 2000 = 6000, plus 1500 charge
    expect(Number(t.subtotal_minor)).toBe(7500);
    expect(Number(t.total_minor)).toBe(7500);
    expect(Number(t.n)).toBe(3);
    // The new items went to the kitchen like any order.
    const tickets = await one<{ n: string }>(db, "select count(*) as n from public.kitchen_tickets k join public.orders o on o.id = k.order_id where o.idempotency_key = 'add-ord-0002'");
    expect(Number(tickets.n)).toBe(1);
  });

  it("does not add the same items twice on a repeated request", async () => {
    const target = await addTo(cashier, draftId, items(2), "[]", "add-ord-0002");
    expect(target).toBe(draftId);
    expect(Number((await totals(draftId)).subtotal_minor)).toBe(7500);
  });

  it("rejects bad charges, empty requests and staff without billing rights", async () => {
    await expectError(addTo(cashier, draftId, "[]", JSON.stringify([{ description: "", amount_minor: 100 }]), "k-bad-0001"), "invalid_request");
    await expectError(addTo(cashier, draftId, "[]", JSON.stringify([{ description: "Tip", amount_minor: -5 }]), "k-bad-0002"), "invalid_request");
    await expectError(addTo(cashier, draftId, "[]", JSON.stringify([{ description: "Tip", amount_minor: 10.5 }]), "k-bad-0003"), "invalid_request");
    await expectError(addTo(cashier, draftId, "[]", "[]", "k-bad-0004"), "invalid_request");
    await expectError(addTo(waiter, draftId, "[]", JSON.stringify([{ description: "Extra", amount_minor: 100 }]), "k-bad-0005"), "forbidden");
    expect(Number((await totals(draftId)).subtotal_minor)).toBe(7500);
  });

  it("puts additions on a new bill once the bill is issued", async () => {
    await asUser(db, cashier, (tx) => tx.query("select public.issue_invoice($1)", [draftId]), { commit: true });
    const before = await totals(draftId);
    const newId = await addTo(cashier, draftId, items(1), JSON.stringify([{ description: "Extra cheese", amount_minor: 500 }]), "add-ord-0003");
    expect(newId).not.toBe(draftId);
    const after = await totals(draftId);
    expect(after).toEqual(before);
    const added = await totals(newId);
    expect(added.status).toBe("draft");
    expect(Number(added.subtotal_minor)).toBe(2500);
    const session = await one<{ table_session_id: string }>(db, "select table_session_id from public.invoices where id = $1", [newId]);
    expect(session.table_session_id).toBe(sessionId);
  });
});

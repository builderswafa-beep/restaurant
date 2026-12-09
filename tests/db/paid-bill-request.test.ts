import { createHash, randomBytes } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Migration 20261209000300: paying the table's bill completes its bill request. */
let db: TestDb;
let owner: string;
let restaurant: string;
let branch: string;
let dosa: string;

type Row = Record<string, unknown>;
async function one<T = Row>(tx: Transaction | TestDb, sql: string, params: unknown[] = []): Promise<T> {
  return (await tx.query<T>(sql, params)).rows[0];
}

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@paidbill.test");
  restaurant = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Paid Co', 'paid-co', 'Main', 'MAIN', 'INR') as id")).id, { commit: true });
  branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
  dosa = await asService(db, async (tx) => {
    const category = (await one<{ id: string }>(tx, "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])).id;
    return (await one<{ id: string }>(tx, "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status) values ($1, $2, 'Dosa', 'dosa', 12000, 'published') returning id", [restaurant, category])).id;
  });
});

afterAll(async () => {
  await db?.close();
});

describe("paid bill closes the bill request", () => {
  it("moves the table off 'bill requested' once everything is paid", async () => {
    const token = randomBytes(24).toString("base64url");
    const hash = createHash("sha256").update(randomBytes(32)).digest("hex");
    const { session, table } = await asService(db, async (tx) => {
      const table = (await one<{ id: string }>(tx, "insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, 'B1') returning id", [restaurant, branch])).id;
      await tx.query("insert into public.table_qr_tokens (restaurant_id, branch_id, table_id, token) values ($1, $2, $3, $4)", [restaurant, branch, table, token]);
      const s = (await one<{ s: { session_id: string } }>(tx, "select public.open_guest_session($1, $2) as s", [token, hash])).s;
      return { session: s.session_id, table };
    });
    // "Pay now" raises a bill request.
    const order = await asService(db, async (tx) =>
      (await one<{ r: { order_id: string } }>(tx, "select public.place_guest_order($1, $2, $3::jsonb, null, 'now', 'upi') as r", [hash, randomBytes(8).toString("hex"), JSON.stringify([{ menu_item_id: dosa, quantity: 1 }])])).r,
    );
    expect(await one(db, "select count(*)::int n from public.service_requests where table_session_id = $1 and type = 'bill' and status = 'open'", [session])).toEqual({ n: 1 });
    // Kitchen finishes and serves, so only the bill request drives the status.
    await asService(db, async (tx) => {
      await tx.query("update public.order_items set status = 'served' where order_id = $1", [order.order_id]);
      await tx.query("update public.orders set status = 'served' where id = $1", [order.order_id]);
      await tx.query("select app.refresh_table_status($1)", [session]);
    });
    expect(await one(db, "select status from public.restaurant_tables where id = $1", [table])).toEqual({ status: "bill_requested" });

    const invoice = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_session_invoice($1) as id", [session])).id, { commit: true });
    await asUser(db, owner, (tx) => tx.query("select public.issue_invoice($1)", [invoice]), { commit: true });
    const total = Number((await one<{ total_minor: string }>(db, "select total_minor from public.invoices where id = $1", [invoice])).total_minor);
    await asUser(db, owner, (tx) => tx.query("select public.record_manual_payment($1, 'upi', $2, 0, 'UTR1', null, 'paid-bill-1')", [invoice, total]), { commit: true });

    expect(await one(db, "select status from public.invoices where id = $1", [invoice])).toEqual({ status: "paid" });
    expect(await one(db, "select count(*)::int n from public.service_requests where table_session_id = $1 and type = 'bill' and status in ('open', 'acknowledged')", [session])).toEqual({ n: 0 });
    expect(await one(db, "select status from public.restaurant_tables where id = $1", [table])).not.toEqual({ status: "bill_requested" });
  });
});

describe("payment alerts", () => {
  it("call a staff-recorded payment 'Payment recorded' with its method", async () => {
    const rows = await db.query<{ title: string; body: string }>("select title, body from public.notifications where type = 'payment.received' and restaurant_id = $1", [restaurant]);
    expect(rows.rows.length).toBeGreaterThan(0);
    for (const r of rows.rows) {
      expect(r.title).toMatch(/^Payment recorded · INR \d+\.\d{2} · UPI$/);
      expect(r.body).not.toMatch(/Manual/);
    }
  });
});

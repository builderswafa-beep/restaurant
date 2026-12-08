import { createHash, randomBytes } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Migration 20261208000700: guest reports a pay-now order as paid or still pending; staff are notified. */
let db: TestDb;
let restaurant: string;
let branch: string;
let dosa: string;

type Row = Record<string, unknown>;
const newHash = () => createHash("sha256").update(randomBytes(32)).digest("hex");
const newKey = () => randomBytes(12).toString("hex");

async function one<T = Row>(tx: Transaction | TestDb, sql: string, params: unknown[] = []): Promise<T> {
  return (await tx.query<T>(sql, params)).rows[0];
}

async function newTableGuest(label: string) {
  const token = randomBytes(24).toString("base64url");
  const hash = newHash();
  const r = await asService(db, async (tx) => {
    const table = (await one<{ id: string }>(tx, "insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, $3) returning id", [restaurant, branch, label])).id;
    await tx.query("insert into public.table_qr_tokens (restaurant_id, branch_id, table_id, token) values ($1, $2, $3, $4)", [restaurant, branch, table, token]);
    return (await one<{ s: { session_id: string; guest_id: string } }>(tx, "select public.open_guest_session($1, $2) as s", [token, hash])).s;
  });
  return { ...r, hash };
}

function order(hash: string, timing: string | null, method: string | null) {
  return asService(db, async (tx) =>
    (await one<{ r: { order_id: string; order_number: string } }>(
      tx,
      "select public.place_guest_order($1, $2, $3::jsonb, null, $4, $5::public.payment_method) as r",
      [hash, newKey(), JSON.stringify([{ menu_item_id: dosa, quantity: 1 }]), timing, method],
    )).r,
  );
}

const report = (hash: string, orderId: string, paid: boolean) =>
  asService(db, async (tx) => (await one<{ r: Row }>(tx, "select public.guest_report_payment($1, $2, $3) as r", [hash, orderId, paid])).r);

const alerts = (orderId: string) =>
  db.query<{ type: string; title: string; audience_permission: string }>(
    "select type, title, audience_permission from public.notifications where entity_id = $1 and type like 'payment.%' order by created_at",
    [orderId],
  ).then((r) => r.rows);

const myOrder = async (hash: string, orderId: string) => {
  const s = await asService(db, async (tx) => (await one<{ s: { orders: Row[] } }>(tx, "select public.guest_session_state($1) as s", [hash])).s);
  return s.orders.find((o) => o.id === orderId)!;
};

async function payOrder(sessionId: string, orderId: string) {
  await asService(db, async (tx) => {
    const inv = (await one<{ id: string }>(
      tx,
      "insert into public.invoices (restaurant_id, branch_id, table_session_id, invoice_number, status, currency, total_minor, paid_minor) values ($1, $2, $3, $4, 'paid', 'INR', 12600, 12600) returning id",
      [restaurant, branch, sessionId, `P-${newKey()}`],
    )).id;
    await tx.query(
      "insert into public.invoice_items (restaurant_id, invoice_id, order_item_id, description, quantity, unit_price_minor, total_minor) select $1, $2, id, name_snapshot, quantity, unit_price_minor, line_total_minor from public.order_items where order_id = $3",
      [restaurant, inv, orderId],
    );
  });
}

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  const owner = await createUser(db, "owner@pending.test");
  restaurant = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Pending Co', 'pending-co', 'Main', 'MAIN', 'INR') as id")).id, { commit: true });
  branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
  dosa = await asService(db, async (tx) => {
    const category = (await one<{ id: string }>(tx, "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])).id;
    return (await one<{ id: string }>(tx, "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status) values ($1, $2, 'Dosa', 'dosa', 12000, 'published') returning id", [restaurant, category])).id;
  });
});

afterAll(async () => {
  await db?.close();
});

describe("pay-now follow-up", () => {
  it("closing without paying marks the order pending and alerts staff once", async () => {
    const g = await newTableGuest("Q1");
    const o = await order(g.hash, "now", "upi");
    expect(await report(g.hash, o.order_id, false)).toEqual({ status: "pending", notified: true });
    expect(await report(g.hash, o.order_id, false)).toMatchObject({ notified: false });
    const a = await alerts(o.order_id);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ type: "payment.pending", audience_permission: "service.handle" });
    expect(a[0].title).toMatch(/^Table Q1: payment pending INR \d+\.\d{2} · UPI$/);
    expect(await myOrder(g.hash, o.order_id)).toMatchObject({ pay_status: "pending", paid: false });
  });

  it("'I've paid' asks staff to verify, and a later close doesn't undo it", async () => {
    const g = await newTableGuest("Q2");
    const o = await order(g.hash, "now", "card");
    expect(await report(g.hash, o.order_id, true)).toEqual({ status: "claimed", notified: true });
    expect(await report(g.hash, o.order_id, false)).toEqual({ status: "claimed", notified: false });
    expect((await alerts(o.order_id)).map((a) => a.type)).toEqual(["payment.claimed"]);
  });

  it("is paid once its items are on a paid invoice; no alerts after that", async () => {
    const g = await newTableGuest("Q3");
    const o = await order(g.hash, "now", "upi");
    await payOrder(g.session_id, o.order_id);
    expect(await myOrder(g.hash, o.order_id)).toMatchObject({ paid: true });
    expect(await report(g.hash, o.order_id, false)).toMatchObject({ notified: false });
    expect(await alerts(o.order_id)).toHaveLength(0);
  });

  it("refuses pay-later orders and other guests' orders", async () => {
    const g = await newTableGuest("Q4");
    const later = await order(g.hash, "later", "cash");
    await expect(report(g.hash, later.order_id, false)).rejects.toThrow(/payment_report_unavailable/);
    const other = await newTableGuest("Q5");
    const now = await order(g.hash, "now", "upi");
    await expect(report(other.hash, now.order_id, false)).rejects.toThrow(/payment_report_unavailable/);
  });

  it("is callable only by the service role", async () => {
    const r = await db.query<{ ok: boolean }>("select has_function_privilege('anon', 'public.guest_report_payment(text, uuid, boolean)', 'execute') as ok");
    expect(r.rows[0].ok).toBe(false);
  });
});

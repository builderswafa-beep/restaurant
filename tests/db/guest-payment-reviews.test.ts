import { createHash, randomBytes } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Migration 20261208000500: guest payment choice on QR orders, and guest reviews after settlement. */
let db: TestDb;
let owner: string;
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

function order(hash: string, timing: string | null, method: string | null, key = newKey()) {
  return asService(db, async (tx) =>
    (await one<{ r: { order_id: string; order_number: string; duplicate: boolean } }>(
      tx,
      "select public.place_guest_order($1, $2, $3::jsonb, null, $4, $5::public.payment_method) as r",
      [hash, key, JSON.stringify([{ menu_item_id: dosa, quantity: 1 }]), timing, method],
    )).r,
  );
}

async function payBill(sessionId: string) {
  await asService(db, (tx) =>
    tx.query(
      "insert into public.invoices (restaurant_id, branch_id, table_session_id, invoice_number, status, currency, total_minor, paid_minor) values ($1, $2, $3, $4, 'paid', 'INR', 12600, 12600)",
      [restaurant, branch, sessionId, `T-${newKey()}`],
    ),
  );
}

const feedbackState = (hash: string) =>
  asService(db, async (tx) => (await one<{ s: Row }>(tx, "select public.guest_feedback_state($1) as s", [hash])).s);
const submit = (hash: string, food: number | null, service: number | null = null, comment: string | null = null) =>
  asService(db, async (tx) =>
    (await one<{ r: Row }>(tx, "select public.submit_guest_feedback($1, $2::smallint, $3::smallint, $4) as r", [hash, food, service, comment])).r,
  );

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@review.test");
  restaurant = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Review Co', 'review-co', 'Main') as id")).id, { commit: true });
  branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
  dosa = await asService(db, async (tx) => {
    const category = (await one<{ id: string }>(tx, "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])).id;
    return (await one<{ id: string }>(tx, "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status) values ($1, $2, 'Dosa', 'dosa', 12000, 'published') returning id", [restaurant, category])).id;
  });
});

afterAll(async () => {
  await db?.close();
});

describe("guest payment choice", () => {
  it("stores pay-later on the order without raising a bill request", async () => {
    const g = await newTableGuest("P1");
    const r = await order(g.hash, "later", "cash");
    const o = await one<Row>(db, "select guest_pay_timing, guest_pay_method from public.orders where id = $1", [r.order_id]);
    expect(o).toEqual({ guest_pay_timing: "later", guest_pay_method: "cash" });
    const n = await one<{ n: number }>(db, "select count(*)::int n from public.service_requests where table_session_id = $1 and type = 'bill'", [g.session_id]);
    expect(n.n).toBe(0);
  });

  it("pay-now raises one bill request for the table with the method in the note", async () => {
    const g = await newTableGuest("P2");
    await order(g.hash, "now", "upi");
    await order(g.hash, "now", "card");
    const rows = (await db.query<{ note: string }>("select note from public.service_requests where table_session_id = $1 and type = 'bill'", [g.session_id])).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].note).toMatch(/^Wants to pay now by UPI/);
  });

  it("orders without a choice still work, and half or unknown choices are refused", async () => {
    const g = await newTableGuest("P3");
    const r = await order(g.hash, null, null);
    expect((await one<Row>(db, "select guest_pay_timing from public.orders where id = $1", [r.order_id])).guest_pay_timing).toBeNull();
    await expect(order(g.hash, "now", null)).rejects.toThrow("invalid_request");
    await expect(order(g.hash, "now", "online")).rejects.toThrow("invalid_request");
    await expect(order(g.hash, "soon", "cash")).rejects.toThrow("invalid_request");
  });

  it("guest state reports each order's choice", async () => {
    const g = await newTableGuest("P4");
    await order(g.hash, "later", "card");
    const s = await asService(db, async (tx) => (await one<{ s: { bill_paid: boolean; orders: Row[] } }>(tx, "select public.guest_session_state($1) as s", [g.hash])).s);
    expect(s.bill_paid).toBe(false);
    expect(s.orders[0]).toMatchObject({ pay_timing: "later", pay_method: "card" });
  });
});

describe("guest reviews", () => {
  it("are closed until the table has a paid bill", async () => {
    const g = await newTableGuest("R1");
    await order(g.hash, "later", "cash");
    expect(await feedbackState(g.hash)).toEqual({ eligible: false });
    await expect(submit(g.hash, 5)).rejects.toThrow("feedback_unavailable");
  });

  it("open once paid, save one review per device, and return the Google link", async () => {
    await asService(db, (tx) => tx.query("update public.restaurant_settings set google_review_url = 'https://g.page/r/review-co/review' where restaurant_id = $1", [restaurant]));
    const g = await newTableGuest("R2");
    await order(g.hash, "later", "upi");
    await payBill(g.session_id);
    expect(await feedbackState(g.hash)).toMatchObject({ eligible: true, submitted: false, google_review_url: "https://g.page/r/review-co/review" });

    const r = await submit(g.hash, 5, 4, "  Lovely dosa  ");
    expect(r.google_review_url).toBe("https://g.page/r/review-co/review");
    await submit(g.hash, 1); // a repeat is ignored
    const rows = (await db.query<Row>("select rating, food_rating, service_rating, comment, order_id is not null as has_order from public.feedback where table_session_id = $1", [g.session_id])).rows;
    expect(rows).toEqual([{ rating: 5, food_rating: 5, service_rating: 4, comment: "Lovely dosa", has_order: true }]);
    expect(await feedbackState(g.hash)).toMatchObject({ submitted: true });
  });

  it("stay open for 12 hours after the table closes", async () => {
    const g = await newTableGuest("R3");
    await order(g.hash, "now", "cash");
    await payBill(g.session_id);
    await asService(db, async (tx) => {
      await tx.query("update public.table_sessions set status = 'closed', closed_at = now() where id = $1", [g.session_id]);
      await tx.query("update public.table_session_guests set status = 'expired' where session_id = $1", [g.session_id]);
    });
    expect(await feedbackState(g.hash)).toMatchObject({ eligible: true });
    await asService(db, (tx) => tx.query("update public.table_sessions set closed_at = now() - interval '13 hours' where id = $1", [g.session_id]));
    expect(await feedbackState(g.hash)).toEqual({ eligible: false });
  });

  it("reject out-of-range ratings, and only the service role can call them", async () => {
    const g = await newTableGuest("R4");
    await payBill(g.session_id);
    await expect(submit(g.hash, 0)).rejects.toThrow("invalid_request");
    await expect(submit(g.hash, 4, 6)).rejects.toThrow("invalid_request");
    await expect(asUser(db, owner, (tx) => tx.query("select public.guest_feedback_state('x')"))).rejects.toThrow("permission denied");
    await expect(asUser(db, owner, (tx) => tx.query("select public.submit_guest_feedback('x', 5::smallint)"))).rejects.toThrow("permission denied");
  });

  it("the Google link must be an https URL", async () => {
    await expect(
      asService(db, (tx) => tx.query("update public.restaurant_settings set google_review_url = 'javascript:alert(1)' where restaurant_id = $1", [restaurant])),
    ).rejects.toThrow();
  });
});

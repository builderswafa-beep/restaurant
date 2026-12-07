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

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@bill.test");
  cashier = await createUser(db, "cashier@bill.test");
  waiter = await createUser(db, "waiter@bill.test");

  const r = await asUser(
    db,
    owner,
    async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Bistro Bill', 'bistro-bill', 'Main') as id")).id,
    { commit: true },
  );
  restaurant = r;

  await asService(db, async (tx) => {
    branch = (await one<{ id: string }>(tx, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
    const cashierRole = (await one<{ id: string }>(tx, "select id from public.roles where restaurant_id = $1 and key = 'cashier'", [restaurant])).id;
    const waiterRole = (await one<{ id: string }>(tx, "select id from public.roles where restaurant_id = $1 and key = 'waiter'", [restaurant])).id;
    await tx.query(
      "insert into public.staff_memberships (restaurant_id, branch_id, user_id, role_id, status) values ($1, $2, $3, $4, 'active'), ($1, $2, $5, $6, 'active')",
      [restaurant, branch, cashier, cashierRole, waiter, waiterRole],
    );

    await tx.query("update public.restaurant_settings set service_charge_bps = 500 where restaurant_id = $1", [restaurant]);

    const taxRule = (
      await one<{ id: string }>(
        tx,
        "insert into public.tax_rules (restaurant_id, name, rate_bps, components, is_default) values ($1, 'GST 5%', 500, '[{\"name\":\"CGST\",\"rate_bps\":250},{\"name\":\"SGST\",\"rate_bps\":250}]'::jsonb, true) returning id",
        [restaurant],
      )
    ).id;

    const cat = (await one<{ id: string }>(tx, "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])).id;
    itemId = (
      await one<{ id: string }>(
        tx,
        "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, tax_rule_id, status) values ($1, $2, 'Truffle Pasta', 'truffle-pasta', 50000, $3, 'published') returning id",
        [restaurant, cat, taxRule],
      )
    ).id;

    const area = (await one<{ id: string }>(tx, "insert into public.dining_areas (restaurant_id, branch_id, name) values ($1, $2, 'Main') returning id", [restaurant, branch])).id;
    tableId = (await one<{ id: string }>(tx, "insert into public.restaurant_tables (restaurant_id, branch_id, dining_area_id, label) values ($1, $2, $3, 'B1') returning id", [restaurant, branch, area])).id;
  });
});

afterAll(async () => {
  await db?.close();
});

describe("POS, invoices, cash register & payments", () => {
  let cashSessionId: string;
  let sessionId: string;
  let invoiceId: string;

  it("opens a cash register and rejects a duplicate open register with the same name", async () => {
    await expectError(
      asUser(db, waiter, (tx) => tx.query("select public.open_cash_register($1, 'Main', 100000)", [branch])),
      "forbidden",
    );
    cashSessionId = await asUser(
      db,
      cashier,
      async (tx) => (await one<{ id: string }>(tx, "select public.open_cash_register($1, 'Main', 100000) as id", [branch])).id,
      { commit: true },
    );
    await expectError(
      asUser(db, cashier, (tx) => tx.query("select public.open_cash_register($1, 'Main', 50000)", [branch])),
      "register_already_open",
    );
  });

  it("creates a session invoice, enforces discount approval, and issues a gap-free number", async () => {
    const opened = await asUser(
      db,
      waiter,
      async (tx) => (await one<{ s: { session_id: string } }>(tx, "select public.open_table_session($1, 2) as s", [tableId])).s,
      { commit: true },
    );
    sessionId = opened.session_id;

    const orderId = await asUser(
      db,
      owner,
      async (tx) =>
        (
          await one<{ r: { order_id: string } }>(
            tx,
            "select public.place_staff_order($1, $2, $3::jsonb) as r",
            [sessionId, "bill-ord-0001", JSON.stringify([{ menu_item_id: itemId, quantity: 2 }])],
          )
        ).r.order_id,
      { commit: true },
    );
    await asUser(db, owner, (tx) => tx.query("select public.set_order_status($1, 'accept')", [orderId]), { commit: true });
    const ticketId = (await one<{ id: string }>(db, "select id from public.kitchen_tickets where order_id = $1", [orderId])).id;
    await asUser(db, owner, (tx) => tx.query("select public.set_ticket_status($1, 'ready')", [ticketId]), { commit: true });
    await asUser(db, waiter, (tx) => tx.query("select public.set_order_status($1, 'serve')", [orderId]), { commit: true });

    invoiceId = await asUser(
      db,
      cashier,
      async (tx) => (await one<{ id: string }>(tx, "select public.create_session_invoice($1, 'Acme Corp') as id", [sessionId])).id,
      { commit: true },
    );

    const inv = await one<{ subtotal_minor: string; tax_minor: string; service_charge_minor: string; total_minor: string }>(
      db,
      "select subtotal_minor, tax_minor, service_charge_minor, total_minor from public.invoices where id = $1",
      [invoiceId],
    );
    // 2 * 50000 = 100000 subtotal; 5% tax = 5000; 5% service charge = 5000 -> 110000
    expect(Number(inv.subtotal_minor)).toBe(100000);
    expect(Number(inv.tax_minor)).toBe(5000);
    expect(Number(inv.service_charge_minor)).toBe(5000);
    expect(Number(inv.total_minor)).toBe(110000);

    // 30% discount by cashier requires approval
    const discId = await asUser(
      db,
      cashier,
      async (tx) => (await one<{ id: string }>(tx, "select public.apply_invoice_discount($1, 'percentage', 3000, 'VIP') as id", [invoiceId])).id,
      { commit: true },
    );
    await expectError(asUser(db, cashier, (tx) => tx.query("select public.issue_invoice($1)", [invoiceId])), "unapproved_discount");
    await expectError(asUser(db, cashier, (tx) => tx.query("select public.approve_invoice_discount($1)", [discId])), "forbidden");

    await asUser(db, owner, (tx) => tx.query("select public.approve_invoice_discount($1)", [discId]), { commit: true });
    const invNum = await asUser(
      db,
      cashier,
      async (tx) => (await one<{ n: string }>(tx, "select public.issue_invoice($1) as n", [invoiceId])).n,
      { commit: true },
    );
    expect(invNum).toMatch(/^INV-\d{4}-\d{2}-0001$/);

    const tStatus = (await one<{ status: string }>(db, "select status from public.restaurant_tables where id = $1", [tableId])).status;
    expect(tStatus).toBe("payment_pending");
  });

  it("records partial cash payment, rejects overpayment, and reconciles cash register", async () => {
    const inv = await one<{ total_minor: string }>(db, "select total_minor from public.invoices where id = $1", [invoiceId]);
    const total = Number(inv.total_minor);
    const half = Math.floor(total / 2);

    const p1 = await asUser(
      db,
      cashier,
      async (tx) => (await one<{ id: string }>(tx, "select public.record_manual_payment($1, 'cash', $2, 0, null, null, 'cash-idem-0001') as id", [invoiceId, half])).id,
      { commit: true },
    );
    // Idempotent retry returns same payment id
    const p1Retry = await asUser(
      db,
      cashier,
      async (tx) => (await one<{ id: string }>(tx, "select public.record_manual_payment($1, 'cash', $2, 0, null, null, 'cash-idem-0001') as id", [invoiceId, half])).id,
      { commit: true },
    );
    expect(p1Retry).toBe(p1);

    await expectError(
      asUser(db, cashier, (tx) => tx.query("select public.record_manual_payment($1, 'card', $2, 0, 'SLIP1', null, 'card-overpay-1')", [invoiceId, total])),
      "overpayment",
    );

    const rem = total - half;
    await asUser(
      db,
      cashier,
      (tx) => tx.query("select public.record_manual_payment($1, 'upi', $2, 0, 'UPI-999', null, 'upi-idem-0002')", [invoiceId, rem]),
      { commit: true },
    );

    const paidInv = await one<{ status: string; paid_minor: string }>(db, "select status, paid_minor from public.invoices where id = $1", [invoiceId]);
    expect(paidInv.status).toBe("paid");
    expect(Number(paidInv.paid_minor)).toBe(total);

    // Table can now close cleanly
    await asUser(db, waiter, (tx) => tx.query("select public.close_table_session($1)", [sessionId]), { commit: true });

    // Close cash register: 100000 opening + half cash
    const closed = await asUser(
      db,
      cashier,
      async (tx) => (await one<{ r: { expected_cash_minor: number; variance_minor: number } }>(tx, "select public.close_cash_register($1, $2) as r", [cashSessionId, 100000 + half + 500])).r,
      { commit: true },
    );
    expect(closed.expected_cash_minor).toBe(100000 + half);
    expect(closed.variance_minor).toBe(500);
  });

  it("handles split bills, takeaway POS orders, verified webhooks, and refunds", async () => {
    const posOrder = await asUser(
      db,
      cashier,
      async (tx) =>
        (
          await one<{ id: string }>(
            tx,
            "select public.place_pos_order($1, $2::jsonb, 'pos-takeaway-001', 'Counter') as id",
            [branch, JSON.stringify([{ menu_item_id: itemId, quantity: 3 }])],
          )
        ).id,
      { commit: true },
    );

    const draftInv = await asUser(
      db,
      cashier,
      async (tx) => (await one<{ id: string }>(tx, "select public.create_order_invoice($1) as id", [posOrder])).id,
      { commit: true },
    );

    const origTotal = Number((await one<{ total_minor: string }>(db, "select total_minor from public.invoices where id = $1", [draftInv])).total_minor);
    const splits = await asUser(
      db,
      cashier,
      async (tx) => (await one<{ ids: string[] }>(tx, "select public.split_invoice_even($1, 2) as ids", [draftInv])).ids,
      { commit: true },
    );
    expect(splits).toHaveLength(2);

    const splitRows = (await db.query<{ total_minor: string }>("select total_minor from public.invoices where id = any($1::uuid[])", [splits])).rows;
    const splitSum = splitRows.reduce((acc, r) => acc + Number(r.total_minor), 0);
    expect(splitSum).toBe(origTotal);

    // Issue split 1 and test online webhook payment + refund
    const s1 = splits[0]!;
    await asUser(db, cashier, (tx) => tx.query("select public.issue_invoice($1)", [s1]), { commit: true });
    const s1Total = Number((await one<{ total_minor: string }>(db, "select total_minor from public.invoices where id = $1", [s1])).total_minor);

    const intentId = await asService(
      db,
      async (tx) =>
        (
          await one<{ id: string }>(
            tx,
            "select public.create_online_payment_intent($1, 'razorpay', $2, 'order_rzp_123', 'rzp-idem-001') as id",
            [s1, s1Total],
          )
        ).id,
    );

    // Invalid signature rejected
    const badSig = await asService(
      db,
      async (tx) =>
        (
          await one<{ r: { ok: boolean; error: string } }>(
            tx,
            "select public.apply_verified_webhook_payment('razorpay', 'evt_bad', 'payment.captured', '{}'::jsonb, false, 'order_rzp_123', 'pay_rzp_1', $1, 'succeeded') as r",
            [s1Total],
          )
        ).r,
    );
    expect(badSig.ok).toBe(false);
    expect(badSig.error).toBe("invalid_signature");

    // Valid webhook succeeds and is idempotent
    const okHook = await asService(
      db,
      async (tx) =>
        (
          await one<{ r: { ok: boolean } }>(
            tx,
            "select public.apply_verified_webhook_payment('razorpay', 'evt_good_1', 'payment.captured', '{}'::jsonb, true, 'order_rzp_123', 'pay_rzp_1', $1, 'succeeded') as r",
            [s1Total],
          )
        ).r,
    );
    expect(okHook.ok).toBe(true);

    const dupHook = await asService(
      db,
      async (tx) =>
        (
          await one<{ r: { duplicate: boolean } }>(
            tx,
            "select public.apply_verified_webhook_payment('razorpay', 'evt_good_1', 'payment.captured', '{}'::jsonb, true, 'order_rzp_123', 'pay_rzp_1', $1, 'succeeded') as r",
            [s1Total],
          )
        ).r,
    );
    expect(dupHook.duplicate).toBe(true);

    // Voiding a paid invoice is rejected; refunding requires billing.refund
    await expectError(asUser(db, cashier, (tx) => tx.query("select public.void_invoice($1, 'Mistake')", [s1])), "invalid_transition");
    await expectError(asUser(db, waiter, (tx) => tx.query("select public.record_refund($1, $2, 'Spilled')", [intentId, 1000])), "forbidden");

    await asUser(db, owner, (tx) => tx.query("select public.record_refund($1, $2, 'Customer cancelled', 'ref-idem-01')", [intentId, s1Total]), { commit: true });
    const refundedInv = await one<{ status: string; refunded_minor: string }>(db, "select status, refunded_minor from public.invoices where id = $1", [s1]);
    expect(refundedInv.status).toBe("refunded");
    expect(Number(refundedInv.refunded_minor)).toBe(s1Total);
  });
});

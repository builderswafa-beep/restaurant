import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asService,
  asUser,
  createTestDb,
  createUser,
  type TestDb,
} from "./harness";

/**
 * Billing edge cases (migration 20261207000400_billing): tenant isolation, payment and void rules,
 * discount approval, coupons, refunds, cash registers, split bills and payment webhooks.
 */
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
let cashier: string;
let waiter: string;
let outsider: string; // owner of a different restaurant
let restaurant: string;
let branch: string;
let itemId: string; // 10000 minor, no tax
let customerId: string;
let seq = 0;

const call = <T>(uid: string, sql: string, params: unknown[] = []) =>
  asUser(
    db,
    uid,
    async (tx) => (await one<{ r: T }>(tx, `select ${sql} as r`, params)).r,
    { commit: true },
  );
const invoice = (id: string) =>
  one<{
    status: string;
    total_minor: string;
    paid_minor: string;
    refunded_minor: string;
    discount_minor: string;
    subtotal_minor: string;
  }>(
    db,
    "select status, total_minor, paid_minor, refunded_minor, discount_minor, subtotal_minor from public.invoices where id = $1",
    [id],
  );

/** A takeaway order for `quantity` items at 100.00 and its draft invoice. */
async function draftInvoice(
  quantity = 1,
  customer: string | null = null,
): Promise<string> {
  seq += 1;
  const orderId = await call<string>(
    cashier,
    "public.place_pos_order($1, $2::jsonb, $3)",
    [
      branch,
      JSON.stringify([{ menu_item_id: itemId, quantity }]),
      `pos-rules-${String(seq).padStart(4, "0")}`,
    ],
  );
  const inv = await call<string>(cashier, "public.create_order_invoice($1)", [
    orderId,
  ]);
  if (customer)
    await asService(db, (tx) =>
      tx.query("update public.invoices set customer_id = $2 where id = $1", [
        inv,
        customer,
      ]),
    );
  return inv;
}
async function issuedInvoice(quantity = 1): Promise<string> {
  const inv = await draftInvoice(quantity);
  await call(cashier, "public.issue_invoice($1)", [inv]);
  return inv;
}

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@rules.test");
  cashier = await createUser(db, "cashier@rules.test");
  waiter = await createUser(db, "waiter@rules.test");
  outsider = await createUser(db, "outsider@rules.test");

  restaurant = await call<string>(
    owner,
    "public.create_restaurant('Rules Cafe', 'rules-cafe', 'Main')",
  );
  await call<string>(
    outsider,
    "public.create_restaurant('Other Cafe', 'other-cafe', 'Main')",
  );

  await asService(db, async (tx) => {
    branch = (
      await one<{ id: string }>(
        tx,
        "select id from public.branches where restaurant_id = $1",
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
      "insert into public.staff_memberships (restaurant_id, branch_id, user_id, role_id, status) values ($1, $2, $3, $4, 'active'), ($1, $2, $5, $6, 'active')",
      [
        restaurant,
        branch,
        cashier,
        await role("cashier"),
        waiter,
        await role("waiter"),
      ],
    );
    await tx.query(
      "update public.restaurant_settings set service_charge_bps = 0 where restaurant_id = $1",
      [restaurant],
    );
    const cat = (
      await one<{ id: string }>(
        tx,
        "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id",
        [restaurant],
      )
    ).id;
    itemId = (
      await one<{ id: string }>(
        tx,
        "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status) values ($1, $2, 'Thali', 'thali', 10000, 'published') returning id",
        [restaurant, cat],
      )
    ).id;
    customerId = (
      await one<{ id: string }>(
        tx,
        "insert into public.customers (restaurant_id, full_name, phone) values ($1, 'Kiran', '+919800000001') returning id",
        [restaurant],
      )
    ).id;
  });
});

afterAll(async () => {
  await db?.close();
});

describe("tenant isolation", () => {
  it("stops another restaurant's owner from touching our invoices, payments and registers", async () => {
    const inv = await issuedInvoice();
    const pay = await call<string>(
      cashier,
      "public.record_manual_payment($1, 'card', 10000, 0, null, null, 'iso-pay-0001')",
      [inv],
    );
    await expectError(
      call(outsider, "public.issue_invoice($1)", [await draftInvoice()]),
      "forbidden",
    );
    await expectError(
      call(
        outsider,
        "public.record_manual_payment($1, 'card', 1, 0, null, null, 'iso-pay-0002')",
        [inv],
      ),
      "forbidden",
    );
    await expectError(
      call(outsider, "public.void_invoice($1, 'x')", [inv]),
      "forbidden",
    );
    await expectError(
      call(outsider, "public.record_refund($1, 100, 'x')", [pay]),
      "forbidden",
    );
    await expectError(
      call(outsider, "public.open_cash_register($1, 'Sneaky', 0)", [branch]),
      "forbidden",
    );
    await expectError(
      call(
        outsider,
        "public.place_pos_order($1, $2::jsonb, 'iso-order-0001')",
        [branch, JSON.stringify([{ menu_item_id: itemId, quantity: 1 }])],
      ),
      "forbidden",
    );
  });

  it("keeps the payment webhook RPCs away from signed-in users", async () => {
    const inv = await issuedInvoice();
    await expectError(
      call(
        owner,
        "public.create_online_payment_intent($1, 'razorpay', 10000, 'order_x', 'intent-iso-01')",
        [inv],
      ),
      "permission denied",
    );
    await expectError(
      call(
        owner,
        "public.apply_verified_webhook_payment('razorpay', 'evt_x', 'payment.captured', '{}'::jsonb, true, 'order_x', 'pay_x', 10000, 'succeeded')",
      ),
      "permission denied",
    );
  });
});

describe("payments and voids", () => {
  it("only takes payments on issued invoices, from billing staff, for positive amounts", async () => {
    const draft = await draftInvoice();
    await expectError(
      call(
        cashier,
        "public.record_manual_payment($1, 'card', 10000, 0, null, null, 'pay-draft-01')",
        [draft],
      ),
      "invalid_transition",
    );
    const inv = await issuedInvoice();
    await expectError(
      call(
        waiter,
        "public.record_manual_payment($1, 'card', 10000, 0, null, null, 'pay-waiter-1')",
        [inv],
      ),
      "forbidden",
    );
    await expectError(
      call(
        cashier,
        "public.record_manual_payment($1, 'card', 0, 0, null, null, 'pay-zero-001')",
        [inv],
      ),
      "invalid_request",
    );
    await expectError(
      call(
        cashier,
        "public.record_manual_payment($1, 'card', 100, -5, null, null, 'pay-tip-0001')",
        [inv],
      ),
      "invalid_request",
    );
    await expectError(
      call(
        cashier,
        "public.record_manual_payment($1, 'online', 100, 0, null, null, 'pay-online-1')",
        [inv],
      ),
      "invalid_request",
    );
  });

  it("requires a reason to void, voids unpaid invoices, and refuses part-paid ones", async () => {
    const inv = await issuedInvoice();
    await expectError(
      call(cashier, "public.void_invoice($1, '  ')", [inv]),
      "reason_required",
    );
    await call(cashier, "public.void_invoice($1, 'Customer left')", [inv]);
    expect((await invoice(inv)).status).toBe("void");
    await expectError(
      call(
        cashier,
        "public.record_manual_payment($1, 'card', 100, 0, null, null, 'pay-void-001')",
        [inv],
      ),
      "invalid_transition",
    );

    const partPaid = await issuedInvoice(2);
    await call(
      cashier,
      "public.record_manual_payment($1, 'card', 5000, 0, null, null, 'pay-part-001')",
      [partPaid],
    );
    expect((await invoice(partPaid)).status).toBe("partially_paid");
    await expectError(
      call(cashier, "public.void_invoice($1, 'Oops')", [partPaid]),
      "invalid_transition",
    );

    const draft = await draftInvoice();
    await call(cashier, "public.void_invoice($1, 'Wrong table')", [draft]);
    expect(
      (await db.query("select 1 from public.invoices where id = $1", [draft]))
        .rows,
    ).toHaveLength(0);
  });

  it("rejects a cash payment into a closed register", async () => {
    const reg = await call<string>(
      cashier,
      "public.open_cash_register($1, 'Bar', 0)",
      [branch],
    );
    await call(cashier, "public.close_cash_register($1, 0)", [reg]);
    await expectError(
      call(cashier, "public.close_cash_register($1, 0)", [reg]),
      "invalid_transition",
    );
    const inv = await issuedInvoice();
    await expectError(
      call(
        cashier,
        "public.record_manual_payment($1, 'cash', 10000, 0, null, $2, 'pay-closed-1')",
        [inv, reg],
      ),
      "cash_register_closed",
    );
    await expectError(
      call(cashier, "public.open_cash_register($1, 'Neg', -1)", [branch]),
      "invalid_request",
    );
  });
});

describe("discounts and coupons", () => {
  it("lets a cashier give up to 20% without approval but not more by stacking discounts", async () => {
    const small = await draftInvoice();
    await call(
      cashier,
      "public.apply_invoice_discount($1, 'percentage', 1000, 'Regular')",
      [small],
    );
    await call(cashier, "public.issue_invoice($1)", [small]);
    expect(Number((await invoice(small)).total_minor)).toBe(9000);

    // Two 15% discounts make 30%: that needs a manager, just like a single 30% discount.
    const stacked = await draftInvoice();
    await call(
      cashier,
      "public.apply_invoice_discount($1, 'percentage', 1500, 'Part 1')",
      [stacked],
    );
    await call(
      cashier,
      "public.apply_invoice_discount($1, 'percentage', 1500, 'Part 2')",
      [stacked],
    );
    await expectError(
      call(cashier, "public.issue_invoice($1)", [stacked]),
      "unapproved_discount",
    );
  });

  it("caps discounts at the subtotal and freezes them once issued", async () => {
    const inv = await draftInvoice();
    await call(
      owner,
      "public.apply_invoice_discount($1, 'fixed', 50000, 'Comp')",
      [inv],
    );
    expect(Number((await invoice(inv)).total_minor)).toBe(0);
    await expectError(
      call(
        cashier,
        "public.apply_invoice_discount($1, 'percentage', 10001, 'Too much')",
        [await draftInvoice()],
      ),
      "invalid_request",
    );

    const issued = await draftInvoice();
    const disc = await call<string>(
      cashier,
      "public.apply_invoice_discount($1, 'percentage', 500, 'Small')",
      [issued],
    );
    await call(cashier, "public.issue_invoice($1)", [issued]);
    await expectError(
      call(cashier, "public.remove_invoice_discount($1)", [disc]),
      "invalid_transition",
    );
    await expectError(
      call(
        cashier,
        "public.apply_invoice_discount($1, 'percentage', 500, 'Late')",
        [issued],
      ),
      "invalid_transition",
    );
    await expectError(
      call(
        waiter,
        "public.apply_invoice_discount($1, 'percentage', 500, 'Waiter')",
        [await draftInvoice()],
      ),
      "forbidden",
    );
  });

  it("validates coupons and counts each use once", async () => {
    await asService(db, (tx) =>
      tx.query(
        `insert into public.coupons (restaurant_id, code, discount_type, value, min_order_minor, usage_limit, ends_at, starts_at) values
           ($1, 'SAVE10', 'percentage', 1000, 15000, 2, null, null),
           ($1, 'OLD', 'percentage', 1000, 0, null, now() - interval '1 day', now() - interval '10 days')`,
        [restaurant],
      ),
    );
    const usage = async () =>
      (
        await one<{ used_count: number }>(
          db,
          "select used_count from public.coupons where code = 'SAVE10' and restaurant_id = $1",
          [restaurant],
        )
      ).used_count;

    await expectError(
      call(
        cashier,
        "public.apply_invoice_discount($1, null, null, null, 'save10')",
        [await draftInvoice(1)],
      ),
      "coupon_min_order",
    );
    await expectError(
      call(
        cashier,
        "public.apply_invoice_discount($1, null, null, null, 'OLD')",
        [await draftInvoice(2)],
      ),
      "coupon_expired",
    );
    await expectError(
      call(
        cashier,
        "public.apply_invoice_discount($1, null, null, null, 'NOPE')",
        [await draftInvoice(2)],
      ),
      "coupon_invalid",
    );

    const inv = await draftInvoice(2);
    await call(
      cashier,
      "public.apply_invoice_discount($1, null, null, null, 'save10')",
      [inv],
    );
    expect(Number((await invoice(inv)).discount_minor)).toBe(2000);
    expect(await usage()).toBe(1);

    // The same coupon can't be applied to the same bill twice.
    await expectError(
      call(
        cashier,
        "public.apply_invoice_discount($1, null, null, null, 'SAVE10')",
        [inv],
      ),
      "coupon_already_applied",
    );
    expect(Number((await invoice(inv)).discount_minor)).toBe(2000);
    expect(await usage()).toBe(1);

    // Voiding a draft bill gives the coupon use back.
    await call(cashier, "public.void_invoice($1, 'Changed mind')", [inv]);
    expect(await usage()).toBe(0);

    const a = await draftInvoice(2);
    const b = await draftInvoice(2);
    const c = await draftInvoice(2);
    await call(
      cashier,
      "public.apply_invoice_discount($1, null, null, null, 'SAVE10')",
      [a],
    );
    await call(
      cashier,
      "public.apply_invoice_discount($1, null, null, null, 'SAVE10')",
      [b],
    );
    await expectError(
      call(
        cashier,
        "public.apply_invoice_discount($1, null, null, null, 'SAVE10')",
        [c],
      ),
      "coupon_limit_reached",
    );
  });

  it("enforces customer-only coupons and the per-customer limit", async () => {
    await asService(db, (tx) =>
      tx.query(
        "insert into public.coupons (restaurant_id, code, discount_type, value, requires_customer, per_customer_limit) values ($1, 'MEMBER', 'fixed', 500, true, 1)",
        [restaurant],
      ),
    );
    await expectError(
      call(
        cashier,
        "public.apply_invoice_discount($1, null, null, null, 'MEMBER')",
        [await draftInvoice()],
      ),
      "customer_required",
    );
    const first = await draftInvoice(1, customerId);
    await call(
      cashier,
      "public.apply_invoice_discount($1, null, null, null, 'MEMBER')",
      [first],
    );
    await call(cashier, "public.issue_invoice($1)", [first]);
    await expectError(
      call(
        cashier,
        "public.apply_invoice_discount($1, null, null, null, 'MEMBER')",
        [await draftInvoice(1, customerId)],
      ),
      "coupon_limit_reached",
    );
  });
});

describe("refunds and cash reconciliation", () => {
  it("handles partial refunds, blocks over-refunds and takes cash refunds out of the drawer", async () => {
    const reg = await call<string>(
      cashier,
      "public.open_cash_register($1, 'Front', 20000)",
      [branch],
    );
    const inv = await issuedInvoice(2);
    const pay = await call<string>(
      cashier,
      "public.record_manual_payment($1, 'cash', 20000, 0, null, $2, 'pay-refund-01')",
      [inv, reg],
    );

    await expectError(
      call(owner, "public.record_refund($1, 500, '')", [pay]),
      "reason_required",
    );
    await expectError(
      call(cashier, "public.record_refund($1, 500, 'No refund right')", [pay]),
      "forbidden",
    );
    const r1 = await call<string>(
      owner,
      "public.record_refund($1, 5000, 'Cold food', 'refund-part-01')",
      [pay],
    );
    expect(
      await call<string>(
        owner,
        "public.record_refund($1, 5000, 'Cold food', 'refund-part-01')",
        [pay],
      ),
    ).toBe(r1);

    expect(
      (
        await one<{ status: string }>(
          db,
          "select status from public.payments where id = $1",
          [pay],
        )
      ).status,
    ).toBe("partially_refunded");
    const afterPartial = await invoice(inv);
    expect(afterPartial.status).toBe("paid");
    expect(Number(afterPartial.refunded_minor)).toBe(5000);

    await expectError(
      call(owner, "public.record_refund($1, 15001, 'Too much')", [pay]),
      "invalid_request",
    );
    await call(owner, "public.record_refund($1, 15000, 'Rest of it')", [pay]);
    expect((await invoice(inv)).status).toBe("refunded");
    await expectError(
      call(owner, "public.record_refund($1, 1, 'Again')", [pay]),
      "invalid_transition",
    );

    const closed = await call<{
      expected_cash_minor: number;
      variance_minor: number;
    }>(cashier, "public.close_cash_register($1, 20000)", [reg]);
    expect(closed.expected_cash_minor).toBe(20000); // float 20000 + 20000 cash in - 20000 refunded
    expect(closed.variance_minor).toBe(0);
  });

  it("needs an open register for cash, and counts a later refund in the drawer it left", async () => {
    const inv = await issuedInvoice(2);
    const payCash = "public.record_manual_payment($1, 'cash', 20000, 0, null, null, 'pay-day-one')";
    await expectError(call(cashier, payCash, [inv]), "cash_register_required");
    expect((await invoice(inv)).status).toBe("issued");

    const day1 = await call<string>(cashier, "public.open_cash_register($1, 'Day 1', 1000)", [branch]);
    const pay = await call<string>(cashier, payCash, [inv]);
    type Closed = { expected_cash_minor: number; variance_minor: number };
    const first = await call<Closed>(cashier, "public.close_cash_register($1, 21000)", [day1]);
    expect(first).toMatchObject({ expected_cash_minor: 21000, variance_minor: 0 });

    await expectError(
      call(owner, "public.record_refund($1, 3000, 'Next day complaint')", [pay]),
      "cash_register_required",
    );
    const day2 = await call<string>(cashier, "public.open_cash_register($1, 'Day 2', 5000)", [branch]);
    await call(owner, "public.record_refund($1, 3000, 'Next day complaint')", [pay]);
    const second = await call<Closed>(cashier, "public.close_cash_register($1, 2000)", [day2]);
    expect(second).toMatchObject({ expected_cash_minor: 2000, variance_minor: 0 });
  });

  it("still refunds card payments with no register open", async () => {
    const inv = await issuedInvoice();
    const pay = await call<string>(cashier, "public.record_manual_payment($1, 'card', 10000, 0, null, null, 'pay-card-noreg')", [inv]);
    await call(owner, "public.record_refund($1, 10000, 'Card refund')", [pay]);
    expect((await invoice(inv)).status).toBe("refunded");
  });
});

describe("split bills", () => {
  it("only splits drafts into 2 to 12 parts", async () => {
    const draft = await draftInvoice(3);
    await expectError(
      call(cashier, "public.split_invoice_even($1, 1)", [draft]),
      "invalid_request",
    );
    await expectError(
      call(cashier, "public.split_invoice_even($1, 13)", [draft]),
      "invalid_request",
    );
    await expectError(
      call(cashier, "public.split_invoice_even($1, 2)", [
        await issuedInvoice(),
      ]),
      "invalid_transition",
    );
    const parts = await call<string[]>(
      cashier,
      "public.split_invoice_even($1, 3)",
      [draft],
    );
    const totals = await Promise.all(
      parts.map(async (p) => Number((await invoice(p)).total_minor)),
    );
    expect(totals).toEqual([10000, 10000, 10000]);
  });

  it("keeps each share's total when it is issued or discounted (tax and service charge are not added twice)", async () => {
    const draft = await draftInvoice(2); // 200.00
    await asService(db, async (tx) => {
      await tx.query(
        "update public.restaurant_settings set service_charge_bps = 1000 where restaurant_id = $1",
        [restaurant],
      );
      // 5% tax on the items: 10.00.
      await tx.query(
        "update public.invoice_items set tax_rate_bps = 500, tax_minor = 1000 where invoice_id = $1",
        [draft],
      );
      await tx.query("select app.recalculate_invoice($1)", [draft]);
    });
    try {
      // 200.00 + 10.00 tax + 20.00 service charge.
      expect(Number((await invoice(draft)).total_minor)).toBe(23000);

      const [first, second] = await call<string[]>(
        cashier,
        "public.split_invoice_even($1, 2)",
        [draft],
      );
      expect(Number((await invoice(first!)).total_minor)).toBe(11500);
      expect(Number((await invoice(second!)).total_minor)).toBe(11500);

      await call(cashier, "public.issue_invoice($1)", [first]);
      expect(Number((await invoice(first!)).total_minor)).toBe(11500);

      // A 10% discount on a share is worked out from that share (100.00), not the whole bill.
      await call(
        cashier,
        "public.apply_invoice_discount($1, 'percentage', 1000, 'Regular')",
        [second],
      );
      const after = await invoice(second!);
      expect(Number(after.subtotal_minor)).toBe(10000);
      expect(Number(after.discount_minor)).toBe(1000);
      // 90.00 + 4.50 tax + 9.00 service charge.
      expect(Number(after.total_minor)).toBe(10350);
    } finally {
      await asService(db, (tx) =>
        tx.query(
          "update public.restaurant_settings set service_charge_bps = 0 where restaurant_id = $1",
          [restaurant],
        ),
      );
    }
  });
});

describe("payment webhooks", () => {
  const hook = (
    inv: string,
    evt: string,
    order: string,
    amount: number,
    status = "succeeded",
  ) =>
    asService(
      db,
      async (tx) =>
        (
          await one<{
            r: { ok: boolean; error?: string; duplicate?: boolean };
          }>(
            tx,
            `select public.apply_verified_webhook_payment('razorpay', $1, 'payment.captured', '{}'::jsonb, true, $2, $3, $4, $5::public.payment_status) as r`,
            [evt, order, `pay_${evt}`, amount, status],
          )
        ).r,
    );
  const intent = (inv: string, order: string, amount: number) =>
    asService(
      db,
      async (tx) =>
        (
          await one<{ id: string }>(
            tx,
            "select public.create_online_payment_intent($1, 'razorpay', $2, $3, $4) as id",
            [inv, amount, order, `intent-${order}`],
          )
        ).id,
    );
  const payment = (id: string) =>
    one<{ status: string }>(
      db,
      "select status from public.payments where id = $1",
      [id],
    );

  it("rejects amount mismatches and records failures without paying the invoice", async () => {
    const inv = await issuedInvoice();
    const p = await intent(inv, "order_mismatch", 10000);
    expect(await hook(inv, "evt_mm", "order_mismatch", 9999)).toMatchObject({
      ok: false,
      error: "amount_mismatch",
    });
    expect((await payment(p)).status).toBe("pending");

    const inv2 = await issuedInvoice();
    const p2 = await intent(inv2, "order_fail", 10000);
    expect(
      (await hook(inv2, "evt_fail", "order_fail", 10000, "failed")).ok,
    ).toBe(true);
    expect((await payment(p2)).status).toBe("failed");
    expect((await invoice(inv2)).status).toBe("issued");

    expect(
      await hook(inv2, "evt_unknown", "order_nobody", 10000),
    ).toMatchObject({ ok: false, error: "payment_not_found" });
  });

  it("never lets a late failure undo a captured payment", async () => {
    const inv = await issuedInvoice();
    const p = await intent(inv, "order_late", 10000);
    await hook(inv, "evt_late_ok", "order_late", 10000);
    await hook(inv, "evt_late_fail", "order_late", 10000, "failed");
    expect((await payment(p)).status).toBe("succeeded");
    expect((await invoice(inv)).status).toBe("paid");
  });

  it("refuses new online payments once an invoice is fully paid", async () => {
    const inv = await issuedInvoice();
    await call(
      cashier,
      "public.record_manual_payment($1, 'card', 10000, 0, null, null, 'pay-full-0001')",
      [inv],
    );
    await expectError(
      intent(inv, "order_after_paid", 10000),
      "invalid_transition",
    );
  });
});

describe("loyalty earn and redeem", () => {
  const points = async (customer: string) =>
    (await one<{ loyalty_points: number }>(db, "select loyalty_points from public.customers where id = $1", [customer]))
      .loyalty_points;
  async function newCustomer(name: string, startPoints = 0): Promise<string> {
    const id = (
      await one<{ id: string }>(
        db,
        "insert into public.customers (restaurant_id, full_name, phone) values ($1, $2, $3) returning id",
        [restaurant, name, `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`],
      )
    ).id;
    if (startPoints > 0) await call(owner, "public.adjust_loyalty_points($1, 'adjust', $2, 'Start')", [id, startPoints]);
    return id;
  }
  /** Draft for `quantity` × 100.00 linked to `customer` by the cashier. */
  async function customerDraft(customer: string, quantity = 1): Promise<string> {
    const inv = await draftInvoice(quantity);
    await call(cashier, "public.set_invoice_customer($1, $2)", [inv, customer]);
    return inv;
  }
  const setConfig = (enabled: boolean, rate = 1, value = 10, min = 50) =>
    call(owner, "public.update_loyalty_config($1, $2, $3, $4, $5)", [restaurant, enabled, rate, value, min]);

  it("lets only settings managers change the program and validates it", async () => {
    await expectError(call(cashier, "public.update_loyalty_config($1, true, 1, 10, 0)", [restaurant]), "forbidden");
    await expectError(call(outsider, "public.update_loyalty_config($1, true, 1, 10, 0)", [restaurant]), "forbidden");
    await expectError(call(owner, "public.update_loyalty_config($1, true, 0, 10, 0)", [restaurant]), "invalid_request");
    await expectError(call(owner, "public.update_loyalty_config($1, true, 1.234, 10, 0)", [restaurant]), "invalid_request");
    await expectError(call(owner, "public.update_loyalty_config($1, true, 1, 0, 0)", [restaurant]), "invalid_request");
    await setConfig(true);
    const cfg = await one<{ c: { enabled: boolean; points_per_100_minor: number; redeem_value_minor: number; min_redeem_points: number } }>(
      db,
      "select loyalty_config as c from public.restaurant_settings where restaurant_id = $1",
      [restaurant],
    );
    expect(cfg.c).toEqual({ enabled: true, points_per_100_minor: 1, redeem_value_minor: 10, min_redeem_points: 50 });
  });

  it("links customers to bills only for billing staff of the same restaurant", async () => {
    const c = await newCustomer("Link");
    const inv = await draftInvoice();
    await expectError(call(waiter, "public.set_invoice_customer($1, $2)", [inv, c]), "forbidden");
    await expectError(call(outsider, "public.set_invoice_customer($1, $2)", [inv, c]), "forbidden");
    await expectError(call(cashier, "public.set_invoice_customer($1, gen_random_uuid())", [inv]), "invalid_request");
    await call(cashier, "public.set_invoice_customer($1, $2)", [inv, c]);
    await call(cashier, "public.set_invoice_customer($1, null)", [inv]);
    expect((await one<{ customer_id: string | null }>(db, "select customer_id from public.invoices where id = $1", [inv])).customer_id).toBeNull();
  });

  it("earns points once when a bill with a customer is paid", async () => {
    await setConfig(true);
    const c = await newCustomer("Earner");
    const inv = await customerDraft(c, 1);
    await call(cashier, "public.issue_invoice($1)", [inv]);
    await call(cashier, "public.record_manual_payment($1, 'card', 4000, 0, null, null, 'loy-earn-01')", [inv]);
    expect(await points(c)).toBe(0); // part-paid earns nothing yet
    await call(cashier, "public.record_manual_payment($1, 'card', 6000, 0, null, null, 'loy-earn-02')", [inv]);
    expect(await points(c)).toBe(100); // 1 point per 1.00 of 100.00
    expect(
      (await one<{ n: number }>(db, "select count(*)::int as n from public.loyalty_transactions where invoice_id = $1 and kind = 'earn'", [inv])).n,
    ).toBe(1);
  });

  it("redeems points as a discount and gives them back when removed or voided", async () => {
    await setConfig(true);
    const c = await newCustomer("Redeemer", 100);
    const other = await newCustomer("Other", 100);
    const inv = await customerDraft(c, 1);

    await expectError(call(cashier, "public.redeem_loyalty_points($1, 40)", [inv]), "loyalty_min_points");
    await expectError(call(cashier, "public.redeem_loyalty_points($1, 200)", [inv]), "insufficient_points");
    await expectError(call(waiter, "public.redeem_loyalty_points($1, 60)", [inv]), "forbidden");
    await call(cashier, "public.redeem_loyalty_points($1, 60)", [inv]);
    expect(await points(c)).toBe(40);
    const after = await invoice(inv);
    expect(Number(after.discount_minor)).toBe(600); // 60 points × 0.10
    expect(Number(after.total_minor)).toBe(9400);
    await expectError(call(cashier, "public.redeem_loyalty_points($1, 60)", [inv]), "loyalty_already_applied");
    await expectError(call(cashier, "public.set_invoice_customer($1, $2)", [inv, other]), "loyalty_applied");

    // Points discounts don't use up the cashier's 20% staff allowance.
    await call(cashier, "public.apply_invoice_discount($1, 'percentage', 2000, 'Regular')", [inv]);
    expect(
      (await one<{ n: number }>(db, "select count(*)::int as n from public.invoice_discounts where invoice_id = $1 and requires_approval", [inv])).n,
    ).toBe(0);

    const disc = (
      await one<{ id: string }>(db, "select id from public.invoice_discounts where invoice_id = $1 and loyalty_points is not null", [inv])
    ).id;
    await call(cashier, "public.remove_invoice_discount($1)", [disc]);
    expect(await points(c)).toBe(100);

    await call(cashier, "public.redeem_loyalty_points($1, 60)", [inv]);
    expect(await points(c)).toBe(40);
    await call(cashier, "public.void_invoice($1, 'Walked out')", [inv]);
    expect(await points(c)).toBe(100);

    const issued = await customerDraft(c, 1);
    await call(cashier, "public.redeem_loyalty_points($1, 60)", [issued]);
    await call(cashier, "public.issue_invoice($1)", [issued]);
    expect(await points(c)).toBe(40);
    await call(cashier, "public.void_invoice($1, 'Wrong table')", [issued]);
    expect(await points(c)).toBe(100);
  });

  it("refuses redemptions without a customer, while disabled, or worth more than the bill", async () => {
    await setConfig(true);
    const rich = await newCustomer("Rich", 2000);
    await expectError(call(cashier, "public.redeem_loyalty_points($1, 60)", [await draftInvoice()]), "customer_not_linked");
    const inv = await customerDraft(rich, 1);
    await expectError(call(cashier, "public.redeem_loyalty_points($1, 1001)", [inv]), "loyalty_exceeds_bill");
    await call(cashier, "public.redeem_loyalty_points($1, 1000)", [inv]); // exactly 100.00
    expect(Number((await invoice(inv)).total_minor)).toBe(0);

    await setConfig(false);
    const inv2 = await customerDraft(rich, 1);
    await expectError(call(cashier, "public.redeem_loyalty_points($1, 60)", [inv2]), "loyalty_disabled");
    await call(cashier, "public.issue_invoice($1)", [inv2]);
    await call(cashier, "public.record_manual_payment($1, 'card', 10000, 0, null, null, 'loy-off-01')", [inv2]);
    expect(await points(rich)).toBe(1000); // nothing earned while the program is off
  });

  it("takes back earned points on refunds and returns spent points on a full refund", async () => {
    await setConfig(true);
    const c = await newCustomer("Refunded", 100);
    const inv = await customerDraft(c, 2);
    await call(cashier, "public.redeem_loyalty_points($1, 50)", [inv]); // 5.00 off
    await call(cashier, "public.issue_invoice($1)", [inv]);
    const pay = await call<string>(cashier, "public.record_manual_payment($1, 'card', 19500, 0, null, null, 'loy-ref-01')", [inv]);
    expect(await points(c)).toBe(50 + 195);

    await call(owner, "public.record_refund($1, 9750, 'Half cold', 'loy-ref-r1')", [pay]);
    expect(await points(c)).toBe(245 - 97); // floor(195 × 1/2)
    await call(owner, "public.record_refund($1, 9750, 'Rest', 'loy-ref-r2')", [pay]);
    expect((await invoice(inv)).status).toBe("refunded");
    expect(await points(c)).toBe(100); // all 195 earned taken back, 50 spent returned
  });
});

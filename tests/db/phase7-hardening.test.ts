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
let outsider: string;
let restaurant: string;
let branch: string;
let itemId: string;

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@p7.test");
  outsider = await createUser(db, "outsider@p7.test");

  restaurant = await asUser(
    db,
    owner,
    async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Phase7 Bistro', 'p7-bistro', 'Main') as id")).id,
    { commit: true },
  );

  await asService(db, async (tx) => {
    branch = (await one<{ id: string }>(tx, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
    const taxRule = (
      await one<{ id: string }>(
        tx,
        "insert into public.tax_rules (restaurant_id, name, rate_bps, components, is_default) values ($1, 'GST 5%', 500, '[{\"name\":\"CGST\",\"rate_bps\":250},{\"name\":\"SGST\",\"rate_bps\":250}]'::jsonb, true) returning id",
        [restaurant],
      )
    ).id;
    const cat = (
      await one<{ id: string }>(tx, "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])
    ).id;
    itemId = (
      await one<{ id: string }>(
        tx,
        "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, tax_rule_id, status) values ($1, $2, 'Dosa', 'dosa', 10000, $3, 'published') returning id",
        [restaurant, cat, taxRule],
      )
    ).id;
  });
});

afterAll(async () => {
  await db.close();
});

describe("Phase 7 hardening", () => {
  it("enforces per-plan storage quotas and blocks non-members", async () => {
    await asUser(db, outsider, async (tx) => {
      await expectError(
        tx.query("select public.check_restaurant_storage_quota($1, 1024)", [restaurant]),
        "forbidden",
      );
    });

    await asService(db, async (tx) => {
      await tx.query(
        "update public.subscription_plans set max_storage_mb = 1 where id = (select plan_id from public.restaurant_subscriptions where restaurant_id = $1 limit 1)",
        [restaurant],
      );
    });

    // Usage is measured from the files actually in storage, not from what the browser reports.
    const store = (name: string, size: number, bucket = "menu-media") =>
      asService(db, (tx) =>
        tx.query("insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3::jsonb)", [
          bucket,
          name,
          JSON.stringify({ size }),
        ]),
      );
    const quota = () =>
      asUser(db, owner, async (tx) =>
        one<{ res: { allowed: boolean; used_bytes: number; limit_bytes: number } }>(
          tx,
          "select public.check_restaurant_storage_quota($1, 0) as res",
          [restaurant],
        ),
      );

    await store(`${restaurant}/items/x/photo.webp`, 600000);
    await store("00000000-0000-0000-0000-000000000000/items/x/other.webp", 5000000); // another restaurant
    const okRes = await quota();
    expect(okRes.res.allowed).toBe(true);
    expect(Number(okRes.res.used_bytes)).toBe(600000);
    expect(Number(okRes.res.limit_bytes)).toBe(1024 * 1024);

    await store(`${restaurant}/items/x/model.glb`, 500000, "food-3d");
    const overRes = await quota();
    expect(Number(overRes.res.used_bytes)).toBe(1100000);
    expect(overRes.res.allowed).toBe(false);
  });

  it("blocks a second pending online payment intent exceeding the unpaid balance", async () => {
    const invId = await asUser(
      db,
      owner,
      async (tx) => {
        const o = await one<{ id: string }>(
          tx,
          "select public.place_pos_order($1, $2::jsonb, 'pos-p7-key-001', 'Counter') as id",
          [branch, JSON.stringify([{ menu_item_id: itemId, quantity: 1 }])],
        );
        const inv = await one<{ id: string }>(tx, "select public.create_order_invoice($1) as id", [o.id]);
        await tx.query("select public.issue_invoice($1)", [inv.id]);
        return inv.id;
      },
      { commit: true },
    );

    const invTotal = await asService(
      db,
      async (tx) => {
        const inv = await one<{ total_minor: number }>(tx, "select total_minor from public.invoices where id = $1", [invId]);
        await tx.query("select public.create_online_payment_intent($1, 'razorpay', $2, 'ord_1', 'pay_p7_intent_001')", [invId, inv.total_minor]);
        return inv.total_minor;
      },
    );

    await expectError(
      asService(db, (tx) =>
        tx.query("select public.create_online_payment_intent($1, 'razorpay', $2, 'ord_2', 'pay_p7_intent_002')", [invId, invTotal]),
      ),
      "pending_payment_exists",
    );

    // An abandoned checkout stops blocking a retry after 30 minutes.
    await asService(db, (tx) =>
      tx.query("update public.payments set created_at = now() - interval '31 minutes' where idempotency_key = 'pay_p7_intent_001'"),
    );
    await asService(db, (tx) =>
      tx.query("select public.create_online_payment_intent($1, 'razorpay', $2, 'ord_3', 'pay_p7_intent_003')", [invId, invTotal]),
    );
  });

  it("keeps void invoices void when a verified webhook payment arrives", async () => {
    const invId = await asUser(
      db,
      owner,
      async (tx) => {
        const o = await one<{ id: string }>(
          tx,
          "select public.place_pos_order($1, $2::jsonb, 'pos-p7-key-002', 'Counter') as id",
          [branch, JSON.stringify([{ menu_item_id: itemId, quantity: 1 }])],
        );
        const inv = await one<{ id: string }>(tx, "select public.create_order_invoice($1) as id", [o.id]);
        await tx.query("select public.issue_invoice($1)", [inv.id]);
        return inv.id;
      },
      { commit: true },
    );

    await asService(db, async (tx) => {
      const inv = await one<{ total_minor: number }>(tx, "select total_minor from public.invoices where id = $1", [invId]);
      await tx.query("select public.create_online_payment_intent($1, 'stripe', $2, 'cs_void_1', 'pay_void_1')", [invId, inv.total_minor]);
    });

    await asUser(
      db,
      owner,
      async (tx) => {
        await tx.query("select public.void_invoice($1, 'Customer left')", [invId]);
      },
      { commit: true },
    );

    await asService(db, async (tx) => {
      const inv = await one<{ total_minor: number }>(tx, "select total_minor from public.invoices where id = $1", [invId]);
      const res = await one<{ r: { ok: boolean; warning?: string } }>(
        tx,
        "select public.apply_verified_webhook_payment('stripe', 'evt_void_1', 'checkout.session.completed', '{}'::jsonb, true, 'cs_void_1', 'pi_void_1', $1, 'succeeded', null) as r",
        [inv.total_minor],
      );
      expect(res.r.ok).toBe(true);
      expect(res.r.warning).toBe("void_invoice_payment");

      const after = await one<{ status: string; paid_minor: number }>(tx, "select status, paid_minor from public.invoices where id = $1", [invId]);
      expect(after.status).toBe("void");
      expect(after.paid_minor).toBe(0);
    });
  });

  it("caps invoice paid_minor and flags overpayment if an invoice is already paid", async () => {
    const invId = await asUser(
      db,
      owner,
      async (tx) => {
        const o = await one<{ id: string }>(
          tx,
          "select public.place_pos_order($1, $2::jsonb, 'pos-p7-key-003', 'Counter') as id",
          [branch, JSON.stringify([{ menu_item_id: itemId, quantity: 1 }])],
        );
        const inv = await one<{ id: string }>(tx, "select public.create_order_invoice($1) as id", [o.id]);
        await tx.query("select public.issue_invoice($1)", [inv.id]);
        return inv.id;
      },
      { commit: true },
    );

    await asService(db, async (tx) => {
      const inv = await one<{ total_minor: number }>(tx, "select total_minor from public.invoices where id = $1", [invId]);
      await tx.query("select public.create_online_payment_intent($1, 'razorpay', $2, 'ord_over_1', 'pay_over_1')", [invId, inv.total_minor]);
      // Mark invoice paid via cash in the meantime
      await tx.query("update public.invoices set paid_minor = total_minor, status = 'paid' where id = $1", [invId]);

      const res = await one<{ r: { ok: boolean; warning?: string } }>(
        tx,
        "select public.apply_verified_webhook_payment('razorpay', 'evt_over_1', 'payment.captured', '{}'::jsonb, true, 'ord_over_1', 'rp_over_1', $1, 'succeeded', null) as r",
        [inv.total_minor],
      );
      expect(res.r.ok).toBe(true);
      expect(res.r.warning).toBe("overpayment");

      const after = await one<{ status: string; paid_minor: number; total_minor: number }>(
        tx,
        "select status, paid_minor, total_minor from public.invoices where id = $1",
        [invId],
      );
      expect(after.status).toBe("paid");
      expect(after.paid_minor).toBe(after.total_minor);
    });
  });
});

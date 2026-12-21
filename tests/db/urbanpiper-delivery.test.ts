import { readFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

// Sample order relay payload from UrbanPiper's POS API docs (abridged).
const sample = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../fixtures/urbanpiper-order-relay.json"), "utf8")) as Record<string, unknown>;

type Q = { query: <R>(sql: string, params?: unknown[]) => Promise<{ rows: R[] }> };
async function one<T>(q: Q, sql: string, params?: unknown[]): Promise<T> {
  return (await q.query<T>(sql, params)).rows[0]!;
}
async function asServiceRole<T>(db: TestDb, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return fn(tx);
  });
}
async function expectError(p: Promise<unknown>, message: string | RegExp) {
  let caught: unknown;
  try {
    await p;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(Error);
  if (typeof message === "string") expect((caught as Error).message).toContain(message);
  else expect((caught as Error).message).toMatch(message);
}

const SECRET = "test-webhook-secret-0123456789";
const SECRET_HASH = createHash("sha256").update(SECRET).digest("hex");

let db: TestDb;
let owner: string;
let waiter: string;
let restaurant: string;
let branch: string;
let integration: string;
let pizza: string;
let small: string;
let cheese: string;
let biryani: string;

function withOrder(patch: { id?: number; channel?: string; store?: string; items?: unknown[] }) {
  const copy = structuredClone(sample) as { order: { details: Record<string, unknown>; store: Record<string, unknown>; items: unknown[] } };
  if (patch.id !== undefined) copy.order.details.id = patch.id;
  if (patch.channel !== undefined) copy.order.details.channel = patch.channel;
  if (patch.store !== undefined) copy.order.store.merchant_ref_id = patch.store;
  if (patch.items !== undefined) copy.order.items = patch.items;
  return copy;
}

async function ingest(payload: unknown) {
  return asServiceRole(db, async (tx) => (await one<{ r: Record<string, unknown> }>(tx, "select public.ingest_urbanpiper_order($1, $2::jsonb) as r", [integration, JSON.stringify(payload)])).r);
}

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@delivery.test");
  waiter = await createUser(db, "waiter@delivery.test");
  restaurant = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Delivery Bistro', 'delivery-bistro', 'Main') as id")).id, {
    commit: true,
  });
  await asService(db, async (tx) => {
    branch = (await one<{ id: string }>(tx, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
    const waiterRole = (await one<{ id: string }>(tx, "select id from public.roles where restaurant_id = $1 and key = 'waiter'", [restaurant])).id;
    await tx.query("insert into public.staff_memberships (restaurant_id, branch_id, user_id, role_id, status) values ($1, $2, $3, $4, 'active')", [restaurant, branch, waiter, waiterRole]);
    const cat = (await one<{ id: string }>(tx, "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])).id;
    pizza = (
      await one<{ id: string }>(
        tx,
        "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status) values ($1, $2, 'Margherita Pizza', 'margherita', 30000, 'published') returning id",
        [restaurant, cat],
      )
    ).id;
    small = (await one<{ id: string }>(tx, "insert into public.menu_item_variants (restaurant_id, item_id, name, price_minor) values ($1, $2, 'Small', 20000) returning id", [restaurant, pizza])).id;
    await tx.query("insert into public.menu_item_variants (restaurant_id, item_id, name, price_minor, is_default) values ($1, $2, 'Large', 40000, true)", [restaurant, pizza]);
    const group = (await one<{ id: string }>(tx, "insert into public.addon_groups (restaurant_id, name) values ($1, 'Toppings') returning id", [restaurant])).id;
    cheese = (await one<{ id: string }>(tx, "insert into public.addons (restaurant_id, group_id, name, price_minor) values ($1, $2, 'Cheese', 5000) returning id", [restaurant, group])).id;
    await tx.query("insert into public.menu_item_addon_groups (item_id, group_id, restaurant_id) values ($1, $2, $3)", [pizza, group, restaurant]);
    biryani = (
      await one<{ id: string }>(
        tx,
        // Sold out in DineOS: a platform order for it is still imported (the guest already paid).
        "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status, is_available) values ($1, $2, 'Veg Dum Biryani', 'veg-biryani', 34500, 'published', false) returning id",
        [restaurant, cat],
      )
    ).id;
  });
});
afterAll(async () => {
  await db?.close();
});

describe("UrbanPiper delivery integration", () => {
  it("lets only settings.manage save the integration, and never exposes the API key", async () => {
    await expectError(
      asUser(db, waiter, (tx) =>
        tx.query("select public.save_delivery_integration($1, $2, '324255235', 'S1-4901dgh#', 'https://pos-int.urbanpiper.com', 'dineos', 'k-123456789', false, false)", [restaurant, branch]),
      ),
      "forbidden",
    );
    // Enabling without an API key is refused.
    await expectError(
      asUser(db, owner, (tx) =>
        tx.query("select public.save_delivery_integration($1, $2, '324255235', 'S1-4901dgh#', 'https://pos-int.urbanpiper.com', 'dineos', null, true, false)", [restaurant, branch]),
      ),
      "invalid_request",
    );
    // Only UrbanPiper hosts are accepted (the API key is sent there).
    await expectError(
      asUser(db, owner, (tx) =>
        tx.query("select public.save_delivery_integration($1, $2, '324255235', 'S1-4901dgh#', 'https://evil.example.com', 'dineos', 'k-123456789', true, false)", [restaurant, branch]),
      ),
      "check constraint",
    );
    integration = await asUser(
      db,
      owner,
      async (tx) =>
        (
          await one<{ id: string }>(
            tx,
            "select public.save_delivery_integration($1, $2, '324255235', 'S1-4901dgh#', 'https://pos-int.urbanpiper.com', 'dineos', 'k-123456789', true, false) as id",
            [restaurant, branch],
          )
        ).id,
      { commit: true },
    );
    await asUser(db, owner, (tx) => tx.query("select public.set_delivery_webhook($1, $2, '36', '37')", [restaurant, SECRET_HASH]), { commit: true });

    const row = await asUser(db, owner, (tx) => one<Record<string, unknown>>(tx, "select * from public.delivery_integrations where id = $1", [integration]));
    expect(row.api_key_set).toBe(true);
    expect(row.enabled).toBe(true);
    expect(row.order_webhook_id).toBe("36");
    expect(Object.keys(row)).not.toContain("api_key");
    await expectError(asUser(db, owner, (tx) => tx.query("select * from app.delivery_integration_secrets")), /permission denied/);
    await expectError(asUser(db, owner, (tx) => tx.query("select public.delivery_integration_credentials($1)", [restaurant])), /permission denied/);
    // Waiters cannot see the integration row at all.
    const seen = await asUser(db, waiter, (tx) => tx.query("select id from public.delivery_integrations"));
    expect(seen.rows).toEqual([]);
  });

  it("authenticates webhooks by business id and secret hash (service role only)", async () => {
    const ok = await asServiceRole(db, (tx) => one<{ id: string | null }>(tx, "select public.resolve_delivery_webhook('324255235', $1) as id", [SECRET_HASH]));
    expect(ok.id).toBe(integration);
    const bad = await asServiceRole(db, (tx) =>
      one<{ id: string | null }>(tx, "select public.resolve_delivery_webhook('324255235', $1) as id", [createHash("sha256").update("wrong").digest("hex")]),
    );
    expect(bad.id).toBeNull();
    await expectError(asUser(db, owner, (tx) => tx.query("select public.resolve_delivery_webhook('324255235', $1)", [SECRET_HASH])), /permission denied/);
    await expectError(asUser(db, owner, (tx) => tx.query("select public.ingest_urbanpiper_order($1, '{}'::jsonb)", [integration])), /permission denied/);
  });

  it("rejects the whole order while an item is not mapped, and names it", async () => {
    await expectError(ingest(sample), "unmapped_items");
    const count = await asService(db, (tx) => one<{ n: number }>(tx, "select count(*)::int as n from public.orders where restaurant_id = $1", [restaurant]));
    expect(count.n).toBe(0);
  });

  it("imports the docs sample as a Zomato order with tickets, server prices and a draft bill", async () => {
    await asUser(
      db,
      owner,
      (tx) =>
        tx.query(
          `insert into public.delivery_item_links (restaurant_id, kind, external_ref, external_title, menu_item_id, variant_id, addon_id) values
             ($1, 'item', '13', 'Margherita Pizza', $2, null, null),
             ($1, 'option', '394', 'Small', null, $3, null),
             ($1, 'option', '295', 'Cheese', null, null, $4)`,
          [restaurant, pizza, small, cheese],
        ),
      { commit: true },
    );
    // Second item maps by its DineOS id (catalogue pushed with DineOS ids as merchant ids).
    const payload = withOrder({});
    (payload.order.items[1] as Record<string, unknown>).merchant_id = biryani;

    const result = await ingest(payload);
    expect(result.duplicate).toBe(false);
    const orderId = result.order_id as string;

    const order = await asService(db, (tx) => one<Record<string, unknown>>(tx, "select * from public.orders where id = $1", [orderId]));
    expect(order.source).toBe("zomato");
    expect(order.order_type).toBe("takeaway");
    expect(order.status).toBe("placed");
    expect(order.notes).toBe("Make it spicy");

    const items = await asService(db, (tx) =>
      tx.query<Record<string, unknown>>("select name_snapshot, variant_name_snapshot, quantity, unit_price_minor, addons_unit_minor, special_instructions from public.order_items where order_id = $1 order by name_snapshot", [orderId]),
    );
    // Prices are the DineOS menu's, not the platform's: Small 200.00 + Cheese ×2 (2 × 50.00).
    expect(items.rows).toEqual([
      { name_snapshot: "Margherita Pizza", variant_name_snapshot: "Small", quantity: 1, unit_price_minor: 20000, addons_unit_minor: 10000, special_instructions: "extra spicy" },
      { name_snapshot: "Veg Dum Biryani", variant_name_snapshot: null, quantity: 1, unit_price_minor: 34500, addons_unit_minor: 0, special_instructions: "avoid adding too much oil" },
    ]);
    const custom = await asService(db, (tx) => one<{ name_snapshot: string; unit_price_minor: number }>(tx, "select c.name_snapshot, c.unit_price_minor from public.order_item_customizations c join public.order_items oi on oi.id = c.order_item_id where oi.order_id = $1", [orderId]));
    expect(custom).toEqual({ name_snapshot: "Cheese ×2", unit_price_minor: 10000 });

    const tickets = await asService(db, (tx) => one<{ n: number }>(tx, "select count(*)::int as n from public.kitchen_tickets where order_id = $1", [orderId]));
    expect(tickets.n).toBeGreaterThan(0);

    // Platform totals are stored separately, in minor units, without contact details.
    const delivery = await asService(db, (tx) => one<Record<string, unknown>>(tx, "select * from public.delivery_orders where order_id = $1", [orderId]));
    expect(delivery).toMatchObject({
      channel: "zomato",
      external_order_id: "3444567",
      channel_order_id: "1218004251",
      platform_subtotal_minor: 64500,
      platform_total_minor: 62525,
      platform_payable_minor: 62525,
      platform_discount_minor: 10000,
      payment_option: "cash, wallet_credit",
      customer_name: "testuser",
    });
    const stored = delivery.payload as { customer: Record<string, unknown> };
    expect(stored.customer).toEqual({ name: "testuser" });

    const invoice = await asService(db, (tx) =>
      one<Record<string, unknown>>(tx, "select i.* from public.invoices i where i.id = $1", [result.invoice_id]),
    );
    expect(invoice.status).toBe("draft");
    expect(invoice.source).toBe("zomato");
    expect(invoice.bill_to_name).toBe("Zomato order 1218004251");
    expect(Number(invoice.total_minor)).toBe(Number(order.total_minor));

    // Waiters (orders.view) see the delivery record for the badge; the raw payload has no phone.
    const visible = await asUser(db, waiter, (tx) => tx.query("select channel from public.delivery_orders"));
    expect(visible.rows).toEqual([{ channel: "zomato" }]);
  });

  it("is idempotent on the UrbanPiper order id", async () => {
    const p = withOrder({});
    (p.order.items[1] as Record<string, unknown>).merchant_id = biryani;
    const again = await ingest(p);
    expect(again.duplicate).toBe(true);
    const n = await asService(db, (tx) => one<{ n: number }>(tx, "select count(*)::int as n from public.orders where restaurant_id = $1", [restaurant]));
    expect(n.n).toBe(1);
  });

  it("refuses other stores and non-aggregator channels", async () => {
    await expectError(ingest(withOrder({ id: 999001, store: "OTHER" })), "unknown_store");
    await expectError(ingest(withOrder({ id: 999002, channel: "web" })), "unsupported_channel");
  });

  it("queues Acknowledged / Food Ready when the kitchen works the order", async () => {
    const orderId = (await asService(db, (tx) => one<{ order_id: string }>(tx, "select order_id from public.delivery_orders where external_order_id = '3444567'"))).order_id;
    const kitchen = await createUser(db, "kitchen@delivery.test");
    await asService(db, async (tx) => {
      const role = (await one<{ id: string }>(tx, "select id from public.roles where restaurant_id = $1 and key = 'kitchen_staff'", [restaurant])).id;
      await tx.query("insert into public.staff_memberships (restaurant_id, branch_id, user_id, role_id, status) values ($1, $2, $3, $4, 'active')", [restaurant, branch, kitchen, role]);
    });
    await asUser(db, kitchen, (tx) => tx.query("select public.set_order_status($1, 'accept')", [orderId]), { commit: true });
    const tickets = await asService(db, (tx) => tx.query<{ id: string }>("select id from public.kitchen_tickets where order_id = $1", [orderId]));
    for (const t of tickets.rows) {
      await asUser(db, kitchen, (tx) => tx.query("select public.set_ticket_status($1, 'ready')", [t.id]), { commit: true });
    }
    const outbox = await asService(db, (tx) => tx.query<{ new_status: string; state: string }>("select o.new_status, o.state from public.delivery_status_outbox o order by o.created_at, o.new_status"));
    expect(outbox.rows).toEqual([
      { new_status: "Acknowledged", state: "pending" },
      { new_status: "Food Ready", state: "pending" },
    ]);
  });

  it("cancels the order when the platform cancels it, without echoing back, and drops the draft bill", async () => {
    const p2 = withOrder({ id: 3444568 });
    (p2.order.items[1] as Record<string, unknown>).merchant_id = biryani;
    const created = await ingest(p2);
    const res = await asServiceRole(db, (tx) =>
      one<{ r: Record<string, unknown> }>(tx, "select public.apply_urbanpiper_status($1, $2::jsonb) as r", [
        integration,
        JSON.stringify({ order_id: 3444568, new_state: "Cancelled", prev_state: "Placed", message: "Customer unreachable" }),
      ]),
    );
    expect(res.r.ok).toBe(true);
    const order = await asService(db, (tx) => one<{ status: string; rejection_reason: string }>(tx, "select status, rejection_reason from public.orders where id = $1", [created.order_id]));
    expect(order).toEqual({ status: "cancelled", rejection_reason: "Cancelled on Zomato: Customer unreachable" });
    const queued = await asService(db, (tx) =>
      one<{ n: number }>(tx, "select count(*)::int as n from public.delivery_status_outbox o join public.delivery_orders d on d.id = o.delivery_order_id where d.order_id = $1", [created.order_id]),
    );
    expect(queued.n).toBe(0);
    const bill = await asService(db, (tx) => one<{ n: number }>(tx, "select count(*)::int as n from public.invoices where id = $1", [created.invoice_id]));
    expect(bill.n).toBe(0);
  });

  it("queues Cancelled (accepting a Zomato customer cancellation) when staff cancel", async () => {
    const p3 = withOrder({ id: 3444569 });
    (p3.order.items[1] as Record<string, unknown>).merchant_id = biryani;
    const created = await ingest(p3);
    await asServiceRole(db, (tx) => tx.query("select public.apply_urbanpiper_status($1, $2::jsonb)", [integration, JSON.stringify({ order_id: 3444569, new_state: "customer_cancelled" })]));
    await asUser(db, owner, (tx) => tx.query("select public.set_order_status($1, 'cancel', 'Customer asked to cancel')", [created.order_id]), { commit: true });
    const row = await asService(db, (tx) =>
      one<{ new_status: string; extra: Record<string, unknown>; message: string }>(
        tx,
        "select o.new_status, o.extra, o.message from public.delivery_status_outbox o join public.delivery_orders d on d.id = o.delivery_order_id where d.order_id = $1",
        [created.order_id],
      ),
    );
    expect(row).toEqual({ new_status: "Cancelled", extra: { accept_customer_cancellation: true }, message: "Customer asked to cancel" });
  });

  it("logs failed webhook events without customer contact details", async () => {
    const id = await asServiceRole(db, async (tx) =>
      (await one<{ id: string }>(tx, "select public.log_delivery_webhook_event($1, 'order_placed', '1', 'failed', 'unmapped_items', $2::jsonb) as id", [integration, JSON.stringify(sample)])).id,
    );
    const ev = await asUser(db, owner, (tx) => one<{ payload: { customer: Record<string, unknown> } }>(tx, "select payload from public.delivery_webhook_events where id = $1", [id]));
    expect(ev.payload.customer).toEqual({ name: "testuser" });
  });
});

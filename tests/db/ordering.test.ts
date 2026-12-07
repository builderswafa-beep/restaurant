import { createHash, randomBytes } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Ordering flow (migration 0013): guest sessions, place_order pricing, kitchen and service transitions. */
let db: TestDb;
let owner: string;
let waiter: string;
let cook: string;
let restaurant: string;
let branch: string;
const ids: Record<string, string> = {};

const newGuestHash = () => createHash("sha256").update(randomBytes(32)).digest("hex");
const newKey = () => randomBytes(12).toString("hex");
type Row = Record<string, unknown>;

async function one<T = Row>(tx: Transaction | TestDb, sql: string, params: unknown[] = []): Promise<T> {
  return (await tx.query<T>(sql, params)).rows[0];
}

async function makeTable(label: string): Promise<{ table: string; token: string }> {
  const token = randomBytes(24).toString("base64url");
  return asService(db, async (tx) => {
    const table = (await one<{ id: string }>(tx, "insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, $3) returning id", [restaurant, branch, label])).id;
    await tx.query("insert into public.table_qr_tokens (restaurant_id, branch_id, table_id, token) values ($1, $2, $3, $4)", [restaurant, branch, table, token]);
    return { table, token };
  });
}

async function openGuest(token: string, hash = newGuestHash(), pin: string | null = null) {
  const r = await asService(db, (tx) => one<{ s: { session_id: string; guest_id: string; guest_status: string } }>(tx, "select public.open_guest_session($1, $2, $3) as s", [token, hash, pin]));
  return { ...r.s, hash };
}

async function placeGuest(hash: string, items: unknown[], key = newKey()) {
  return asService(db, async (tx) =>
    (await one<{ r: { order_id: string; order_number: string; total_minor: number; duplicate: boolean } }>(tx, "select public.place_guest_order($1, $2, $3::jsonb) as r", [hash, key, JSON.stringify(items)])).r,
  );
}

async function expectError(promise: Promise<unknown>, message: string) {
  await expect(promise).rejects.toThrow(message);
}

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@order.test");
  waiter = await createUser(db, "waiter@order.test");
  cook = await createUser(db, "cook@order.test");
  restaurant = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Order Co', 'order-co', 'Main') as id")).id, { commit: true });
  branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;

  await asService(db, async (tx) => {
    const role = async (key: string) => (await one<{ id: string }>(tx, "select id from public.roles where restaurant_id = $1 and key = $2", [restaurant, key])).id;
    await tx.query("insert into public.staff_memberships (restaurant_id, user_id, role_id, status) values ($1, $2, $3, 'active'), ($1, $4, $5, 'active')", [
      restaurant, waiter, await role("waiter"), cook, await role("kitchen_staff"),
    ]);
    await tx.query("update public.restaurant_settings set service_charge_bps = 1000, prices_include_tax = false, stock_deduction_policy = 'on_accept' where restaurant_id = $1", [restaurant]);
    await tx.query("insert into public.tax_rules (restaurant_id, name, rate_bps, is_default) values ($1, 'GST 5%', 500, true)", [restaurant]);
    ids.grill = (await one<{ id: string }>(tx, "insert into public.kitchen_stations (restaurant_id, name, code) values ($1, 'Grill', 'grill') returning id", [restaurant])).id;
    ids.rice = (await one<{ id: string }>(tx, "insert into public.kitchen_stations (restaurant_id, name, code) values ($1, 'Rice', 'rice') returning id", [restaurant])).id;
    const category = (await one<{ id: string }>(tx, "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])).id;
    const item = async (name: string, price: number, extra = "") =>
      (await one<{ id: string }>(tx, `insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status${extra ? ", " + extra.split("=")[0] : ""}) values ($1, $2, $3, $4, $5, 'published'${extra ? ", '" + extra.split("=")[1] + "'" : ""}) returning id`, [restaurant, category, name, name.toLowerCase().replace(/ /g, "-"), price])).id;
    ids.paneer = await item("Paneer Tikka", 30000, `station_id=${ids.grill}`);
    ids.biryani = await item("Biryani", 25000, `station_id=${ids.rice}`);
    ids.dosa = await item("Dosa", 12000);
    ids.draft = (await one<{ id: string }>(tx, "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor) values ($1, $2, 'Secret', 'secret', 100) returning id", [restaurant, category])).id;
    ids.half = (await one<{ id: string }>(tx, "insert into public.menu_item_variants (restaurant_id, item_id, name, price_minor, is_default, sort_order) values ($1, $2, 'Half', 25000, true, 0) returning id", [restaurant, ids.biryani])).id;
    ids.full = (await one<{ id: string }>(tx, "insert into public.menu_item_variants (restaurant_id, item_id, name, price_minor, is_default, sort_order) values ($1, $2, 'Full', 40000, false, 1) returning id", [restaurant, ids.biryani])).id;
    const raita = (await one<{ id: string }>(tx, "insert into public.addon_groups (restaurant_id, name, kind, min_select, max_select) values ($1, 'Raita', 'addon', 0, 2) returning id", [restaurant])).id;
    ids.boondi = (await one<{ id: string }>(tx, "insert into public.addons (restaurant_id, group_id, name, price_minor) values ($1, $2, 'Boondi raita', 5000) returning id", [restaurant, raita])).id;
    ids.onion = (await one<{ id: string }>(tx, "insert into public.addons (restaurant_id, group_id, name, price_minor, is_available) values ($1, $2, 'Onion raita', 4000, false) returning id", [restaurant, raita])).id;
    await tx.query("insert into public.menu_item_addon_groups (restaurant_id, item_id, group_id) values ($1, $2, $3)", [restaurant, ids.biryani, raita]);
    const chutney = (await one<{ id: string }>(tx, "insert into public.addon_groups (restaurant_id, name, kind, min_select, max_select) values ($1, 'Chutney', 'choice', 1, 1) returning id", [restaurant])).id;
    ids.coconut = (await one<{ id: string }>(tx, "insert into public.addons (restaurant_id, group_id, name, price_minor) values ($1, $2, 'Coconut', 0) returning id", [restaurant, chutney])).id;
    ids.tomato = (await one<{ id: string }>(tx, "insert into public.addons (restaurant_id, group_id, name, price_minor) values ($1, $2, 'Tomato', 0) returning id", [restaurant, chutney])).id;
    await tx.query("insert into public.menu_item_addon_groups (restaurant_id, item_id, group_id) values ($1, $2, $3)", [restaurant, ids.dosa, chutney]);
    // Recipe: 100 g paneer per Paneer Tikka; 50 units opening stock.
    ids.paneerIng = (await one<{ id: string }>(tx, "insert into public.ingredients (restaurant_id, name, base_unit) values ($1, 'Paneer', 'g') returning id", [restaurant])).id;
    const recipe = (await one<{ id: string }>(tx, "insert into public.recipes (restaurant_id, menu_item_id) values ($1, $2) returning id", [restaurant, ids.paneer])).id;
    await tx.query("insert into public.recipe_ingredients (restaurant_id, recipe_id, ingredient_id, quantity) values ($1, $2, $3, 100)", [restaurant, recipe, ids.paneerIng]);
    await tx.query("insert into public.stock_movements (restaurant_id, branch_id, ingredient_id, movement_type, quantity) values ($1, $2, $3, 'opening', 5000)", [restaurant, branch, ids.paneerIng]);
  });
});

afterAll(async () => {
  await db?.close();
});

describe("money helpers match src/lib/money.ts", () => {
  it("rounds half up and splits inclusive tax", async () => {
    const r = await one<{ a: string; b: string; c: string }>(db, "select app.apply_bps(2250, 500) a, app.apply_bps(105, 500) b, app.inclusive_tax(10500, 500) c");
    expect(Number(r.a)).toBe(113); // 112.5 → 113
    expect(Number(r.b)).toBe(5); // 5.25 → 5
    expect(Number(r.c)).toBe(500);
  });
});

describe("guest functions are service-role only", () => {
  it("anon and staff cannot call them directly", async () => {
    await expectError(asUser(db, null, (tx) => tx.query("select public.open_guest_session('x', 'y')")), "permission denied");
    await expectError(asUser(db, waiter, (tx) => tx.query("select public.place_guest_order('x', 'y', '[]')")), "permission denied");
    await expectError(asUser(db, waiter, (tx) => tx.query("select public.guest_session_state('x')")), "permission denied");
  });
});

describe("place_guest_order", () => {
  let hash: string;
  let table: string;
  beforeAll(async () => {
    const t = await makeTable("T1");
    table = t.table;
    const g = await openGuest(t.token);
    hash = g.hash;
    expect(g.guest_status).toBe("approved");
    expect((await one<{ status: string }>(db, "select status from public.restaurant_tables where id = $1", [table])).status).toBe("occupied");
  });

  it("prices on the server: variants, options, tax and service charge", async () => {
    const r = await placeGuest(hash, [
      { menu_item_id: ids.paneer, quantity: 2, price_minor: 1 }, // client price ignored
      { menu_item_id: ids.biryani, variant_id: ids.full, quantity: 1, addon_ids: [ids.boondi], instructions: "Less spicy" },
    ]);
    // subtotal 2×30000 + (40000+5000) = 105000; tax 5% = 3000 + 2250; service 10% of 105000.
    expect(r.order_number).toBe("001");
    expect(Number(r.total_minor)).toBe(105000 + 5250 + 10500);
    const order = await one<Row>(db, "select * from public.orders where id = $1", [r.order_id]);
    expect(Number(order.subtotal_minor)).toBe(105000);
    expect(Number(order.tax_minor)).toBe(5250);
    expect(order.status).toBe("placed");
    const items = (await db.query<Row>("select name_snapshot, variant_name_snapshot, unit_price_minor, addons_unit_minor, special_instructions from public.order_items where order_id = $1 order by name_snapshot", [r.order_id])).rows;
    expect(items.map((i) => [i.name_snapshot, i.variant_name_snapshot, Number(i.unit_price_minor), Number(i.addons_unit_minor)])).toEqual([
      ["Biryani", "Full", 40000, 5000],
      ["Paneer Tikka", null, 30000, 0],
    ]);
    const tickets = await one<{ n: number }>(db, "select count(*)::int n from public.kitchen_tickets where order_id = $1", [r.order_id]);
    expect(tickets.n).toBe(2); // grill + rice
    expect((await one<{ status: string }>(db, "select status from public.restaurant_tables where id = $1", [table])).status).toBe("ordering");
  });

  it("is idempotent and numbers orders sequentially", async () => {
    const key = newKey();
    const a = await placeGuest(hash, [{ menu_item_id: ids.dosa, quantity: 1, addon_ids: [ids.coconut] }], key);
    const b = await placeGuest(hash, [{ menu_item_id: ids.dosa, quantity: 5, addon_ids: [ids.coconut] }], key);
    expect(a.order_number).toBe("002");
    expect(b.order_id).toBe(a.order_id);
    expect(b.duplicate).toBe(true);
  });

  it("uses the default variant when none is chosen", async () => {
    const r = await placeGuest(hash, [{ menu_item_id: ids.biryani, quantity: 1 }]);
    const item = await one<Row>(db, "select variant_name_snapshot, unit_price_minor from public.order_items where order_id = $1", [r.order_id]);
    expect(item).toMatchObject({ variant_name_snapshot: "Half" });
    expect(Number(item.unit_price_minor)).toBe(25000);
  });

  it("rejects invalid lines without creating anything", async () => {
    const before = await one<{ n: number }>(db, "select count(*)::int n from public.orders");
    await expectError(placeGuest(hash, [{ menu_item_id: ids.draft, quantity: 1 }]), "item_unavailable");
    await expectError(placeGuest(hash, [{ menu_item_id: ids.paneer, quantity: 0 }]), "invalid_quantity");
    await expectError(placeGuest(hash, [{ menu_item_id: ids.paneer, quantity: 1.5 }]), "invalid_quantity");
    await expectError(placeGuest(hash, [{ menu_item_id: ids.paneer, quantity: 21 }]), "invalid_quantity");
    await expectError(placeGuest(hash, [{ menu_item_id: ids.biryani, quantity: 1, addon_ids: [ids.onion] }]), "option_unavailable");
    await expectError(placeGuest(hash, [{ menu_item_id: ids.paneer, quantity: 1, addon_ids: [ids.boondi] }]), "option_unavailable");
    await expectError(placeGuest(hash, [{ menu_item_id: ids.dosa, quantity: 1 }]), "invalid_options");
    await expectError(placeGuest(hash, [{ menu_item_id: ids.dosa, quantity: 1, addon_ids: [ids.coconut, ids.tomato] }]), "invalid_options");
    await expectError(placeGuest(hash, [{ menu_item_id: ids.paneer, variant_id: ids.full, quantity: 1 }]), "invalid_variant");
    await expectError(placeGuest(hash, []), "invalid_request");
    await expectError(placeGuest("0".repeat(64), [{ menu_item_id: ids.paneer, quantity: 1 }]), "guest_invalid");
    const after = await one<{ n: number }>(db, "select count(*)::int n from public.orders");
    expect(after.n).toBe(before.n);
    // Rolled-back attempts do not leave gaps in order numbers.
    const next = await placeGuest(hash, [{ menu_item_id: ids.paneer, quantity: 1 }]);
    expect(next.order_number).toBe("004");
  });

  it("respects branch sold-out and price overrides", async () => {
    await asService(db, (tx) => tx.query("insert into public.menu_item_branch_overrides (restaurant_id, branch_id, item_id, price_minor) values ($1, $2, $3, 28000)", [restaurant, branch, ids.paneer]));
    const r = await placeGuest(hash, [{ menu_item_id: ids.paneer, quantity: 1 }]);
    expect(Number((await one<Row>(db, "select unit_price_minor from public.order_items where order_id = $1", [r.order_id])).unit_price_minor)).toBe(28000);
    await asService(db, (tx) => tx.query("update public.menu_item_branch_overrides set is_available = false where item_id = $1", [ids.paneer]));
    await expectError(placeGuest(hash, [{ menu_item_id: ids.paneer, quantity: 1 }]), "item_sold_out");
    await asService(db, (tx) => tx.query("delete from public.menu_item_branch_overrides where item_id = $1", [ids.paneer]));
  });
});

describe("kitchen and service transitions", () => {
  let hash: string;
  let session: string;
  let table: string;
  let order: string;
  beforeAll(async () => {
    const t = await makeTable("T2");
    table = t.table;
    const g = await openGuest(t.token);
    hash = g.hash;
    session = g.session_id;
    order = (await placeGuest(hash, [
      { menu_item_id: ids.paneer, quantity: 2 },
      { menu_item_id: ids.biryani, quantity: 1 },
    ])).order_id;
  });

  const tickets = async () =>
    (await db.query<{ id: string; station_id: string }>("select id, station_id from public.kitchen_tickets where order_id = $1", [order])).rows;
  const stock = async () => Number((await one<{ quantity: string }>(db, "select quantity from public.inventory_levels where ingredient_id = $1", [ids.paneerIng])).quantity);
  const orderStatus = async () => (await one<{ status: string }>(db, "select status from public.orders where id = $1", [order])).status;
  const tableStatus = async () => (await one<{ status: string }>(db, "select status from public.restaurant_tables where id = $1", [table])).status;

  it("only kitchen staff progress tickets; staff cannot write orders directly", async () => {
    const [ticket] = await tickets();
    await expectError(asUser(db, waiter, (tx) => tx.query("select public.set_ticket_status($1, 'accepted')", [ticket.id])), "forbidden");
    const updated = await asUser(db, cook, (tx) => tx.query("update public.orders set total_minor = 1 where id = $1", [order]));
    expect(updated.affectedRows ?? 0).toBe(0);
  });

  it("accepting deducts stock (on_accept) and the order follows the tickets", async () => {
    const before = await stock();
    await asUser(db, cook, (tx) => tx.query("select public.set_order_status($1, 'accept')", [order]), { commit: true });
    expect(await orderStatus()).toBe("accepted");
    expect(await stock()).toBe(before - 200);
    expect(await tableStatus()).toBe("preparing");

    const [a, b] = await tickets();
    await asUser(db, cook, (tx) => tx.query("select public.set_ticket_status($1, 'preparing')", [a.id]), { commit: true });
    expect(await orderStatus()).toBe("preparing");
    await asUser(db, cook, (tx) => tx.query("select public.set_ticket_status($1, 'ready')", [a.id]), { commit: true });
    expect(await orderStatus()).toBe("partially_ready");
    expect(await tableStatus()).toBe("food_ready");
    await expectError(asUser(db, cook, (tx) => tx.query("select public.set_ticket_status($1, 'accepted')", [a.id])), "invalid_transition");
    await asUser(db, cook, (tx) => tx.query("select public.set_ticket_status($1, 'ready')", [b.id]), { commit: true });
    expect(await orderStatus()).toBe("ready");

    await expectError(asUser(db, waiter, (tx) => tx.query("select public.close_table_session($1)", [session])), "orders_in_progress");
    await asUser(db, waiter, (tx) => tx.query("select public.set_order_status($1, 'serve')", [order]), { commit: true });
    expect(await orderStatus()).toBe("served");
    expect(await tableStatus()).toBe("served");
    const history = (await db.query<{ to_status: string }>("select to_status from public.order_status_history where order_id = $1 order by id", [order])).rows.map((r) => r.to_status);
    expect(history).toEqual(["placed", "accepted", "preparing", "partially_ready", "ready", "served"]);
  });

  it("cancelling returns deducted stock and needs orders.manage and a reason", async () => {
    const o = (await placeGuest(hash, [{ menu_item_id: ids.paneer, quantity: 1 }])).order_id;
    await asUser(db, cook, (tx) => tx.query("select public.set_order_status($1, 'accept')", [o]), { commit: true });
    const before = await stock();
    await expectError(asUser(db, cook, (tx) => tx.query("select public.set_order_status($1, 'cancel', 'x')", [o])), "forbidden");
    await expectError(asUser(db, waiter, (tx) => tx.query("select public.set_order_status($1, 'cancel', '')", [o])), "reason_required");
    await asUser(db, waiter, (tx) => tx.query("select public.set_order_status($1, 'cancel', 'Guest left')", [o]), { commit: true });
    expect(await stock()).toBe(before + 100);
    expect((await one<{ status: string }>(db, "select status from public.orders where id = $1", [o])).status).toBe("cancelled");
  });

  it("service requests are de-duplicated and handled by service staff", async () => {
    const call = () => asService(db, async (tx) => (await one<{ id: string }>(tx, "select public.create_guest_service_request($1, 'bill') as id", [hash])).id);
    const first = await call();
    expect(await call()).toBe(first);
    expect(await tableStatus()).toBe("bill_requested");
    await expectError(asUser(db, cook, (tx) => tx.query("select public.update_service_request($1, 'completed')", [first])), "forbidden");
    await asUser(db, waiter, (tx) => tx.query("select public.update_service_request($1, 'completed')", [first]), { commit: true });
    expect(await tableStatus()).toBe("served");
  });

  it("guest state shows the session's orders", async () => {
    const state = await asService(db, async (tx) => (await one<{ s: { orders: { number: string; items: unknown[] }[] } }>(tx, "select public.guest_session_state($1) as s", [hash])).s);
    expect(state.orders.length).toBe(2);
    expect(state.orders.every((o) => o.items.length > 0)).toBe(true);
  });

  it("closing the session requires the bill to be settled, then frees the table and ends guest access", async () => {
    await expectError(asUser(db, waiter, (tx) => tx.query("select public.close_table_session($1)", [session])), "unpaid_bill");
    const inv = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_session_invoice($1) as id", [session])).id, { commit: true });
    await asUser(db, owner, (tx) => tx.query("select public.issue_invoice($1)", [inv]), { commit: true });
    const tot = (await one<{ total_minor: string }>(db, "select total_minor from public.invoices where id = $1", [inv])).total_minor;
    await asUser(db, owner, (tx) => tx.query("select public.record_manual_payment($1, 'cash', $2)", [inv, tot]), { commit: true });
    await asUser(db, waiter, (tx) => tx.query("select public.close_table_session($1)", [session]), { commit: true });
    expect(await tableStatus()).toBe("available");
    await expectError(placeGuest(hash, [{ menu_item_id: ids.paneer, quantity: 1 }]), "guest_invalid");
  });
});

describe("table PIN and waiter approval", () => {
  it("requires staff to open the table and guests to enter its PIN", async () => {
    await asService(db, (tx) => tx.query("update public.restaurant_settings set require_table_pin = true where restaurant_id = $1", [restaurant]));
    const t = await makeTable("T3");
    await expectError(openGuest(t.token), "session_not_open");
    const opened = await asUser(db, waiter, async (tx) => (await one<{ s: { join_pin: string } }>(tx, "select public.open_table_session($1, 2) as s", [t.table])).s, { commit: true });
    expect(opened.join_pin).toMatch(/^\d{4}$/);
    const wrong = opened.join_pin === "0000" ? "1111" : "0000";
    await expectError(openGuest(t.token, newGuestHash(), wrong), "invalid_pin");
    const g = await openGuest(t.token, newGuestHash(), opened.join_pin);
    expect(g.guest_status).toBe("approved");
    await asService(db, (tx) => tx.query("update public.restaurant_settings set require_table_pin = false where restaurant_id = $1", [restaurant]));
  });

  it("holds orders from unapproved devices", async () => {
    await asService(db, (tx) => tx.query("update public.restaurant_settings set require_waiter_approval = true where restaurant_id = $1", [restaurant]));
    const t = await makeTable("T4");
    const g = await openGuest(t.token);
    expect(g.guest_status).toBe("pending");
    await expectError(placeGuest(g.hash, [{ menu_item_id: ids.paneer, quantity: 1 }]), "guest_pending");
    await expectError(asUser(db, cook, (tx) => tx.query("select public.set_guest_status($1, 'approved')", [g.guest_id])), "forbidden");
    await asUser(db, waiter, (tx) => tx.query("select public.set_guest_status($1, 'approved')", [g.guest_id]), { commit: true });
    const r = await placeGuest(g.hash, [{ menu_item_id: ids.paneer, quantity: 1 }]);
    expect(r.order_id).toBeTruthy();
    await asService(db, (tx) => tx.query("update public.restaurant_settings set require_waiter_approval = false where restaurant_id = $1", [restaurant]));
  });

  it("a waiter can order for a table", async () => {
    const t = await makeTable("T5");
    const r = await asUser(db, waiter, async (tx) => {
      const s = (await one<{ s: { session_id: string } }>(tx, "select public.open_table_session($1) as s", [t.table])).s;
      return (await one<{ r: { order_id: string } }>(tx, "select public.place_staff_order($1, $2, $3::jsonb) as r", [s.session_id, newKey(), JSON.stringify([{ menu_item_id: ids.paneer, quantity: 1 }])])).r;
    }, { commit: true });
    const order = await one<Row>(db, "select source, placed_by from public.orders where id = $1", [r.order_id]);
    expect(order).toMatchObject({ source: "waiter", placed_by: waiter });
    await expectError(asUser(db, cook, (tx) => tx.query("select public.place_staff_order($1, $2, '[]')", [r.order_id, newKey()])), "forbidden");
  });
});

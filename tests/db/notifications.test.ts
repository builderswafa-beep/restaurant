import { createHash, randomBytes } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Live staff notifications (migration 20261208000400): who gets which alert. */
let db: TestDb;
let owner: string;
let waiter: string;
let cook: string;
let accountant: string;
let outsider: string;
let restaurant: string;
let branch: string;
let dosa: string;
let paneerIng: string;

type Row = Record<string, unknown>;
async function one<T = Row>(tx: Transaction | TestDb, sql: string, params: unknown[] = []): Promise<T> {
  return (await tx.query<T>(sql, params)).rows[0];
}
const newHash = () => createHash("sha256").update(randomBytes(32)).digest("hex");

/** Notification types visible to a user (RLS applied), newest first. */
const visible = (user: string) =>
  asUser(db, user, async (tx) =>
    (await tx.query<{ type: string; title: string; data: { actor_id: string | null } }>(
      "select type, title, data from public.notifications where restaurant_id = $1 order by created_at desc, id desc",
      [restaurant],
    )).rows,
  );

async function guestAtTable(label: string) {
  const token = randomBytes(24).toString("base64url");
  await asService(db, async (tx) => {
    const table = (await one<{ id: string }>(tx, "insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, $3) returning id", [restaurant, branch, label])).id;
    await tx.query("insert into public.table_qr_tokens (restaurant_id, branch_id, table_id, token) values ($1, $2, $3, $4)", [restaurant, branch, table, token]);
  });
  const hash = newHash();
  await asService(db, (tx) => tx.query("select public.open_guest_session($1, $2, null)", [token, hash]));
  return hash;
}

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@notify.test");
  waiter = await createUser(db, "waiter@notify.test");
  cook = await createUser(db, "cook@notify.test");
  accountant = await createUser(db, "accountant@notify.test");
  outsider = await createUser(db, "outsider@notify.test");
  restaurant = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Notify Co', 'notify-co', 'Main') as id")).id, { commit: true });
  branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
  await asService(db, async (tx) => {
    const role = async (key: string) => (await one<{ id: string }>(tx, "select id from public.roles where restaurant_id = $1 and key = $2", [restaurant, key])).id;
    await tx.query(
      "insert into public.staff_memberships (restaurant_id, user_id, role_id, status) values ($1, $2, $3, 'active'), ($1, $4, $5, 'active'), ($1, $6, $7, 'active')",
      [restaurant, waiter, await role("waiter"), cook, await role("kitchen_staff"), accountant, await role("accountant")],
    );
    await tx.query("insert into public.tax_rules (restaurant_id, name, rate_bps, is_default) values ($1, 'GST 5%', 500, true)", [restaurant]);
    const category = (await one<{ id: string }>(tx, "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])).id;
    dosa = (await one<{ id: string }>(tx, "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status) values ($1, $2, 'Dosa', 'dosa', 12000, 'published') returning id", [restaurant, category])).id;
    paneerIng = (await one<{ id: string }>(tx, "insert into public.ingredients (restaurant_id, name, base_unit, reorder_level) values ($1, 'Paneer', 'g', 1000) returning id", [restaurant])).id;
  });
});

afterAll(async () => {
  await db?.close();
});

describe("live notifications", () => {
  let order: string;

  it("a guest order alerts kitchen, waiters and owner but not outsiders", async () => {
    const hash = await guestAtTable("T7");
    order = (await asService(db, (tx) =>
      one<{ r: { order_id: string } }>(tx, "select public.place_guest_order($1, $2, $3::jsonb) as r", [hash, randomBytes(8).toString("hex"), JSON.stringify([{ menu_item_id: dosa, quantity: 1 }])]),
    )).r.order_id;

    for (const user of [owner, waiter, cook, accountant]) {
      const [latest] = await visible(user);
      expect(latest.type).toBe("order.new");
      expect(latest.title).toMatch(/^New order #\S+ · Table T7$/);
      expect(latest.data.actor_id).toBeNull();
    }
    expect(await visible(outsider)).toEqual([]);
  });

  it("an order becoming ready alerts waiters, not the kitchen", async () => {
    await asUser(db, cook, (tx) => tx.query("select public.set_order_status($1, 'accept')", [order]), { commit: true });
    const tickets = (await db.query<{ id: string }>("select id from public.kitchen_tickets where order_id = $1", [order])).rows;
    for (const t of tickets) {
      await asUser(db, cook, (tx) => tx.query("select public.set_ticket_status($1, 'ready')", [t.id]), { commit: true });
    }
    expect((await visible(waiter))[0].type).toBe("order.ready");
    expect((await visible(owner))[0].type).toBe("order.ready");
    expect((await visible(cook)).some((n) => n.type === "order.ready")).toBe(false);
  });

  it("a bill request alerts waiters with the table name", async () => {
    const hash = await guestAtTable("T8");
    await asService(db, (tx) => tx.query("select public.create_guest_service_request($1, 'bill', null)", [hash]));
    const [latest] = await visible(waiter);
    expect(latest.type).toBe("service.bill");
    expect(latest.title).toBe("Table T8: asking for the bill");
    expect((await visible(cook)).some((n) => n.type.startsWith("service."))).toBe(false);

    // Tables already named "table 5" are not shown as "Table table 5".
    const named = await guestAtTable("table 5");
    await asService(db, (tx) => tx.query("select public.create_guest_service_request($1, 'waiter', null)", [named]));
    expect((await visible(waiter))[0].title).toBe("Table 5: calling a waiter");
  });

  it("a guest waiting for approval alerts table staff", async () => {
    await asService(db, (tx) => tx.query("update public.restaurant_settings set require_waiter_approval = true where restaurant_id = $1", [restaurant]));
    await guestAtTable("T9");
    const [latest] = await visible(waiter);
    expect(latest.type).toBe("guest.pending");
    expect(latest.title).toBe("Guest waiting to join Table T9");
    expect((await visible(accountant)).some((n) => n.type === "guest.pending")).toBe(false);
  });

  it("low stock alerts once when stock falls to the reorder level, and records the actor", async () => {
    const move = (qty: number, type = "adjustment") =>
      asUser(db, owner, (tx) =>
        tx.query("insert into public.stock_movements (restaurant_id, branch_id, ingredient_id, movement_type, quantity, created_by) values ($1, $2, $3, $4, $5, $6)", [restaurant, branch, paneerIng, type, qty, owner]),
      { commit: true });
    await move(5000, "opening");
    const lowCount = async () => (await visible(accountant)).filter((n) => n.type === "stock.low").length;
    expect(await lowCount()).toBe(0);
    await move(-4200); // 800 g left, reorder level 1000 g
    expect(await lowCount()).toBe(1);
    await move(-100); // still low: no second alert
    expect(await lowCount()).toBe(1);
    const [low] = (await visible(owner)).filter((n) => n.type === "stock.low");
    expect(low.title).toBe("Low stock: Paneer");
    expect(low.data.actor_id).toBe(owner);
    expect((await visible(waiter)).some((n) => n.type === "stock.low")).toBe(false);
  });

  it("staff can mark notifications read, only for themselves", async () => {
    const id = (await asUser(db, waiter, (tx) => one<{ id: string }>(tx, "select id from public.notifications where restaurant_id = $1 limit 1", [restaurant]))).id;
    await asUser(db, waiter, (tx) => tx.query("insert into public.notification_reads (notification_id, user_id) values ($1, $2) on conflict do nothing", [id, waiter]), { commit: true });
    await asUser(db, waiter, (tx) => tx.query("insert into public.notification_reads (notification_id, user_id) values ($1, $2) on conflict do nothing", [id, waiter]), { commit: true });
    await expect(
      asUser(db, waiter, (tx) => tx.query("insert into public.notification_reads (notification_id, user_id) values ($1, $2)", [id, cook])),
    ).rejects.toThrow();
    const reads = await asUser(db, waiter, (tx) => one<{ n: number }>(tx, "select count(*)::int n from public.notification_reads where user_id = $1", [waiter]));
    expect(reads.n).toBe(1);
  });

  it("nobody can write notifications directly", async () => {
    await expect(
      asUser(db, owner, (tx) => tx.query("insert into public.notifications (restaurant_id, audience_permission, type, title) values ($1, 'orders.view', 'x', 'x')", [restaurant])),
    ).rejects.toThrow();
    await expect(asUser(db, owner, (tx) => tx.query("select app.notify($1, null, 'orders.view', 'x', 'x', null, null, null)", [restaurant]))).rejects.toThrow();
  });
});

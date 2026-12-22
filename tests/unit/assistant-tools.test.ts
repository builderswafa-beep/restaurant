import { describe, expect, it } from "vitest";
import { addDays, rangeInstants, resolveRange } from "@/features/assistant/dates";
import { ASSISTANT_TOOLS, fetchAll, runAssistantTool, toolInputSchema, type ToolContext } from "@/features/assistant/tools";
import { BRANCH, ctx, fakeSupabase, OTHER, type Db, type Row } from "./assistant-fake-db";

async function call(tc: ToolContext, name: string, input: unknown = {}) {
  const out = await runAssistantTool(tc, name, input);
  return { ...out, json: out.ok ? JSON.parse(out.content) : null };
}

const order = (id: string, extra: Row): Row => ({
  id,
  branch_id: BRANCH,
  order_number: `#${id}`,
  status: "completed",
  source: "pos",
  order_type: "dine_in",
  total_minor: 10000,
  business_date: "2026-12-21",
  table_id: null,
  placed_at: "2026-12-21T08:00:00Z",
  ...extra,
});

describe("assistant dates", () => {
  it("defaults to today and validates ranges", () => {
    expect(resolveRange("2026-12-21", undefined, undefined, 92)).toEqual({ start: "2026-12-21", end: "2026-12-21", days: 1 });
    expect(resolveRange("2026-12-21", "2026-12-15", "2026-12-21", 92)).toEqual({ start: "2026-12-15", end: "2026-12-21", days: 7 });
    expect(resolveRange("2026-12-21", "2026-12-22", "2026-12-21", 92)).toHaveProperty("error");
    expect(resolveRange("2026-12-21", "2026-02-30", undefined, 92)).toHaveProperty("error");
    expect(resolveRange("2026-12-21", "2026-01-01", "2026-12-21", 92)).toHaveProperty("error");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("maps business dates to the branch's local midnight", () => {
    const r = rangeInstants("Asia/Kolkata", { start: "2026-12-21", end: "2026-12-21", days: 1 });
    expect(r).toEqual({ from: "2026-12-20T18:30:00.000Z", to: "2026-12-21T18:30:00.000Z" });
  });
});

describe("fetchAll", () => {
  it("reads past the 1000-row page size", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({ id: String(i).padStart(5, "0") }));
    const db = fakeSupabase({ t: rows });
    const all = await fetchAll((from, to) => db.from("t").select().order("id").range(from, to), "rows");
    expect(all).toHaveLength(2500);
  });

  it("turns a query error into a readable tool error", async () => {
    await expect(fetchAll(() => Promise.resolve({ data: null, error: { message: "boom" } }), "orders")).rejects.toThrow(
      "Could not load orders.",
    );
  });
});

describe("tool registry", () => {
  it("exposes an object JSON schema for every tool", () => {
    for (const t of ASSISTANT_TOOLS) {
      const s = toolInputSchema(t);
      expect(s.type).toBe("object");
      expect(s).not.toHaveProperty("$schema");
    }
  });

  it("rejects unknown tools and invalid input without throwing", async () => {
    expect((await call(ctx({}), "drop_tables")).ok).toBe(false);
    const bad = await call(ctx({}), "get_sales_summary", { start_date: "yesterday" });
    expect(bad.ok).toBe(false);
    expect(bad.content).toMatch(/start_date/);
  });
});

describe("get_sales_summary", () => {
  const db: Db = {
    orders: [
      order("o1", { total_minor: 25050 }),
      order("o2", { source: "swiggy", order_type: "takeaway", total_minor: 40000 }),
      order("o3", { source: "zomato", order_type: "takeaway", total_minor: 15000 }),
      order("o4", { status: "cancelled", total_minor: 99900 }),
      order("o5", { business_date: "2026-12-20", total_minor: 5000 }),
      order("o6", { branch_id: OTHER, total_minor: 77700 }),
    ],
    payments: [
      { id: "p1", branch_id: BRANCH, method: "upi", status: "succeeded", amount_minor: 25050, tip_minor: 1000, succeeded_at: "2026-12-21T07:00:00Z", refunds: [{ amount_minor: 1000, status: "succeeded" }, { amount_minor: 500, status: "failed" }] },
      { id: "p2", branch_id: BRANCH, method: "cash", status: "succeeded", amount_minor: 10000, tip_minor: 0, succeeded_at: "2026-12-20T19:00:00Z" },
      // 23:30 IST on the 20th: belongs to yesterday.
      { id: "p3", branch_id: BRANCH, method: "cash", status: "succeeded", amount_minor: 5000, tip_minor: 0, succeeded_at: "2026-12-20T18:00:00Z" },
      { id: "p4", branch_id: BRANCH, method: "card", status: "failed", amount_minor: 9999, tip_minor: 0, succeeded_at: "2026-12-21T07:00:00Z" },
    ],
    refunds: [
      { id: "f1", restaurant_id: "r1", status: "succeeded", amount_minor: 2000, created_at: "2026-12-21T08:00:00Z", payments: { branch_id: BRANCH } },
      { id: "f2", restaurant_id: "r1", status: "succeeded", amount_minor: 3000, created_at: "2026-12-21T08:00:00Z", payments: { branch_id: OTHER } },
    ],
    invoices: [
      { id: "i1", branch_id: BRANCH, status: "issued", total_minor: 30000, paid_minor: 10000 },
      { id: "i2", branch_id: BRANCH, status: "paid", total_minor: 50000, paid_minor: 50000 },
    ],
  };

  it("totals today's sales by source and payments by method, in INR", async () => {
    const { ok, json } = await call(ctx(db), "get_sales_summary");
    expect(ok).toBe(true);
    expect(json.period).toBe("2026-12-21");
    expect(json.order_sales.total).toBe("₹800.50");
    expect(json.order_sales.orders).toBe(3);
    expect(json.order_sales.cancelled_or_rejected).toBe(1);
    expect(json.order_sales.by_source).toEqual([
      { source: "Swiggy", orders: 1, total: "₹400.00" },
      { source: "POS", orders: 1, total: "₹250.50" },
      { source: "Zomato", orders: 1, total: "₹150.00" },
    ]);
    expect(json.payments_collected.total).toBe("₹350.50");
    expect(json.payments_collected.revenue_on_overview).toBe("₹340.50");
    expect(json.payments_collected.tips).toBe("₹10.00");
    expect(json.payments_collected.refunds_issued).toBe("₹20.00");
    expect(json.payments_collected.net_after_refunds).toBe("₹330.50");
    expect(json.unpaid_bills_right_now).toEqual({ bills: 1, amount_due: "₹200.00" });
  });

  it("adds a daily breakdown for multi-day ranges", async () => {
    const { json } = await call(ctx(db), "get_sales_summary", { start_date: "2026-12-20", end_date: "2026-12-21" });
    expect(json.order_sales.by_day).toEqual([
      { date: "2026-12-20", orders: 1, total: "₹50.00" },
      { date: "2026-12-21", orders: 3, total: "₹800.50" },
    ]);
  });

  it("leaves out what the role cannot see", async () => {
    const { json } = await call(ctx(db, ["orders.view"]), "get_sales_summary");
    expect(json.order_sales.total).toBe("₹800.50");
    expect(json.payments_collected).toMatch(/billing\.view/);
    expect(json.unpaid_bills_right_now).toBeUndefined();

    const denied = await call(ctx(db, ["menu.view"]), "get_sales_summary");
    expect(denied.ok).toBe(false);
    expect(denied.content).toMatch(/permission/);
  });
});

describe("get_live_orders", () => {
  it("counts open orders by status with age and items", async () => {
    const db: Db = {
      orders: [
        order("o1", { status: "placed", placed_at: "2026-12-21T09:10:00Z", table_id: "t1" }),
        order("o2", { status: "preparing" }),
        order("o3", { status: "completed" }),
        order("o4", { status: "placed", branch_id: OTHER }),
      ],
      order_items: [
        { order_id: "o1", name_snapshot: "Paneer Tikka", quantity: 2, status: "pending" },
        { order_id: "o1", name_snapshot: "Lassi", quantity: 1, status: "cancelled" },
      ],
      restaurant_tables: [{ id: "t1", label: "T1" }],
    };
    const { json } = await call(ctx(db), "get_live_orders");
    expect(json.active_orders).toBe(2);
    expect(json.by_status).toEqual([
      { status: "placed", orders: 1 },
      { status: "preparing", orders: 1 },
    ]);
    const o1 = json.orders.find((o: { order_number: string }) => o.order_number === "#o1");
    expect(o1).toMatchObject({ table: "T1", minutes_since_placed: 20, items: ["Paneer Tikka x2"] });
  });
});

describe("get_item_performance", () => {
  const db: Db = {
    order_items: [
      { id: "1", branch_id: BRANCH, menu_item_id: "m1", name_snapshot: "Biryani", quantity: 3, line_total_minor: 90000, status: "served", created_at: "2026-12-21T06:00:00Z" },
      { id: "2", branch_id: BRANCH, menu_item_id: "m2", name_snapshot: "Naan", quantity: 10, line_total_minor: 50000, status: "served", created_at: "2026-12-21T06:00:00Z" },
      { id: "3", branch_id: BRANCH, menu_item_id: "m2", name_snapshot: "Naan", quantity: 5, line_total_minor: 25000, status: "rejected", created_at: "2026-12-21T06:00:00Z" },
    ],
    menu_items: [
      { id: "m1", name: "Biryani", restaurant_id: "r1", status: "published" },
      { id: "m2", name: "Naan", restaurant_id: "r1", status: "published" },
      { id: "m3", name: "Kulfi", restaurant_id: "r1", status: "published" },
    ],
  };

  it("ranks by units or revenue and lists unsold items", async () => {
    const byQty = await call(ctx(db), "get_item_performance", { include_unsold: true });
    expect(byQty.json.items.map((i: { name: string }) => i.name)).toEqual(["Naan", "Biryani"]);
    expect(byQty.json.items[0]).toMatchObject({ units_sold: 10, revenue: "₹500.00" });
    expect(byQty.json.unsold_items).toEqual({ count: 1, names: ["Kulfi"] });

    const byRevenue = await call(ctx(db), "get_item_performance", { sort_by: "revenue" });
    expect(byRevenue.json.items[0].name).toBe("Biryani");
  });
});

describe("get_inventory", () => {
  const db: Db = {
    ingredients: [
      { id: "g1", restaurant_id: "r1", name: "Rice", category: "Grains", base_unit: "g", cost_per_unit_minor: 0.1, reorder_level: 5000, is_active: true },
      { id: "g2", restaurant_id: "r1", name: "Milk", category: "Dairy", base_unit: "ml", cost_per_unit_minor: 0.06, reorder_level: 2000, is_active: true },
      { id: "g3", restaurant_id: "r1", name: "Eggs", category: "Dairy", base_unit: "pcs", cost_per_unit_minor: 700, reorder_level: 30, is_active: true },
    ],
    inventory_levels: [
      { ingredient_id: "g1", branch_id: BRANCH, quantity: 20000 },
      { ingredient_id: "g2", branch_id: BRANCH, quantity: 1500 },
      { ingredient_id: "g3", branch_id: OTHER, quantity: 100 },
    ],
  };

  it("flags low and out-of-stock items for this branch", async () => {
    const { json } = await call(ctx(db), "get_inventory", { filter: "low" });
    expect(json.tracked_ingredients).toBe(3);
    expect(json.out_of_stock).toBe(1);
    expect(json.low_stock).toBe(1);
    expect(json.items.map((i: { name: string; state: string }) => [i.name, i.state])).toEqual([
      ["Eggs", "out_of_stock"],
      ["Milk", "low"],
    ]);
    expect(json.total_stock_value).toBe("₹20.90");
  });

  it("needs inventory.view", async () => {
    const out = await call(ctx(db, ["orders.view"]), "get_inventory");
    expect(out.ok).toBe(false);
    expect(out.content).toMatch(/inventory\.view/);
  });
});

describe("get_reservations and get_customers", () => {
  it("lists bookings for a day in local time and hides contact details", async () => {
    const db: Db = {
      reservations: [
        { id: "x1", branch_id: BRANCH, guest_name: "Asha", party_size: 4, starts_at: "2026-12-22T14:00:00Z", status: "confirmed", table_id: null, notes: null, guest_phone: "9999999999" },
        { id: "x2", branch_id: BRANCH, guest_name: "Ravi", party_size: 2, starts_at: "2026-12-22T15:00:00Z", status: "cancelled", table_id: null, notes: null },
      ],
      customers: [
        { id: "c1", restaurant_id: "r1", full_name: "Asha", tier: "gold", loyalty_points: 500, first_seen_at: "2026-12-01T00:00:00Z", last_seen_at: "2026-12-20T00:00:00Z", phone: "9999999999" },
        { id: "c2", restaurant_id: "r1", full_name: null, tier: "member", loyalty_points: 0, first_seen_at: "2025-01-01T00:00:00Z", last_seen_at: "2025-02-01T00:00:00Z" },
      ],
    };
    const res = await call(ctx(db), "get_reservations", { start_date: "2026-12-22" });
    expect(res.json).toMatchObject({ reservations: 2, expected_guests: 4 });
    expect(res.json.list[0]).toMatchObject({ guest: "Asha", time: "22 Dec, 7:30 pm" });
    expect(res.content).not.toContain("9999999999");

    const cust = await call(ctx(db), "get_customers");
    expect(cust.json).toMatchObject({ total_customers: 2, new_in_period: 1, visited_in_period: 1 });
    expect(cust.json.top_by_loyalty_points).toEqual([{ name: "Asha", tier: "gold", points: 500 }]);
    expect(cust.content).not.toContain("9999999999");
  });
});

describe("read-only", () => {
  it("every tool runs with only read access to the database", async () => {
    const log: string[] = [];
    const tc = ctx({}, "all", log);
    for (const t of ASSISTANT_TOOLS) {
      const out = await runAssistantTool(tc, t.name, {});
      expect(out.ok, `${t.name}: ${out.content}`).toBe(true);
    }
    expect(log.length).toBeGreaterThan(0);
  });
});

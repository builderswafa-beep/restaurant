import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Permission } from "@/lib/auth/permissions";
import type { Database } from "@/lib/supabase/database.types";
import { formatMoney } from "@/lib/money";
import { netOf } from "@/lib/payments/net";
import { addDays, formatLocalTime, rangeInstants, resolveRange, type DateRange } from "./dates";

/**
 * Read-only tools the dashboard assistant can call. Every query runs through
 * the signed-in user's Supabase client, so RLS decides which rows come back;
 * each tool also checks the matching dashboard permission first. Nothing here
 * writes to the database.
 */

export type ToolContext = {
  supabase: SupabaseClient<Database>;
  can: (permission: Permission, branchId?: string | null) => boolean;
  restaurant: { id: string; name: string; currency: string };
  branch: { id: string; name: string; timeZone: string };
  /** Business date (YYYY-MM-DD) of "now" in the branch time zone. */
  today: string;
  now: Date;
};

export class ToolError extends Error {}

type PageResult<T> = { data: T[] | null; error: { message: string } | null };

const PAGE = 1000;
const MAX_ROWS = 20_000;

/**
 * Reads every row of a query in pages (PostgREST caps a single response).
 * `page` must build a fresh, deterministically ordered query each call.
 */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>, what: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new ToolError(`Could not load ${what}.`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
  throw new ToolError(`Too many ${what} to total reliably (more than ${MAX_ROWS}). Ask for a shorter date range.`);
}

const NOT_BILLABLE = new Set(["cancelled", "rejected"]);
const ACTIVE_ORDER_STATUSES = ["placed", "accepted", "preparing", "partially_ready", "ready"] as const;
const SOURCE_LABEL: Record<string, string> = { qr: "QR (guest)", waiter: "Waiter", pos: "POS", swiggy: "Swiggy", zomato: "Zomato" };

const dateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe("Business date in YYYY-MM-DD (branch local time).");

function range(tc: ToolContext, start: string | undefined, end: string | undefined, maxDays: number): DateRange {
  const r = resolveRange(tc.today, start, end, maxDays);
  if ("error" in r) throw new ToolError(r.error);
  return r;
}

function need(tc: ToolContext, permission: Permission, what: string) {
  if (!tc.can(permission, tc.branch.id)) {
    throw new ToolError(`This staff account does not have permission to see ${what} (${permission}).`);
  }
}

function sumBy<T>(rows: readonly T[], key: (r: T) => string, value: (r: T) => number) {
  const map = new Map<string, { count: number; total: number }>();
  for (const r of rows) {
    const k = key(r);
    const cur = map.get(k) ?? { count: 0, total: 0 };
    cur.count += 1;
    cur.total += value(r);
    map.set(k, cur);
  }
  return [...map.entries()].sort((a, b) => b[1].total - a[1].total || b[1].count - a[1].count);
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

const salesInput = z.object({
  start_date: dateField.optional(),
  end_date: dateField.optional(),
});

async function salesSummary(tc: ToolContext, input: z.infer<typeof salesInput>) {
  const r = range(tc, input.start_date, input.end_date, 92);
  const money = (v: number) => formatMoney(v, tc.restaurant.currency);
  const canOrders = tc.can("orders.view", tc.branch.id);
  const canBilling = tc.can("billing.view", tc.branch.id);
  if (!canOrders && !canBilling) need(tc, "billing.view", "sales or payments");

  const result: Record<string, unknown> = {
    branch: tc.branch.name,
    period: r.start === r.end ? r.start : `${r.start} to ${r.end} (${r.days} days)`,
  };

  if (canOrders) {
    const orders = await fetchAll(
      (from, to) =>
        tc.supabase
          .from("orders")
          .select("id, status, source, order_type, total_minor, business_date")
          .eq("branch_id", tc.branch.id)
          .gte("business_date", r.start)
          .lte("business_date", r.end)
          .order("id")
          .range(from, to),
      "orders",
    );
    const billable = orders.filter((o) => !NOT_BILLABLE.has(o.status));
    const sales = billable.reduce((s, o) => s + Number(o.total_minor), 0);
    result.order_sales = {
      explanation:
        "Total value of orders placed in the period (business date), excluding cancelled and rejected orders. Includes Swiggy/Zomato orders, whose money is settled by the platform.",
      total: money(sales),
      orders: billable.length,
      average_order_value: billable.length ? money(Math.round(sales / billable.length)) : null,
      cancelled_or_rejected: orders.length - billable.length,
      by_source: sumBy(billable, (o) => SOURCE_LABEL[o.source] ?? o.source, (o) => Number(o.total_minor)).map(([k, v]) => ({
        source: k,
        orders: v.count,
        total: money(v.total),
      })),
      by_order_type: sumBy(billable, (o) => o.order_type, (o) => Number(o.total_minor)).map(([k, v]) => ({
        order_type: k,
        orders: v.count,
        total: money(v.total),
      })),
      by_status: sumBy(orders, (o) => o.status, () => 0).map(([k, v]) => ({ status: k, orders: v.count })),
    };
    if (r.days > 1) {
      const byDay = new Map<string, { orders: number; total: number }>();
      for (const o of billable) {
        const cur = byDay.get(o.business_date) ?? { orders: 0, total: 0 };
        cur.orders += 1;
        cur.total += Number(o.total_minor);
        byDay.set(o.business_date, cur);
      }
      (result.order_sales as Record<string, unknown>).by_day = [...byDay.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, v]) => ({ date, orders: v.orders, total: money(v.total) }));
    }
  } else {
    result.order_sales = "Not shown: this account cannot view orders (orders.view).";
  }

  if (canBilling) {
    const { from, to } = rangeInstants(tc.branch.timeZone, r);
    const payments = await fetchAll(
      (f, t) =>
        tc.supabase
          .from("payments")
          .select("id, method, status, amount_minor, tip_minor, refunds(amount_minor, status)")
          .eq("branch_id", tc.branch.id)
          .in("status", ["succeeded", "partially_refunded", "refunded"])
          .gte("succeeded_at", from)
          .lt("succeeded_at", to)
          .order("id")
          .range(f, t),
      "payments",
    );
    const refunds = await fetchAll(
      (f, t) =>
        tc.supabase
          .from("refunds")
          .select("id, amount_minor, payments!inner(branch_id)")
          .eq("restaurant_id", tc.restaurant.id)
          .eq("payments.branch_id", tc.branch.id)
          .eq("status", "succeeded")
          .gte("created_at", from)
          .lt("created_at", to)
          .order("id")
          .range(f, t),
      "refunds",
    );
    const collected = payments.reduce((s, p) => s + Number(p.amount_minor), 0);
    const tips = payments.reduce((s, p) => s + Number(p.tip_minor), 0);
    const refunded = refunds.reduce((s, x) => s + Number(x.amount_minor), 0);
    result.payments_collected = {
      explanation:
        "Money actually received in the period (successful payments by time of payment), before refunds. revenue_on_overview is the Revenue figure on the Overview page: these payments less anything refunded on them. refunds_issued counts refunds made in the period, including for earlier sales.",
      total: money(collected),
      revenue_on_overview: money(payments.reduce((s, p) => s + netOf(p), 0)),
      payments: payments.length,
      tips: money(tips),
      refunds_issued: money(refunded),
      net_after_refunds: money(collected - refunded),
      by_method: sumBy(payments, (p) => p.method, (p) => Number(p.amount_minor)).map(([k, v]) => ({
        method: k,
        payments: v.count,
        total: money(v.total),
      })),
    };

    const open = await fetchAll(
      (f, t) =>
        tc.supabase
          .from("invoices")
          .select("id, total_minor, paid_minor")
          .eq("branch_id", tc.branch.id)
          .in("status", ["issued", "partially_paid"])
          .order("id")
          .range(f, t),
      "open bills",
    );
    const due = open.reduce((s, i) => s + Math.max(0, Number(i.total_minor) - Number(i.paid_minor)), 0);
    result.unpaid_bills_right_now = { bills: open.length, amount_due: money(due) };
  } else {
    result.payments_collected = "Not shown: this account cannot view billing (billing.view).";
  }
  return result;
}

const liveOrdersInput = z.object({});

async function liveOrders(tc: ToolContext) {
  need(tc, "orders.view", "orders");
  const { data: orders, error } = await tc.supabase
    .from("orders")
    .select("id, order_number, status, source, order_type, table_id, total_minor, placed_at")
    .eq("branch_id", tc.branch.id)
    .in("status", [...ACTIVE_ORDER_STATUSES])
    .order("placed_at")
    .limit(300);
  if (error) throw new ToolError("Could not load live orders.");
  const rows = orders ?? [];
  const ids = rows.slice(0, 40).map((o) => o.id);
  const tableIds = [...new Set(rows.map((o) => o.table_id).filter((t): t is string => t !== null))];
  const [items, tables] = await Promise.all([
    ids.length
      ? tc.supabase.from("order_items").select("order_id, name_snapshot, quantity, status").in("order_id", ids)
      : Promise.resolve({ data: [], error: null }),
    tableIds.length
      ? tc.supabase.from("restaurant_tables").select("id, label").in("id", tableIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const label = new Map((tables.data ?? []).map((t) => [t.id, t.label]));
  const lines = new Map<string, string[]>();
  for (const l of items.data ?? []) {
    if (NOT_BILLABLE.has(l.status)) continue;
    lines.set(l.order_id, [...(lines.get(l.order_id) ?? []), `${l.name_snapshot} x${l.quantity}`]);
  }
  const money = (v: number) => formatMoney(v, tc.restaurant.currency);
  return {
    branch: tc.branch.name,
    as_of: formatLocalTime(tc.now.toISOString(), tc.branch.timeZone),
    active_orders: rows.length,
    by_status: ACTIVE_ORDER_STATUSES.map((s) => ({ status: s, orders: rows.filter((o) => o.status === s).length })).filter(
      (s) => s.orders > 0,
    ),
    status_meaning:
      "placed = new, waiting to be accepted; accepted/preparing = in the kitchen; partially_ready/ready = waiting to be served or picked up.",
    orders: rows.slice(0, 40).map((o) => ({
      order_number: o.order_number,
      status: o.status,
      source: SOURCE_LABEL[o.source] ?? o.source,
      type: o.order_type,
      table: o.table_id ? (label.get(o.table_id) ?? null) : null,
      total: money(Number(o.total_minor)),
      minutes_since_placed: Math.max(0, Math.round((tc.now.getTime() - new Date(o.placed_at).getTime()) / 60000)),
      items: lines.get(o.id) ?? [],
    })),
    note: rows.length > 40 ? `Only the oldest 40 of ${rows.length} active orders are listed.` : undefined,
  };
}

const itemsInput = z.object({
  start_date: dateField.optional(),
  end_date: dateField.optional(),
  sort_by: z.enum(["quantity", "revenue"]).optional().describe("Default quantity."),
  direction: z.enum(["best", "worst"]).optional().describe("best = top sellers (default), worst = slowest sellers."),
  limit: z.number().int().min(1).max(50).optional().describe("Default 10."),
  include_unsold: z
    .boolean()
    .optional()
    .describe("Also list published menu items with no sales in the period (needs menu access)."),
});

async function itemPerformance(tc: ToolContext, input: z.infer<typeof itemsInput>) {
  need(tc, "orders.view", "order items");
  const r = range(tc, input.start_date, input.end_date, 92);
  const { from, to } = rangeInstants(tc.branch.timeZone, r);
  const lines = await fetchAll(
    (f, t) =>
      tc.supabase
        .from("order_items")
        .select("id, menu_item_id, name_snapshot, quantity, line_total_minor, status")
        .eq("branch_id", tc.branch.id)
        .gte("created_at", from)
        .lt("created_at", to)
        .order("id")
        .range(f, t),
    "order items",
  );
  const byItem = new Map<string, { name: string; menuItemId: string | null; quantity: number; revenue: number }>();
  for (const l of lines) {
    if (NOT_BILLABLE.has(l.status)) continue;
    const key = l.menu_item_id ?? `name:${l.name_snapshot}`;
    const cur = byItem.get(key) ?? { name: l.name_snapshot, menuItemId: l.menu_item_id, quantity: 0, revenue: 0 };
    cur.quantity += Number(l.quantity);
    cur.revenue += Number(l.line_total_minor);
    byItem.set(key, cur);
  }
  const sortBy = input.sort_by ?? "quantity";
  const sign = (input.direction ?? "best") === "best" ? 1 : -1;
  const sorted = [...byItem.values()].sort((a, b) =>
    sortBy === "quantity"
      ? sign * (b.quantity - a.quantity) || sign * (b.revenue - a.revenue)
      : sign * (b.revenue - a.revenue) || sign * (b.quantity - a.quantity),
  );
  const money = (v: number) => formatMoney(v, tc.restaurant.currency);
  const result: Record<string, unknown> = {
    branch: tc.branch.name,
    period: r.start === r.end ? r.start : `${r.start} to ${r.end}`,
    ranked_by: sortBy,
    direction: input.direction ?? "best",
    distinct_items_sold: byItem.size,
    total_units_sold: sorted.reduce((s, i) => s + i.quantity, 0),
    items: sorted.slice(0, input.limit ?? 10).map((i, idx) => ({
      rank: idx + 1,
      name: i.name,
      units_sold: i.quantity,
      revenue: money(i.revenue),
    })),
  };
  if (input.include_unsold) {
    if (!tc.can("menu.view", tc.branch.id)) {
      result.unsold_items = "Not shown: this account cannot view the menu (menu.view).";
    } else {
      const { data: menu, error } = await tc.supabase
        .from("menu_items")
        .select("id, name")
        .eq("restaurant_id", tc.restaurant.id)
        .eq("status", "published")
        .order("name")
        .limit(1000);
      if (error) throw new ToolError("Could not load the menu.");
      const sold = new Set([...byItem.values()].map((i) => i.menuItemId));
      const unsold = (menu ?? []).filter((m) => !sold.has(m.id)).map((m) => m.name);
      result.unsold_items = { count: unsold.length, names: unsold.slice(0, 60) };
    }
  }
  return result;
}

const menuInput = z.object({
  search: z.string().max(80).optional().describe("Part of an item name to look for."),
  only_unavailable: z.boolean().optional().describe("Only items marked unavailable / sold out."),
});

async function menuItems(tc: ToolContext, input: z.infer<typeof menuInput>) {
  need(tc, "menu.view", "the menu");
  let q = tc.supabase
    .from("menu_items")
    .select("id, name, price_minor, is_available, status, diet_type, category_id")
    .eq("restaurant_id", tc.restaurant.id)
    .neq("status", "archived")
    .order("name")
    .limit(1000);
  if (input.search) q = q.ilike("name", `%${input.search.replace(/[%_,()]/g, " ").trim()}%`);
  if (input.only_unavailable) q = q.eq("is_available", false);
  const [{ data: items, error }, { data: cats }] = await Promise.all([
    q,
    tc.supabase.from("menu_categories").select("id, name").eq("restaurant_id", tc.restaurant.id),
  ]);
  if (error) throw new ToolError("Could not load the menu.");
  const cat = new Map((cats ?? []).map((c) => [c.id, c.name]));
  const rows = items ?? [];
  const money = (v: number) => formatMoney(v, tc.restaurant.currency);
  return {
    items_found: rows.length,
    published: rows.filter((i) => i.status === "published").length,
    drafts: rows.filter((i) => i.status === "draft").length,
    unavailable: rows.filter((i) => !i.is_available).length,
    items: rows.slice(0, 80).map((i) => ({
      name: i.name,
      category: cat.get(i.category_id) ?? null,
      price: money(Number(i.price_minor)),
      available: i.is_available,
      status: i.status,
      diet: i.diet_type,
    })),
    note: rows.length > 80 ? `Only the first 80 of ${rows.length} items (by name) are listed.` : undefined,
  };
}

const inventoryInput = z.object({
  filter: z
    .enum(["all", "low", "out"])
    .optional()
    .describe("low = at or below reorder level (includes out of stock), out = zero or less. Default all."),
  search: z.string().max(80).optional().describe("Part of an ingredient name to look for."),
});

async function inventory(tc: ToolContext, input: z.infer<typeof inventoryInput>) {
  need(tc, "inventory.view", "inventory");
  const [ingredients, levels] = await Promise.all([
    fetchAll(
      (f, t) =>
        tc.supabase
          .from("ingredients")
          .select("id, name, category, base_unit, cost_per_unit_minor, reorder_level, is_active")
          .eq("restaurant_id", tc.restaurant.id)
          .eq("is_active", true)
          .order("id")
          .range(f, t),
      "ingredients",
    ),
    fetchAll(
      (f, t) =>
        tc.supabase
          .from("inventory_levels")
          .select("ingredient_id, quantity")
          .eq("branch_id", tc.branch.id)
          .order("ingredient_id")
          .range(f, t),
      "stock levels",
    ),
  ]);
  const qty = new Map(levels.map((l) => [l.ingredient_id, Number(l.quantity)]));
  const needle = input.search?.trim().toLowerCase();
  const all = ingredients
    .filter((i) => !needle || i.name.toLowerCase().includes(needle))
    .map((i) => {
      const quantity = qty.get(i.id) ?? 0;
      const reorder = Number(i.reorder_level);
      return {
        name: i.name,
        category: i.category,
        in_stock: quantity,
        unit: i.base_unit,
        reorder_level: reorder,
        state: quantity <= 0 ? "out_of_stock" : reorder > 0 && quantity <= reorder ? "low" : "ok",
        stock_value_minor: Math.round(quantity * Number(i.cost_per_unit_minor)),
      };
    });
  const filter = input.filter ?? "all";
  const shown = all
    .filter((i) => filter === "all" || (filter === "out" ? i.state === "out_of_stock" : i.state !== "ok"))
    .sort((a, b) => (a.state === b.state ? a.name.localeCompare(b.name) : a.state === "out_of_stock" ? -1 : b.state === "out_of_stock" ? 1 : a.state === "low" ? -1 : 1));
  const money = (v: number) => formatMoney(v, tc.restaurant.currency);
  return {
    branch: tc.branch.name,
    units_note: "Quantities are in each ingredient's base unit: g (grams), ml (millilitres) or pcs (pieces).",
    tracked_ingredients: all.length,
    out_of_stock: all.filter((i) => i.state === "out_of_stock").length,
    low_stock: all.filter((i) => i.state === "low").length,
    total_stock_value: money(all.reduce((s, i) => s + Math.max(0, i.stock_value_minor), 0)),
    filter,
    items: shown.slice(0, 100).map(({ stock_value_minor, ...rest }) => ({ ...rest, stock_value: money(Math.max(0, stock_value_minor)) })),
    note: shown.length > 100 ? `Only the first 100 of ${shown.length} matching ingredients are listed.` : undefined,
  };
}

const reservationsInput = z.object({
  start_date: dateField.optional(),
  end_date: dateField.optional(),
  status: z
    .enum(["waitlisted", "pending", "confirmed", "seated", "completed", "cancelled", "no_show"])
    .optional(),
});

async function reservations(tc: ToolContext, input: z.infer<typeof reservationsInput>) {
  need(tc, "reservations.view", "reservations");
  const r = range(tc, input.start_date, input.end_date, 62);
  const { from, to } = rangeInstants(tc.branch.timeZone, r);
  let q = tc.supabase
    .from("reservations")
    .select("id, guest_name, party_size, starts_at, status, table_id, notes")
    .eq("branch_id", tc.branch.id)
    .gte("starts_at", from)
    .lt("starts_at", to)
    .order("starts_at")
    .limit(500);
  if (input.status) q = q.eq("status", input.status);
  const { data, error } = await q;
  if (error) throw new ToolError("Could not load reservations.");
  const rows = data ?? [];
  const tableIds = [...new Set(rows.map((x) => x.table_id).filter((t): t is string => t !== null))];
  const { data: tables } = tableIds.length
    ? await tc.supabase.from("restaurant_tables").select("id, label").in("id", tableIds)
    : { data: [] as { id: string; label: string }[] };
  const label = new Map((tables ?? []).map((t) => [t.id, t.label]));
  const live = rows.filter((x) => !["cancelled", "no_show"].includes(x.status));
  return {
    branch: tc.branch.name,
    period: r.start === r.end ? r.start : `${r.start} to ${r.end}`,
    reservations: rows.length,
    expected_guests: live.reduce((s, x) => s + x.party_size, 0),
    by_status: sumBy(rows, (x) => x.status, () => 0).map(([k, v]) => ({ status: k, reservations: v.count })),
    list: rows.slice(0, 60).map((x) => ({
      time: formatLocalTime(x.starts_at, tc.branch.timeZone),
      guest: x.guest_name,
      party_size: x.party_size,
      status: x.status,
      table: x.table_id ? (label.get(x.table_id) ?? null) : null,
      notes: x.notes,
    })),
    note: rows.length > 60 ? `Only the first 60 of ${rows.length} reservations are listed.` : undefined,
  };
}

const customersInput = z.object({
  start_date: dateField.optional().describe("Start of the period for counting new and returning customers. Default: 30 days ago."),
  end_date: dateField.optional(),
});

async function customers(tc: ToolContext, input: z.infer<typeof customersInput>) {
  need(tc, "customers.view", "customers");
  const r = range(tc, input.start_date ?? addDays(input.end_date ?? tc.today, -29), input.end_date ?? tc.today, 366);
  const { from, to } = rangeInstants(tc.branch.timeZone, r);
  const rows = await fetchAll(
    (f, t) =>
      tc.supabase
        .from("customers")
        .select("id, full_name, tier, loyalty_points, first_seen_at, last_seen_at")
        .eq("restaurant_id", tc.restaurant.id)
        .order("id")
        .range(f, t),
    "customers",
  );
  const [fromMs, toMs] = [Date.parse(from), Date.parse(to)];
  const inRange = (iso: string) => {
    const t = Date.parse(iso);
    return t >= fromMs && t < toMs;
  };
  const top = [...rows].sort((a, b) => b.loyalty_points - a.loyalty_points).slice(0, 10);
  return {
    period: `${r.start} to ${r.end}`,
    total_customers: rows.length,
    new_in_period: rows.filter((c) => inRange(c.first_seen_at)).length,
    visited_in_period: rows.filter((c) => inRange(c.last_seen_at)).length,
    by_tier: sumBy(rows, (c) => c.tier, () => 0).map(([k, v]) => ({ tier: k, customers: v.count })),
    top_by_loyalty_points: top
      .filter((c) => c.loyalty_points > 0)
      .map((c) => ({ name: c.full_name ?? "(no name)", tier: c.tier, points: c.loyalty_points })),
    privacy_note: "Phone numbers and emails are not shared with the assistant.",
  };
}

const tablesInput = z.object({});

async function tables(tc: ToolContext) {
  need(tc, "tables.view", "tables");
  const { data, error } = await tc.supabase
    .from("restaurant_tables")
    .select("label, status, capacity, is_enabled, sort_order")
    .eq("branch_id", tc.branch.id)
    .order("sort_order")
    .order("label");
  if (error) throw new ToolError("Could not load tables.");
  const rows = (data ?? []).filter((t) => t.is_enabled && t.status !== "disabled");
  return {
    branch: tc.branch.name,
    tables: rows.length,
    seats: rows.reduce((s, t) => s + t.capacity, 0),
    by_status: sumBy(rows, (t) => t.status, () => 0).map(([k, v]) => ({ status: k, tables: v.count })),
    not_available: rows.filter((t) => t.status !== "available").map((t) => ({ table: t.label, status: t.status })),
  };
}

const feedbackInput = z.object({
  start_date: dateField.optional(),
  end_date: dateField.optional(),
});

async function feedback(tc: ToolContext, input: z.infer<typeof feedbackInput>) {
  need(tc, "feedback.view", "guest feedback");
  const r = range(tc, input.start_date ?? addDays(input.end_date ?? tc.today, -29), input.end_date ?? tc.today, 366);
  const { from, to } = rangeInstants(tc.branch.timeZone, r);
  const rows = await fetchAll(
    (f, t) =>
      tc.supabase
        .from("feedback")
        .select("id, rating, food_rating, service_rating, comment, created_at")
        .eq("branch_id", tc.branch.id)
        .gte("created_at", from)
        .lt("created_at", to)
        .order("id")
        .range(f, t),
    "feedback",
  );
  const avg = (vals: number[]) => (vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null);
  const recent = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return {
    branch: tc.branch.name,
    period: `${r.start} to ${r.end}`,
    responses: rows.length,
    average_rating: avg(rows.map((x) => x.rating)),
    average_food_rating: avg(rows.map((x) => x.food_rating).filter((v): v is number => v !== null)),
    average_service_rating: avg(rows.map((x) => x.service_rating).filter((v): v is number => v !== null)),
    rating_counts: [5, 4, 3, 2, 1].map((n) => ({ stars: n, responses: rows.filter((x) => x.rating === n).length })),
    recent_comments: recent
      .filter((x) => x.comment)
      .slice(0, 15)
      .map((x) => ({ when: formatLocalTime(x.created_at, tc.branch.timeZone), rating: x.rating, comment: x.comment })),
  };
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

type AnyTool = {
  name: string;
  description: string;
  input: z.ZodObject;
  run: (tc: ToolContext, input: never) => Promise<unknown>;
};

function tool<S extends z.ZodObject>(def: {
  name: string;
  description: string;
  input: S;
  run: (tc: ToolContext, input: z.infer<S>) => Promise<unknown>;
}): AnyTool {
  return def as unknown as AnyTool;
}

export const ASSISTANT_TOOLS: readonly AnyTool[] = [
  tool({
    name: "get_sales_summary",
    description:
      "Sales and revenue for the current branch over a range of business dates (default today): order sales by source (Swiggy, Zomato, QR, waiter, POS) and order type, average order value, daily breakdown, payments collected by method, tips, refunds, and bills still unpaid right now. Use for any revenue, sales, takings, payment method or cash/UPI/card question.",
    input: salesInput,
    run: salesSummary,
  }),
  tool({
    name: "get_live_orders",
    description:
      "Orders that are open right now in the current branch (new, accepted, cooking, ready to serve), with counts by status, age in minutes, table, source and items. Use for pending, running, late or kitchen-queue questions.",
    input: liveOrdersInput,
    run: (tc) => liveOrders(tc),
  }),
  tool({
    name: "get_item_performance",
    description:
      "Menu items ranked by units sold or revenue over a date range (default today): best or worst sellers, and optionally published items that did not sell at all.",
    input: itemsInput,
    run: itemPerformance,
  }),
  tool({
    name: "get_menu_items",
    description: "Menu items with price, category, availability (sold out or not) and publish status. Optional name search.",
    input: menuInput,
    run: menuItems,
  }),
  tool({
    name: "get_inventory",
    description:
      "Ingredient stock levels for the current branch: quantity on hand, reorder level, low or out-of-stock state and stock value. Filter all, low or out; optional name search.",
    input: inventoryInput,
    run: inventory,
  }),
  tool({
    name: "get_reservations",
    description:
      "Table reservations for the current branch in a date range (default today; future dates allowed): counts by status, expected guests and the booking list.",
    input: reservationsInput,
    run: reservations,
  }),
  tool({
    name: "get_customers",
    description:
      "Customer base summary: total customers, new and returning customers in a period (default last 30 days), loyalty tiers and top loyalty-point holders.",
    input: customersInput,
    run: customers,
  }),
  tool({
    name: "get_tables",
    description: "Current table status in the branch: how many tables are free, occupied, reserved or being cleaned.",
    input: tablesInput,
    run: (tc) => tables(tc),
  }),
  tool({
    name: "get_feedback",
    description: "Guest ratings and comments for the branch over a period (default last 30 days).",
    input: feedbackInput,
    run: feedback,
  }),
];

/** JSON Schema for the Messages API `input_schema` of a tool. */
export function toolInputSchema(t: AnyTool): { type: "object"; [k: string]: unknown } {
  const schema = z.toJSONSchema(t.input, { io: "input" }) as Record<string, unknown>;
  delete schema.$schema;
  return { ...schema, type: "object" };
}

/** `invalidCall` marks a mistake by the model (unknown tool, bad input), as opposed to a data or permission error. */
export type ToolOutcome = { ok: true; content: string } | { ok: false; content: string; invalidCall?: boolean };

/** Validates the model's input and runs one tool. Never throws. */
export async function runAssistantTool(tc: ToolContext, name: string, rawInput: unknown): Promise<ToolOutcome> {
  const t = ASSISTANT_TOOLS.find((x) => x.name === name);
  if (!t) return { ok: false, content: `Unknown tool ${name}.`, invalidCall: true };
  const parsed = t.input.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      invalidCall: true,
      content: `Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".") || "input"} ${i.message}`).join("; ")}`,
    };
  }
  try {
    const out = await t.run(tc, parsed.data as never);
    return { ok: true, content: JSON.stringify(out) };
  } catch (err) {
    if (err instanceof ToolError) return { ok: false, content: err.message };
    console.error(`[assistant] tool ${name} failed`, err);
    return { ok: false, content: "The data could not be loaded right now." };
  }
}

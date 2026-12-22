import "server-only";
import { netOf, RECEIVED_STATUSES, refundedOf } from "@/lib/payments/net";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { lastDaysRange } from "@/lib/time";

export type AnalyticsData = {
  days: number;
  revenueMinor: number;
  ordersCount: number;
  aovMinor: number;
  paidInvoicesCount: number;
  /** Refunded on this period's payments; already taken off `byMethod`. */
  refundedMinor: number;
  byMethod: { method: string; totalMinor: number; count: number }[];
  topItems: { name: string; quantity: number; revenueMinor: number }[];
  dailyRevenue: { date: string; revenueMinor: number; ordersCount: number }[];
};

export async function loadAnalyticsData(branchId: string, timeZone: string, days = 30): Promise<AnalyticsData> {
  const supabase = await getSupabaseServerClient();
  const range = lastDaysRange(timeZone, days);
  const since = range.start.toISOString();

  const [validOrders, received, items] = await Promise.all([
    fetchAllRows(
      (from, to) =>
        supabase
          .from("orders")
          .select("total_minor, business_date")
          .eq("branch_id", branchId)
          .gte("business_date", range.from)
          .not("status", "in", "(rejected,cancelled)")
          .order("id")
          .range(from, to),
      "orders",
    ),
    fetchAllRows(
      (from, to) =>
        supabase
          .from("payments")
          .select("method, amount_minor, refunds(amount_minor, status)")
          .eq("branch_id", branchId)
          .gte("succeeded_at", since)
          .in("status", [...RECEIVED_STATUSES])
          .order("id")
          .range(from, to),
      "payments",
    ),
    fetchAllRows(
      (from, to) =>
        supabase
          .from("order_items")
          .select("name_snapshot, quantity, line_total_minor")
          .eq("branch_id", branchId)
          .gte("created_at", since)
          .not("status", "in", "(rejected,cancelled)")
          .order("id")
          .range(from, to),
      "order items",
    ),
  ]);

  // Fully refunded payments brought nothing in, so they don't count as settled.
  const payments = received.map((p) => ({ method: p.method, netMinor: netOf(p) })).filter((p) => p.netMinor > 0);
  const refundedMinor = received.reduce((s, p) => s + refundedOf(p), 0);

  const revenueMinor = validOrders.reduce((s, o) => s + Number(o.total_minor), 0);
  const ordersCount = validOrders.length;
  const aovMinor = ordersCount > 0 ? Math.round(revenueMinor / ordersCount) : 0;

  const methodMap = new Map<string, { totalMinor: number; count: number }>();
  for (const p of payments) {
    const cur = methodMap.get(p.method) ?? { totalMinor: 0, count: 0 };
    cur.totalMinor += p.netMinor;
    cur.count += 1;
    methodMap.set(p.method, cur);
  }
  const byMethod = [...methodMap.entries()]
    .map(([method, v]) => ({ method, ...v }))
    .sort((a, b) => b.totalMinor - a.totalMinor);

  const itemMap = new Map<string, { quantity: number; revenueMinor: number }>();
  for (const it of items) {
    const cur = itemMap.get(it.name_snapshot) ?? { quantity: 0, revenueMinor: 0 };
    cur.quantity += Number(it.quantity);
    cur.revenueMinor += Number(it.line_total_minor);
    itemMap.set(it.name_snapshot, cur);
  }
  const topItems = [...itemMap.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.revenueMinor - a.revenueMinor)
    .slice(0, 10);

  const dayMap = new Map<string, { revenueMinor: number; ordersCount: number }>();
  for (const o of validOrders) {
    const date = o.business_date; // the branch's own calendar day
    const cur = dayMap.get(date) ?? { revenueMinor: 0, ordersCount: 0 };
    cur.revenueMinor += Number(o.total_minor);
    cur.ordersCount += 1;
    dayMap.set(date, cur);
  }
  const dailyRevenue = [...dayMap.entries()]
    .map(([date, v]) => ({ date, ...v }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    days,
    revenueMinor,
    ordersCount,
    aovMinor,
    paidInvoicesCount: payments.length,
    refundedMinor,
    byMethod,
    topItems,
    dailyRevenue,
  };
}

export const REPORT_KINDS = ["invoices", "payments", "stock-movements"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

const REPORT_TABLE = { invoices: "invoices", payments: "payments", "stock-movements": "stock_movements" } as const;

/** How many rows each report holds, without loading them. */
export async function loadReportCounts(branchId: string, timeZone: string, days = 30): Promise<Record<ReportKind, number>> {
  const supabase = await getSupabaseServerClient();
  const since = lastDaysRange(timeZone, days).start.toISOString();
  const [invoices, payments, movements] = await Promise.all(
    REPORT_KINDS.map(async (kind) => {
      const { count, error } = await supabase
        .from(REPORT_TABLE[kind])
        .select("id", { count: "exact", head: true })
        .eq("branch_id", branchId)
        .gte("created_at", since);
      if (error) throw new Error(`Could not count ${kind}: ${error.message}`);
      return count ?? 0;
    }),
  );
  return { invoices, payments, "stock-movements": movements };
}

/** Every row of one report, newest first. */
export async function loadReportRows(
  kind: ReportKind,
  branchId: string,
  timeZone: string,
  days = 30,
): Promise<Record<string, string | number | null>[]> {
  const supabase = await getSupabaseServerClient();
  const since = lastDaysRange(timeZone, days).start.toISOString();

  if (kind === "invoices") {
    return fetchAllRows(
      (from, to) =>
        supabase
          .from("invoices")
          .select("invoice_number, status, bill_to_name, subtotal_minor, discount_minor, service_charge_minor, tax_minor, total_minor, paid_minor, refunded_minor, issued_at, created_at")
          .eq("branch_id", branchId)
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      "invoices",
    );
  }

  if (kind === "payments") {
    const rows = await fetchAllRows(
      (from, to) =>
        supabase
          .from("payments")
          .select("method, provider, status, amount_minor, tip_minor, reference, succeeded_at, created_at, refunds(amount_minor, status)")
          .eq("branch_id", branchId)
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      "payments",
    );
    return rows.map(({ refunds, ...p }) => ({ ...p, refunded_minor: refundedOf({ amount_minor: p.amount_minor, refunds }) }));
  }

  const movements = await fetchAllRows(
    (from, to) =>
      supabase
        .from("stock_movements")
        .select("movement_type, quantity, reason, created_at, ingredients!inner(name, base_unit)")
        .eq("branch_id", branchId)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    "stock movements",
  );
  return movements.map((m) => {
    const ing = m.ingredients as unknown as { name: string; base_unit: string };
    return {
      ingredient: ing.name,
      unit: ing.base_unit,
      movement_type: m.movement_type,
      quantity: Number(m.quantity),
      reason: m.reason ?? "",
      created_at: m.created_at,
    };
  });
}

import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type AnalyticsData = {
  days: number;
  revenueMinor: number;
  ordersCount: number;
  aovMinor: number;
  paidInvoicesCount: number;
  byMethod: { method: string; totalMinor: number; count: number }[];
  topItems: { name: string; quantity: number; revenueMinor: number }[];
  dailyRevenue: { date: string; revenueMinor: number; ordersCount: number }[];
};

export async function loadAnalyticsData(branchId: string, days = 30): Promise<AnalyticsData> {
  const supabase = await getSupabaseServerClient();
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const [{ data: orders }, { data: payments }, { data: items }] = await Promise.all([
    supabase
      .from("orders")
      .select("id, total_minor, status, placed_at")
      .eq("branch_id", branchId)
      .gte("placed_at", since)
      .not("status", "in", "(rejected,cancelled)"),
    supabase
      .from("payments")
      .select("method, amount_minor, status")
      .eq("branch_id", branchId)
      .gte("created_at", since)
      .in("status", ["succeeded", "partially_refunded"]),
    supabase
      .from("order_items")
      .select("name_snapshot, quantity, line_total_minor, status")
      .eq("branch_id", branchId)
      .gte("created_at", since)
      .not("status", "in", "(rejected,cancelled)"),
  ]);

  const validOrders = orders ?? [];
  const revenueMinor = validOrders.reduce((s, o) => s + Number(o.total_minor), 0);
  const ordersCount = validOrders.length;
  const aovMinor = ordersCount > 0 ? Math.round(revenueMinor / ordersCount) : 0;

  const methodMap = new Map<string, { totalMinor: number; count: number }>();
  for (const p of payments ?? []) {
    const cur = methodMap.get(p.method) ?? { totalMinor: 0, count: 0 };
    cur.totalMinor += Number(p.amount_minor);
    cur.count += 1;
    methodMap.set(p.method, cur);
  }
  const byMethod = [...methodMap.entries()]
    .map(([method, v]) => ({ method, ...v }))
    .sort((a, b) => b.totalMinor - a.totalMinor);

  const itemMap = new Map<string, { quantity: number; revenueMinor: number }>();
  for (const it of items ?? []) {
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
    const date = o.placed_at.slice(0, 10);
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
    paidInvoicesCount: (payments ?? []).length,
    byMethod,
    topItems,
    dailyRevenue,
  };
}

export async function loadReportsExportData(branchId: string, days = 30) {
  const supabase = await getSupabaseServerClient();
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const [{ data: invoices }, { data: payments }, { data: movements }] = await Promise.all([
    supabase
      .from("invoices")
      .select("invoice_number, status, bill_to_name, subtotal_minor, discount_minor, service_charge_minor, tax_minor, total_minor, paid_minor, issued_at, created_at")
      .eq("branch_id", branchId)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("payments")
      .select("method, provider, status, amount_minor, tip_minor, reference, succeeded_at, created_at")
      .eq("branch_id", branchId)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("stock_movements")
      .select("movement_type, quantity, reason, created_at, ingredients!inner(name, base_unit)")
      .eq("branch_id", branchId)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  return {
    invoices: invoices ?? [],
    payments: payments ?? [],
    movements: (movements ?? []).map((m) => {
      const ing = m.ingredients as unknown as { name: string; base_unit: string };
      return {
        ingredient: ing.name,
        unit: ing.base_unit,
        movement_type: m.movement_type,
        quantity: Number(m.quantity),
        reason: m.reason ?? "",
        created_at: m.created_at,
      };
    }),
  };
}

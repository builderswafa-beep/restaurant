import type { Metadata } from "next";
import Link from "next/link";
import { ChefHat, Clock, ShoppingBag, Star, TrendingUp, Utensils } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { PageReveal, StaggerGrid, StaggerItem } from "@/components/ui/page-motion";
import { getActiveBranch } from "@/features/dashboard/branch";
import {
  MiniStat, OverviewGreeting, QuickActions, RecentOrders, RevenueHero, RevenuePerformance, TableOverview, TopDishes,
  type QuickIcon, type RecentOrderRow, type TableTile, type TopDish,
} from "@/features/dashboard/components/overview-home";
import type { Permission } from "@/lib/auth/permissions";
import { redirect } from "next/navigation";
import { allowedStations, stationHref } from "@/features/stations/stations";
import { getStaffContext, requirePermission } from "@/lib/auth/session";
import { formatMoney } from "@/lib/money";
import { MENU_MEDIA_BUCKET, publicStorageUrl } from "@/lib/storage";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { localDayRange } from "@/lib/time";

export const metadata: Metadata = { title: "Overview" };

const ACTIVE_ORDER_STATUSES = ["placed", "accepted", "preparing", "partially_ready", "ready"] as const;
const OCCUPIED_TABLE_STATUSES = ["occupied", "ordering", "preparing", "food_ready", "served", "bill_requested", "payment_pending"] as const;

const ORDER_STATUS: Record<string, { label: string; tone: RecentOrderRow["tone"] }> = {
  placed: { label: "New", tone: "warning" },
  accepted: { label: "Accepted", tone: "info" },
  preparing: { label: "Cooking", tone: "info" },
  partially_ready: { label: "Partly ready", tone: "info" },
  ready: { label: "Ready", tone: "success" },
  served: { label: "Served", tone: "success" },
  completed: { label: "Completed", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "muted" },
};

function tableGroup(status: string): TableTile["group"] {
  if ((OCCUPIED_TABLE_STATUSES as readonly string[]).includes(status)) return "occupied";
  if (status === "reserved") return "reserved";
  if (status === "cleaning") return "cleaning";
  return "available";
}

export default async function OverviewPage({ params }: PageProps<"/dashboard/[slug]">) {
  const { slug } = await params;
  const staff = await getStaffContext(slug);
  // Floor staff (waiters, kitchen, cashiers) have no overview: open their station instead.
  if (!staff.can("dashboard.view")) {
    const [station] = allowedStations((p) => staff.can(p));
    if (station) redirect(stationHref(staff.restaurant.slug, station));
  }
  const ctx = await requirePermission(slug, "dashboard.view");
  const branch = await getActiveBranch(ctx);
  const supabase = await getSupabaseServerClient();
  const { restaurant } = ctx;

  if (!branch) {
    return (
      <>
        <PageHeader title="Overview" />
        <EmptyState
          title="No branch available"
          description="Create a branch to start taking orders."
          action={
            ctx.can("branches.manage") ? (
              <Button asChild>
                <Link href={`/dashboard/${slug}/branches`}>Manage branches</Link>
              </Button>
            ) : undefined
          }
        />
      </>
    );
  }

  const tz = branch.timezone ?? restaurant.timezone;
  const now = new Date();
  const today = localDayRange(tz, now);
  // Same span of yesterday (midnight → this time of day), for a fair comparison.
  const yesterday = localDayRange(tz, new Date(today.start.getTime() - 12 * 3600 * 1000));
  const yesterdayCutoff = new Date(yesterday.start.getTime() + (now.getTime() - today.start.getTime()));

  const base = `/dashboard/${slug}`;
  const canOrders = ctx.can("orders.view", branch.id);
  const canBilling = ctx.can("billing.view", branch.id);
  const canTables = ctx.can("tables.view", branch.id);

  // All figures come from live rows under RLS; sections a user may not see return no rows.
  const [orders, payments, paymentsYesterday, tables, feedback, lines] = await Promise.all([
    supabase
      .from("orders")
      .select("id, order_number, table_id, status, total_minor, placed_at, accepted_at, ready_at")
      .eq("branch_id", branch.id)
      .eq("business_date", today.date)
      .limit(5000),
    supabase
      .from("payments")
      .select("amount_minor, succeeded_at")
      .eq("branch_id", branch.id)
      .eq("status", "succeeded")
      .gte("succeeded_at", today.start.toISOString())
      .lt("succeeded_at", today.end.toISOString())
      .limit(5000),
    supabase
      .from("payments")
      .select("amount_minor")
      .eq("branch_id", branch.id)
      .eq("status", "succeeded")
      .gte("succeeded_at", yesterday.start.toISOString())
      .lt("succeeded_at", yesterdayCutoff.toISOString())
      .limit(5000),
    supabase
      .from("restaurant_tables")
      .select("id, label, status, is_enabled, sort_order")
      .eq("branch_id", branch.id)
      .order("sort_order")
      .order("label"),
    supabase.from("feedback").select("rating").eq("branch_id", branch.id).order("created_at", { ascending: false }).limit(50),
    canOrders
      ? supabase
          .from("order_items")
          .select("order_id, menu_item_id, name_snapshot, quantity, line_total_minor, status")
          .eq("branch_id", branch.id)
          .gte("created_at", today.start.toISOString())
          .lt("created_at", today.end.toISOString())
          .limit(5000)
      : Promise.resolve({ data: [] as { order_id: string; menu_item_id: string | null; name_snapshot: string; quantity: number; line_total_minor: number; status: string }[] }),
  ]);

  const money = (v: number) => formatMoney(v, restaurant.currency);
  const orderRows = orders.data ?? [];
  const billable = orderRows.filter((o) => o.status !== "cancelled" && o.status !== "rejected");
  const paymentRows = payments.data ?? [];
  const revenue = paymentRows.reduce((sum, p) => sum + p.amount_minor, 0);
  const revenueYesterday = (paymentsYesterday.data ?? []).reduce((sum, p) => sum + p.amount_minor, 0);
  const pct = (a: number, b: number) => (b > 0 ? ((a - b) / b) * 100 : null);
  const aov = billable.length ? Math.round(billable.reduce((s, o) => s + o.total_minor, 0) / billable.length) : 0;
  const active = orderRows.filter((o) => (ACTIVE_ORDER_STATUSES as readonly string[]).includes(o.status)).length;
  const prepDurations = orderRows
    .filter((o) => o.accepted_at && o.ready_at)
    .map((o) => (new Date(o.ready_at!).getTime() - new Date(o.accepted_at!).getTime()) / 60000);
  const avgPrep = prepDurations.length ? prepDurations.reduce((a, b) => a + b, 0) / prepDurations.length : null;
  const tableRows = (tables.data ?? []).filter((t) => t.is_enabled && t.status !== "disabled");
  const available = tableRows.filter((t) => t.status === "available").length;
  const ratings = feedback.data ?? [];
  const avgRating = ratings.length ? ratings.reduce((s, f) => s + f.rating, 0) / ratings.length : null;

  // Hour-of-day in the branch's time zone.
  const hourFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: tz });
  const hourOf = (d: Date) => Number(hourFmt.format(d)) % 24;
  const currentHour = hourOf(now);
  const label = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;

  // Revenue per hour: from the first hour with activity (at least 8 hours shown) up to now.
  const byHour = new Array<number>(24).fill(0);
  for (const p of paymentRows) if (p.succeeded_at) byHour[hourOf(new Date(p.succeeded_at))] += p.amount_minor;
  const activeHours = [
    ...paymentRows.filter((p) => p.succeeded_at).map((p) => hourOf(new Date(p.succeeded_at!))),
    ...orderRows.map((o) => hourOf(new Date(o.placed_at))),
  ];
  const firstHour = Math.max(0, Math.min(currentHour - 7, ...activeHours));
  const hours = Array.from({ length: currentHour - firstHour + 1 }, (_, i) => firstHour + i);
  const hourly = hours.map((h) => ({ label: label(h), value: byHour[h] }));
  let running = 0;
  const spark = [0, ...hours.map((h) => (running += byHour[h]))];

  // Today's best sellers and the latest orders, from real order lines.
  const lineRows = (lines.data ?? []).filter((l) => l.status !== "cancelled" && l.status !== "rejected");
  let topDishes: TopDish[] = [];
  let recent: RecentOrderRow[] = [];
  if (canOrders) {
    type Row = { id: string; menuItemId: string | null; name: string; quantity: number; revenue: number };
    const byDish = new Map<string, Row>();
    for (const l of lineRows) {
      const key = l.menu_item_id ?? `name:${l.name_snapshot}`;
      const row = byDish.get(key) ?? { id: key, menuItemId: l.menu_item_id, name: l.name_snapshot, quantity: 0, revenue: 0 };
      row.quantity += l.quantity;
      row.revenue += l.line_total_minor;
      byDish.set(key, row);
    }
    const top = [...byDish.values()].sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue).slice(0, 4);
    const ids = top.map((t) => t.menuItemId).filter((id): id is string => id !== null);
    // Photos are only visible to staff who can view the menu (RLS); otherwise a placeholder shows.
    const { data: media } = ids.length
      ? await supabase.from("food_media").select("item_id, storage_path").in("item_id", ids).eq("is_primary", true)
      : { data: [] };
    const photo = new Map((media ?? []).map((m) => [m.item_id, publicStorageUrl(MENU_MEDIA_BUCKET, m.storage_path)]));
    topDishes = top.map((t) => ({
      id: t.id,
      name: t.name,
      quantity: t.quantity,
      revenue: money(t.revenue),
      imageUrl: t.menuItemId ? (photo.get(t.menuItemId) ?? null) : null,
    }));

    const tableLabel = new Map((tables.data ?? []).map((t) => [t.id, t.label]));
    const itemsByOrder = new Map<string, string[]>();
    for (const l of lineRows) itemsByOrder.set(l.order_id, [...(itemsByOrder.get(l.order_id) ?? []), `${l.name_snapshot} ×${l.quantity}`]);
    recent = [...orderRows]
      .sort((a, b) => b.placed_at.localeCompare(a.placed_at))
      .slice(0, 5)
      .map((o) => ({
        id: o.id,
        number: o.order_number,
        table: o.table_id ? (tableLabel.get(o.table_id) ?? "Table") : "Takeaway",
        items: (itemsByOrder.get(o.id) ?? []).join(", ") || "—",
        amount: money(o.total_minor),
        status: ORDER_STATUS[o.status]?.label ?? o.status,
        tone: ORDER_STATUS[o.status]?.tone ?? "muted",
      }));
  }

  const QUICK: { segment: string; label: string; icon: QuickIcon; permission: Permission; badge?: number }[] = [
    { segment: "orders", label: "Live orders", icon: "orders", permission: "orders.view", badge: active },
    { segment: "kitchen", label: "Kitchen", icon: "kitchen", permission: "kitchen.view" },
    { segment: "pos", label: "POS", icon: "pos", permission: "billing.view" },
    { segment: "tables", label: "Tables", icon: "tables", permission: "tables.view" },
    { segment: "reservations", label: "Reservations", icon: "reservations", permission: "reservations.view" },
    { segment: "menu", label: "Menu", icon: "menu", permission: "menu.view" },
    { segment: "coupons", label: "Offers", icon: "coupons", permission: "customers.view" },
  ];
  const quick = QUICK.filter((q) => ctx.can(q.permission, branch.id)).map((q) => ({
    href: `${base}/${q.segment}`,
    label: q.label,
    icon: q.icon,
    badge: q.badge,
  }));

  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: tz }).format(now));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <PageReveal>
      <OverviewGreeting
        greeting={greeting}
        name={restaurant.name}
        branchName={branch.name}
        date={new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: tz }).format(now)}
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        {(canBilling || canOrders) && (
          <RevenueHero
            label={canBilling ? "Revenue collected today" : "Orders today"}
            value={canBilling ? money(revenue) : billable.length}
            deltaPct={canBilling ? pct(revenue, revenueYesterday) : null}
            spark={canBilling ? spark : []}
            sparkLabel="Running total of revenue collected today"
          />
        )}
        {/* Figures ledger: one hairline card; each cell draws its own right/bottom rule. */}
        <div className="bg-card ring-border self-stretch overflow-hidden rounded-xl ring-1">
        <StaggerGrid className="-mr-px -mb-px grid h-[calc(100%+1px)] auto-rows-fr grid-cols-2 sm:grid-cols-3">
          {canOrders && (
            <StaggerItem>
              <MiniStat label="Orders" value={billable.length} icon={<ShoppingBag className="size-5" />} href={`${base}/orders`} />
            </StaggerItem>
          )}
          {canOrders && (
            <StaggerItem>
              <MiniStat label="In progress" value={active} icon={<ChefHat className="size-5" />} href={`${base}/kitchen`} />
            </StaggerItem>
          )}
          {canOrders && (
            <StaggerItem>
              <MiniStat label="Avg. order" value={billable.length ? money(aov) : "—"} icon={<TrendingUp className="size-5" />} />
            </StaggerItem>
          )}
          {canTables && (
            <StaggerItem>
              <MiniStat label="Tables free" value={`${available} / ${tableRows.length}`} icon={<Utensils className="size-5" />} href={`${base}/tables`} />
            </StaggerItem>
          )}
          {canOrders && (
            <StaggerItem>
              <MiniStat label="Avg. prep time" value={avgPrep === null ? "—" : `${avgPrep.toFixed(1)} min`} icon={<Clock className="size-5" />} />
            </StaggerItem>
          )}
          {ctx.can("feedback.view", branch.id) && (
            <StaggerItem>
              <MiniStat label="Guest rating" value={avgRating === null ? "—" : `${avgRating.toFixed(1)} / 5`} icon={<Star className="size-5" />} href={`${base}/reviews`} />
            </StaggerItem>
          )}
        </StaggerGrid>
        </div>
      </div>

      <QuickActions items={quick} />

      {(canBilling || canTables) && (
        <div className="mt-10 grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          {canBilling && (
            <RevenuePerformance total={money(revenue)} deltaPct={pct(revenue, revenueYesterday)} data={hourly} currency={restaurant.currency} />
          )}
          {canTables && (
            <TableOverview
              tables={tableRows.map((t) => ({ id: t.id, label: t.label, group: tableGroup(t.status) }))}
              href={`${base}/tables`}
            />
          )}
        </div>
      )}

      {canOrders && (
        <div className="mt-5 grid gap-5 xl:grid-cols-2">
          <RecentOrders rows={recent} href={`${base}/orders`} />
          <TopDishes dishes={topDishes} href={`${base}/orders`} />
        </div>
      )}

      {tableRows.length === 0 && orderRows.length === 0 && (
        <div className="mt-8">
          <EmptyState
            icon={<Utensils className="size-5" />}
            title="Ready to set up this branch"
            description="Add dishes to your menu and set up tables with QR codes so guests and staff can start ordering."
            action={
              <>
                {ctx.can("menu.view", branch.id) && (
                  <Button asChild>
                    <Link href={`${base}/menu`}>Add menu items</Link>
                  </Button>
                )}
                {canTables && (
                  <Button asChild variant="outline">
                    <Link href={`${base}/tables`}>Set up tables & QR</Link>
                  </Button>
                )}
              </>
            }
          />
        </div>
      )}
    </PageReveal>
  );
}

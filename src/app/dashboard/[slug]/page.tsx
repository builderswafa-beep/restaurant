import type { Metadata } from "next";
import Link from "next/link";
import { ChefHat, Clock, CreditCard, Star, TrendingUp, Utensils } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { PageReveal, StaggerGrid, StaggerItem } from "@/components/ui/page-motion";
import { getActiveBranch } from "@/features/dashboard/branch";
import {
  OverviewGreeting, OverviewHero, OverviewStat, QuickActions, TopDishes,
  type HeroFigure, type HeroLink, type QuickIcon, type TopDish,
} from "@/features/dashboard/components/overview-home";
import type { Permission } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { formatMoney } from "@/lib/money";
import { MENU_MEDIA_BUCKET, publicStorageUrl } from "@/lib/storage";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { localDayRange } from "@/lib/time";

export const metadata: Metadata = { title: "Overview" };

const ACTIVE_ORDER_STATUSES = ["placed", "accepted", "preparing", "partially_ready", "ready"] as const;
const OCCUPIED_TABLE_STATUSES = ["occupied", "ordering", "preparing", "food_ready", "served", "bill_requested", "payment_pending"] as const;

export default async function OverviewPage({ params }: PageProps<"/dashboard/[slug]">) {
  const { slug } = await params;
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
  const today = localDayRange(tz);

  // All aggregates are computed from live rows under RLS. Sections the user is
  // not permitted to see simply return no rows.
  const [orders, payments, tables, openInvoices, feedback] = await Promise.all([
    supabase
      .from("orders")
      .select("status, total_minor, accepted_at, ready_at")
      .eq("branch_id", branch.id)
      .eq("business_date", today.date)
      .limit(5000),
    supabase
      .from("payments")
      .select("amount_minor")
      .eq("branch_id", branch.id)
      .eq("status", "succeeded")
      .gte("succeeded_at", today.start.toISOString())
      .lt("succeeded_at", today.end.toISOString())
      .limit(5000),
    supabase.from("restaurant_tables").select("status").eq("branch_id", branch.id),
    supabase.from("invoices").select("total_minor, paid_minor").eq("branch_id", branch.id).in("status", ["issued", "partially_paid"]),
    supabase.from("feedback").select("rating").eq("branch_id", branch.id).order("created_at", { ascending: false }).limit(50),
  ]);

  const orderRows = orders.data ?? [];
  const billable = orderRows.filter((o) => o.status !== "cancelled" && o.status !== "rejected");
  const revenue = (payments.data ?? []).reduce((sum, p) => sum + p.amount_minor, 0);
  const aov = billable.length ? Math.round(billable.reduce((s, o) => s + o.total_minor, 0) / billable.length) : 0;
  const active = orderRows.filter((o) => (ACTIVE_ORDER_STATUSES as readonly string[]).includes(o.status)).length;
  const prepDurations = orderRows
    .filter((o) => o.accepted_at && o.ready_at)
    .map((o) => (new Date(o.ready_at!).getTime() - new Date(o.accepted_at!).getTime()) / 60000);
  const avgPrep = prepDurations.length ? prepDurations.reduce((a, b) => a + b, 0) / prepDurations.length : null;
  const tableRows = tables.data ?? [];
  const occupied = tableRows.filter((t) => (OCCUPIED_TABLE_STATUSES as readonly string[]).includes(t.status)).length;
  const available = tableRows.filter((t) => t.status === "available").length;
  const pending = (openInvoices.data ?? []).reduce((s, i) => s + (i.total_minor - i.paid_minor), 0);
  const ratings = feedback.data ?? [];
  const avgRating = ratings.length ? ratings.reduce((s, f) => s + f.rating, 0) / ratings.length : null;
  const money = (v: number) => formatMoney(v, restaurant.currency);

  const hour = Number(
    new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: tz }).format(new Date()),
  );
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const base = `/dashboard/${slug}`;
  const canOrders = ctx.can("orders.view", branch.id);
  const canBilling = ctx.can("billing.view", branch.id);
  const canTables = ctx.can("tables.view", branch.id);

  // Today's best sellers, from real order lines (cancelled / rejected lines left out).
  let topDishes: TopDish[] = [];
  if (canOrders) {
    const { data: lines } = await supabase
      .from("order_items")
      .select("menu_item_id, name_snapshot, quantity, line_total_minor, status")
      .eq("branch_id", branch.id)
      .gte("created_at", today.start.toISOString())
      .lt("created_at", today.end.toISOString())
      .limit(5000);
    type Row = { id: string; menuItemId: string | null; name: string; quantity: number; revenue: number };
    const byDish = new Map<string, Row>();
    for (const l of lines ?? []) {
      if (l.status === "cancelled" || l.status === "rejected") continue;
      const key = l.menu_item_id ?? `name:${l.name_snapshot}`;
      const row = byDish.get(key) ?? { id: key, menuItemId: l.menu_item_id, name: l.name_snapshot, quantity: 0, revenue: 0 };
      row.quantity += l.quantity;
      row.revenue += l.line_total_minor;
      byDish.set(key, row);
    }
    const top = [...byDish.values()].sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue).slice(0, 8);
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
  }

  const heroLinks: HeroLink[] = [];
  if (ctx.can("kitchen.view", branch.id)) heroLinks.push({ href: `${base}/kitchen`, label: "Kitchen", icon: "kitchen" });
  if (canBilling) heroLinks.push({ href: `${base}/pos`, label: "POS", icon: "pos" });
  else if (canOrders) heroLinks.push({ href: `${base}/orders`, label: "Orders", icon: "orders" });

  const figures: HeroFigure[] = [];
  if (canOrders) {
    figures.push({ label: "Orders", value: billable.length });
    figures.push({ label: "In progress", value: active });
    figures.push({ label: "Avg. order", value: billable.length ? money(aov) : "—" });
  }
  if (canTables) figures.push({ label: "Tables free", value: `${available} / ${tableRows.length}` });

  const QUICK: { segment: string; label: string; icon: QuickIcon; permission: Permission; badge?: number }[] = [
    { segment: "orders", label: "Live orders", icon: "orders", permission: "orders.view", badge: active },
    { segment: "tables", label: "Tables & QR", icon: "tables", permission: "tables.view" },
    { segment: "kitchen", label: "Kitchen", icon: "kitchen", permission: "kitchen.view" },
    { segment: "pos", label: "POS", icon: "pos", permission: "billing.view" },
    { segment: "reservations", label: "Reservations", icon: "reservations", permission: "reservations.view" },
    { segment: "menu", label: "Menu", icon: "menu", permission: "menu.view" },
    { segment: "coupons", label: "Offers", icon: "coupons", permission: "customers.view" },
    { segment: "analytics", label: "Analytics", icon: "analytics", permission: "analytics.view" },
  ];
  const quick = QUICK.filter((q) => ctx.can(q.permission, branch.id)).map((q) => ({
    href: `${base}/${q.segment}`,
    label: q.label,
    icon: q.icon,
    badge: q.badge,
  }));

  return (
    <PageReveal>
      <OverviewGreeting
        greeting={greeting}
        name={restaurant.name}
        branchName={branch.name}
        date={new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: tz }).format(new Date())}
      />

      {(canBilling || canOrders) && (
        <OverviewHero
          eyebrow="Live today"
          headlineLabel={canBilling ? "Revenue collected today" : "Orders today"}
          headline={canBilling ? money(revenue) : billable.length}
          figures={figures}
          links={heroLinks}
        />
      )}

      <QuickActions items={quick} />

      <h2 className="font-display mt-8 mb-3 text-lg font-semibold">At a glance</h2>
      <StaggerGrid className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {canBilling && (
          <StaggerItem>
            <OverviewStat
              label="Pending payments"
              value={money(pending)}
              hint="Issued, unpaid invoices"
              icon={<CreditCard className="size-5" />}
              tone={pending > 0 ? "warning" : "default"}
              href={`${base}/payments`}
            />
          </StaggerItem>
        )}
        {canOrders && (
          <StaggerItem>
            <OverviewStat
              label="Active orders"
              value={active}
              hint="Placed, accepted or cooking"
              icon={<ChefHat className="size-5" />}
              tone={active > 0 ? "info" : "default"}
              href={`${base}/orders`}
            />
          </StaggerItem>
        )}
        {canTables && (
          <StaggerItem>
            <OverviewStat
              label="Tables occupied"
              value={`${occupied} / ${tableRows.length}`}
              hint={`${available} available`}
              icon={<Utensils className="size-5" />}
              href={`${base}/tables`}
            />
          </StaggerItem>
        )}
        {canOrders && (
          <StaggerItem>
            <OverviewStat
              label="Avg. preparation time"
              value={avgPrep === null ? "—" : `${avgPrep.toFixed(1)} min`}
              hint="Accepted → ready, today"
              icon={<Clock className="size-5" />}
            />
          </StaggerItem>
        )}
        {canOrders && (
          <StaggerItem>
            <OverviewStat
              label="Average order value"
              value={billable.length ? money(aov) : "—"}
              hint={`${billable.length} orders today`}
              icon={<TrendingUp className="size-5" />}
              tone="success"
            />
          </StaggerItem>
        )}
        {ctx.can("feedback.view", branch.id) && (
          <StaggerItem>
            <OverviewStat
              label="Guest rating"
              value={avgRating === null ? "—" : `${avgRating.toFixed(1)} / 5`}
              hint={ratings.length ? `Last ${ratings.length} reviews` : "No reviews yet"}
              icon={<Star className="size-5" />}
              tone="warning"
            />
          </StaggerItem>
        )}
      </StaggerGrid>

      <TopDishes dishes={topDishes} href={canOrders ? `${base}/orders` : undefined} />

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

import type { Metadata } from "next";
import Link from "next/link";
import { ChefHat, Clock, CreditCard, IndianRupee, ShoppingBag, Star, TrendingUp, Utensils } from "lucide-react";
import { EmptyState, PageHeader, StatTile } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { PageReveal, StaggerGrid, StaggerItem } from "@/components/ui/page-motion";
import { getActiveBranch } from "@/features/dashboard/branch";
import { requirePermission } from "@/lib/auth/session";
import { formatMoney } from "@/lib/money";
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

  return (
    <PageReveal>
      <PageHeader
        eyebrow={branch.name}
        title={`${greeting}, ${restaurant.name}`}
        description={new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: tz }).format(new Date())}
      />
      <StaggerGrid className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {ctx.can("billing.view", branch.id) && (
          <StaggerItem>
            <StatTile label="Today's revenue" value={money(revenue)} hint="Settled payments" icon={<IndianRupee className="size-4" />} tone="success" />
          </StaggerItem>
        )}
        {ctx.can("orders.view", branch.id) && (
          <StaggerItem>
            <StatTile label="Orders today" value={billable.length} icon={<ShoppingBag className="size-4" />} />
          </StaggerItem>
        )}
        {ctx.can("orders.view", branch.id) && (
          <StaggerItem>
            <StatTile label="Active orders" value={active} icon={<ChefHat className="size-4" />} tone={active > 0 ? "info" : "default"} />
          </StaggerItem>
        )}
        {ctx.can("orders.view", branch.id) && (
          <StaggerItem>
            <StatTile label="Average order value" value={billable.length ? money(aov) : "—"} icon={<TrendingUp className="size-4" />} />
          </StaggerItem>
        )}
        {ctx.can("tables.view", branch.id) && (
          <StaggerItem>
            <StatTile
              label="Tables available"
              value={`${available} / ${tableRows.length}`}
              hint={`${occupied} occupied`}
              icon={<Utensils className="size-4" />}
            />
          </StaggerItem>
        )}
        {ctx.can("billing.view", branch.id) && (
          <StaggerItem>
            <StatTile
              label="Pending payments"
              value={money(pending)}
              hint="Issued, unpaid invoices"
              icon={<CreditCard className="size-4" />}
              tone={pending > 0 ? "warning" : "default"}
            />
          </StaggerItem>
        )}
        {ctx.can("orders.view", branch.id) && (
          <StaggerItem>
            <StatTile
              label="Avg. preparation time"
              value={avgPrep === null ? "—" : `${avgPrep.toFixed(1)} min`}
              hint="Accepted → ready, today"
              icon={<Clock className="size-4" />}
            />
          </StaggerItem>
        )}
        {ctx.can("feedback.view", branch.id) && (
          <StaggerItem>
            <StatTile
              label="Guest rating"
              value={avgRating === null ? "—" : `${avgRating.toFixed(1)} / 5`}
              hint={`Last ${ratings.length} reviews`}
              icon={<Star className="size-4" />}
            />
          </StaggerItem>
        )}
      </StaggerGrid>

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
                    <Link href={`/dashboard/${slug}/menu`}>Add menu items</Link>
                  </Button>
                )}
                {ctx.can("tables.view", branch.id) && (
                  <Button asChild variant="outline">
                    <Link href={`/dashboard/${slug}/tables`}>Set up tables & QR</Link>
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

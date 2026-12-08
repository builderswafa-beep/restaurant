import type { Metadata } from "next";
import { EmptyState } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { loadBranchMenu } from "@/features/guest/menu-data";
import { loadPosWorkspace } from "@/features/billing/data";
import { PosWorkspace } from "@/features/billing/components/pos-workspace";
import { requirePermission } from "@/lib/auth/session";
import { isRazorpayConfigured } from "@/lib/payments/razorpay";
import { isStripeConfigured } from "@/lib/payments/stripe";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "POS and Billing" };

export default async function PosPage({
  params,
  searchParams,
}: PageProps<"/dashboard/[slug]/pos">) {
  const { slug } = await params;
  const sp = await searchParams;
  const initialSessionId = typeof sp.session === "string" ? sp.session : undefined;

  const ctx = await requirePermission(slug, "billing.view");
  const branch = await getActiveBranch(ctx);
  if (!branch) {
    return <EmptyState title="No branch available" description="Create or activate a branch to open the POS." />;
  }

  const supabase = await getSupabaseServerClient();
  const canOrder = ctx.can("orders.manage", branch.id);
  const [data, menu] = await Promise.all([
    loadPosWorkspace(ctx.restaurant.id, branch.id),
    canOrder ? loadBranchMenu(supabase, ctx.restaurant.id, branch.id) : Promise.resolve({ categories: [] }),
  ]);

  return (
    <>
      <div className="mb-5">
        <p className="text-muted-foreground text-sm font-medium">
          POS and billing <span aria-hidden="true">🧾</span>
        </p>
        <h1 className="font-display mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Ready to{" "}
          <span className="relative inline-block whitespace-nowrap">
            bill
            <svg aria-hidden="true" viewBox="0 0 120 12" preserveAspectRatio="none" className="text-primary absolute -bottom-1.5 left-0 h-2.5 w-full">
              <path d="M2 8 C 30 2, 70 2, 118 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
            </svg>
          </span>
        </h1>
        <p className="text-muted-foreground mt-2.5 text-sm">
          <span className="text-foreground/80 font-medium">{branch.name}</span> · Prepare table bills, take takeaway orders and collect payments.
        </p>
      </div>
      <PosWorkspace
        slug={ctx.restaurant.slug}
        restaurantName={ctx.restaurant.name}
        branchId={branch.id}
        currency={ctx.restaurant.currency}
        data={data}
        menu={menu}
        onlineProviders={{
          razorpay: isRazorpayConfigured(),
          stripe: isStripeConfigured(),
        }}
        initialSessionId={initialSessionId}
        can={{
          manageBilling: ctx.can("billing.manage", branch.id),
          discount: ctx.can("billing.discount", branch.id),
          approveDiscount: ctx.can("billing.approve_discount", branch.id),
          manageCash: ctx.can("cash.manage", branch.id),
          manageOrders: canOrder,
          closeTables: ctx.can("tables.sessions", branch.id),
          viewCustomers: ctx.can("customers.view"),
        }}
      />
    </>
  );
}

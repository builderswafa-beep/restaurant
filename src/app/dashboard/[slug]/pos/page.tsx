import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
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
      <PageHeader
        title="POS and Billing"
        description={`${branch.name}. Prepare table bills, take takeaway orders, and collect payments.`}
      />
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

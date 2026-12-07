import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { BranchesManager } from "@/features/branches/components/branches-manager";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Branches" };

export default async function BranchesPage({ params }: PageProps<"/dashboard/[slug]/branches">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "dashboard.view");
  const supabase = await getSupabaseServerClient();

  // Plan usage (owners/admins with settings access can read the subscription row).
  const { data: subscription } = await supabase
    .from("restaurant_subscriptions")
    .select("plan_id")
    .eq("restaurant_id", ctx.restaurant.id)
    .in("status", ["trialing", "active", "past_due"])
    .maybeSingle();
  const { data: plan } = subscription
    ? await supabase.from("subscription_plans").select("name, max_branches").eq("id", subscription.plan_id).maybeSingle()
    : { data: null };

  const branches = ctx.branches.map((b) => ({
    id: b.id,
    name: b.name,
    code: b.code,
    addressLine1: b.address_line1 ?? "",
    city: b.city ?? "",
    state: b.state ?? "",
    postalCode: b.postal_code ?? "",
    phone: b.phone ?? "",
    taxRegistrationId: b.tax_registration_id ?? "",
    isActive: b.is_active,
    canManage: ctx.can("branches.manage", b.id),
  }));

  return (
    <>
      <PageHeader
        title="Branches"
        description={
          plan
            ? `${branches.length} of ${plan.max_branches} branches used on the ${plan.name} plan.`
            : "Locations of this restaurant. Inactive branches stop accepting QR orders."
        }
      />
      <BranchesManager slug={ctx.restaurant.slug} branches={branches} canCreate={ctx.can("branches.manage")} />
    </>
  );
}

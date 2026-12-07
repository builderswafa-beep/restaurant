import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { CouponsView } from "@/features/ops/components/coupons-view";
import { loadCouponsData } from "@/features/ops/crm-data";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Coupons and Offers" };

export default async function CouponsPage({ params }: PageProps<"/dashboard/[slug]/coupons">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "customers.view");
  const coupons = await loadCouponsData(ctx.restaurant.id);

  return (
    <>
      <PageHeader title="Coupons and Offers" description="Promotional codes that cashiers can apply in POS." />
      <CouponsView
        slug={ctx.restaurant.slug}
        currency={ctx.restaurant.currency}
        coupons={coupons}
        canManage={ctx.can("customers.manage")}
      />
    </>
  );
}

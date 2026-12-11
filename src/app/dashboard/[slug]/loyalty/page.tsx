import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { LoyaltyView } from "@/features/ops/components/loyalty-view";
import { ScratchCardSettings } from "@/features/ops/components/scratch-card-settings";
import { WelcomeCreditSettings } from "@/features/ops/components/welcome-credit-settings";
import { loadLoyaltyData } from "@/features/ops/crm-data";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Loyalty and Rewards" };

export default async function LoyaltyPage({ params }: PageProps<"/dashboard/[slug]/loyalty">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "customers.view");
  const data = await loadLoyaltyData(ctx.restaurant.id);

  return (
    <>
      <PageHeader title="Loyalty and Rewards" description="Customers earn points when a bill linked to them is paid, and spend them as a discount in POS and Billing." />
      <LoyaltyView
        slug={ctx.restaurant.slug}
        currency={ctx.restaurant.currency}
        customers={data.customers}
        transactions={data.transactions}
        config={data.config}
        canManage={ctx.can("customers.manage")}
        canConfigure={ctx.can("settings.manage")}
      />
      {ctx.can("settings.manage") ? (
        <div className="mt-4">
          <WelcomeCreditSettings slug={ctx.restaurant.slug} currency={ctx.restaurant.currency} config={data.welcome} />
        </div>
      ) : null}
      {ctx.can("settings.manage") ? (
        <div className="mt-4">
          <ScratchCardSettings slug={ctx.restaurant.slug} config={data.scratch} loyaltyOn={data.config.enabled} />
        </div>
      ) : null}
    </>
  );
}

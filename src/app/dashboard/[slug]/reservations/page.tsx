import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { ReservationsView } from "@/features/ops/components/reservations-view";
import { loadReservationsData } from "@/features/ops/crm-data";
import { requirePermission } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Reservations" };

export default async function ReservationsPage({ params }: PageProps<"/dashboard/[slug]/reservations">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "reservations.view");
  const branch = await getActiveBranch(ctx);
  if (!branch) return <EmptyState title="No branch available" description="Create or activate a branch to manage reservations." />;

  const data = await loadReservationsData(branch.id);
  return (
    <>
      <PageHeader title="Reservations" description={`${branch.name}. Table bookings with conflict protection.`} />
      <ReservationsView
        slug={ctx.restaurant.slug}
        branchId={branch.id}
        timezone={branch.timezone ?? ctx.restaurant.timezone}
        reservations={data.reservations}
        tables={data.tables}
        canManage={ctx.can("reservations.manage", branch.id)}
      />
    </>
  );
}

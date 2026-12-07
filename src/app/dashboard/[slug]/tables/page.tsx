import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { getActiveBranch } from "@/features/dashboard/branch";
import { TablesManager } from "@/features/tables/components/tables-manager";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Tables and QR codes" };

export default async function TablesPage({ params }: PageProps<"/dashboard/[slug]/tables">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "tables.view");
  const branch = await getActiveBranch(ctx);
  if (!branch) {
    return (
      <>
        <PageHeader title="Tables and QR codes" />
        <EmptyState title="No branch available" description="Create or activate a branch first." />
      </>
    );
  }
  if (!ctx.can("tables.view", branch.id)) {
    return (
      <>
        <PageHeader title="Tables and QR codes" />
        <EmptyState title="No access to this branch" description="Switch to a branch you work in." />
      </>
    );
  }

  const canManage = ctx.can("tables.manage", branch.id);
  const supabase = await getSupabaseServerClient();
  const [{ data: areas }, { data: tables }, { data: tokens }] = await Promise.all([
    supabase.from("dining_areas").select("id, name, floor_label").eq("branch_id", branch.id).eq("is_active", true).order("sort_order").order("name"),
    supabase
      .from("restaurant_tables")
      .select("id, label, table_number, capacity, dining_area_id, status, is_enabled")
      .eq("branch_id", branch.id)
      .order("sort_order")
      .order("label"),
    // QR tokens are only readable with tables.manage; others simply get no rows.
    canManage
      ? supabase.from("table_qr_tokens").select("table_id").eq("branch_id", branch.id).eq("is_active", true)
      : Promise.resolve({ data: [] as { table_id: string }[] }),
  ]);
  const withQr = new Set((tokens ?? []).map((t) => t.table_id));
  const tableRows = tables ?? [];
  const enabled = tableRows.filter((t) => t.is_enabled).length;

  return (
    <>
      <PageHeader
        title="Tables and QR codes"
        description={`${branch.name} · ${enabled} active table${enabled === 1 ? "" : "s"}${!branch.is_active ? " · branch inactive" : ""}`}
      />
      <TablesManager
        slug={ctx.restaurant.slug}
        branchId={branch.id}
        canManage={canManage}
        areas={(areas ?? []).map((a) => ({ id: a.id, name: a.name, floorLabel: a.floor_label ?? "" }))}
        tables={tableRows.map((t) => ({
          id: t.id,
          label: t.label,
          tableNumber: t.table_number,
          capacity: t.capacity,
          diningAreaId: t.dining_area_id,
          status: t.status,
          isEnabled: t.is_enabled,
          hasQr: withQr.has(t.id),
        }))}
      />
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { getActiveBranch } from "@/features/dashboard/branch";
import { PrintButton } from "@/features/tables/components/print-button";
import { guestMenuUrl, qrSvg } from "@/features/tables/qr";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { tableTitle } from "@/lib/table-label";

export const metadata: Metadata = { title: "Print QR cards" };

export default async function PrintQrPage({ params, searchParams }: PageProps<"/dashboard/[slug]/tables/print">) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const ctx = await requirePermission(slug, "tables.view");
  const branch = await getActiveBranch(ctx);
  const back = `/dashboard/${ctx.restaurant.slug}/tables`;
  if (!branch || !ctx.can("tables.manage", branch.id)) {
    return <EmptyState title="Not available" description="Printing QR cards requires permission to manage tables in this branch." />;
  }

  const onlyTable = typeof query.table === "string" ? query.table : null;
  const supabase = await getSupabaseServerClient();
  let tablesQuery = supabase
    .from("restaurant_tables")
    .select("id, label, is_enabled")
    .eq("branch_id", branch.id)
    .order("sort_order")
    .order("label");
  if (onlyTable) tablesQuery = tablesQuery.eq("id", onlyTable);
  const [{ data: tables }, { data: tokens }] = await Promise.all([
    tablesQuery,
    supabase.from("table_qr_tokens").select("table_id, token").eq("branch_id", branch.id).eq("is_active", true),
  ]);
  const tokenByTable = new Map((tokens ?? []).map((t) => [t.table_id, t.token]));

  const cards = await Promise.all(
    (tables ?? [])
      .filter((t) => t.is_enabled && tokenByTable.has(t.id))
      .map(async (t) => {
        const url = guestMenuUrl(ctx.restaurant.slug, tokenByTable.get(t.id)!);
        return { id: t.id, label: t.label, url, svg: await qrSvg(url) };
      }),
  );

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Print QR cards"
          description={`${cards.length} card${cards.length === 1 ? "" : "s"} for ${branch.name}. Disabled tables and tables without a QR code are skipped.`}
          actions={
            <>
              <Button asChild variant="outline">
                <Link href={back}>
                  <ArrowLeft /> Back to tables
                </Link>
              </Button>
              {cards.length > 0 && <PrintButton />}
            </>
          }
        />
      </div>
      {cards.length === 0 ? (
        <EmptyState title="Nothing to print" description="Generate QR codes for your tables first." />
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2 print:gap-6">
          {cards.map((card) => (
            <li
              key={card.id}
              className="flex break-inside-avoid flex-col items-center gap-3 rounded-xl border bg-white p-6 text-center text-stone-900"
            >
              <p className="font-display text-lg font-semibold">{ctx.restaurant.name}</p>
              {/* SVG is generated server-side by the qrcode library from our own URL. */}
              <div className="w-48 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: card.svg }} />
              <p className="text-sm">Scan to view the menu</p>
              <p className="font-display text-2xl font-semibold">{tableTitle(card.label)}</p>
              <p className="max-w-full font-mono text-[9px] break-all text-stone-500">{card.url}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

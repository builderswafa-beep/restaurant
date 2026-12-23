import type { Metadata } from "next";
import Link from "next/link";
import { ChefHat, Plus, SlidersHorizontal } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getActiveBranch } from "@/features/dashboard/branch";
import { ItemsTable } from "@/features/menu/components/items-table";
import { requirePermission } from "@/lib/auth/session";
import { formatMoney } from "@/lib/money";
import { MENU_MEDIA_BUCKET, publicStorageUrl } from "@/lib/storage";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Menu" };

const STATUSES = [
  { value: "active", label: "All live and drafts" },
  { value: "published", label: "Published" },
  { value: "draft", label: "Drafts" },
  { value: "pending", label: "Changes pending" },
  { value: "archived", label: "Archived" },
] as const;

export default async function MenuPage({ params, searchParams }: PageProps<"/dashboard/[slug]/menu">) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const ctx = await requirePermission(slug, "menu.view");
  const branch = await getActiveBranch(ctx);
  const supabase = await getSupabaseServerClient();
  const rid = ctx.restaurant.id;
  const base = `/dashboard/${ctx.restaurant.slug}/menu`;

  const status = STATUSES.some((s) => s.value === query.status) ? (query.status as (typeof STATUSES)[number]["value"]) : "active";
  const category = typeof query.category === "string" ? query.category : null;
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 80) : "";

  let itemsQuery = supabase
    .from("menu_items")
    .select("id, name, category_id, price_minor, status, is_available, pending_changes, diet_type")
    .eq("restaurant_id", rid)
    .order("sort_order")
    .order("name")
    .limit(500);
  if (status === "active") itemsQuery = itemsQuery.neq("status", "archived");
  else if (status === "pending") itemsQuery = itemsQuery.not("pending_changes", "is", null);
  else itemsQuery = itemsQuery.eq("status", status);
  if (category) itemsQuery = itemsQuery.eq("category_id", category);
  if (q) itemsQuery = itemsQuery.ilike("name", `%${q.replace(/[%_\\]/g, "\\$&")}%`);

  const [{ data: categories }, { data: items }] = await Promise.all([
    supabase.from("menu_categories").select("id, name").eq("restaurant_id", rid).order("sort_order").order("name"),
    itemsQuery,
  ]);
  const itemIds = (items ?? []).map((i) => i.id);
  const [{ data: media }, { data: overrides }] = await Promise.all([
    itemIds.length
      ? supabase.from("food_media").select("item_id, storage_path").in("item_id", itemIds).eq("is_primary", true)
      : Promise.resolve({ data: [] as { item_id: string; storage_path: string }[] }),
    itemIds.length && branch
      ? supabase.from("menu_item_branch_overrides").select("item_id, is_available").eq("branch_id", branch.id).in("item_id", itemIds)
      : Promise.resolve({ data: [] as { item_id: string; is_available: boolean | null }[] }),
  ]);
  const categoryName = new Map((categories ?? []).map((c) => [c.id, c.name]));
  const imageByItem = new Map((media ?? []).map((m) => [m.item_id, publicStorageUrl(MENU_MEDIA_BUCKET, m.storage_path)]));
  const overrideByItem = new Map((overrides ?? []).map((o) => [o.item_id, o.is_available]));
  const canManage = ctx.can("menu.manage");
  const hasCategories = (categories ?? []).length > 0;

  const filterHref = (next: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { status, category, q: q || null, ...next };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "status" && v === "active")) p.set(k, v);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };

  return (
    <>
      <PageHeader
        title="Menu"
        description="Prices are in your restaurant currency and always recalculated on the server when guests order."
        actions={
          canManage && (
            <>
              <Button asChild variant="outline">
                <Link href={`${base}/options`}>
                  <SlidersHorizontal /> Option groups
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`${base}/stations`}>
                  <ChefHat /> Kitchen stations
                </Link>
              </Button>
              {hasCategories && (
                <Button asChild>
                  <Link href={`${base}/new`}>
                    <Plus /> New item
                  </Link>
                </Button>
              )}
            </>
          )
        }
      />

      {!hasCategories ? (
        <EmptyState
          title="Create a category first"
          description="Every menu item belongs to a category, such as Starters or Mains."
          action={
            canManage && (
              <Button asChild>
                <Link href={`/dashboard/${ctx.restaurant.slug}/categories`}>Go to categories</Link>
              </Button>
            )
          }
        />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <nav aria-label="Filter by status" className="flex gap-1 max-sm:-mx-4 max-sm:w-screen max-sm:overflow-x-auto max-sm:px-4 max-sm:[scrollbar-width:none] sm:flex-wrap">
              {STATUSES.map((s) => (
                <Link
                  key={s.value}
                  href={filterHref({ status: s.value })}
                  aria-current={status === s.value ? "page" : undefined}
                  className={cn(
                    "shrink-0 rounded-full border px-3 py-1 text-xs max-sm:py-2.5",
                    status === s.value ? "bg-foreground text-background border-foreground" : "hover:bg-muted",
                  )}
                >
                  {s.label}
                </Link>
              ))}
            </nav>
            <form action={base} className="ml-auto flex gap-2 max-sm:order-first max-sm:w-full">
              <input type="hidden" name="status" value={status === "active" ? "" : status} disabled={status === "active"} />
              {category && <input type="hidden" name="category" value={category} />}
              <Input name="q" defaultValue={q} placeholder="Search items" aria-label="Search items" className="h-8 w-48 max-sm:h-11 max-sm:w-full" />
            </form>
          </div>
          {category && (
            <p className="text-muted-foreground mb-3 text-sm">
              Category: <span className="text-foreground font-medium">{categoryName.get(category) ?? "Unknown"}</span>{" "}
              <Link href={filterHref({ category: null })} className="underline underline-offset-4">
                Show all
              </Link>
            </p>
          )}
          <ItemsTable
            slug={ctx.restaurant.slug}
            branchId={branch?.id ?? null}
            branchName={branch?.name ?? null}
            canManage={canManage}
            canBranchAvailability={Boolean(branch && ctx.can("menu.availability", branch.id))}
            items={(items ?? []).map((i) => ({
              id: i.id,
              name: i.name,
              categoryName: categoryName.get(i.category_id) ?? "—",
              price: formatMoney(i.price_minor, ctx.restaurant.currency),
              status: i.status,
              hasPendingChanges: i.pending_changes !== null,
              isAvailable: i.is_available,
              branchAvailable: overrideByItem.get(i.id) ?? true,
              dietType: i.diet_type,
              imageUrl: imageByItem.get(i.id) ?? null,
            }))}
          />
        </>
      )}
    </>
  );
}

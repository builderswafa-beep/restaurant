import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { CategoriesManager } from "@/features/menu/components/categories-manager";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage({ params }: PageProps<"/dashboard/[slug]/categories">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "menu.view");
  const supabase = await getSupabaseServerClient();
  const [{ data: categories }, { data: items }] = await Promise.all([
    supabase
      .from("menu_categories")
      .select("id, name, description, is_active")
      .eq("restaurant_id", ctx.restaurant.id)
      .is("parent_id", null)
      .order("sort_order")
      .order("name"),
    supabase.from("menu_items").select("category_id, status").eq("restaurant_id", ctx.restaurant.id).neq("status", "archived"),
  ]);
  const rows = (categories ?? []).map((c) => {
    const inCategory = (items ?? []).filter((i) => i.category_id === c.id);
    return {
      id: c.id,
      name: c.name,
      description: c.description ?? "",
      isActive: c.is_active,
      itemCount: inCategory.length,
      publishedCount: inCategory.filter((i) => i.status === "published").length,
    };
  });

  return (
    <>
      <PageHeader title="Categories" description="Order here is the order guests see on the menu." />
      <CategoriesManager slug={ctx.restaurant.slug} categories={rows} canManage={ctx.can("menu.manage")} />
    </>
  );
}

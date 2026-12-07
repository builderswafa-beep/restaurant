import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Box } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { ItemEditor } from "@/features/menu/components/item-editor";
import { BranchAvailability, ItemStatusBar } from "@/features/menu/components/item-status-bar";
import { MediaManager } from "@/features/menu/components/media-manager";
import { loadEditorOptions } from "@/features/menu/editor-data";
import { requirePermission } from "@/lib/auth/session";
import { minorToInput } from "@/lib/money";
import { MENU_MEDIA_BUCKET, publicStorageUrl } from "@/lib/storage";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { DIET_TYPES, type MenuItemInput } from "@/lib/validation/menu";

export const metadata: Metadata = { title: "Edit menu item" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pick<T>(pending: Record<string, unknown> | null, key: string, live: T): T {
  return pending && key in pending ? (pending[key] as T) : live;
}

export default async function EditMenuItemPage({ params }: PageProps<"/dashboard/[slug]/menu/[itemId]">) {
  const { slug, itemId } = await params;
  if (!UUID.test(itemId)) notFound();
  const ctx = await requirePermission(slug, "menu.view");
  const supabase = await getSupabaseServerClient();
  const rid = ctx.restaurant.id;

  const { data: item } = await supabase.from("menu_items").select("*").eq("id", itemId).eq("restaurant_id", rid).maybeSingle();
  if (!item) notFound();

  const [options, allergens, groups, variants, media, overrides] = await Promise.all([
    loadEditorOptions(ctx),
    supabase.from("menu_item_allergens").select("allergen_id").eq("item_id", itemId),
    supabase.from("menu_item_addon_groups").select("group_id, sort_order").eq("item_id", itemId).order("sort_order"),
    supabase.from("menu_item_variants").select("id, name, price_minor, is_default").eq("item_id", itemId).order("sort_order"),
    supabase.from("food_media").select("*").eq("item_id", itemId).order("sort_order"),
    supabase.from("menu_item_branch_overrides").select("branch_id, is_available").eq("item_id", itemId),
  ]);

  const currency = ctx.restaurant.currency;
  const canManage = ctx.can("menu.manage");
  const canPublish = ctx.can("menu.publish");
  const raw = item.pending_changes;
  const pending = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;

  const priceMinor = pick(pending, "price_minor", Number(item.price_minor));
  const compareAtMinor = pick<number | null>(pending, "compare_at_price_minor", item.compare_at_price_minor);
  const dietType = pick(pending, "diet_type", item.diet_type);
  const defaults: MenuItemInput = {
    name: pick(pending, "name", item.name),
    categoryId: pick(pending, "category_id", item.category_id),
    description: pick(pending, "description", item.description) ?? "",
    ingredientsText: pick(pending, "ingredients_text", item.ingredients_text) ?? "",
    price: minorToInput(Number(priceMinor), currency),
    compareAtPrice: compareAtMinor === null ? "" : minorToInput(Number(compareAtMinor), currency),
    dietType: DIET_TYPES.includes(dietType) ? dietType : "veg",
    isVegan: pick(pending, "is_vegan", item.is_vegan),
    isGlutenFree: pick(pending, "is_gluten_free", item.is_gluten_free),
    spiceLevel: pick(pending, "spice_level", item.spice_level),
    prepTimeMinutes: pick(pending, "prep_time_minutes", item.prep_time_minutes),
    portionLabel: pick(pending, "portion_label", item.portion_label) ?? "",
    caloriesKcal: pick(pending, "calories_kcal", item.calories_kcal),
    maxQuantityPerOrder: pick(pending, "max_quantity_per_order", item.max_quantity_per_order),
    allowSpecialInstructions: pick(pending, "allow_special_instructions", item.allow_special_instructions),
    isPopular: pick(pending, "is_popular", item.is_popular),
    isChefRecommended: pick(pending, "is_chef_recommended", item.is_chef_recommended),
    isBestseller: pick(pending, "is_bestseller", item.is_bestseller),
    stationId: pick(pending, "station_id", item.station_id),
    taxRuleId: pick(pending, "tax_rule_id", item.tax_rule_id),
    allergenIds: (allergens.data ?? []).map((a) => a.allergen_id),
    addonGroupIds: (groups.data ?? []).map((g) => g.group_id),
    variants: (variants.data ?? []).map((v) => ({
      id: v.id,
      name: v.name,
      price: minorToInput(Number(v.price_minor), currency),
      isDefault: v.is_default,
    })),
  };

  const overrideByBranch = new Map((overrides.data ?? []).map((o) => [o.branch_id, o.is_available]));
  const branches = ctx.branches
    .filter((b) => b.is_active)
    .map((b) => ({
      id: b.id,
      name: b.name,
      available: overrideByBranch.get(b.id) ?? true,
      canChange: ctx.can("menu.availability", b.id),
    }));
  const base = `/dashboard/${ctx.restaurant.slug}/menu`;

  return (
    <>
      <PageHeader
        title={item.name}
        description="Changes to drafts are private. Published items update for guests when saved by someone who can publish."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={`/dashboard/${ctx.restaurant.slug}/food-3d?item=${item.id}`}>
                <Box /> 3D model
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={base}>
                <ArrowLeft /> Menu
              </Link>
            </Button>
          </>
        }
      />
      <div className="grid gap-8">
        <ItemStatusBar
          slug={ctx.restaurant.slug}
          itemId={item.id}
          status={item.status}
          everPublished={item.published_at !== null}
          hasPending={pending !== null}
          isAvailable={item.is_available}
          canManage={canManage}
          canPublish={canPublish}
        />
        <MediaManager
          slug={ctx.restaurant.slug}
          restaurantId={rid}
          itemId={item.id}
          itemName={item.name}
          canManage={canManage}
          media={(media.data ?? []).map((m) => ({
            id: m.id,
            url: publicStorageUrl(MENU_MEDIA_BUCKET, m.storage_path),
            altText: m.alt_text ?? "",
            isPrimary: m.is_primary,
            width: m.width,
            height: m.height,
          }))}
        />
        {item.status === "published" && <BranchAvailability slug={ctx.restaurant.slug} itemId={item.id} branches={branches} />}
        {canManage ? (
          <ItemEditor
            key={`${item.updated_at}`}
            slug={ctx.restaurant.slug}
            itemId={item.id}
            currency={currency}
            canPublish={canPublish}
            isPublished={item.status === "published"}
            options={options}
            defaults={defaults}
          />
        ) : (
          <p className="text-muted-foreground rounded-lg border p-4 text-sm">You can view this item but not edit it.</p>
        )}
      </div>
    </>
  );
}

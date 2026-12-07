"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, fromZodError, ok, type ActionResult, type FieldErrors } from "@/lib/actions";
import { getStaffContext, type StaffContext } from "@/lib/auth/session";
import { parseMoneyToMinor } from "@/lib/money";
import { slugify } from "@/lib/slug";
import type { TablesInsert, TablesUpdate } from "@/lib/supabase/database.types";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { menuItemSchema, type MenuItemInput } from "@/lib/validation/menu";

const NO_PERMISSION = "You don't have permission to edit the menu.";
const NO_PUBLISH = "Publishing requires the “Publish menu changes” permission.";
const idSchema = z.uuid();
type Supabase = Awaited<ReturnType<typeof getSupabaseServerClient>>;
type ItemColumns = TablesUpdate<"menu_items">;
type NewItemColumns = Omit<TablesInsert<"menu_items">, "restaurant_id" | "slug">;

/** Columns that a staged (pending) edit may change. Must match the live columns guarded by migration 0012. */
const STAGEABLE_COLUMNS = [
  "name", "category_id", "description", "ingredients_text", "price_minor", "compare_at_price_minor", "diet_type",
  "is_vegan", "is_gluten_free", "spice_level", "prep_time_minutes", "portion_label", "calories_kcal",
  "max_quantity_per_order", "allow_special_instructions", "is_popular", "is_chef_recommended", "is_bestseller",
  "station_id", "tax_rule_id",
] as const;

type Prepared = {
  columns: NewItemColumns;
  variants: { id?: string; name: string; price_minor: number; is_default: boolean; sort_order: number }[];
};

function prepare(v: MenuItemInput, currency: string): { ok: true; value: Prepared } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const price = parseMoneyToMinor(v.price, currency);
  if (price === null) errors.price = ["Enter a valid amount"];
  const compareAt = v.compareAtPrice ? parseMoneyToMinor(v.compareAtPrice, currency) : null;
  if (v.compareAtPrice && compareAt === null) errors.compareAtPrice = ["Enter a valid amount"];
  if (price !== null && compareAt !== null && compareAt <= price) errors.compareAtPrice = ["Must be higher than the price"];

  const variants: Prepared["variants"] = [];
  v.variants.forEach((variant, index) => {
    const minor = parseMoneyToMinor(variant.price, currency);
    if (minor === null) errors[`variants.${index}.price`] = ["Enter a valid amount"];
    else variants.push({ id: variant.id, name: variant.name, price_minor: minor, is_default: variant.isDefault, sort_order: index });
  });
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      variants,
      columns: {
        name: v.name,
        category_id: v.categoryId,
        description: v.description || null,
        ingredients_text: v.ingredientsText || null,
        price_minor: price!,
        compare_at_price_minor: compareAt,
        diet_type: v.dietType,
        is_vegan: v.isVegan,
        is_gluten_free: v.isGlutenFree,
        spice_level: v.spiceLevel,
        prep_time_minutes: v.prepTimeMinutes,
        portion_label: v.portionLabel || null,
        calories_kcal: v.caloriesKcal,
        max_quantity_per_order: v.maxQuantityPerOrder,
        allow_special_instructions: v.allowSpecialInstructions,
        is_popular: v.isPopular,
        is_chef_recommended: v.isChefRecommended,
        is_bestseller: v.isBestseller,
        station_id: v.stationId,
        tax_rule_id: v.taxRuleId,
      },
    },
  };
}

/** Confirms every referenced id belongs to this restaurant (RLS hides other tenants' rows). */
async function checkReferences(supabase: Supabase, ctx: StaffContext, v: MenuItemInput): Promise<FieldErrors | null> {
  const rid = ctx.restaurant.id;
  const [category, station, tax, allergens, groups] = await Promise.all([
    supabase.from("menu_categories").select("id").eq("id", v.categoryId).eq("restaurant_id", rid).maybeSingle(),
    v.stationId ? supabase.from("kitchen_stations").select("id").eq("id", v.stationId).eq("restaurant_id", rid).maybeSingle() : null,
    v.taxRuleId ? supabase.from("tax_rules").select("id").eq("id", v.taxRuleId).eq("restaurant_id", rid).maybeSingle() : null,
    v.allergenIds.length
      ? supabase.from("allergens").select("id").in("id", v.allergenIds).or(`restaurant_id.is.null,restaurant_id.eq.${rid}`)
      : null,
    v.addonGroupIds.length ? supabase.from("addon_groups").select("id").in("id", v.addonGroupIds).eq("restaurant_id", rid) : null,
  ]);
  const errors: FieldErrors = {};
  if (!category.data) errors.categoryId = ["Choose a category"];
  if (station && !station.data) errors.stationId = ["Unknown kitchen station"];
  if (tax && !tax.data) errors.taxRuleId = ["Unknown tax rule"];
  if (allergens && (allergens.data?.length ?? 0) !== new Set(v.allergenIds).size) errors.allergenIds = ["Unknown allergen"];
  if (groups && (groups.data?.length ?? 0) !== new Set(v.addonGroupIds).size) errors.addonGroupIds = ["Unknown add-on group"];
  return Object.keys(errors).length ? errors : null;
}

async function syncAllergens(supabase: Supabase, rid: string, itemId: string, ids: string[]) {
  const { error } = await supabase.from("menu_item_allergens").delete().eq("item_id", itemId);
  if (error) return error;
  if (ids.length === 0) return null;
  return (await supabase.from("menu_item_allergens").insert(ids.map((allergen_id) => ({ restaurant_id: rid, item_id: itemId, allergen_id })))).error;
}

async function syncAddonGroups(supabase: Supabase, rid: string, itemId: string, ids: string[]) {
  const { error } = await supabase.from("menu_item_addon_groups").delete().eq("item_id", itemId);
  if (error) return error;
  if (ids.length === 0) return null;
  return (
    await supabase
      .from("menu_item_addon_groups")
      .insert(ids.map((group_id, sort_order) => ({ restaurant_id: rid, item_id: itemId, group_id, sort_order })))
  ).error;
}

/** Updates variants in place (ids are referenced by recipes and order history), removes dropped ones, adds new ones. */
async function syncVariants(supabase: Supabase, rid: string, itemId: string, variants: Prepared["variants"]) {
  const { data: existing } = await supabase.from("menu_item_variants").select("id").eq("item_id", itemId);
  const keep = new Set(variants.filter((v) => v.id).map((v) => v.id!));
  const drop = (existing ?? []).map((v) => v.id).filter((id) => !keep.has(id));
  if (drop.length) {
    const { error } = await supabase.from("menu_item_variants").delete().in("id", drop);
    if (error) return error;
  }
  // Clear defaults first: only one default variant per item is allowed.
  if (keep.size) {
    const { error } = await supabase.from("menu_item_variants").update({ is_default: false }).eq("item_id", itemId);
    if (error) return error;
  }
  for (const v of variants) {
    const row = { name: v.name, price_minor: v.price_minor, is_default: v.is_default, sort_order: v.sort_order };
    const { error } = v.id && keep.has(v.id)
      ? await supabase.from("menu_item_variants").update(row).eq("id", v.id).eq("item_id", itemId)
      : await supabase.from("menu_item_variants").insert({ ...row, restaurant_id: rid, item_id: itemId });
    if (error) return error;
  }
  return null;
}

async function relationsChanged(supabase: Supabase, itemId: string, v: Prepared, addonGroupIds: string[]) {
  const [{ data: variants }, { data: groups }] = await Promise.all([
    supabase.from("menu_item_variants").select("id, name, price_minor, is_default").eq("item_id", itemId).order("sort_order"),
    supabase.from("menu_item_addon_groups").select("group_id").eq("item_id", itemId),
  ]);
  const a = JSON.stringify((variants ?? []).map((x) => [x.id, x.name, Number(x.price_minor), x.is_default]));
  const b = JSON.stringify(v.variants.map((x) => [x.id, x.name, x.price_minor, x.is_default]));
  const g1 = (groups ?? []).map((x) => x.group_id).sort().join();
  const g2 = [...addonGroupIds].sort().join();
  return a !== b || g1 !== g2;
}

async function insertWithUniqueSlug(supabase: Supabase, ctx: StaffContext, columns: NewItemColumns) {
  const base = slugify(columns.name, 120) || "item";
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = attempt === 0 ? base : `${base.slice(0, 130)}-${randomBytes(3).toString("hex")}`;
    const result = await supabase
      .from("menu_items")
      .insert({ ...columns, restaurant_id: ctx.restaurant.id, slug, created_by: ctx.user.id, status: "draft" })
      .select("id")
      .single();
    if (!result.error || result.error.code !== "23505") return result;
  }
  return { data: null, error: { code: "23505", message: "slug" } as const };
}

export async function saveMenuItemAction(
  slug: string,
  itemId: string | null,
  input: MenuItemInput,
  intent: "save" | "publish",
): Promise<ActionResult<{ id: string }>> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  const canPublish = ctx.can("menu.publish");
  if (intent === "publish" && !canPublish) return fail(NO_PUBLISH);
  if (itemId && !idSchema.safeParse(itemId).success) return fail("Unknown item.");

  const parsed = menuItemSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const prepared = prepare(parsed.data, ctx.restaurant.currency);
  if (!prepared.ok) return fail("Please correct the highlighted fields.", prepared.errors);
  const supabase = await getSupabaseServerClient();
  const refErrors = await checkReferences(supabase, ctx, parsed.data);
  if (refErrors) return fail("Please correct the highlighted fields.", refErrors);
  const rid = ctx.restaurant.id;
  const { columns, variants } = prepared.value;

  let id = itemId;
  let staged = false;
  if (!id) {
    const { data, error } = await insertWithUniqueSlug(supabase, ctx, columns);
    if (error || !data) return fail(describeDbError(error ?? { message: "" }, "Could not create the item."));
    id = data.id;
  } else {
    const { data: current } = await supabase.from("menu_items").select("id, status").eq("id", id).eq("restaurant_id", rid).maybeSingle();
    if (!current) return fail("Item not found.");

    if (current.status === "published" && !canPublish) {
      // Stage the edit: guests keep seeing the live item until a publisher applies it.
      if (await relationsChanged(supabase, id, prepared.value, parsed.data.addonGroupIds)) {
        return fail("Variants and add-ons of a published item can only be changed by someone who can publish.");
      }
      const pending = Object.fromEntries(STAGEABLE_COLUMNS.map((k) => [k, columns[k] ?? null]));
      const { error } = await supabase.from("menu_items").update({ pending_changes: pending }).eq("id", id);
      if (error) return fail(describeDbError(error, "Could not save the changes."));
      staged = true;
    } else {
      const { error } = await supabase.from("menu_items").update({ ...columns, pending_changes: null }).eq("id", id);
      if (error) return fail(describeDbError(error, "Could not save the item."));
    }
  }

  const relationError =
    (await syncAllergens(supabase, rid, id, parsed.data.allergenIds)) ??
    (staged ? null : await syncAddonGroups(supabase, rid, id, parsed.data.addonGroupIds)) ??
    (staged ? null : await syncVariants(supabase, rid, id, variants));
  if (relationError) return fail(describeDbError(relationError, "The item was saved, but some options could not be updated. Please retry."));

  if (intent === "publish") {
    const { error } = await supabase.from("menu_items").update({ status: "published" }).eq("id", id);
    if (error) return fail(describeDbError(error, "Saved as draft, but publishing failed."));
  }
  refresh();
  const message = staged
    ? "Changes saved for review. Guests see them once a publisher applies them."
    : intent === "publish"
      ? "Saved and published."
      : "Saved.";
  return ok({ id }, message);
}

async function setStatus(slug: string, itemId: string, status: "draft" | "published" | "archived", message: string) {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.publish")) return fail(NO_PUBLISH);
  if (!idSchema.safeParse(itemId).success) return fail("Unknown item.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("menu_items")
    .update({ status })
    .eq("id", itemId)
    .eq("restaurant_id", ctx.restaurant.id)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not change the item."));
  if (!data?.length) return fail(NO_PUBLISH);
  refresh();
  return ok(null, message);
}

export async function publishItemAction(slug: string, itemId: string): Promise<ActionResult> {
  return setStatus(slug, itemId, "published", "Published. Guests can see it now.");
}
export async function unpublishItemAction(slug: string, itemId: string): Promise<ActionResult> {
  return setStatus(slug, itemId, "draft", "Moved back to draft. Guests no longer see it.");
}
export async function archiveItemAction(slug: string, itemId: string): Promise<ActionResult> {
  return setStatus(slug, itemId, "archived", "Archived.");
}
export async function restoreItemAction(slug: string, itemId: string): Promise<ActionResult> {
  return setStatus(slug, itemId, "draft", "Restored as a draft.");
}

export async function applyPendingChangesAction(slug: string, itemId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.publish")) return fail(NO_PUBLISH);
  if (!idSchema.safeParse(itemId).success) return fail("Unknown item.");
  const supabase = await getSupabaseServerClient();
  const { data: item } = await supabase
    .from("menu_items")
    .select("id, pending_changes")
    .eq("id", itemId)
    .eq("restaurant_id", ctx.restaurant.id)
    .maybeSingle();
  if (!item?.pending_changes || typeof item.pending_changes !== "object" || Array.isArray(item.pending_changes)) {
    return fail("There are no pending changes.");
  }
  // Only known columns are applied; anything else in the JSON is ignored.
  const pending = item.pending_changes as Record<string, unknown>;
  const update = Object.fromEntries(STAGEABLE_COLUMNS.filter((k) => k in pending).map((k) => [k, pending[k]])) as ItemColumns;
  const { error } = await supabase.from("menu_items").update({ ...update, pending_changes: null }).eq("id", itemId);
  if (error) return fail(describeDbError(error, "Could not apply the changes."));
  refresh();
  return ok(null, "Changes applied. Guests see the updated item now.");
}

export async function discardPendingChangesAction(slug: string, itemId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (!idSchema.safeParse(itemId).success) return fail("Unknown item.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("menu_items").update({ pending_changes: null }).eq("id", itemId).eq("restaurant_id", ctx.restaurant.id);
  if (error) return fail(describeDbError(error, "Could not discard the changes."));
  refresh();
  return ok(null, "Pending changes discarded.");
}

/** Restaurant-wide sold-out switch. */
export async function setItemAvailableAction(slug: string, itemId: string, available: boolean): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (!idSchema.safeParse(itemId).success) return fail("Unknown item.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("menu_items")
    .update({ is_available: available })
    .eq("id", itemId)
    .eq("restaurant_id", ctx.restaurant.id)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not change availability."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, available ? "Back on sale." : "Marked sold out everywhere.");
}

/** Branch-level pause/resume (kitchen managers have menu.availability for their branch). */
export async function setBranchAvailabilityAction(slug: string, branchId: string, itemId: string, available: boolean): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!idSchema.safeParse(itemId).success || !ctx.branches.some((b) => b.id === branchId)) return fail("Unknown item or branch.");
  if (!ctx.can("menu.availability", branchId)) return fail("You don't have permission to change availability in this branch.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase
    .from("menu_item_branch_overrides")
    .upsert(
      { restaurant_id: ctx.restaurant.id, branch_id: branchId, item_id: itemId, is_available: available },
      { onConflict: "item_id,branch_id" },
    );
  if (error) return fail(describeDbError(error, "Could not change availability."));
  refresh();
  return ok(null, available ? "Available again in this branch." : "Paused in this branch.");
}

export async function deleteDraftItemAction(slug: string, itemId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (!idSchema.safeParse(itemId).success) return fail("Unknown item.");
  const supabase = await getSupabaseServerClient();
  // Only never-published drafts can be deleted; anything guests have seen is archived instead.
  const { data, error } = await supabase
    .from("menu_items")
    .delete()
    .eq("id", itemId)
    .eq("restaurant_id", ctx.restaurant.id)
    .eq("status", "draft")
    .is("published_at", null)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not delete the item."));
  if (!data?.length) return fail("Only drafts that were never published can be deleted. Archive it instead.");
  redirect(`/dashboard/${ctx.restaurant.slug}/menu`);
}

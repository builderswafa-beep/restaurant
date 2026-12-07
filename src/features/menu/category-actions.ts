"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, fromZodError, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { categorySchema, type CategoryInput } from "@/lib/validation/menu";

const NO_PERMISSION = "You don't have permission to edit the menu.";
const idSchema = z.uuid();

export async function saveCategoryAction(slug: string, categoryId: string | null, input: CategoryInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (categoryId && !idSchema.safeParse(categoryId).success) return fail("Unknown category.");
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const row = { name: parsed.data.name, description: parsed.data.description || null, is_active: parsed.data.isActive };

  const supabase = await getSupabaseServerClient();
  if (categoryId) {
    const { data, error } = await supabase
      .from("menu_categories")
      .update(row)
      .eq("id", categoryId)
      .eq("restaurant_id", ctx.restaurant.id)
      .select("id");
    if (error) return fail(describeDbError(error, "Could not save the category."));
    if (!data?.length) return fail(NO_PERMISSION);
  } else {
    const { data: last } = await supabase
      .from("menu_categories")
      .select("sort_order")
      .eq("restaurant_id", ctx.restaurant.id)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { error } = await supabase
      .from("menu_categories")
      .insert({ ...row, restaurant_id: ctx.restaurant.id, sort_order: (last?.sort_order ?? 0) + 10 });
    if (error) return fail(describeDbError(error, "Could not create the category."));
  }
  refresh();
  return ok(null, categoryId ? "Category updated." : "Category created.");
}

/** Swaps the position of a category with its neighbour. */
export async function moveCategoryAction(slug: string, categoryId: string, direction: "up" | "down"): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (!idSchema.safeParse(categoryId).success) return fail("Unknown category.");
  const supabase = await getSupabaseServerClient();
  const { data: all } = await supabase
    .from("menu_categories")
    .select("id, sort_order")
    .eq("restaurant_id", ctx.restaurant.id)
    .is("parent_id", null)
    .order("sort_order")
    .order("name");
  const list = all ?? [];
  const index = list.findIndex((c) => c.id === categoryId);
  const swapWith = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || swapWith < 0 || swapWith >= list.length) return ok(null);

  // Renumber everything so equal sort_order values can't make the swap a no-op.
  const reordered = [...list];
  [reordered[index], reordered[swapWith]] = [reordered[swapWith], reordered[index]];
  const results = await Promise.all(
    reordered.map((c, i) => supabase.from("menu_categories").update({ sort_order: (i + 1) * 10 }).eq("id", c.id)),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) return fail(describeDbError(failed.error, "Could not reorder categories."));
  refresh();
  return ok(null);
}

export async function deleteCategoryAction(slug: string, categoryId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (!idSchema.safeParse(categoryId).success) return fail("Unknown category.");
  const supabase = await getSupabaseServerClient();
  const { count } = await supabase.from("menu_items").select("id", { count: "exact", head: true }).eq("category_id", categoryId);
  if ((count ?? 0) > 0) return fail("Move or archive this category's items first, or hide the category instead.");
  const { data, error } = await supabase
    .from("menu_categories")
    .delete()
    .eq("id", categoryId)
    .eq("restaurant_id", ctx.restaurant.id)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not delete the category."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, "Category deleted.");
}

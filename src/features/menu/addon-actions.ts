"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, fromZodError, ok, type ActionResult, type FieldErrors } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { parseMoneyToMinor } from "@/lib/money";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { addonGroupSchema, type AddonGroupInput } from "@/lib/validation/menu";

const NO_PERMISSION = "You don't have permission to edit the menu.";
const idSchema = z.uuid();

export async function saveAddonGroupAction(slug: string, groupId: string | null, input: AddonGroupInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (groupId && !idSchema.safeParse(groupId).success) return fail("Unknown group.");
  const parsed = addonGroupSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  const errors: FieldErrors = {};
  const options = v.options.map((o, i) => {
    const price = parseMoneyToMinor(o.price, ctx.restaurant.currency);
    if (price === null) errors[`options.${i}.price`] = ["Enter a valid amount"];
    return { ...o, price_minor: price ?? 0, sort_order: i };
  });
  if (Object.keys(errors).length) return fail("Please correct the highlighted fields.", errors);

  const rid = ctx.restaurant.id;
  const supabase = await getSupabaseServerClient();
  const groupRow = { name: v.name, kind: v.kind, min_select: v.minSelect, max_select: v.maxSelect };
  let id = groupId;
  if (id) {
    const { data, error } = await supabase.from("addon_groups").update(groupRow).eq("id", id).eq("restaurant_id", rid).select("id");
    if (error) return fail(describeDbError(error, "Could not save the group."));
    if (!data?.length) return fail(NO_PERMISSION);
  } else {
    const { data, error } = await supabase.from("addon_groups").insert({ ...groupRow, restaurant_id: rid }).select("id").single();
    if (error) return fail(describeDbError(error, "Could not create the group."));
    id = data.id;
  }

  // Sync options in place (order history references option ids).
  const { data: existing } = await supabase.from("addons").select("id").eq("group_id", id);
  const keep = new Set(options.filter((o) => o.id).map((o) => o.id!));
  const drop = (existing ?? []).map((o) => o.id).filter((oid) => !keep.has(oid));
  if (drop.length) {
    const { error } = await supabase.from("addons").delete().in("id", drop);
    if (error) return fail(describeDbError(error, "Could not remove options."));
  }
  for (const o of options) {
    const row = { name: o.name, price_minor: o.price_minor, is_available: o.isAvailable, sort_order: o.sort_order };
    const { error } = o.id && keep.has(o.id)
      ? await supabase.from("addons").update(row).eq("id", o.id).eq("group_id", id)
      : await supabase.from("addons").insert({ ...row, restaurant_id: rid, group_id: id });
    if (error) return fail(describeDbError(error, "Could not save an option."));
  }
  refresh();
  return ok(null, groupId ? "Options updated." : "Option group created.");
}

export async function deleteAddonGroupAction(slug: string, groupId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (!idSchema.safeParse(groupId).success) return fail("Unknown group.");
  const supabase = await getSupabaseServerClient();
  const { count } = await supabase.from("menu_item_addon_groups").select("item_id", { count: "exact", head: true }).eq("group_id", groupId);
  if ((count ?? 0) > 0) return fail("Remove this group from its menu items first.");
  const { data, error } = await supabase.from("addon_groups").delete().eq("id", groupId).eq("restaurant_id", ctx.restaurant.id).select("id");
  if (error) return fail(describeDbError(error, "Could not delete the group."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, "Option group deleted.");
}

"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { MENU_MEDIA_BUCKET } from "@/lib/storage";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const NO_PERMISSION = "You don't have permission to edit the menu.";
const MAX_PHOTOS = 8;
const idSchema = z.uuid();

const uploadSchema = z.object({
  path: z.string().regex(/^[0-9a-f-]{36}\/items\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/),
  width: z.number().int().min(1).max(10000),
  height: z.number().int().min(1).max(10000),
  fileSizeBytes: z.number().int().min(0).max(50 * 1024 * 1024).optional(),
  blurDataUrl: z.string().startsWith("data:image/").max(2000).nullable(),
  altText: z.string().trim().max(200),
});

export async function recordMediaAction(slug: string, itemId: string, input: z.infer<typeof uploadSchema>): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  const parsed = uploadSchema.safeParse(input);
  if (!idSchema.safeParse(itemId).success || !parsed.success) return fail("Invalid upload.");
  const v = parsed.data;
  // The object must live under this restaurant and this item.
  if (!v.path.startsWith(`${ctx.restaurant.id}/items/${itemId}/`)) return fail("Invalid upload path.");

  const supabase = await getSupabaseServerClient();
  const sizeBytes = v.fileSizeBytes ?? 0;
  // The file is already in storage, so it is counted; no extra bytes to add.
  const { data: quota, error: quotaError } = await supabase.rpc("check_restaurant_storage_quota", {
    p_restaurant_id: ctx.restaurant.id,
    p_additional_bytes: 0,
  });
  if (quotaError || !quota || typeof quota !== "object" || !("allowed" in quota) || quota.allowed !== true) {
    await supabase.storage.from(MENU_MEDIA_BUCKET).remove([v.path]);
    return fail("Your plan's storage quota is full. Upgrade your plan or remove unused media.");
  }

  const { data: existing } = await supabase.from("food_media").select("id").eq("item_id", itemId).eq("restaurant_id", ctx.restaurant.id);
  if ((existing?.length ?? 0) >= MAX_PHOTOS) {
    await supabase.storage.from(MENU_MEDIA_BUCKET).remove([v.path]);
    return fail(`An item can have at most ${MAX_PHOTOS} photos.`);
  }
  const { error } = await supabase.from("food_media").insert({
    restaurant_id: ctx.restaurant.id,
    item_id: itemId,
    storage_path: v.path,
    width: v.width,
    height: v.height,
    file_size_bytes: sizeBytes,
    blur_data_url: v.blurDataUrl,
    alt_text: v.altText || null,
    is_primary: (existing?.length ?? 0) === 0,
    sort_order: existing?.length ?? 0,
    created_by: ctx.user.id,
  });
  if (error) {
    await supabase.storage.from(MENU_MEDIA_BUCKET).remove([v.path]);
    return fail(describeDbError(error, "Could not save the photo."));
  }
  refresh();
  return ok(null, "Photo added.");
}

export async function setPrimaryMediaAction(slug: string, itemId: string, mediaId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (!idSchema.safeParse(itemId).success || !idSchema.safeParse(mediaId).success) return fail("Unknown photo.");
  const supabase = await getSupabaseServerClient();
  // One primary per item (unique index): clear first, then set.
  const { error: clearError } = await supabase.from("food_media").update({ is_primary: false }).eq("item_id", itemId).eq("is_primary", true);
  if (clearError) return fail(describeDbError(clearError, "Could not change the cover photo."));
  const { data, error } = await supabase.from("food_media").update({ is_primary: true }).eq("id", mediaId).eq("item_id", itemId).select("id");
  if (error) return fail(describeDbError(error, "Could not change the cover photo."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, "Cover photo updated.");
}

export async function updateMediaAltAction(slug: string, mediaId: string, altText: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  const alt = z.string().trim().max(200).safeParse(altText);
  if (!idSchema.safeParse(mediaId).success || !alt.success) return fail("Invalid description.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("food_media").update({ alt_text: alt.data || null }).eq("id", mediaId).eq("restaurant_id", ctx.restaurant.id);
  if (error) return fail(describeDbError(error, "Could not save the description."));
  refresh();
  return ok(null, "Description saved.");
}

export async function deleteMediaAction(slug: string, mediaId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (!idSchema.safeParse(mediaId).success) return fail("Unknown photo.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("food_media")
    .delete()
    .eq("id", mediaId)
    .eq("restaurant_id", ctx.restaurant.id)
    .select("item_id, storage_path, is_primary");
  if (error) return fail(describeDbError(error, "Could not delete the photo."));
  const removed = data?.[0];
  if (!removed) return fail(NO_PERMISSION);
  await supabase.storage.from(MENU_MEDIA_BUCKET).remove([removed.storage_path]);
  if (removed.is_primary) {
    // Promote the next photo so the item keeps a cover image.
    const { data: next } = await supabase.from("food_media").select("id").eq("item_id", removed.item_id).order("sort_order").limit(1);
    if (next?.[0]) await supabase.from("food_media").update({ is_primary: true }).eq("id", next[0].id);
  }
  refresh();
  return ok(null, "Photo deleted.");
}

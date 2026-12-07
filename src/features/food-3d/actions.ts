"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { FOOD_3D_BUCKET, publicStorageUrl } from "@/lib/storage";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { checkModelHeader, type ModelKind } from "./model-file";

const NO_PERMISSION = "You don't have permission to edit the menu.";
const NO_PUBLISH =
  "Only staff who can publish the menu can show models to guests.";
const idSchema = z.uuid();
const kindSchema = z.enum(["glb", "usdz"]);

/** Reads the first bytes of an uploaded object (through the public CDN URL) to confirm it is a real GLB / USDZ file. */
async function inspectUpload(
  path: string,
  kind: ModelKind,
): Promise<{ ok: true; size: number } | { ok: false; error: string }> {
  try {
    const res = await fetch(publicStorageUrl(FOOD_3D_BUCKET, path), {
      headers: { Range: "bytes=0-15" },
      cache: "no-store",
    });
    if (!res.ok)
      return { ok: false, error: "The uploaded file could not be found." };
    const header = new Uint8Array(await res.arrayBuffer()).slice(0, 16);
    const total = Number(
      res.headers.get("content-range")?.split("/")[1] ??
        res.headers.get("content-length") ??
        0,
    );
    const check = checkModelHeader(kind, header, total);
    return check.ok ? { ok: true, size: total } : check;
  } catch {
    return {
      ok: false,
      error: "The uploaded file could not be checked. Please try again.",
    };
  }
}

const uploadSchema = z.object({
  kind: kindSchema,
  path: z
    .string()
    .regex(/^[0-9a-f-]{36}\/items\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(glb|usdz)$/),
  isDevAsset: z.boolean(),
  licenseNote: z.string().trim().max(300),
});

/** Records an uploaded model for an item, replacing any previous file of the same kind. */
export async function recordModelAction(
  slug: string,
  itemId: string,
  input: z.infer<typeof uploadSchema>,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  const parsed = uploadSchema.safeParse(input);
  if (!idSchema.safeParse(itemId).success || !parsed.success)
    return fail("Invalid upload.");
  const v = parsed.data;
  if (
    !v.path.startsWith(`${ctx.restaurant.id}/items/${itemId}/`) ||
    !v.path.endsWith(`.${v.kind}`)
  )
    return fail("Invalid upload path.");

  const supabase = await getSupabaseServerClient();
  const discard = () => supabase.storage.from(FOOD_3D_BUCKET).remove([v.path]);
  const inspected = await inspectUpload(v.path, v.kind);
  if (!inspected.ok) {
    await discard();
    return fail(inspected.error);
  }

  // The file is already in storage, so it is counted; no extra bytes to add.
  const { data: quota, error: quotaError } = await supabase.rpc("check_restaurant_storage_quota", {
    p_restaurant_id: ctx.restaurant.id,
    p_additional_bytes: 0,
  });
  if (quotaError || !quota || typeof quota !== "object" || !("allowed" in quota) || quota.allowed !== true) {
    await discard();
    return fail("Your plan's storage quota is full. Upgrade your plan or remove unused models.");
  }

  const { data: existing } = await supabase
    .from("food_3d_assets")
    .select("id, storage_path, is_published")
    .eq("restaurant_id", ctx.restaurant.id)
    .eq("item_id", itemId)
    .eq("kind", v.kind)
    .maybeSingle();

  const fields = {
    storage_path: v.path,
    file_size_bytes: inspected.size,
    status: "ready" as const,
    is_dev_asset: v.isDevAsset,
    license_note: v.licenseNote || null,
    uploaded_by: ctx.user.id,
  };
  const { error } = existing
    ? await supabase
        .from("food_3d_assets")
        .update({ ...fields, ...(v.isDevAsset ? { is_published: false } : {}) })
        .eq("id", existing.id)
    : await supabase
        .from("food_3d_assets")
        .insert({
          ...fields,
          restaurant_id: ctx.restaurant.id,
          item_id: itemId,
          kind: v.kind,
          is_enabled: true,
        });
  if (error) {
    await discard();
    return fail(describeDbError(error, "Could not save the model."));
  }
  if (existing && existing.storage_path !== v.path)
    await supabase.storage.from(FOOD_3D_BUCKET).remove([existing.storage_path]);
  refresh();
  const republish = existing?.is_published && !ctx.can("menu.publish");
  return ok(
    null,
    republish
      ? "Model replaced. A publisher needs to show it to guests again."
      : "Model uploaded.",
  );
}

const posterSchema = z
  .string()
  .regex(/^[0-9a-f-]{36}\/items\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/);

/** Saves a poster image (captured from the 3D preview) shown while the model loads. */
export async function savePosterAction(
  slug: string,
  assetId: string,
  path: string,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (
    !idSchema.safeParse(assetId).success ||
    !posterSchema.safeParse(path).success
  )
    return fail("Invalid image.");
  const supabase = await getSupabaseServerClient();
  const { data: asset } = await supabase
    .from("food_3d_assets")
    .select("item_id, poster_path")
    .eq("id", assetId)
    .eq("restaurant_id", ctx.restaurant.id)
    .maybeSingle();
  if (
    !asset ||
    !path.startsWith(`${ctx.restaurant.id}/items/${asset.item_id}/`)
  ) {
    await supabase.storage.from(FOOD_3D_BUCKET).remove([path]);
    return fail("Unknown model.");
  }
  const { error } = await supabase
    .from("food_3d_assets")
    .update({ poster_path: path })
    .eq("id", assetId);
  if (error) {
    await supabase.storage.from(FOOD_3D_BUCKET).remove([path]);
    return fail(describeDbError(error, "Could not save the preview image."));
  }
  if (asset.poster_path && asset.poster_path !== path)
    await supabase.storage.from(FOOD_3D_BUCKET).remove([asset.poster_path]);
  refresh();
  return ok(null, "Preview image saved.");
}

const settingsSchema = z.object({
  scale: z.number().min(0.01).max(100),
  rotationX: z.number().min(-360).max(360),
  rotationY: z.number().min(-360).max(360),
  rotationZ: z.number().min(-360).max(360),
  arEnabled: z.boolean(),
  isEnabled: z.boolean(),
});

export async function saveModelSettingsAction(
  slug: string,
  assetId: string,
  input: z.infer<typeof settingsSchema>,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  const parsed = settingsSchema.safeParse(input);
  if (!idSchema.safeParse(assetId).success || !parsed.success)
    return fail("Some values are outside the allowed range.");
  const v = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("food_3d_assets")
    .update({
      scale: Math.round(v.scale * 1000) / 1000,
      rotation_x_deg: Math.round(v.rotationX),
      rotation_y_deg: Math.round(v.rotationY),
      rotation_z_deg: Math.round(v.rotationZ),
      ar_enabled: v.arEnabled,
      is_enabled: v.isEnabled,
    })
    .eq("id", assetId)
    .eq("restaurant_id", ctx.restaurant.id)
    .select("item_id, is_published");
  if (error)
    return fail(describeDbError(error, "Could not save the settings."));
  if (!data?.[0]) return fail(NO_PERMISSION);
  if (!v.isEnabled) {
    // The iOS file follows the main model.
    await supabase
      .from("food_3d_assets")
      .update({ is_enabled: false })
      .eq("item_id", data[0].item_id)
      .eq("kind", "usdz");
  }
  refresh();
  return ok(
    null,
    data[0].is_published || ctx.can("menu.publish")
      ? "Settings saved."
      : "Settings saved. A publisher needs to show the model to guests.",
  );
}

/** Shows or hides an item's models (GLB and its iOS USDZ together) on the guest menu. */
export async function publishModelAction(
  slug: string,
  itemId: string,
  publish: boolean,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.publish")) return fail(NO_PUBLISH);
  if (!idSchema.safeParse(itemId).success) return fail("Unknown item.");
  const supabase = await getSupabaseServerClient();
  const { data: assets } = await supabase
    .from("food_3d_assets")
    .select("id, kind, is_dev_asset, is_enabled, status")
    .eq("restaurant_id", ctx.restaurant.id)
    .eq("item_id", itemId);
  const glb = assets?.find((a) => a.kind === "glb");
  if (publish) {
    if (!glb) return fail("Upload a GLB model first.");
    if (glb.is_dev_asset)
      return fail(
        "Test models can't be shown to guests. Upload the real model first.",
      );
    if (!glb.is_enabled || glb.status !== "ready")
      return fail("Turn the model on before showing it to guests.");
  }
  const ids = (assets ?? [])
    .filter((a) => !publish || (!a.is_dev_asset && a.status === "ready"))
    .map((a) => a.id);
  if (!ids.length) return fail("No model to change.");
  if (publish)
    await supabase
      .from("food_3d_assets")
      .update({ is_enabled: true })
      .in("id", ids);
  const { error } = await supabase
    .from("food_3d_assets")
    .update({ is_published: publish })
    .in("id", ids);
  if (error) return fail(describeDbError(error, "Could not change the model."));
  refresh();
  return ok(
    null,
    publish
      ? "Guests can now view this dish in 3D."
      : "The 3D model is hidden from guests.",
  );
}

export async function deleteModelAction(
  slug: string,
  assetId: string,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (!idSchema.safeParse(assetId).success) return fail("Unknown model.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("food_3d_assets")
    .delete()
    .eq("id", assetId)
    .eq("restaurant_id", ctx.restaurant.id)
    .select("storage_path, poster_path");
  if (error) return fail(describeDbError(error, "Could not delete the model."));
  const removed = data?.[0];
  if (!removed) return fail(NO_PERMISSION);
  await supabase.storage
    .from(FOOD_3D_BUCKET)
    .remove([
      removed.storage_path,
      ...(removed.poster_path ? [removed.poster_path] : []),
    ]);
  refresh();
  return ok(null, "Model deleted.");
}

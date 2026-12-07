import "server-only";
import {
  FOOD_3D_BUCKET,
  MENU_MEDIA_BUCKET,
  publicStorageUrl,
} from "@/lib/storage";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { ModelKind } from "./model-file";

export type ModelAsset = {
  id: string;
  kind: ModelKind;
  url: string;
  posterUrl: string | null;
  sizeBytes: number | null;
  isEnabled: boolean;
  isPublished: boolean;
  arEnabled: boolean;
  isDevAsset: boolean;
  licenseNote: string | null;
  scale: number;
  rotation: { x: number; y: number; z: number };
  updatedAt: string;
};

export type LibraryItem = {
  id: string;
  name: string;
  category: string | null;
  status: string;
  photoUrl: string | null;
  glb: ModelAsset | null;
  usdz: ModelAsset | null;
};

/** Menu items (not archived) with their 3D models, for the staff library (RLS: menu.view). */
export async function loadLibrary(
  restaurantId: string,
): Promise<LibraryItem[]> {
  const supabase = await getSupabaseServerClient();
  const [{ data: items }, { data: categories }, { data: assets }] =
    await Promise.all([
      supabase
        .from("menu_items")
        .select("id, name, category_id, status")
        .eq("restaurant_id", restaurantId)
        .neq("status", "archived")
        .order("sort_order")
        .order("name")
        .limit(1000),
      supabase
        .from("menu_categories")
        .select("id, name")
        .eq("restaurant_id", restaurantId),
      supabase
        .from("food_3d_assets")
        .select("*")
        .eq("restaurant_id", restaurantId),
    ]);
  const ids = (items ?? []).map((i) => i.id);
  const { data: photos } = ids.length
    ? await supabase
        .from("food_media")
        .select("item_id, storage_path")
        .in("item_id", ids)
        .eq("is_primary", true)
    : { data: [] as { item_id: string; storage_path: string }[] };
  const categoryName = new Map((categories ?? []).map((c) => [c.id, c.name]));
  const photo = new Map(
    (photos ?? []).map((p) => [
      p.item_id,
      publicStorageUrl(MENU_MEDIA_BUCKET, p.storage_path),
    ]),
  );
  const toAsset = (a: NonNullable<typeof assets>[number]): ModelAsset => ({
    id: a.id,
    kind: a.kind as ModelKind,
    url: publicStorageUrl(FOOD_3D_BUCKET, a.storage_path),
    posterUrl: a.poster_path
      ? publicStorageUrl(FOOD_3D_BUCKET, a.poster_path)
      : null,
    sizeBytes: a.file_size_bytes,
    isEnabled: a.is_enabled,
    isPublished: a.is_published,
    arEnabled: a.ar_enabled,
    isDevAsset: a.is_dev_asset,
    licenseNote: a.license_note,
    scale: Number(a.scale),
    rotation: {
      x: Number(a.rotation_x_deg),
      y: Number(a.rotation_y_deg),
      z: Number(a.rotation_z_deg),
    },
    updatedAt: a.updated_at,
  });
  return (items ?? []).map((i) => {
    const mine = (assets ?? []).filter((a) => a.item_id === i.id);
    const glb = mine.find((a) => a.kind === "glb");
    const usdz = mine.find((a) => a.kind === "usdz");
    return {
      id: i.id,
      name: i.name,
      category: i.category_id
        ? (categoryName.get(i.category_id) ?? null)
        : null,
      status: i.status,
      photoUrl: photo.get(i.id) ?? null,
      glb: glb ? toAsset(glb) : null,
      usdz: usdz ? toAsset(usdz) : null,
    };
  });
}

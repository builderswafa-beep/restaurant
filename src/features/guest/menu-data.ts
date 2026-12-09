import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  FOOD_3D_BUCKET,
  MENU_MEDIA_BUCKET,
  publicStorageUrl,
  restaurantLogoUrl,
} from "@/lib/storage";
import type { ModelSource } from "@/features/food-3d/components/model-viewer";
import { qrTokenSchema } from "@/lib/validation/tables";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;
type DietType = Database["public"]["Enums"]["diet_type"];
type AddonKind = Database["public"]["Enums"]["addon_group_kind"];

export type GuestTable = {
  restaurant: {
    id: string;
    slug: string;
    name: string;
    currency: string;
    brandPrimary: string;
    brandAccent: string;
    logoUrl: string | null;
  };
  branch: { id: string; name: string; isOpenOverride: boolean | null };
  table: { id: string; label: string };
  welcomeMessage: string | null;
  pricesIncludeTax: boolean;
  allowBillRequest: boolean;
};

export type GuestMenuItem = {
  id: string;
  name: string;
  description: string | null;
  ingredients: string | null;
  priceMinor: number;
  compareAtMinor: number | null;
  dietType: DietType;
  isVegan: boolean;
  isGlutenFree: boolean;
  spiceLevel: number;
  prepTimeMinutes: number | null;
  portionLabel: string | null;
  caloriesKcal: number | null;
  isPopular: boolean;
  isChefRecommended: boolean;
  isBestseller: boolean;
  soldOut: boolean;
  maxQuantity: number;
  allowInstructions: boolean;
  allergens: string[];
  image: { url: string; alt: string; blurDataUrl: string | null } | null;
  /** Published 3D model (GLB, optional USDZ for iOS AR), or null. */
  model: ModelSource | null;
  variants: {
    id: string;
    name: string;
    priceMinor: number;
    isDefault: boolean;
  }[];
  addonGroups: {
    id: string;
    name: string;
    kind: AddonKind;
    minSelect: number;
    maxSelect: number | null;
    options: { id: string; name: string; priceMinor: number }[];
  }[];
};

export type GuestMenu = {
  categories: {
    id: string;
    name: string;
    description: string | null;
    items: GuestMenuItem[];
  }[];
};

export type ResolveResult =
  | { ok: true; table: GuestTable }
  | { ok: false; reason: "invalid" | "unavailable" | "rate_limited" };

const RATE_LIMIT = 120; // menu loads per IP per minute

async function clientKey(): Promise<string> {
  const h = await headers();
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    "unknown";
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
}

/**
 * Validates a QR token against an active, enabled table in an active branch of a
 * live (trial/active) restaurant. Guests are not Supabase users, so this uses the
 * admin client and returns only the public fields needed to render the menu.
 */
export async function resolveGuestTable(
  restaurantSlug: string,
  token: string,
): Promise<ResolveResult> {
  if (
    !qrTokenSchema.safeParse(token).success ||
    !/^[a-z0-9-]{3,63}$/.test(restaurantSlug)
  )
    return { ok: false, reason: "invalid" };
  const admin = getSupabaseAdminClient();

  const key = `guest-menu:${await clientKey()}`;
  // The rate-limit check and the token lookup don't depend on each other: run them together.
  const [{ data: allowed }, { data: qr }] = await Promise.all([
    admin.rpc("rate_limit_hit", { p_key: key, p_limit: RATE_LIMIT, p_window_seconds: 60 }),
    admin
      .from("table_qr_tokens")
      .select("restaurant_id, branch_id, table_id")
      .eq("token", token)
      .eq("is_active", true)
      .is("revoked_at", null)
      .maybeSingle(),
  ]);
  if (allowed === false) return { ok: false, reason: "rate_limited" };
  if (!qr) return { ok: false, reason: "invalid" };

  const [
    { data: restaurant },
    { data: branch },
    { data: table },
    { data: settings },
    { data: taxRules },
  ] = await Promise.all([
    admin
      .from("restaurants")
      .select("id, slug, name, status, currency, brand_primary, brand_accent, logo_path")
      .eq("id", qr.restaurant_id)
      .maybeSingle(),
    admin
      .from("branches")
      .select("id, name, is_active, is_open_override")
      .eq("id", qr.branch_id)
      .maybeSingle(),
    admin
      .from("restaurant_tables")
      .select("id, label, is_enabled, branch_id")
      .eq("id", qr.table_id)
      .maybeSingle(),
    admin
      .from("restaurant_settings")
      .select(
        "welcome_message, prices_include_tax, allow_customer_bill_request",
      )
      .eq("restaurant_id", qr.restaurant_id)
      .maybeSingle(),
    admin
      .from("tax_rules")
      .select("id")
      .eq("restaurant_id", qr.restaurant_id)
      .eq("is_active", true)
      .gt("rate_bps", 0)
      .limit(1),
  ]);
  if (!restaurant || restaurant.slug !== restaurantSlug)
    return { ok: false, reason: "invalid" };
  if (
    !["trial", "active"].includes(restaurant.status) ||
    !branch?.is_active ||
    !table?.is_enabled ||
    table.branch_id !== branch.id
  ) {
    return { ok: false, reason: "unavailable" };
  }

  return {
    ok: true,
    table: {
      restaurant: {
        id: restaurant.id,
        slug: restaurant.slug,
        name: restaurant.name,
        currency: restaurant.currency,
        brandPrimary: restaurant.brand_primary,
        brandAccent: restaurant.brand_accent,
        logoUrl: restaurantLogoUrl(restaurant.logo_path),
      },
      branch: {
        id: branch.id,
        name: branch.name,
        isOpenOverride: branch.is_open_override,
      },
      table: { id: table.id, label: table.label },
      welcomeMessage: settings?.welcome_message ?? null,
      // With no tax rule set up, nothing is added: the menu price is the final price.
      pricesIncludeTax: (settings?.prices_include_tax ?? true) || !taxRules?.length,
      allowBillRequest: settings?.allow_customer_bill_request ?? true,
    },
  };
}

/** Loads the published menu for a branch, applying branch price/availability overrides. */
export function loadGuestMenu(t: GuestTable): Promise<GuestMenu> {
  return loadBranchMenu(getSupabaseAdminClient(), t.restaurant.id, t.branch.id);
}

/** Published menu for a branch. Guests: admin client after token validation. Staff: their RLS client. */
export async function loadBranchMenu(
  admin: Client,
  rid: string,
  branchId: string,
): Promise<GuestMenu> {
  const [categories, items] = await Promise.all([
    admin
      .from("menu_categories")
      .select("id, name, description")
      .eq("restaurant_id", rid)
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
    admin
      .from("menu_items")
      .select("*")
      .eq("restaurant_id", rid)
      .eq("status", "published")
      .order("sort_order")
      .order("name"),
  ]);
  const liveItems = items.data ?? [];
  const ids = liveItems.map((i) => i.id);
  if (ids.length === 0) return { categories: [] };

  const [overrides, variants, itemAllergens, media, itemGroups, models] =
    await Promise.all([
      admin
        .from("menu_item_branch_overrides")
        .select("item_id, is_available, price_minor")
        .eq("branch_id", branchId)
        .in("item_id", ids),
      admin
        .from("menu_item_variants")
        .select("id, item_id, name, price_minor, is_default")
        .in("item_id", ids)
        .order("sort_order"),
      admin
        .from("menu_item_allergens")
        .select("item_id, allergen_id")
        .in("item_id", ids),
      admin
        .from("food_media")
        .select("item_id, storage_path, alt_text, blur_data_url")
        .in("item_id", ids)
        .eq("is_primary", true),
      admin
        .from("menu_item_addon_groups")
        .select("item_id, group_id, sort_order")
        .in("item_id", ids)
        .order("sort_order"),
      // Only reviewed, real models: published, enabled, ready, never test assets.
      admin
        .from("food_3d_assets")
        .select(
          "item_id, kind, storage_path, poster_path, scale, rotation_x_deg, rotation_y_deg, rotation_z_deg, ar_enabled",
        )
        .in("item_id", ids)
        .in("kind", ["glb", "usdz"])
        .eq("is_published", true)
        .eq("is_enabled", true)
        .eq("is_dev_asset", false)
        .eq("status", "ready"),
    ]);
  const allergenIds = [
    ...new Set((itemAllergens.data ?? []).map((a) => a.allergen_id)),
  ];
  const groupIds = [...new Set((itemGroups.data ?? []).map((g) => g.group_id))];
  const [allergens, groups, addons] = await Promise.all([
    allergenIds.length
      ? admin.from("allergens").select("id, name").in("id", allergenIds)
      : { data: [] },
    groupIds.length
      ? admin
          .from("addon_groups")
          .select("id, name, kind, min_select, max_select")
          .in("id", groupIds)
      : { data: [] },
    groupIds.length
      ? admin
          .from("addons")
          .select("id, group_id, name, price_minor")
          .in("group_id", groupIds)
          .eq("is_available", true)
          .order("sort_order")
      : { data: [] },
  ]);

  const overrideBy = new Map((overrides.data ?? []).map((o) => [o.item_id, o]));
  const allergenName = new Map(
    (allergens.data ?? []).map((a) => [a.id, a.name]),
  );
  const mediaBy = new Map((media.data ?? []).map((m) => [m.item_id, m]));
  const modelFor = (itemId: string): ModelSource | null => {
    const mine = (models.data ?? []).filter((a) => a.item_id === itemId);
    const glb = mine.find((a) => a.kind === "glb");
    if (!glb) return null;
    const usdz = mine.find((a) => a.kind === "usdz");
    return {
      glbUrl: publicStorageUrl(FOOD_3D_BUCKET, glb.storage_path),
      usdzUrl: usdz
        ? publicStorageUrl(FOOD_3D_BUCKET, usdz.storage_path)
        : null,
      posterUrl: glb.poster_path
        ? publicStorageUrl(FOOD_3D_BUCKET, glb.poster_path)
        : null,
      scale: Number(glb.scale),
      rotation: {
        x: Number(glb.rotation_x_deg),
        y: Number(glb.rotation_y_deg),
        z: Number(glb.rotation_z_deg),
      },
      arEnabled: glb.ar_enabled,
    };
  };
  const groupById = new Map((groups.data ?? []).map((g) => [g.id, g]));

  const toItem = (i: (typeof liveItems)[number]): GuestMenuItem => {
    const o = overrideBy.get(i.id);
    const m = mediaBy.get(i.id);
    return {
      id: i.id,
      name: i.name,
      description: i.description,
      ingredients: i.ingredients_text,
      priceMinor: Number(o?.price_minor ?? i.price_minor),
      compareAtMinor:
        i.compare_at_price_minor === null
          ? null
          : Number(i.compare_at_price_minor),
      dietType: i.diet_type,
      isVegan: i.is_vegan,
      isGlutenFree: i.is_gluten_free,
      spiceLevel: i.spice_level,
      prepTimeMinutes: i.prep_time_minutes,
      portionLabel: i.portion_label,
      caloriesKcal: i.calories_kcal,
      isPopular: i.is_popular,
      isChefRecommended: i.is_chef_recommended,
      isBestseller: i.is_bestseller,
      soldOut: !i.is_available || o?.is_available === false,
      maxQuantity: i.max_quantity_per_order,
      allowInstructions: i.allow_special_instructions,
      allergens: (itemAllergens.data ?? [])
        .filter((a) => a.item_id === i.id)
        .flatMap((a) => allergenName.get(a.allergen_id) ?? []),
      image: m
        ? {
            url: publicStorageUrl(MENU_MEDIA_BUCKET, m.storage_path),
            alt: m.alt_text ?? i.name,
            blurDataUrl: m.blur_data_url,
          }
        : null,
      model: modelFor(i.id),
      variants: (variants.data ?? [])
        .filter((v) => v.item_id === i.id)
        .map((v) => ({
          id: v.id,
          name: v.name,
          priceMinor: Number(v.price_minor),
          isDefault: v.is_default,
        })),
      addonGroups: (itemGroups.data ?? [])
        .filter((g) => g.item_id === i.id)
        .flatMap((link) => {
          const g = groupById.get(link.group_id);
          if (!g) return [];
          const options = (addons.data ?? [])
            .filter((a) => a.group_id === g.id)
            .map((a) => ({
              id: a.id,
              name: a.name,
              priceMinor: Number(a.price_minor),
            }));
          return options.length
            ? [
                {
                  id: g.id,
                  name: g.name,
                  kind: g.kind,
                  minSelect: g.min_select,
                  maxSelect: g.max_select,
                  options,
                },
              ]
            : [];
        }),
    };
  };

  return {
    categories: (categories.data ?? [])
      .map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        items: liveItems.filter((i) => i.category_id === c.id).map(toItem),
      }))
      .filter((c) => c.items.length > 0),
  };
}

export type GuestOffer = {
  code: string;
  description: string | null;
  discountType: "percentage" | "fixed";
  /** Basis points for percentage (1000 = 10%), minor units for fixed. */
  value: number;
  minOrderMinor: number;
  maxDiscountMinor: number | null;
};

/**
 * Coupons a guest can use right now: active, within their dates, not used up,
 * and not tied to a signed-up customer. Staff apply them at billing.
 */
export async function loadGuestOffers(
  restaurantId: string,
): Promise<GuestOffer[]> {
  const now = new Date().toISOString();
  const { data, error } = await getSupabaseAdminClient()
    .from("coupons")
    .select(
      "code, description, discount_type, value, min_order_minor, max_discount_minor, starts_at, ends_at, usage_limit, used_count",
    )
    .eq("restaurant_id", restaurantId)
    .eq("is_active", true)
    .eq("requires_customer", false)
    .or(`starts_at.is.null,starts_at.lte.${now}`)
    .or(`ends_at.is.null,ends_at.gte.${now}`)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) {
    console.error("loadGuestOffers failed", { code: error.code });
    return [];
  }
  return (data ?? [])
    .filter((c) => c.usage_limit === null || c.used_count < c.usage_limit)
    .slice(0, 5)
    .map((c) => ({
      code: c.code,
      description: c.description,
      discountType: c.discount_type,
      value: c.value,
      minOrderMinor: c.min_order_minor,
      maxDiscountMinor: c.max_discount_minor,
    }));
}

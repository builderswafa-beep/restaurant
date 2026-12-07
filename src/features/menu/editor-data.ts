import "server-only";
import type { StaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { EditorOptions } from "./components/item-editor";

export async function loadEditorOptions(ctx: StaffContext): Promise<EditorOptions> {
  const supabase = await getSupabaseServerClient();
  const rid = ctx.restaurant.id;
  const [categories, stations, taxRules, allergens, groups, addons] = await Promise.all([
    supabase.from("menu_categories").select("id, name").eq("restaurant_id", rid).order("sort_order").order("name"),
    supabase.from("kitchen_stations").select("id, name").eq("restaurant_id", rid).eq("is_active", true).order("sort_order"),
    supabase.from("tax_rules").select("id, name, rate_bps, is_default").eq("restaurant_id", rid).eq("is_active", true).order("name"),
    supabase.from("allergens").select("id, name, restaurant_id").or(`restaurant_id.is.null,restaurant_id.eq.${rid}`).order("name"),
    supabase.from("addon_groups").select("id, name, kind").eq("restaurant_id", rid).order("sort_order").order("name"),
    supabase.from("addons").select("group_id").eq("restaurant_id", rid),
  ]);
  return {
    categories: categories.data ?? [],
    stations: stations.data ?? [],
    taxRules: (taxRules.data ?? []).map((t) => ({ id: t.id, name: `${t.name} (${t.rate_bps / 100}%)`, isDefault: t.is_default })),
    allergens: (allergens.data ?? []).map((a) => ({ id: a.id, name: a.name })),
    addonGroups: (groups.data ?? []).map((g) => ({
      id: g.id,
      name: g.name,
      kind: g.kind,
      optionCount: (addons.data ?? []).filter((a) => a.group_id === g.id).length,
    })),
  };
}

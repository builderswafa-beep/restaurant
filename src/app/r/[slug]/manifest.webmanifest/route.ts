import type { NextRequest } from "next/server";
import { manifestResponse } from "@/features/customer-account/app-icon";
import type { CustomerRestaurant } from "@/features/customer-account/types";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export async function GET(_request: NextRequest, ctx: RouteContext<"/r/[slug]/manifest.webmanifest">) {
  const { slug } = await ctx.params;
  const { data } = await getSupabaseAdminClient().rpc("customer_restaurant", { p_restaurant_slug: slug });
  if (!data) return new Response("Not found", { status: 404 });
  const r = data as unknown as CustomerRestaurant;
  return manifestResponse({
    name: r.name,
    shortName: r.name.length > 12 ? r.name.slice(0, 12) : r.name,
    startUrl: `/r/${r.slug}/account`,
    scope: `/r/${r.slug}/`,
    iconBase: `/r/${r.slug}/app-icon`,
    theme: r.brand_primary,
  });
}

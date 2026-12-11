import type { NextRequest } from "next/server";
import { appIconResponse } from "@/features/customer-account/app-icon";
import type { CustomerRestaurant } from "@/features/customer-account/types";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest, ctx: RouteContext<"/r/[slug]/app-icon">) {
  const { slug } = await ctx.params;
  const { data } = await getSupabaseAdminClient().rpc("customer_restaurant", { p_restaurant_slug: slug });
  if (!data) return new Response("Not found", { status: 404 });
  const r = data as unknown as CustomerRestaurant;
  return appIconResponse(r.name, r.brand_primary, request.nextUrl.searchParams.get("size"));
}

import "server-only";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { CustomerAccount, CustomerRestaurant } from "./types";

export type AccountPageData =
  | { kind: "not_found" }
  | { kind: "signed_out"; restaurant: CustomerRestaurant }
  | { kind: "not_member"; restaurant: CustomerRestaurant; phone: string | null }
  | { kind: "member"; restaurant: CustomerRestaurant; account: CustomerAccount };

/** Everything the customer page needs; the database decides what the signed-in user may see. */
export async function loadAccountPage(slug: string): Promise<AccountPageData> {
  const { data: restaurant } = await getSupabaseAdminClient().rpc("customer_restaurant", { p_restaurant_slug: slug });
  if (!restaurant) return { kind: "not_found" };
  const r = restaurant as unknown as CustomerRestaurant;

  const supabase = await getSupabaseServerClient();
  const { data: claims } = await supabase.auth.getClaims();
  const sub = claims?.claims?.sub;
  if (!sub) return { kind: "signed_out", restaurant: r };

  const { data, error } = await supabase.rpc("customer_account", { p_restaurant_slug: r.slug });
  const account = data as unknown as (Omit<CustomerAccount, "customer"> & { customer: CustomerAccount["customer"] | null }) | null;
  if (error || !account?.customer) {
    const phone = typeof claims?.claims?.phone === "string" && claims.claims.phone ? `+${String(claims.claims.phone).replace(/\D/g, "")}` : null;
    return { kind: "not_member", restaurant: r, phone };
  }
  return { kind: "member", restaurant: r, account: account as CustomerAccount };
}

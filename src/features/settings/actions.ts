"use server";

import { refresh } from "next/cache";
import { describeDbError, fail, fromZodError, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  restaurantOperationsSchema,
  restaurantProfileSchema,
  type RestaurantOperationsInput,
  type RestaurantProfileInput,
} from "@/lib/validation/restaurant";

const blankToNull = (value: string | undefined) => (value && value.length > 0 ? value : null);

export async function updateRestaurantProfileAction(slug: string, input: RestaurantProfileInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("settings.manage")) return fail("You don't have permission to change settings.");
  const parsed = restaurantProfileSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("restaurants")
    .update({
      name: v.name,
      legal_name: blankToNull(v.legalName),
      brand_primary: v.brandPrimary.toLowerCase(),
      brand_accent: v.brandAccent.toLowerCase(),
      currency: v.currency,
      timezone: v.timezone,
      default_locale: v.defaultLocale,
      tax_registration_id: blankToNull(v.taxRegistrationId),
    })
    .eq("id", ctx.restaurant.id)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not save the restaurant profile."));
  if (!data?.length) return fail("You don't have permission to change settings.");
  refresh();
  return ok(null, "Restaurant profile saved.");
}

export async function updateRestaurantOperationsAction(
  slug: string,
  input: RestaurantOperationsInput,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("settings.manage")) return fail("You don't have permission to change settings.");
  const parsed = restaurantOperationsSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("restaurant_settings")
    .update({
      welcome_message: blankToNull(v.welcomeMessage),
      prices_include_tax: v.pricesIncludeTax,
      // Stored as basis points (integer) to avoid floating point money maths.
      service_charge_bps: Math.round(v.serviceChargePercent * 100),
      require_table_pin: v.requireTablePin,
      require_waiter_approval: v.requireWaiterApproval,
      guest_session_ttl_minutes: v.guestSessionTtlMinutes,
      allow_customer_bill_request: v.allowCustomerBillRequest,
      kitchen_delay_minutes: v.kitchenDelayMinutes,
      order_number_prefix: v.orderNumberPrefix,
      invoice_prefix: v.invoicePrefix,
      receipt_header: blankToNull(v.receiptHeader),
      receipt_footer: blankToNull(v.receiptFooter),
    })
    .eq("restaurant_id", ctx.restaurant.id)
    .select("restaurant_id");
  if (error) return fail(describeDbError(error, "Could not save the operations settings."));
  if (!data?.length) return fail("You don't have permission to change settings.");
  refresh();
  return ok(null, "Operations settings saved.");
}

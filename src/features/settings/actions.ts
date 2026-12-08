"use server";

import { refresh } from "next/cache";
import { describeDbError, fail, fromZodError, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { BRANDING_BUCKET } from "@/lib/storage";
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
      google_review_url: blankToNull(v.googleReviewUrl),
      upi_vpa: blankToNull(v.upiVpa),
    })
    .eq("restaurant_id", ctx.restaurant.id)
    .select("restaurant_id");
  if (error) return fail(describeDbError(error, "Could not save the operations settings."));
  if (!data?.length) return fail("You don't have permission to change settings.");
  refresh();
  return ok(null, "Operations settings saved.");
}

const LOGO_PATH = /^[0-9a-f-]{36}\/logo\/[0-9a-f-]{36}\.webp$/;

/**
 * Saves a logo the browser has already uploaded to the branding bucket (storage
 * rules only let staff with settings.manage write there). The old file is removed.
 */
export async function setRestaurantLogoAction(slug: string, path: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("settings.manage")) return fail("You don't have permission to change settings.");
  if (typeof path !== "string" || !LOGO_PATH.test(path) || !path.startsWith(`${ctx.restaurant.id}/logo/`)) {
    return fail("Invalid upload.");
  }
  const supabase = await getSupabaseServerClient();
  const previous = ctx.restaurant.logo_path;
  const { data, error } = await supabase
    .from("restaurants")
    .update({ logo_path: path })
    .eq("id", ctx.restaurant.id)
    .select("id");
  if (error || !data?.length) {
    await supabase.storage.from(BRANDING_BUCKET).remove([path]);
    return fail(error ? describeDbError(error, "Could not save the logo.") : "You don't have permission to change settings.");
  }
  if (previous && previous !== path) await supabase.storage.from(BRANDING_BUCKET).remove([previous]);
  refresh();
  return ok(null, "Logo updated.");
}

export async function removeRestaurantLogoAction(slug: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("settings.manage")) return fail("You don't have permission to change settings.");
  const previous = ctx.restaurant.logo_path;
  if (!previous) return ok(null, "No logo to remove.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("restaurants")
    .update({ logo_path: null })
    .eq("id", ctx.restaurant.id)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not remove the logo."));
  if (!data?.length) return fail("You don't have permission to change settings.");
  await supabase.storage.from(BRANDING_BUCKET).remove([previous]);
  refresh();
  return ok(null, "Logo removed.");
}

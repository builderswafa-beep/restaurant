"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions";
import { describeOrderError } from "@/lib/order-errors";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { allow, readGuestHash, sha256 } from "@/features/guest/guest-api";
import { normalizePhone } from "./phone";
import type { CustomerRestaurant, WelcomeCredit } from "./types";

const slugSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/);
const profileSchema = z.object({
  fullName: z.string().trim().max(120).optional(),
  marketingConsent: z.boolean(),
});

export type ClaimResult = {
  creditGranted: boolean;
  creditAmountMinor: number | null;
  creditExpiresAt: string | null;
};

async function clientKey(): Promise<string> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  return sha256(ip).slice(0, 32);
}

function authFailure(error: { code?: string; message?: string; status?: number }): ActionResult<never> {
  const code = error.code ?? "";
  if (code === "phone_provider_disabled" || /provider/i.test(error.message ?? "")) {
    return fail("Phone sign-in isn't switched on yet. Please ask the staff.");
  }
  if (code === "otp_expired" || code === "invalid_credentials" || /token|otp/i.test(error.message ?? "")) {
    return fail("That code is wrong or has expired. Check it or send a new one.");
  }
  if (code === "over_sms_send_rate_limit" || code === "over_request_rate_limit" || error.status === 429) {
    return fail("Too many attempts. Please wait a minute and try again.");
  }
  if (code === "sms_send_failed") return fail("We couldn't send the SMS. Check the number and try again.");
  console.error("customer auth error", code, error.message);
  return fail("Something went wrong. Please try again.");
}

/** Step 1: text a one-time code to the guest's phone. */
export async function sendCustomerOtpAction(phoneInput: string): Promise<ActionResult<{ phone: string }>> {
  const phone = normalizePhone(phoneInput);
  if (!phone) return fail("Enter a valid mobile number.");
  if (!(await allow(`cust-otp:${sha256(phone).slice(0, 32)}`, 3, 600)) || !(await allow(`cust-otp-ip:${await clientKey()}`, 10, 600))) {
    return fail("Too many codes requested. Please wait a few minutes.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({ phone, options: { shouldCreateUser: true } });
  if (error) return authFailure(error);
  return ok({ phone }, "Code sent.");
}

async function claim(
  supabase: Awaited<ReturnType<typeof getSupabaseServerClient>>,
  slug: string,
  profile: z.infer<typeof profileSchema>,
): Promise<ActionResult<ClaimResult>> {
  const { data, error } = await supabase.rpc("claim_customer_account", {
    p_restaurant_slug: slug,
    p_guest_token_hash: (await readGuestHash()) ?? undefined,
    p_full_name: profile.fullName || undefined,
    p_marketing_consent: profile.marketingConsent,
  });
  if (error || !data) {
    if (error?.message === "not_found") return fail("This restaurant isn't available.");
    return fail(describeOrderError(error) ?? "Could not set up your account. Please try again.");
  }
  const r = data as { credit_granted: boolean; credit_amount_minor: number | null; credit_expires_at: string | null };
  return ok({
    creditGranted: r.credit_granted,
    creditAmountMinor: r.credit_amount_minor ?? null,
    creditExpiresAt: r.credit_expires_at ?? null,
  });
}

/** Step 2: check the code, sign in, and join this restaurant (linking the visit just paid for). */
export async function verifyCustomerOtpAction(
  slugInput: string,
  phoneInput: string,
  code: string,
  profileInput: z.input<typeof profileSchema>,
): Promise<ActionResult<ClaimResult>> {
  const slug = slugSchema.safeParse(slugInput);
  const phone = normalizePhone(phoneInput);
  const profile = profileSchema.safeParse(profileInput);
  if (!slug.success || !phone || !profile.success) return fail("Please check your details.");
  if (!/^[0-9]{4,8}$/.test(code.trim())) return fail("Enter the code from the SMS.");
  if (!(await allow(`cust-verify:${sha256(phone).slice(0, 32)}`, 6, 600))) {
    return fail("Too many attempts. Please wait a few minutes.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ phone, token: code.trim(), type: "sms" });
  if (error) return authFailure(error);
  return claim(supabase, slug.data, profile.data);
}

/** For a guest already signed in with their phone: join this restaurant. */
export async function joinRestaurantAction(
  slugInput: string,
  profileInput: z.input<typeof profileSchema>,
): Promise<ActionResult<ClaimResult>> {
  const slug = slugSchema.safeParse(slugInput);
  const profile = profileSchema.safeParse(profileInput);
  if (!slug.success || !profile.success) return fail("Please check your details.");
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return fail("Sign in with your phone number first.");
  return claim(supabase, slug.data, profile.data);
}

export type CustomerStatus = {
  member: boolean;
  /** The phone this device is signed in with, if any. */
  phone: string | null;
  welcome: WelcomeCredit | null;
  loyaltyEnabled: boolean;
};

/** For the guest-page invite: is this device already a member here, and what does joining give? */
export async function customerStatusAction(slugInput: string): Promise<CustomerStatus | null> {
  const slug = slugSchema.safeParse(slugInput);
  if (!slug.success) return null;
  const { data: restaurant } = await getSupabaseAdminClient().rpc("customer_restaurant", { p_restaurant_slug: slug.data });
  if (!restaurant) return null;
  const r = restaurant as unknown as CustomerRestaurant;
  const status: CustomerStatus = { member: false, phone: null, welcome: r.welcome_credit, loyaltyEnabled: r.loyalty_enabled };

  const supabase = await getSupabaseServerClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return status;
  const phone = claims.claims.phone ? `+${String(claims.claims.phone).replace(/\D/g, "")}` : null;
  const { data } = await supabase.rpc("customer_account", { p_restaurant_slug: slug.data });
  return { ...status, phone, member: Boolean((data as { customer: unknown } | null)?.customer) };
}

export async function setMarketingConsentAction(slugInput: string, consent: boolean): Promise<ActionResult> {
  const slug = slugSchema.safeParse(slugInput);
  if (!slug.success) return fail("Unknown restaurant.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("set_customer_marketing_consent", { p_restaurant_slug: slug.data, p_consent: consent });
  if (error) return fail("Could not save your choice. Please try again.");
  return ok(null, consent ? "You'll get offers from us." : "You won't get offer messages.");
}

export async function customerSignOutAction(): Promise<ActionResult> {
  const supabase = await getSupabaseServerClient();
  await supabase.auth.signOut();
  return ok(null, "Signed out.");
}

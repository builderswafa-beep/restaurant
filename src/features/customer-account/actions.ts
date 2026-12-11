"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { fail, ok, safeNextPath, type ActionResult } from "@/lib/actions";
import { publicEnv } from "@/lib/env";
import { passwordSchema } from "@/lib/validation/auth";
import { describeOrderError } from "@/lib/order-errors";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { allow, readGuestHash, sha256 } from "@/features/guest/guest-api";
import { signedInContact } from "./contact";
import { normalizePhone } from "./phone";
import type { CustomerRestaurant, ScratchCardState, WelcomeCredit } from "./types";

const slugSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/);
const emailSchema = z.email().max(254);
const profileSchema = z.object({
  fullName: z.string().trim().max(120).optional(),
  marketingConsent: z.boolean(),
});

export type ClaimResult = {
  creditGranted: boolean;
  creditAmountMinor: number | null;
  creditExpiresAt: string | null;
};

type Contact = { kind: "phone"; value: string } | { kind: "email"; value: string };

/** A mobile number or an email address, as the guest typed it. */
function parseContact(input: string): Contact | null {
  const trimmed = input.trim();
  if (trimmed.includes("@")) {
    const email = emailSchema.safeParse(trimmed.toLowerCase());
    return email.success ? { kind: "email", value: email.data } : null;
  }
  const phone = normalizePhone(trimmed);
  return phone ? { kind: "phone", value: phone } : null;
}

async function clientKey(): Promise<string> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  return sha256(ip).slice(0, 32);
}

async function appOrigin(): Promise<string> {
  const configured = publicEnv().NEXT_PUBLIC_APP_URL;
  if (process.env.NODE_ENV === "production") return configured;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "http";
  return host ? `${proto}://${host}` : configured;
}

function authFailure(error: { code?: string; message?: string; status?: number }, kind: Contact["kind"]): ActionResult<never> {
  const code = error.code ?? "";
  if (code === "phone_provider_disabled" || code === "email_provider_disabled" || /provider/i.test(error.message ?? "")) {
    return fail(
      kind === "phone"
        ? "Phone sign-in isn't switched on yet. Try your email instead, or ask the staff."
        : "Email sign-in isn't switched on yet. Try your mobile number instead, or ask the staff.",
    );
  }
  if (code === "otp_expired" || code === "invalid_credentials" || /token|otp/i.test(error.message ?? "")) {
    return fail("That code is wrong or has expired. Check it or send a new one.");
  }
  if (code === "over_email_send_rate_limit") return fail("Too many emails sent. Please wait a little and try again.");
  if (code === "over_sms_send_rate_limit" || code === "over_request_rate_limit" || error.status === 429) {
    return fail("Too many attempts. Please wait a minute and try again.");
  }
  if (code === "sms_send_failed") return fail("We couldn't send the SMS. Check the number and try again.");
  if (code === "email_address_invalid") return fail("That email address can't receive mail. Check it and try again.");
  console.error("customer auth error", code, error.message);
  return fail("Something went wrong. Please try again.");
}

/**
 * Step 1: send a one-time code by SMS or email. The email also has a sign-in link
 * that comes back to `nextPath`.
 */
export async function sendCustomerOtpAction(
  contactInput: string,
  nextPath = "/me",
): Promise<ActionResult<{ contact: string; kind: Contact["kind"] }>> {
  const contact = parseContact(contactInput);
  if (!contact) return fail("Enter a valid mobile number or email address.");
  if (
    !(await allow(`cust-otp:${sha256(contact.value).slice(0, 32)}`, 3, 600)) ||
    !(await allow(`cust-otp-ip:${await clientKey()}`, 10, 600))
  ) {
    return fail("Too many codes requested. Please wait a few minutes.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } =
    contact.kind === "phone"
      ? await supabase.auth.signInWithOtp({ phone: contact.value, options: { shouldCreateUser: true } })
      : await supabase.auth.signInWithOtp({
          email: contact.value,
          options: {
            shouldCreateUser: true,
            emailRedirectTo: `${await appOrigin()}/auth/callback?next=${encodeURIComponent(safeNextPath(nextPath, "/me"))}`,
          },
        });
  if (error) return authFailure(error, contact.kind);
  return ok({ contact: contact.value, kind: contact.kind }, "Code sent.");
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

/**
 * Step 2: check the code and sign in. With a restaurant, also join it (linking the
 * visit just paid for); without one (the /me page) only sign in.
 */
export async function verifyCustomerOtpAction(
  slugInput: string | null,
  contactInput: string,
  code: string,
  profileInput: z.input<typeof profileSchema>,
): Promise<ActionResult<ClaimResult | null>> {
  const slug = slugInput === null ? null : slugSchema.safeParse(slugInput);
  const contact = parseContact(contactInput);
  const profile = profileSchema.safeParse(profileInput);
  if ((slug && !slug.success) || !contact || !profile.success) return fail("Please check your details.");
  if (!/^[0-9]{4,10}$/.test(code.trim())) return fail("Enter the code we sent you.");
  if (!(await allow(`cust-verify:${sha256(contact.value).slice(0, 32)}`, 6, 600))) {
    return fail("Too many attempts. Please wait a few minutes.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } =
    contact.kind === "phone"
      ? await supabase.auth.verifyOtp({ phone: contact.value, token: code.trim(), type: "sms" })
      : await supabase.auth.verifyOtp({ email: contact.value, token: code.trim(), type: "email" });
  if (error) return authFailure(error, contact.kind);
  if (!slug) return ok(null);
  return claim(supabase, slug.data!, profile.data);
}

/**
 * Sign in with a mobile number or email and the password the customer set. With a
 * restaurant, also join it (same as after a code).
 */
export async function passwordSignInAction(
  slugInput: string | null,
  contactInput: string,
  password: string,
  profileInput: z.input<typeof profileSchema>,
): Promise<ActionResult<ClaimResult | null>> {
  const slug = slugInput === null ? null : slugSchema.safeParse(slugInput);
  const contact = parseContact(contactInput);
  const profile = profileSchema.safeParse(profileInput);
  if ((slug && !slug.success) || !contact || !profile.success) return fail("Please check your details.");
  if (!password || password.length > 128) return fail("Enter your password.");
  if (
    !(await allow(`cust-pw:${sha256(contact.value).slice(0, 32)}`, 8, 600)) ||
    !(await allow(`cust-pw-ip:${await clientKey()}`, 30, 600))
  ) {
    return fail("Too many attempts. Please wait a few minutes or sign in with a code.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } =
    contact.kind === "phone"
      ? await supabase.auth.signInWithPassword({ phone: contact.value, password })
      : await supabase.auth.signInWithPassword({ email: contact.value, password });
  if (error) {
    if (error.code === "invalid_credentials" || error.status === 400) {
      return fail("That password doesn't match. Sign in with a code instead, then set a password in your account.");
    }
    return authFailure(error, contact.kind);
  }
  if (!slug) return ok(null);
  return claim(supabase, slug.data!, profile.data);
}

/** A signed-in customer creates or changes their password, so next time they can skip the code. */
export async function setCustomerPasswordAction(password: string, confirm: string): Promise<ActionResult> {
  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Choose a stronger password.");
  if (password !== confirm) return fail("The two passwords don't match.");
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub || !signedInContact(data.claims)) return fail("Sign in to your customer account first.");
  const { error } = await supabase.auth.updateUser({ password: parsed.data });
  if (error) {
    if (error.code === "reauthentication_needed" || error.code === "session_expired") {
      return fail("For your safety, sign out and sign in again with a code, then set your password.");
    }
    if (error.code === "same_password") return fail("That's already your password.");
    if (error.code === "weak_password") return fail("Choose a stronger password: at least 10 characters with letters and numbers.");
    console.error("customer password error", error.code, error.message);
    return fail("Could not save your password. Please try again.");
  }
  return ok(null, "Password saved. Next time you can sign in with it instead of a code.");
}

/** For a customer already signed in on this device: join this restaurant. */
export async function joinRestaurantAction(
  slugInput: string,
  profileInput: z.input<typeof profileSchema>,
): Promise<ActionResult<ClaimResult>> {
  const slug = slugSchema.safeParse(slugInput);
  const profile = profileSchema.safeParse(profileInput);
  if (!slug.success || !profile.success) return fail("Please check your details.");
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return fail("Sign in with your mobile number or email first.");
  return claim(supabase, slug.data, profile.data);
}

export type CustomerStatus = {
  member: boolean;
  /** The phone or email this device is signed in with, if any. */
  signedInAs: string | null;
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
  const status: CustomerStatus = { member: false, signedInAs: null, welcome: r.welcome_credit, loyaltyEnabled: r.loyalty_enabled };

  const supabase = await getSupabaseServerClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return status;
  const { data } = await supabase.rpc("customer_account", { p_restaurant_slug: slug.data });
  return {
    ...status,
    signedInAs: signedInContact(claims.claims),
    member: Boolean((data as { customer: unknown } | null)?.customer),
  };
}

export type ProfileInput = {
  fullName: string;
  birthday: string;
  city: string;
  email: string;
  phone: string;
  birthdayOffers: boolean;
};

/** The customer edits their own profile at one restaurant. */
export async function updateCustomerProfileAction(slugInput: string, input: ProfileInput): Promise<ActionResult> {
  const slug = slugSchema.safeParse(slugInput);
  if (!slug.success) return fail("Unknown restaurant.");
  if (input.fullName.trim().length > 120) return fail("Your name is too long.");
  if (input.city.trim().length > 80) return fail("The city name is too long.");
  if (input.birthday && !/^\d{4}-\d{2}-\d{2}$/.test(input.birthday)) return fail("Enter a valid date of birth.");
  const email = input.email.trim().toLowerCase();
  if (email && !emailSchema.safeParse(email).success) return fail("Enter a valid email address.");
  const phone = input.phone.trim() ? normalizePhone(input.phone) : null;
  if (input.phone.trim() && !phone) return fail("Enter a valid mobile number.");

  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("update_customer_profile", {
    p_restaurant_slug: slug.data,
    p_full_name: input.fullName.trim(),
    p_birthday: (input.birthday || null) as string,
    p_city: input.city.trim(),
    p_email: email,
    p_phone: phone ?? "",
    p_birthday_offers: input.birthdayOffers,
  });
  if (error) {
    if (error.message === "invalid_request") return fail("Please check your details. The date of birth can't be in the future.");
    if (error.message === "not_found") return fail("Join this restaurant first.");
    return fail(describeOrderError(error) ?? "Could not save your profile. Please try again.");
  }
  return ok(null, "Profile saved.");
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

export type ScratchPillResult = ScratchCardState & {
  round: number;
  newly_scratched: boolean;
  points_awarded: number;
  loyalty_points: number;
};

/** Scratch one unlocked circle on the member's current card; the server adds the owner's points once. */
export async function scratchLoyaltyPillAction(
  slugInput: string,
  round: number,
): Promise<ActionResult<ScratchPillResult>> {
  const slug = slugSchema.safeParse(slugInput);
  if (!slug.success || !Number.isInteger(round) || round < 1 || round > 5) {
    return fail("Invalid scratch pill.");
  }
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("scratch_loyalty_pill", {
    p_restaurant_slug: slug.data,
    p_round: round,
  });
  if (error || !data) {
    if (error?.message === "not_found") return fail("Join this restaurant first.");
    if (error?.message === "scratch_card_off") return fail("The scratch card isn't available right now.");
    return fail(describeOrderError(error) ?? "Could not scratch this pill right now. Please try again.");
  }
  const res = data as unknown as ScratchPillResult;
  return ok(
    res,
    res.newly_scratched
      ? `+${res.points_awarded} points added to your loyalty balance!`
      : "Already scratched.",
  );
}

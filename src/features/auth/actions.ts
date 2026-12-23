"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { fail, fromZodError, ok, safeNextPath, type ActionResult } from "@/lib/actions";
import { publicEnv } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { STAFF_RESTAURANT_COOKIE, STAFF_RESTAURANT_COOKIE_MAX_AGE } from "@/features/staff/staff-device";
import {
  STAFF_EMAIL_SUFFIX, staffLoginEmail, staffSignInSchema, type StaffSignInInput,
} from "@/features/staff/staff-login";
import { twoStepPath, verifiedDevices } from "./two-step";
import {
  forgotPasswordSchema,
  signInSchema,
  signUpSchema,
  updatePasswordSchema,
  type ForgotPasswordInput,
  type SignInInput,
  type SignUpInput,
  type UpdatePasswordInput,
} from "@/lib/validation/auth";

async function appOrigin(): Promise<string> {
  const configured = publicEnv().NEXT_PUBLIC_APP_URL;
  if (process.env.NODE_ENV === "production") return configured;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "http";
  return host ? `${proto}://${host}` : configured;
}

export async function signInAction(input: SignInInput): Promise<ActionResult> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });
  if (error) {
    // Same message for unknown email and wrong password (no account enumeration).
    if (error.code === "email_not_confirmed") return fail("Please confirm your email address first.");
    if (error.code === "over_request_rate_limit" || error.status === 429) {
      return fail("Too many sign-in attempts. Wait 5 minutes and try again.");
    }
    if (error.code === "user_banned") return fail("This account is suspended.");
    if (error.code !== "invalid_credentials") {
      console.error("signIn failed", { code: error.code, status: error.status });
      return fail("Sign-in is unavailable right now. Please try again shortly.");
    }
    return fail("Incorrect email or password.");
  }
  const next = safeNextPath(parsed.data.next);
  if (verifiedDevices(data.user.factors).length > 0) redirect(twoStepPath(next));
  await supabase.rpc("accept_staff_invitations");
  redirect(next);
}

export async function signUpAction(input: SignUpInput): Promise<ActionResult<{ needsConfirmation: boolean }>> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${await appOrigin()}/auth/callback?next=/dashboard`,
    },
  });
  if (error) {
    if (error.code === "weak_password") return fail("Choose a stronger password.");
    // Supabase's built-in email service only sends to members of the Supabase team and
    // only a few emails an hour; production needs custom SMTP (DEPLOYMENT.md §3).
    // "Error sending confirmation email" (unexpected_failure, 500) means the SMTP provider
    // refused the email, e.g. an unverified sender domain in Resend.
    if (
      error.code === "email_address_not_authorized" ||
      error.code === "over_email_send_rate_limit" ||
      /sending .*email/i.test(error.message)
    ) {
      return fail("We couldn't send the confirmation email right now. Please try again later or contact support.");
    }
    if (error.code === "user_already_exists" || error.code === "email_exists") {
      return fail("An account with this email already exists. Sign in instead.");
    }
    if (error.code === "signup_disabled") return fail("New sign-ups are turned off.");
    console.error("signUp failed", { code: error.code, status: error.status });
    return fail("We couldn't create the account. Please try again.");
  }
  if (data.session) {
    await supabase.rpc("accept_staff_invitations");
    redirect("/dashboard");
  }
  return ok({ needsConfirmation: true }, "Check your inbox to confirm your email address.");
}

export async function requestPasswordResetAction(input: ForgotPasswordInput): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const supabase = await getSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${await appOrigin()}/auth/callback?next=/account/password`,
  });
  // Always succeed: do not reveal whether the email exists.
  return ok(null, "If an account exists for that email, a reset link is on its way.");
}

export async function updatePasswordAction(input: UpdatePasswordInput): Promise<ActionResult> {
  const parsed = updatePasswordSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error?.code === "insufficient_aal") redirect(twoStepPath("/account/password"));
  if (error) return fail(error.code === "same_password" ? "Choose a password you haven't used." : "Could not update the password.");
  return ok(null, "Password updated.");
}

export async function signOutAction(): Promise<void> {
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  await supabase.auth.signOut();
  // Username staff go back to their restaurant's staff sign-in (remembered on this device).
  redirect(data.user?.email?.endsWith(STAFF_EMAIL_SUFFIX) ? "/staff-login" : "/login");
}

/**
 * Staff sign-in with the username and password the owner set. The restaurant
 * code (its slug) picks the restaurant, so usernames only need to be unique there.
 */
export async function staffSignInAction(input: StaffSignInInput): Promise<ActionResult> {
  const parsed = staffSignInSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { restaurant: code, username, password } = parsed.data;
  const wrong = fail("Incorrect username or password.");

  // Only the id is read, to build the account's sign-in address.
  let restaurant: { id: string; slug: string } | null = null;
  try {
    const { data } = await getSupabaseAdminClient().from("restaurants").select("id, slug").eq("slug", code).maybeSingle();
    restaurant = data;
  } catch {
    return fail("Staff sign-in is unavailable right now. Please try again shortly.");
  }
  if (!restaurant) return fail("Check the restaurant code.", { restaurant: ["Unknown restaurant"] });

  const supabase = await getSupabaseServerClient();
  const { data: signedIn, error } = await supabase.auth.signInWithPassword({
    email: staffLoginEmail(restaurant.id, username),
    password,
  });
  if (error || !signedIn.user) {
    if (error?.code === "over_request_rate_limit" || error?.status === 429) {
      return fail("Too many sign-in attempts. Wait 5 minutes and try again.");
    }
    if (error?.code === "user_banned") return fail("This account is suspended.");
    if (error && error.code !== "invalid_credentials") {
      console.error("staffSignIn failed", { code: error.code, status: error.status });
      return fail("Sign-in is unavailable right now. Please try again shortly.");
    }
    return wrong;
  }

  // A switched-off login must not stay signed in.
  const { data: membership } = await supabase
    .from("staff_memberships")
    .select("id")
    .eq("restaurant_id", restaurant.id)
    .eq("user_id", signedIn.user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (!membership) {
    await supabase.auth.signOut();
    return fail("This login is switched off. Ask your manager.");
  }
  (await cookies()).set(STAFF_RESTAURANT_COOKIE, restaurant.slug, {
    path: "/", maxAge: STAFF_RESTAURANT_COOKIE_MAX_AGE, sameSite: "lax", httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  });
  redirect(`/dashboard/${restaurant.slug}`);
}

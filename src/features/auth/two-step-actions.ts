"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { fail, ok, safeNextPath, type ActionResult } from "@/lib/actions";
import { getCurrentUser, isPlatformAdmin, requireUser } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { allow } from "@/features/guest/guest-api";
import { MAX_TWO_STEP_DEVICES, deviceNameSchema, twoStepCodeSchema, verifiedDevices } from "./two-step";

const TOO_MANY = "Too many attempts. Please wait a few minutes and try again.";
const WRONG_CODE = "That code didn't match. Wait for a new one in your app and try again.";
const UNAVAILABLE = "Two-step login is unavailable right now. Please try again shortly.";

type AuthLikeError = { code?: string; status?: number; message: string };

function codeFailure(error: AuthLikeError): ActionResult<never> {
  if (error.code === "mfa_verification_failed" || error.code === "mfa_challenge_expired") return fail(WRONG_CODE);
  if (error.code === "over_request_rate_limit" || error.status === 429) return fail(TOO_MANY);
  console.error("[two-step] verify failed", { code: error.code, status: error.status });
  return fail(UNAVAILABLE);
}

/** Second step of signing in: a code from any of the account's devices. */
export async function verifyTwoStepAction(codeInput: string, next?: string): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const target = safeNextPath(next);
  if (user.secondStepDone) redirect(target);
  const code = twoStepCodeSchema.safeParse(codeInput);
  if (!code.success) return fail(code.error.issues[0].message);
  if (!(await allow(`two-step:${user.id}`, 10, 600))) return fail(TOO_MANY);

  const supabase = await getSupabaseServerClient();
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) return codeFailure(listError);
  const devices = verifiedDevices(factors.all);
  if (devices.length === 0) {
    // The devices were removed elsewhere: reload the session so it stops asking.
    await supabase.auth.refreshSession();
    redirect(target);
  }
  let failure: ActionResult<never> = fail(WRONG_CODE);
  for (const device of devices) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: device.id, code: code.data });
    if (!error) {
      await supabase.rpc("accept_staff_invitations");
      redirect(target);
    }
    failure = codeFailure(error);
    if (error.code !== "mfa_verification_failed") break;
  }
  return failure;
}

async function adminAccount() {
  // requireUser already sends an account with a device through the second step.
  const user = await requireUser("/account/two-step");
  return (await isPlatformAdmin()) ? user : null;
}

export type TwoStepSetup = { factorId: string; qr: string; secret: string };

/** Starts adding a device. Nothing changes for sign-in until its first code is confirmed. */
export async function startTwoStepSetupAction(nameInput: string): Promise<ActionResult<TwoStepSetup>> {
  const user = await adminAccount();
  if (!user) return fail("Two-step login is for platform admin accounts.");
  const name = deviceNameSchema.safeParse(nameInput);
  if (!name.success) return fail(name.error.issues[0].message);
  if (!(await allow(`two-step-setup:${user.id}`, 10, 600))) return fail(TOO_MANY);

  const supabase = await getSupabaseServerClient();
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) return fail(UNAVAILABLE);
  const devices = verifiedDevices(factors.all);
  if (devices.length >= MAX_TWO_STEP_DEVICES) return fail(`You can have up to ${MAX_TWO_STEP_DEVICES} devices. Remove one first.`);
  if (devices.some((d) => d.name.toLowerCase() === name.data.toLowerCase())) return fail("You already have a device with this name.");
  // Clear setups that were started but never finished.
  for (const f of factors.all.filter((f) => f.factor_type === "totp" && f.status === "unverified")) {
    await supabase.auth.mfa.unenroll({ factorId: f.id });
  }

  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: name.data, issuer: "Dinezoq" });
  if (error) {
    if (error.code === "mfa_totp_enroll_not_enabled") {
      return fail("Two-step login is switched off in Supabase. Turn on authenticator apps under Authentication → Multi-Factor.");
    }
    console.error("[two-step] enroll failed", { code: error.code, status: error.status });
    return fail(UNAVAILABLE);
  }
  const qr = await QRCode.toDataURL(data.totp.uri, { errorCorrectionLevel: "M", margin: 1, width: 440 });
  return ok({ factorId: data.id, qr, secret: data.totp.secret });
}

/** Finishes adding a device: its first code proves the app is set up correctly. */
export async function confirmTwoStepSetupAction(factorId: string, codeInput: string): Promise<ActionResult> {
  const user = await adminAccount();
  if (!user) return fail("Two-step login is for platform admin accounts.");
  const code = twoStepCodeSchema.safeParse(codeInput);
  if (!code.success) return fail(code.error.issues[0].message);
  if (!(await allow(`two-step:${user.id}`, 10, 600))) return fail(TOO_MANY);
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.data });
  if (error) {
    if (error.code === "mfa_factor_not_found") return fail("This setup has expired. Start again.");
    return codeFailure(error);
  }
  refresh();
  return ok(null, "Two-step login is on for this device.");
}

/** Removes a device. The last one stays, so the account is never left with only a password. */
export async function removeTwoStepDeviceAction(factorId: string): Promise<ActionResult> {
  const user = await adminAccount();
  if (!user?.secondStepDone) return fail("Sign in with a code first.");
  const supabase = await getSupabaseServerClient();
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) return fail(UNAVAILABLE);
  const devices = verifiedDevices(factors.all);
  if (!devices.some((d) => d.id === factorId)) return fail("Device not found.");
  if (devices.length === 1) return fail("Add another device before removing this one.");
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) {
    console.error("[two-step] remove failed", { code: error.code, status: error.status });
    return fail(UNAVAILABLE);
  }
  refresh();
  return ok(null, "Device removed.");
}

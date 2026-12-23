"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, fromZodError, ok, type ActionResult } from "@/lib/actions";
import { isPermission } from "@/lib/auth/permissions";
import { getStaffContext, type StaffContext } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  createStaffLoginSchema,
  isStaffLoginAccount,
  resetStaffPasswordSchema,
  staffLoginEmail,
  type CreateStaffLoginInput,
  type ResetStaffPasswordInput,
} from "./staff-login";
import {
  inviteStaffSchema,
  updateMembershipSchema,
  type InviteStaffInput,
  type UpdateMembershipInput,
} from "@/lib/validation/restaurant";

const NO_PERMISSION = "You don't have permission to manage staff.";
const INVITE_TTL_DAYS = 14;
const idSchema = z.uuid();

type Supabase = Awaited<ReturnType<typeof getSupabaseServerClient>>;

/** Validates that role and branch belong to this restaurant and that the caller may assign them. */
async function checkAssignment(
  supabase: Supabase,
  ctx: StaffContext,
  roleId: string,
  branchId: string | null,
): Promise<ActionResult<never> | null> {
  if (branchId && !ctx.branches.some((b) => b.id === branchId)) {
    return fail("Choose a branch of this restaurant.", { branchId: ["Unknown branch"] });
  }
  if (!ctx.can("staff.manage", branchId)) return fail(NO_PERMISSION);

  const { data: role } = await supabase
    .from("roles")
    .select("id, is_owner")
    .eq("id", roleId)
    .eq("restaurant_id", ctx.restaurant.id)
    .maybeSingle();
  if (!role) return fail("Choose a role of this restaurant.", { roleId: ["Unknown role"] });
  if (role.is_owner && !ctx.isOwner) {
    return fail("Only the restaurant owner can grant the owner role.", { roleId: ["Owner role is locked"] });
  }
  return null;
}

/** Sends a Supabase invitation email when a service key is configured. */
async function sendInviteEmail(email: string, displayName: string): Promise<"sent" | "existing_user" | "not_configured" | "failed"> {
  let admin;
  try {
    admin = getSupabaseAdminClient();
  } catch {
    return "not_configured";
  }
  const { error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: displayName },
    redirectTo: `${publicEnv().NEXT_PUBLIC_APP_URL}/auth/callback?next=/account/password`,
  });
  if (!error) return "sent";
  if (error.code === "email_exists" || error.status === 422) return "existing_user";
  console.error("[staff] invite email failed", { code: error.code, status: error.status });
  return "failed";
}

export async function inviteStaffAction(slug: string, input: InviteStaffInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const parsed = inviteStaffSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  const supabase = await getSupabaseServerClient();
  const problem = await checkAssignment(supabase, ctx, v.roleId, v.branchId);
  if (problem) return problem;

  const { error } = await supabase.from("staff_memberships").insert({
    restaurant_id: ctx.restaurant.id,
    invited_email: v.email,
    display_name: v.displayName,
    role_id: v.roleId,
    branch_id: v.branchId,
    status: "invited",
    invited_by: ctx.user.id,
    invite_expires_at: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000).toISOString(),
  });
  if (error) {
    if (error.code === "23505") return fail("This email already has a pending invitation.", { email: ["Already invited"] });
    return fail(describeDbError(error, "Could not create the invitation."));
  }

  const delivery = await sendInviteEmail(v.email, v.displayName);
  refresh();
  switch (delivery) {
    case "sent":
      return ok(null, `Invitation emailed to ${v.email}.`);
    case "existing_user":
      return ok(null, `${v.email} already has a Dinezoq account. They get access the next time they sign in.`);
    case "not_configured":
      return ok(null, `Invitation saved. Email sending isn't configured, so ask ${v.email} to sign up with this address.`);
    default:
      return ok(null, `Invitation saved, but the email could not be sent. Ask ${v.email} to sign up with this address.`);
  }
}

async function loadMembership(supabase: Supabase, ctx: StaffContext, membershipId: string) {
  if (!idSchema.safeParse(membershipId).success) return null;
  const { data } = await supabase
    .from("staff_memberships")
    .select("id, user_id, status, branch_id, role_id, login_username")
    .eq("id", membershipId)
    .eq("restaurant_id", ctx.restaurant.id)
    .maybeSingle();
  return data;
}

export async function updateMembershipAction(
  slug: string,
  membershipId: string,
  input: UpdateMembershipInput,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const parsed = updateMembershipSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const supabase = await getSupabaseServerClient();

  const membership = await loadMembership(supabase, ctx, membershipId);
  if (!membership) return fail("Staff member not found.");
  if (membership.user_id === ctx.user.id) return fail("You can't change your own role or branch.");
  if (!ctx.can("staff.manage", membership.branch_id)) return fail(NO_PERMISSION);
  const problem = await checkAssignment(supabase, ctx, parsed.data.roleId, parsed.data.branchId);
  if (problem) return problem;

  const { data, error } = await supabase
    .from("staff_memberships")
    .update({ role_id: parsed.data.roleId, branch_id: parsed.data.branchId })
    .eq("id", membership.id)
    .select("id");
  if (error) {
    if (error.code === "23505") return fail("This person already has a membership for that branch.");
    return fail(describeDbError(error, "Could not update the staff member."));
  }
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, "Staff member updated.");
}

export async function setMembershipStatusAction(
  slug: string,
  membershipId: string,
  status: "active" | "deactivated",
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const supabase = await getSupabaseServerClient();
  const membership = await loadMembership(supabase, ctx, membershipId);
  if (!membership) return fail("Staff member not found.");
  if (membership.user_id === ctx.user.id) return fail("You can't deactivate yourself.");
  if (!ctx.can("staff.manage", membership.branch_id)) return fail(NO_PERMISSION);
  if (status === "active" && !membership.user_id) return fail("This person hasn't accepted their invitation yet.");
  if (membership.status === "invited") return fail("Revoke the pending invitation instead.");

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("staff_memberships")
    .update(status === "active" ? { status, activated_at: now, deactivated_at: null } : { status, deactivated_at: now })
    .eq("id", membership.id)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not change the staff member's status."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, status === "active" ? "Access restored." : "Access removed. They are signed out of this restaurant immediately.");
}

export async function revokeInvitationAction(slug: string, membershipId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const supabase = await getSupabaseServerClient();
  const membership = await loadMembership(supabase, ctx, membershipId);
  if (!membership || membership.status !== "invited") return fail("Invitation not found.");
  if (!ctx.can("staff.manage", membership.branch_id)) return fail(NO_PERMISSION);

  const { data, error } = await supabase.from("staff_memberships").delete().eq("id", membership.id).eq("status", "invited").select("id");
  if (error) return fail(describeDbError(error, "Could not revoke the invitation."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, "Invitation revoked.");
}

export async function setRolePermissionAction(
  slug: string,
  roleId: string,
  permissionKey: string,
  granted: boolean,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("roles.manage")) return fail("You don't have permission to change roles.");
  if (!idSchema.safeParse(roleId).success || !isPermission(permissionKey)) return fail("Unknown role or permission.");

  const supabase = await getSupabaseServerClient();
  const { data: role } = await supabase
    .from("roles")
    .select("id, is_owner")
    .eq("id", roleId)
    .eq("restaurant_id", ctx.restaurant.id)
    .maybeSingle();
  if (!role) return fail("Unknown role.");
  if (role.is_owner) return fail("The owner role always has every permission.");

  const { error } = granted
    ? await supabase.from("role_permissions").upsert({ role_id: roleId, permission_key: permissionKey }, { ignoreDuplicates: true })
    : await supabase.from("role_permissions").delete().eq("role_id", roleId).eq("permission_key", permissionKey);
  if (error) return fail(describeDbError(error, "Could not update the role."));
  refresh();
  return ok(null);
}

// --- Username accounts (created by the owner, no email) -------------------------

function adminOrNull() {
  try {
    return getSupabaseAdminClient();
  } catch {
    return null;
  }
}
const ADMIN_MISSING = "Staff logins need the server key (SUPABASE_SECRET_KEY) to be configured.";

/** Creates a sign-in account with a username and password, already active. */
export async function createStaffLoginAction(slug: string, input: CreateStaffLoginInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const parsed = createStaffLoginSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  const supabase = await getSupabaseServerClient();
  const problem = await checkAssignment(supabase, ctx, v.roleId, v.branchId);
  if (problem) return problem;
  const admin = adminOrNull();
  if (!admin) return fail(ADMIN_MISSING);

  const taken = { username: ["This username is already used in your restaurant"] };
  const { data: existing } = await supabase
    .from("staff_memberships")
    .select("id")
    .eq("restaurant_id", ctx.restaurant.id)
    .eq("login_username", v.username)
    .maybeSingle();
  if (existing) return fail("Choose another username.", taken);

  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: staffLoginEmail(ctx.restaurant.id, v.username),
    password: v.password,
    email_confirm: true,
    user_metadata: { full_name: v.displayName, staff_username: v.username },
  });
  if (authError || !created.user) {
    if (authError?.code === "email_exists" || authError?.status === 422) return fail("Choose another username.", taken);
    if (authError?.code === "weak_password") return fail("Choose a stronger password.", { password: ["Too weak"] });
    console.error("[staff] create login failed", { code: authError?.code, status: authError?.status });
    return fail("Could not create the login. Please try again.");
  }

  // The membership goes through RLS as the signed-in manager.
  const now = new Date().toISOString();
  const { error } = await supabase.from("staff_memberships").insert({
    restaurant_id: ctx.restaurant.id,
    user_id: created.user.id,
    display_name: v.displayName,
    login_username: v.username,
    role_id: v.roleId,
    branch_id: v.branchId,
    status: "active",
    invited_by: ctx.user.id,
    activated_at: now,
  });
  if (error) {
    await admin.auth.admin.deleteUser(created.user.id); // undo: no orphan logins
    if (error.code === "23505") return fail("Choose another username.", taken);
    return fail(describeDbError(error, "Could not add the staff member."));
  }
  refresh();
  return ok(null, `Login created. ${v.displayName} signs in with the username "${v.username}".`);
}

/** Loads a username account the caller may manage (never email accounts, never yourself). */
type StaffLogin = { id: string; user_id: string; login_username: string; branch_id: string | null };
async function loadStaffLogin(
  ctx: StaffContext,
  membershipId: string,
): Promise<{ ok: false; error: ActionResult } | { ok: true; membership: StaffLogin }> {
  const supabase = await getSupabaseServerClient();
  const membership = await loadMembership(supabase, ctx, membershipId);
  if (!membership?.login_username || !membership.user_id) return { ok: false, error: fail("Staff login not found.") };
  if (membership.user_id === ctx.user.id) return { ok: false, error: fail("Change your own password from your account menu.") };
  if (!ctx.can("staff.manage", membership.branch_id)) return { ok: false, error: fail(NO_PERMISSION) };
  const { data: role } = await supabase.from("roles").select("is_owner").eq("id", membership.role_id).maybeSingle();
  if (role?.is_owner && !ctx.isOwner) return { ok: false, error: fail("Only the restaurant owner can change an owner's login.") };
  // The username column alone is not proof: only touch the account created for this username here.
  const admin = adminOrNull();
  if (!admin) return { ok: false, error: fail(ADMIN_MISSING) };
  const { data: account, error: accountError } = await admin.auth.admin.getUserById(membership.user_id);
  if (accountError || !isStaffLoginAccount(account.user?.email, ctx.restaurant.id, membership.login_username)) {
    return { ok: false, error: fail("Staff login not found.") };
  }
  return {
    ok: true,
    membership: { id: membership.id, user_id: membership.user_id, login_username: membership.login_username, branch_id: membership.branch_id },
  };
}

export async function resetStaffPasswordAction(
  slug: string,
  membershipId: string,
  input: ResetStaffPasswordInput,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const parsed = resetStaffPasswordSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const found = await loadStaffLogin(ctx, membershipId);
  if (!found.ok) return found.error;
  const admin = adminOrNull();
  if (!admin) return fail(ADMIN_MISSING);

  const { error } = await admin.auth.admin.updateUserById(found.membership.user_id, { password: parsed.data.password });
  if (error) {
    if (error.code === "weak_password") return fail("Choose a stronger password.", { password: ["Too weak"] });
    console.error("[staff] reset password failed", { code: error.code, status: error.status });
    return fail("Could not change the password. Please try again.");
  }
  return ok(null, `Password changed for "${found.membership.login_username}".`);
}

/** Deletes a username login and its access to this restaurant. */
export async function deleteStaffLoginAction(slug: string, membershipId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const found = await loadStaffLogin(ctx, membershipId);
  if (!found.ok) return found.error;
  const admin = adminOrNull();
  if (!admin) return fail(ADMIN_MISSING);

  // Remove the membership first (RLS-checked), then the account if nothing else uses it.
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.from("staff_memberships").delete().eq("id", found.membership.id).select("id");
  if (error) return fail(describeDbError(error, "Could not remove the staff member."));
  if (!data?.length) return fail(NO_PERMISSION);
  const { count } = await admin
    .from("staff_memberships")
    .select("id", { count: "exact", head: true })
    .eq("user_id", found.membership.user_id);
  if (!count) await admin.auth.admin.deleteUser(found.membership.user_id);
  refresh();
  return ok(null, `Login "${found.membership.login_username}" deleted.`);
}

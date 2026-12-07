"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, fromZodError, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { branchSchema, type BranchInput } from "@/lib/validation/restaurant";

const NO_PERMISSION = "You don't have permission to manage branches.";
const idSchema = z.uuid();
const blankToNull = (value: string | undefined) => (value && value.length > 0 ? value : null);

function toRow(v: BranchInput) {
  return {
    name: v.name,
    code: v.code,
    address_line1: blankToNull(v.addressLine1),
    city: blankToNull(v.city),
    state: blankToNull(v.state),
    postal_code: blankToNull(v.postalCode),
    phone: blankToNull(v.phone),
    tax_registration_id: blankToNull(v.taxRegistrationId),
  };
}

function branchError(error: { code?: string; message: string; hint?: string | null }): ActionResult<never> {
  if (error.code === "23505") return fail("That branch code is already used.", { code: ["Already used by another branch"] });
  return fail(describeDbError(error, "Could not save the branch."));
}

export async function createBranchAction(slug: string, input: BranchInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("branches.manage")) return fail(NO_PERMISSION);
  const parsed = branchSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("branches").insert({ restaurant_id: ctx.restaurant.id, ...toRow(parsed.data) });
  if (error) return branchError(error);
  refresh();
  return ok(null, `Branch “${parsed.data.name}” created.`);
}

export async function updateBranchAction(slug: string, branchId: string, input: BranchInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!idSchema.safeParse(branchId).success) return fail("Unknown branch.");
  if (!ctx.can("branches.manage", branchId)) return fail(NO_PERMISSION);
  const parsed = branchSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("branches")
    .update(toRow(parsed.data))
    .eq("id", branchId)
    .eq("restaurant_id", ctx.restaurant.id)
    .select("id");
  if (error) return branchError(error);
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, "Branch updated.");
}

export async function setBranchActiveAction(slug: string, branchId: string, active: boolean): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!idSchema.safeParse(branchId).success) return fail("Unknown branch.");
  if (!ctx.can("branches.manage", branchId)) return fail(NO_PERMISSION);

  if (!active) {
    const stillActive = ctx.branches.filter((b) => b.is_active && b.id !== branchId);
    if (stillActive.length === 0) return fail("At least one branch must stay active.");
  }

  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("branches")
    .update({ is_active: active })
    .eq("id", branchId)
    .eq("restaurant_id", ctx.restaurant.id)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not change the branch status."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, active ? "Branch activated." : "Branch deactivated. Its QR codes stop accepting orders.");
}

"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, ok, type ActionResult } from "@/lib/actions";
import { isPlatformAdmin } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const idSchema = z.uuid();

async function requirePlatformAdmin() {
  if (!(await isPlatformAdmin())) return false;
  return true;
}

export async function setRestaurantStatusAction(
  restaurantId: string,
  status: "active" | "suspended" | "trial",
): Promise<ActionResult> {
  if (!(await requirePlatformAdmin())) return fail("Platform admin access required.");
  if (!idSchema.safeParse(restaurantId).success) return fail("Invalid restaurant.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("restaurants").update({ status }).eq("id", restaurantId);
  if (error) return fail(describeDbError(error, "Could not update restaurant status."));
  refresh();
  return ok(null, `Restaurant marked ${status}.`);
}

const planSchema = z.object({
  id: z.uuid().optional(),
  code: z.string().trim().min(2).max(40).regex(/^[a-z0-9_-]+$/),
  name: z.string().trim().min(2).max(80),
  priceMinor: z.number().int().min(0),
  currency: z.string().trim().length(3),
  billingInterval: z.enum(["month", "year"]),
  trialDays: z.number().int().min(0).max(365),
  maxBranches: z.number().int().min(1).max(10000),
  maxTables: z.number().int().min(1).max(10000),
  maxStaff: z.number().int().min(1).max(10000),
  maxStorageMb: z.number().int().min(50).max(1000000),
  isActive: z.boolean(),
  isPublic: z.boolean(),
});

export async function upsertPlanAction(input: z.infer<typeof planSchema>): Promise<ActionResult> {
  if (!(await requirePlatformAdmin())) return fail("Platform admin access required.");
  const parsed = planSchema.safeParse(input);
  if (!parsed.success) return fail("Invalid plan details.");
  const v = parsed.data;
  const supabase = await getSupabaseServerClient();
  const payload = {
    code: v.code,
    name: v.name,
    price_minor: v.priceMinor,
    currency: v.currency.toUpperCase(),
    billing_interval: v.billingInterval,
    trial_days: v.trialDays,
    max_branches: v.maxBranches,
    max_tables: v.maxTables,
    max_staff: v.maxStaff,
    max_storage_mb: v.maxStorageMb,
    is_active: v.isActive,
    is_public: v.isPublic,
  };
  const { error } = v.id
    ? await supabase.from("subscription_plans").update(payload).eq("id", v.id)
    : await supabase.from("subscription_plans").insert(payload);
  if (error) return fail(describeDbError(error, "Could not save plan."));
  refresh();
  return ok(null, v.id ? "Plan updated." : "Plan created.");
}

export async function setFeatureFlagAction(key: string, enabled: boolean): Promise<ActionResult> {
  if (!(await requirePlatformAdmin())) return fail("Platform admin access required.");
  const cleanKey = key.trim();
  if (!cleanKey || cleanKey.length > 80) return fail("Invalid feature flag key.");
  const supabase = await getSupabaseServerClient();
  const { data: existing } = await supabase
    .from("feature_flags")
    .select("id")
    .eq("key", cleanKey)
    .is("restaurant_id", null)
    .maybeSingle();
  const { error } = existing
    ? await supabase.from("feature_flags").update({ enabled }).eq("id", existing.id)
    : await supabase.from("feature_flags").insert({ key: cleanKey, enabled, restaurant_id: null });
  if (error) return fail(describeDbError(error, "Could not update feature flag."));
  refresh();
  return ok(null, `${cleanKey} ${enabled ? "enabled" : "disabled"}.`);
}

export async function createAnnouncementAction(title: string, body: string): Promise<ActionResult> {
  if (!(await requirePlatformAdmin())) return fail("Platform admin access required.");
  const t = title.trim();
  const b = body.trim();
  if (t.length < 2 || b.length < 2) return fail("Enter a title and message.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("platform_announcements").insert({
    title: t,
    body: b,
  });
  if (error) return fail(describeDbError(error, "Could not publish announcement."));
  refresh();
  return ok(null, "Announcement published.");
}

export async function deleteAnnouncementAction(id: string): Promise<ActionResult> {
  if (!(await requirePlatformAdmin())) return fail("Platform admin access required.");
  if (!idSchema.safeParse(id).success) return fail("Invalid announcement.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("platform_announcements").delete().eq("id", id);
  if (error) return fail(describeDbError(error, "Could not delete announcement."));
  refresh();
  return ok(null, "Announcement removed.");
}

export async function updateTicketStatusAction(
  ticketId: string,
  status: "open" | "pending" | "resolved" | "closed",
): Promise<ActionResult> {
  if (!(await requirePlatformAdmin())) return fail("Platform admin access required.");
  if (!idSchema.safeParse(ticketId).success) return fail("Invalid ticket.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("support_tickets").update({ status }).eq("id", ticketId);
  if (error) return fail(describeDbError(error, "Could not update ticket."));
  refresh();
  return ok(null, `Ticket marked ${status.replace("_", " ")}.`);
}

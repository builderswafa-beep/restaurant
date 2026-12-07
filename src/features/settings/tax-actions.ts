"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, fromZodError, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { taxRuleSchema, type TaxRuleInput } from "@/lib/validation/menu";

const NO_PERMISSION = "You don't have permission to change tax settings.";
const idSchema = z.uuid();
const toBps = (percent: number) => Math.round(percent * 100);

export async function saveTaxRuleAction(slug: string, ruleId: string | null, input: TaxRuleInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("settings.manage")) return fail(NO_PERMISSION);
  if (ruleId && !idSchema.safeParse(ruleId).success) return fail("Unknown tax rule.");
  const parsed = taxRuleSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;
  const rid = ctx.restaurant.id;
  const supabase = await getSupabaseServerClient();

  // Only one default rule per restaurant (unique index): clear the old default first.
  if (v.isDefault) {
    const { error } = await supabase.from("tax_rules").update({ is_default: false }).eq("restaurant_id", rid).eq("is_default", true);
    if (error) return fail(describeDbError(error, "Could not change the default tax rule."));
  }
  const row = {
    name: v.name,
    rate_bps: toBps(v.ratePercent),
    components: v.components.map((c) => ({ name: c.name, rate_bps: toBps(c.ratePercent) })),
    hsn_sac_code: v.hsnSacCode || null,
    is_default: v.isDefault,
  };
  const { data, error } = ruleId
    ? await supabase.from("tax_rules").update(row).eq("id", ruleId).eq("restaurant_id", rid).select("id")
    : await supabase.from("tax_rules").insert({ ...row, restaurant_id: rid }).select("id");
  if (error) return fail(describeDbError(error, "Could not save the tax rule."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, ruleId ? "Tax rule updated." : "Tax rule created.");
}

export async function setTaxRuleActiveAction(slug: string, ruleId: string, active: boolean): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("settings.manage")) return fail(NO_PERMISSION);
  if (!idSchema.safeParse(ruleId).success) return fail("Unknown tax rule.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("tax_rules")
    .update(active ? { is_active: true } : { is_active: false, is_default: false })
    .eq("id", ruleId)
    .eq("restaurant_id", ctx.restaurant.id)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not change the tax rule."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, active ? "Tax rule activated." : "Tax rule deactivated. Items using it fall back to the default rule.");
}

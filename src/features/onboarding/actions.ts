"use server";

import { redirect } from "next/navigation";
import { describeDbError, fail, fromZodError, type ActionResult } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { onboardingSchema, type OnboardingInput } from "@/lib/validation/restaurant";

export async function createRestaurantAction(input: OnboardingInput): Promise<ActionResult> {
  await requireUser("/onboarding");
  const parsed = onboardingSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);

  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("create_restaurant", {
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
    p_branch_name: parsed.data.branchName,
    p_currency: parsed.data.currency,
    p_timezone: parsed.data.timezone,
  });
  if (error) {
    if (error.code === "23505") return fail("That URL is taken.", { slug: ["This URL is already in use"] });
    return fail(describeDbError(error, "Could not create the restaurant."));
  }
  redirect(`/dashboard/${parsed.data.slug}`);
}

"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const ids = z.array(z.uuid()).max(200);

/**
 * Marks notifications read for the signed-in user. Pass ids, or null for every
 * notification currently visible to them. RLS only accepts receipts for the
 * user's own id and for notifications they can see.
 */
export async function markNotificationsReadAction(slug: string, input: string[] | null): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const supabase = await getSupabaseServerClient();
  let target: string[];
  if (input === null) {
    const { data, error } = await supabase
      .from("notifications")
      .select("id")
      .eq("restaurant_id", ctx.restaurant.id)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) return fail("Could not load notifications.");
    target = (data ?? []).map((n) => n.id);
  } else {
    const parsed = ids.safeParse(input);
    if (!parsed.success) return fail("Invalid notifications.");
    target = parsed.data;
  }
  if (!target.length) return ok(null);
  const { error } = await supabase
    .from("notification_reads")
    .upsert(
      target.map((id) => ({ notification_id: id, user_id: ctx.user.id })),
      { onConflict: "notification_id,user_id", ignoreDuplicates: true },
    );
  if (error) return fail("Could not mark notifications as read.");
  refresh();
  return ok(null);
}

"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { getStaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { branchCookieName } from "./branch";

export async function selectBranchAction(slug: string, branchId: string): Promise<void> {
  const ctx = await getStaffContext(slug);
  if (!ctx.branches.some((b) => b.id === branchId)) return; // not accessible → ignore
  const store = await cookies();
  store.set(branchCookieName(ctx.restaurant.id), branchId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  refresh();
}

export async function markNotificationsReadAction(slug: string, ids: string[]): Promise<void> {
  const ctx = await getStaffContext(slug);
  if (ids.length === 0) return;
  const supabase = await getSupabaseServerClient();
  await supabase
    .from("notification_reads")
    .upsert(ids.slice(0, 200).map((id) => ({ notification_id: id, user_id: ctx.user.id })), { ignoreDuplicates: true });
  refresh();
}

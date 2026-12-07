import "server-only";
import { cookies } from "next/headers";
import type { StaffContext } from "@/lib/auth/session";

export const branchCookieName = (restaurantId: string) => `dineos_branch_${restaurantId.slice(0, 8)}`;

/**
 * The branch the user is currently working in. Falls back to the first branch
 * they can access. Branch-limited staff can never select another branch —
 * and RLS would return nothing for it anyway.
 */
export async function getActiveBranch(ctx: StaffContext) {
  const store = await cookies();
  const selected = store.get(branchCookieName(ctx.restaurant.id))?.value;
  const accessible = ctx.branches.filter((b) => b.is_active || ctx.can("branches.manage"));
  return accessible.find((b) => b.id === selected) ?? accessible[0] ?? null;
}

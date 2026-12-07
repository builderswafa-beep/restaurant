import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/database.types";
import { hasPermission, type MembershipGrant, type Permission } from "./permissions";

export type SessionUser = { id: string; email: string | null };

/** Verified current user (JWT signature checked) or null. Deduplicated per request. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return { id: data.claims.sub, email: (data.claims.email as string | undefined) ?? null };
});

export async function requireUser(next?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return user;
}

export const isPlatformAdmin = cache(async (): Promise<boolean> => {
  const user = await getCurrentUser();
  if (!user) return false;
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase.from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle();
  return Boolean(data);
});

export type StaffContext = {
  user: SessionUser;
  restaurant: Tables<"restaurants">;
  branches: Tables<"branches">[];
  grants: MembershipGrant[];
  isOwner: boolean;
  roleNames: string[];
  can: (permission: Permission, branchId?: string | null) => boolean;
};

/**
 * Loads the signed-in user's access to a restaurant by slug. Every query runs
 * under RLS, so a user can never load a restaurant they are not a member of.
 */
export const getStaffContext = cache(async (slug: string): Promise<StaffContext> => {
  const user = await requireUser(`/dashboard/${slug}`);
  const supabase = await getSupabaseServerClient();

  const { data: restaurant } = await supabase
    .from("restaurants")
    .select("*")
    .eq("slug", slug.toLowerCase())
    .maybeSingle();
  if (!restaurant) notFound();

  const { data: memberships } = await supabase
    .from("staff_memberships")
    .select("id, branch_id, role_id")
    .eq("restaurant_id", restaurant.id)
    .eq("user_id", user.id)
    .eq("status", "active");

  const roleIds = [...new Set((memberships ?? []).map((m) => m.role_id))];
  const [{ data: roles }, { data: rolePermissions }, { data: branches }] = await Promise.all([
    roleIds.length
      ? supabase.from("roles").select("id, name, is_owner").in("id", roleIds)
      : Promise.resolve({ data: [] as { id: string; name: string; is_owner: boolean }[] }),
    roleIds.length
      ? supabase.from("role_permissions").select("role_id, permission_key").in("role_id", roleIds)
      : Promise.resolve({ data: [] as { role_id: string; permission_key: string }[] }),
    supabase.from("branches").select("*").eq("restaurant_id", restaurant.id).order("created_at"),
  ]);

  const grants: MembershipGrant[] = (memberships ?? []).map((m) => {
    const role = roles?.find((r) => r.id === m.role_id);
    return {
      branchId: m.branch_id,
      isOwner: Boolean(role?.is_owner),
      permissions: new Set((rolePermissions ?? []).filter((p) => p.role_id === m.role_id).map((p) => p.permission_key)),
    };
  });

  if (grants.length === 0 && !(await isPlatformAdmin())) notFound();

  return {
    user,
    restaurant,
    branches: branches ?? [],
    grants,
    isOwner: grants.some((g) => g.isOwner),
    roleNames: [...new Set((roles ?? []).map((r) => r.name))],
    can: (permission, branchId) => hasPermission(grants, permission, branchId),
  };
});

/** Throws a 404 (not 403, to avoid confirming existence) when the permission is missing. */
export async function requirePermission(slug: string, permission: Permission, branchId?: string | null) {
  const ctx = await getStaffContext(slug);
  if (!ctx.can(permission, branchId)) notFound();
  return ctx;
}

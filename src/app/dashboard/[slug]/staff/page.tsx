import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RoleMatrix } from "@/features/staff/components/role-matrix";
import { StaffManager, type StaffMember } from "@/features/staff/components/staff-manager";
import { requirePermission } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Staff and permissions" };

const STATUS_ORDER = { active: 0, invited: 1, deactivated: 2 } as const;

function isExpired(iso: string | null): boolean {
  return iso !== null && new Date(iso).getTime() < Date.now();
}

export default async function StaffPage({ params }: PageProps<"/dashboard/[slug]/staff">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "staff.view");
  const { restaurant } = ctx;
  const supabase = await getSupabaseServerClient();

  const [{ data: memberships }, { data: roles }, { data: permissions }] = await Promise.all([
    supabase
      .from("staff_memberships")
      .select("id, user_id, invited_email, display_name, role_id, branch_id, status, invite_expires_at, login_username")
      .eq("restaurant_id", restaurant.id)
      .order("created_at"),
    supabase.from("roles").select("id, name, description, is_owner").eq("restaurant_id", restaurant.id).order("created_at"),
    supabase.from("permissions").select("key, module, description").order("module").order("key"),
  ]);
  const roleList = roles ?? [];
  const { data: rolePermissions } = roleList.length
    ? await supabase.from("role_permissions").select("role_id, permission_key").in("role_id", roleList.map((r) => r.id))
    : { data: [] };

  const roleById = new Map(roleList.map((r) => [r.id, r]));
  const branchById = new Map(ctx.branches.map((b) => [b.id, b]));
  // Only restaurant-wide staff (and owners) may grant "all branches" access; the DB enforces the same rule.
  const allowAllBranches = ctx.isOwner || ctx.grants.some((g) => g.branchId === null && g.permissions.has("staff.manage"));

  const members: StaffMember[] = (memberships ?? [])
    .map((m) => {
      const role = roleById.get(m.role_id);
      const isOwnerRole = Boolean(role?.is_owner);
      const isSelf = m.user_id === ctx.user.id;
      return {
        id: m.id,
        name: m.display_name || m.invited_email || "Staff member",
        email: m.invited_email,
        username: m.login_username,
        roleId: m.role_id,
        roleName: role?.name ?? "Unknown role",
        isOwnerRole,
        branchId: m.branch_id,
        branchName: m.branch_id ? (branchById.get(m.branch_id)?.name ?? "Unknown branch") : "All branches",
        status: m.status,
        inviteExpired: m.status === "invited" && isExpired(m.invite_expires_at),
        isSelf,
        canManage: !isSelf && ctx.can("staff.manage", m.branch_id) && (!isOwnerRole || ctx.isOwner),
      };
    })
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name));

  const assignableRoles = roleList
    .filter((r) => !r.is_owner || ctx.isOwner)
    .map((r) => ({ id: r.id, name: r.name, isOwner: r.is_owner, description: r.description }));
  const assignableBranches = ctx.branches
    .filter((b) => b.is_active && ctx.can("staff.manage", b.id))
    .map((b) => ({ id: b.id, name: b.name }));

  const matrixRoles = roleList.map((r) => ({
    id: r.id,
    name: r.name,
    isOwner: r.is_owner,
    permissions: (rolePermissions ?? []).filter((rp) => rp.role_id === r.id).map((rp) => rp.permission_key),
  }));

  const active = members.filter((m) => m.status === "active").length;
  const invited = members.filter((m) => m.status === "invited").length;

  return (
    <>
      <PageHeader
        title="Staff and permissions"
        description={`${active} active${invited ? ` · ${invited} pending invitation${invited === 1 ? "" : "s"}` : ""}`}
      />
      <Tabs defaultValue="members">
        <TabsList className="mb-6">
          <TabsTrigger value="members">Members</TabsTrigger>
          <TabsTrigger value="roles">Roles and permissions</TabsTrigger>
        </TabsList>
        <TabsContent value="members">
          <StaffManager
            slug={restaurant.slug}
            members={members}
            roles={assignableRoles}
            branches={assignableBranches}
            canInvite={ctx.can("staff.manage") && assignableRoles.length > 0}
            staffLoginPath={`/staff-login/${restaurant.slug}`}
            allowAllBranches={allowAllBranches}
          />
        </TabsContent>
        <TabsContent value="roles">
          <RoleMatrix slug={restaurant.slug} roles={matrixRoles} permissions={permissions ?? []} canEdit={ctx.can("roles.manage")} />
        </TabsContent>
      </Tabs>
    </>
  );
}

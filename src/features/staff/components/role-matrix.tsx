"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { setRolePermissionAction } from "../actions";

export type MatrixRole = { id: string; name: string; isOwner: boolean; permissions: string[] };
export type MatrixPermission = { key: string; module: string; description: string };

type Toggle = { roleId: string; key: string; granted: boolean };

export function RoleMatrix({
  slug,
  roles,
  permissions,
  canEdit,
}: {
  slug: string;
  roles: MatrixRole[];
  permissions: MatrixPermission[];
  canEdit: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [optimisticRoles, applyToggle] = useOptimistic(roles, (state: MatrixRole[], t: Toggle) =>
    state.map((r) =>
      r.id !== t.roleId
        ? r
        : { ...r, permissions: t.granted ? [...r.permissions, t.key] : r.permissions.filter((p) => p !== t.key) },
    ),
  );

  const toggle = (t: Toggle) =>
    startTransition(async () => {
      applyToggle(t);
      const result = await setRolePermissionAction(slug, t.roleId, t.key, t.granted);
      if (!result.ok) toast.error(result.error);
    });

  const modules = [...new Set(permissions.map((p) => p.module))];

  return (
    <div className="space-y-3">
      <p className="text-muted-foreground text-sm">
        {canEdit
          ? "Changes save instantly and apply to everyone with that role. The owner role always has full access."
          : "Read-only. Ask the owner or someone with “Customize role permissions” to change this."}
      </p>
      <div className="overflow-x-auto rounded-lg border" aria-busy={pending}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="bg-background sticky left-0 z-10 min-w-64">Permission</TableHead>
              {optimisticRoles.map((r) => (
                <TableHead key={r.id} className="min-w-24 text-center text-xs whitespace-normal">
                  {r.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {modules.map((module) => [
              <TableRow key={`m-${module}`} className="bg-muted/40 hover:bg-muted/40">
                <TableCell colSpan={optimisticRoles.length + 1} className="text-muted-foreground py-1.5 text-[11px] font-semibold tracking-wide uppercase">
                  {module}
                </TableCell>
              </TableRow>,
              ...permissions
                .filter((p) => p.module === module)
                .map((p) => (
                  <TableRow key={p.key}>
                    <TableCell className="bg-background sticky left-0 z-10">
                      <span className="block text-sm">{p.description}</span>
                      <span className="text-muted-foreground font-mono text-[11px]">{p.key}</span>
                    </TableCell>
                    {optimisticRoles.map((r) => {
                      const granted = r.isOwner || r.permissions.includes(p.key);
                      return (
                        <TableCell key={r.id} className="text-center">
                          <Checkbox
                            checked={granted}
                            disabled={!canEdit || r.isOwner}
                            aria-label={`${r.name}: ${p.description}`}
                            onCheckedChange={(checked) => toggle({ roleId: r.id, key: p.key, granted: checked === true })}
                          />
                        </TableCell>
                      );
                    })}
                  </TableRow>
                )),
            ])}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

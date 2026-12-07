"use client";

import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2, MoreHorizontal, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/dashboard/page-header";
import { Field, FormError, applyFieldErrors } from "@/components/forms/field";
import type { ActionResult } from "@/lib/actions";
import {
  inviteStaffSchema,
  updateMembershipSchema,
  type InviteStaffInput,
  type UpdateMembershipInput,
} from "@/lib/validation/restaurant";
import { inviteStaffAction, revokeInvitationAction, setMembershipStatusAction, updateMembershipAction } from "../actions";

export type StaffMember = {
  id: string;
  name: string;
  email: string | null;
  roleId: string;
  roleName: string;
  isOwnerRole: boolean;
  branchId: string | null;
  branchName: string;
  status: "invited" | "active" | "deactivated";
  inviteExpired: boolean;
  isSelf: boolean;
  canManage: boolean;
};

export type RoleOption = { id: string; name: string; isOwner: boolean; description: string | null };
export type BranchOption = { id: string; name: string };

const ALL_BRANCHES = "__all__";

function RoleAndBranchFields({
  control,
  errors,
  roles,
  branches,
  allowAllBranches,
  idPrefix,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- shared between two form shapes with identical fields
  control: any;
  errors: { roleId?: { message?: string }; branchId?: { message?: string } };
  roles: RoleOption[];
  branches: BranchOption[];
  allowAllBranches: boolean;
  idPrefix: string;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id={`${idPrefix}-role`} label="Role" error={errors.roleId?.message}>
        <Controller
          control={control}
          name="roleId"
          render={({ field }) => (
            <Select value={field.value || undefined} onValueChange={field.onChange}>
              <SelectTrigger id={`${idPrefix}-role`} className="w-full">
                <SelectValue placeholder="Choose a role" />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </Field>
      <Field id={`${idPrefix}-branch`} label="Branch access" error={errors.branchId?.message}>
        <Controller
          control={control}
          name="branchId"
          render={({ field }) => (
            <Select
              value={field.value ?? ALL_BRANCHES}
              onValueChange={(v) => field.onChange(v === ALL_BRANCHES ? null : v)}
            >
              <SelectTrigger id={`${idPrefix}-branch`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {allowAllBranches && <SelectItem value={ALL_BRANCHES}>All branches</SelectItem>}
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </Field>
    </div>
  );
}

function useSubmit() {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  return { pending, startTransition, formError, setFormError };
}

function InviteDialog({
  slug,
  open,
  onOpenChange,
  roles,
  branches,
  allowAllBranches,
}: {
  slug: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roles: RoleOption[];
  branches: BranchOption[];
  allowAllBranches: boolean;
}) {
  const { pending, startTransition, formError, setFormError } = useSubmit();
  const defaults: InviteStaffInput = {
    displayName: "",
    email: "",
    roleId: "",
    branchId: allowAllBranches ? null : (branches[0]?.id ?? null),
  };
  const form = useForm<InviteStaffInput>({ resolver: zodResolver(inviteStaffSchema), defaultValues: defaults });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      setFormError(null);
      const result = await inviteStaffAction(slug, values);
      if (result.ok) {
        toast.success(result.message ?? "Invitation sent.", { duration: 8000 });
        form.reset(defaults);
        onOpenChange(false);
      } else {
        setFormError(result.error);
        applyFieldErrors(form.setError, result.fieldErrors);
      }
    }),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Invite a staff member</DialogTitle>
          <DialogDescription>
            They get access after signing in with this email address. Invitations expire after 14 days.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <Field id="invite-name" label="Name" error={errors.displayName?.message}>
            <Input id="invite-name" autoFocus aria-invalid={!!errors.displayName} {...form.register("displayName")} />
          </Field>
          <Field id="invite-email" label="Email" error={errors.email?.message}>
            <Input id="invite-email" type="email" autoComplete="off" aria-invalid={!!errors.email} {...form.register("email")} />
          </Field>
          <RoleAndBranchFields
            control={form.control}
            errors={errors}
            roles={roles}
            branches={branches}
            allowAllBranches={allowAllBranches}
            idPrefix="invite"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Send invitation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({
  slug,
  member,
  onClose,
  roles,
  branches,
  allowAllBranches,
}: {
  slug: string;
  member: StaffMember;
  onClose: () => void;
  roles: RoleOption[];
  branches: BranchOption[];
  allowAllBranches: boolean;
}) {
  const { pending, startTransition, formError, setFormError } = useSubmit();
  const form = useForm<UpdateMembershipInput>({
    resolver: zodResolver(updateMembershipSchema),
    defaultValues: { roleId: member.roleId, branchId: member.branchId },
  });

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      setFormError(null);
      const result = await updateMembershipAction(slug, member.id, values);
      if (result.ok) {
        toast.success(result.message ?? "Saved.");
        onClose();
      } else {
        setFormError(result.error);
        applyFieldErrors(form.setError, result.fieldErrors);
      }
    }),
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit {member.name}</DialogTitle>
          <DialogDescription>Changes apply immediately, including to open sessions.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <RoleAndBranchFields
            control={form.control}
            errors={form.formState.errors}
            roles={roles}
            branches={branches}
            allowAllBranches={allowAllBranches || member.branchId === null}
            idPrefix="edit"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StatusBadge({ member }: { member: StaffMember }) {
  if (member.status === "active") return <Badge variant="secondary">Active</Badge>;
  if (member.status === "deactivated") return <Badge variant="outline">Deactivated</Badge>;
  return member.inviteExpired ? <Badge variant="destructive">Invite expired</Badge> : <Badge variant="outline">Invited</Badge>;
}

export function StaffManager({
  slug,
  members,
  roles,
  branches,
  canInvite,
  allowAllBranches,
}: {
  slug: string;
  members: StaffMember[];
  roles: RoleOption[];
  branches: BranchOption[];
  canInvite: boolean;
  allowAllBranches: boolean;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const result = await action();
      if (result.ok) toast.success(result.message ?? "Done.");
      else toast.error(result.error);
    });

  return (
    <>
      {canInvite && (
        <div className="mb-4 flex justify-end">
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus /> Invite staff
          </Button>
        </div>
      )}

      {members.length === 0 ? (
        <EmptyState title="No staff visible" description="Staff you are allowed to see appear here." />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="hidden md:table-cell">Branch</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.id} className={m.status === "deactivated" ? "opacity-60" : undefined}>
                  <TableCell>
                    <span className="block font-medium">
                      {m.name}
                      {m.isSelf && <span className="text-muted-foreground ml-1.5 text-xs font-normal">(you)</span>}
                    </span>
                    {m.email && <span className="text-muted-foreground block text-xs">{m.email}</span>}
                  </TableCell>
                  <TableCell>{m.roleName}</TableCell>
                  <TableCell className="text-muted-foreground hidden md:table-cell">{m.branchName}</TableCell>
                  <TableCell>
                    <StatusBadge member={m} />
                  </TableCell>
                  <TableCell>
                    {m.canManage && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.name}`} disabled={pending}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {m.status !== "invited" && (
                            <DropdownMenuItem onClick={() => setEditing(m)}>Change role or branch</DropdownMenuItem>
                          )}
                          {m.status === "active" && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => run(() => setMembershipStatusAction(slug, m.id, "deactivated"))}
                              >
                                Deactivate
                              </DropdownMenuItem>
                            </>
                          )}
                          {m.status === "deactivated" && (
                            <DropdownMenuItem onClick={() => run(() => setMembershipStatusAction(slug, m.id, "active"))}>
                              Reactivate
                            </DropdownMenuItem>
                          )}
                          {m.status === "invited" && (
                            <DropdownMenuItem variant="destructive" onClick={() => run(() => revokeInvitationAction(slug, m.id))}>
                              Revoke invitation
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {canInvite && (
        <InviteDialog
          slug={slug}
          open={inviteOpen}
          onOpenChange={setInviteOpen}
          roles={roles}
          branches={branches}
          allowAllBranches={allowAllBranches}
        />
      )}
      {editing && (
        <EditDialog
          slug={slug}
          member={editing}
          onClose={() => setEditing(null)}
          roles={roles}
          branches={branches}
          allowAllBranches={allowAllBranches}
        />
      )}
    </>
  );
}

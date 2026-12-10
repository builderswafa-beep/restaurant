"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Check, Copy, KeyRound, Loader2, MoreHorizontal, UserPlus } from "lucide-react";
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
import {
  createStaffLoginAction, deleteStaffLoginAction, inviteStaffAction, resetStaffPasswordAction, revokeInvitationAction,
  setMembershipStatusAction, updateMembershipAction,
} from "../actions";
import {
  createStaffLoginSchema, resetStaffPasswordSchema, type CreateStaffLoginInput, type ResetStaffPasswordInput,
} from "../staff-login";

export type StaffMember = {
  id: string;
  name: string;
  email: string | null;
  /** Set for username logins created by the owner. */
  username: string | null;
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

function PasswordInput({ id, invalid, ...rest }: { id: string; invalid: boolean } & React.ComponentProps<"input">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={shown ? "text" : "password"} autoComplete="new-password" aria-invalid={invalid} className="pr-16" {...rest} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        className="text-muted-foreground hover:text-foreground absolute inset-y-0 right-2 text-xs font-medium"
      >
        {shown ? "Hide" : "Show"}
      </button>
    </div>
  );
}

function CreateLoginDialog({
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
  const defaults: CreateStaffLoginInput = {
    displayName: "",
    username: "",
    password: "",
    roleId: "",
    branchId: allowAllBranches ? null : (branches[0]?.id ?? null),
  };
  const form = useForm<CreateStaffLoginInput>({ resolver: zodResolver(createStaffLoginSchema), defaultValues: defaults });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      setFormError(null);
      const result = await createStaffLoginAction(slug, values);
      if (result.ok) {
        toast.success(result.message ?? "Login created.", { duration: 8000 });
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
          <DialogTitle>Add a staff login</DialogTitle>
          <DialogDescription>
            For waiters, kitchen and counter staff. No email needed: they sign in with this username and password and land on
            their own screen.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <Field id="login-name" label="Name" error={errors.displayName?.message}>
            <Input id="login-name" autoFocus aria-invalid={!!errors.displayName} {...form.register("displayName")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="login-username" label="Username" error={errors.username?.message}>
              <Input
                id="login-username"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="e.g. ravi"
                aria-invalid={!!errors.username}
                {...form.register("username")}
              />
            </Field>
            <Field id="login-password" label="Password" error={errors.password?.message}>
              <PasswordInput id="login-password" invalid={!!errors.password} {...form.register("password")} />
            </Field>
          </div>
          <p className="text-muted-foreground -mt-2 text-xs">Password: at least 10 characters with a letter and a number.</p>
          <RoleAndBranchFields
            control={form.control}
            errors={errors}
            roles={roles}
            branches={branches}
            allowAllBranches={allowAllBranches}
            idPrefix="login"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Create login
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ slug, member, onClose }: { slug: string; member: StaffMember; onClose: () => void }) {
  const { pending, startTransition, formError, setFormError } = useSubmit();
  const form = useForm<ResetStaffPasswordInput>({ resolver: zodResolver(resetStaffPasswordSchema), defaultValues: { password: "" } });

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      setFormError(null);
      const result = await resetStaffPasswordAction(slug, member.id, values);
      if (result.ok) {
        toast.success(result.message ?? "Password changed.");
        onClose();
      } else {
        setFormError(result.error);
        applyFieldErrors(form.setError, result.fieldErrors);
      }
    }),
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset password for {member.name}</DialogTitle>
          <DialogDescription>Username &ldquo;{member.username}&rdquo;. Give them the new password; the old one stops working.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <Field id="reset-password" label="New password" error={form.formState.errors.password?.message}>
            <PasswordInput id="reset-password" autoFocus invalid={!!form.formState.errors.password} {...form.register("password")} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Change password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteLoginDialog({ slug, member, onClose }: { slug: string; member: StaffMember; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const remove = () =>
    startTransition(async () => {
      const result = await deleteStaffLoginAction(slug, member.id);
      if (result.ok) {
        toast.success(result.message ?? "Login deleted.");
        onClose();
      } else toast.error(result.error);
    });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {member.name}&rsquo;s login?</DialogTitle>
          <DialogDescription>
            The username &ldquo;{member.username}&rdquo; stops working right away and can&rsquo;t be restored. Their past orders and payments stay
            in your records. To pause access instead, use Deactivate.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={remove}>
            {pending && <Loader2 className="animate-spin" />}
            Delete login
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Shareable sign-in link for username logins. */
function StaffLoginLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  // The site address is only known in the browser; read it without a hydration mismatch.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const url = `${origin}${path}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it.");
    }
  };
  return (
    <div className="bg-muted/40 mb-4 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3">
      <KeyRound className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          Staff sign-in link <span className="text-muted-foreground font-normal">· Restaurant code: </span>
          <span className="font-mono">{path.split("/").pop()}</span>
        </p>
        <p className="text-muted-foreground truncate text-xs">
          {url}
        </p>
      </div>
      <Button type="button" size="sm" variant="outline" onClick={copy}>
        {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy link"}
      </Button>
    </div>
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
  staffLoginPath,
}: {
  slug: string;
  members: StaffMember[];
  roles: RoleOption[];
  branches: BranchOption[];
  canInvite: boolean;
  allowAllBranches: boolean;
  staffLoginPath: string;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [resetting, setResetting] = useState<StaffMember | null>(null);
  const [deleting, setDeleting] = useState<StaffMember | null>(null);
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
        <>
          <div className="mb-4 flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setInviteOpen(true)}>
              <UserPlus /> Invite by email
            </Button>
            <Button onClick={() => setLoginOpen(true)}>
              <KeyRound /> Add staff login
            </Button>
          </div>
          <StaffLoginLink path={staffLoginPath} />
        </>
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
                    {m.username ? (
                      <span className="text-muted-foreground block text-xs">Username: {m.username}</span>
                    ) : (
                      m.email && <span className="text-muted-foreground block text-xs">{m.email}</span>
                    )}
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
                          {m.username && (
                            <DropdownMenuItem onClick={() => setResetting(m)}>Reset password</DropdownMenuItem>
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
                          {m.username && (
                            <DropdownMenuItem variant="destructive" onClick={() => setDeleting(m)}>
                              Delete login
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
      {canInvite && (
        <CreateLoginDialog
          slug={slug}
          open={loginOpen}
          onOpenChange={setLoginOpen}
          roles={roles}
          branches={branches}
          allowAllBranches={allowAllBranches}
        />
      )}
      {resetting && <ResetPasswordDialog slug={slug} member={resetting} onClose={() => setResetting(null)} />}
      {deleting && <DeleteLoginDialog slug={slug} member={deleting} onClose={() => setDeleting(null)} />}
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

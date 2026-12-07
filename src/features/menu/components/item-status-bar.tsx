"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Check, EyeOff, Send, Trash2, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { ActionResult } from "@/lib/actions";
import {
  applyPendingChangesAction,
  archiveItemAction,
  deleteDraftItemAction,
  discardPendingChangesAction,
  publishItemAction,
  restoreItemAction,
  setBranchAvailabilityAction,
  setItemAvailableAction,
  unpublishItemAction,
} from "../item-actions";

type Status = "draft" | "published" | "archived";
const STATUS_LABEL: Record<Status, string> = { draft: "Draft", published: "Published", archived: "Archived" };

export function ItemStatusBar({
  slug,
  itemId,
  status,
  everPublished,
  hasPending,
  isAvailable,
  canManage,
  canPublish,
}: {
  slug: string;
  itemId: string;
  status: Status;
  everPublished: boolean;
  hasPending: boolean;
  isAvailable: boolean;
  canManage: boolean;
  canPublish: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const run = (fn: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Saved.");
      else toast.error(r.error);
    });

  return (
    <div className="grid gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={status === "published" ? "default" : "secondary"}>{STATUS_LABEL[status]}</Badge>
        {hasPending && <Badge variant="outline">Changes waiting for review</Badge>}
        {status === "published" && !isAvailable && <Badge variant="destructive">Sold out</Badge>}
        <div className="ml-auto flex flex-wrap gap-2">
          {canPublish && status === "draft" && (
            <Button size="sm" disabled={pending} onClick={() => run(() => publishItemAction(slug, itemId))}>
              <Send /> Publish
            </Button>
          )}
          {canPublish && status === "published" && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => unpublishItemAction(slug, itemId))}>
              <EyeOff /> Unpublish
            </Button>
          )}
          {canPublish && status !== "archived" && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => archiveItemAction(slug, itemId))}>
              <Archive /> Archive
            </Button>
          )}
          {canPublish && status === "archived" && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => restoreItemAction(slug, itemId))}>
              <ArchiveRestore /> Restore
            </Button>
          )}
          {canManage && status === "draft" && !everPublished && (
            <Button size="sm" variant="destructive" disabled={pending} onClick={() => setConfirmDelete(true)}>
              <Trash2 /> Delete
            </Button>
          )}
        </div>
      </div>

      {hasPending && (
        <div className="bg-muted/50 flex flex-wrap items-center gap-2 rounded-md p-3 text-sm">
          <p className="flex-1">
            Someone edited this published item. The form below shows the proposed changes; guests still see the live version.
          </p>
          {canPublish && (
            <Button size="sm" disabled={pending} onClick={() => run(() => applyPendingChangesAction(slug, itemId))}>
              <Check /> Apply changes
            </Button>
          )}
          {canManage && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => discardPendingChangesAction(slug, itemId))}>
              <Undo2 /> Discard
            </Button>
          )}
        </div>
      )}

      {canManage && status === "published" && (
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            Available to order
            <span className="text-muted-foreground block text-xs">Turn off to mark the item sold out in every branch.</span>
          </span>
          <Switch checked={isAvailable} disabled={pending} onCheckedChange={(v) => run(() => setItemAvailableAction(slug, itemId, v))} />
        </label>
      )}

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this draft?</DialogTitle>
            <DialogDescription>The item and its photos are removed permanently. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const r = await deleteDraftItemAction(slug, itemId);
                  // On success the action redirects to the menu list.
                  if (r && !r.ok) toast.error(r.error);
                })
              }
            >
              Delete draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function BranchAvailability({
  slug,
  itemId,
  branches,
}: {
  slug: string;
  itemId: string;
  branches: { id: string; name: string; available: boolean; canChange: boolean }[];
}) {
  const [pending, startTransition] = useTransition();
  if (branches.length < 2) return null;
  return (
    <section className="grid gap-3" aria-labelledby="branch-availability">
      <div>
        <h2 id="branch-availability" className="text-sm font-semibold">
          Availability by branch
        </h2>
        <p className="text-muted-foreground text-xs">Pause the item in a single branch, for example when an ingredient runs out.</p>
      </div>
      <ul className="divide-y rounded-lg border">
        {branches.map((b) => (
          <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            {b.name}
            <Switch
              checked={b.available}
              disabled={pending || !b.canChange}
              aria-label={`Available in ${b.name}`}
              onCheckedChange={(v) =>
                startTransition(async () => {
                  const r = await setBranchAvailabilityAction(slug, b.id, itemId, v);
                  if (r.ok) toast.success(r.message ?? "Saved.");
                  else toast.error(r.error);
                })
              }
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

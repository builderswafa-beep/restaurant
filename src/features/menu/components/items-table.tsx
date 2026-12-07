"use client";

import { useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { toast } from "sonner";
import { ImageOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/dashboard/page-header";
import { DietMark } from "@/components/menu/diet-mark";
import type { ActionResult } from "@/lib/actions";
import { isLocalStorageUrl } from "@/lib/storage";
import { setBranchAvailabilityAction, setItemAvailableAction } from "../item-actions";

export type ItemRow = {
  id: string;
  name: string;
  categoryName: string;
  price: string;
  status: "draft" | "published" | "archived";
  hasPendingChanges: boolean;
  isAvailable: boolean;
  branchAvailable: boolean;
  dietType: "veg" | "non_veg" | "egg";
  imageUrl: string | null;
};

const STATUS_BADGE: Record<ItemRow["status"], { label: string; variant: "secondary" | "outline" | "default" }> = {
  published: { label: "Published", variant: "secondary" },
  draft: { label: "Draft", variant: "outline" },
  archived: { label: "Archived", variant: "outline" },
};

export function ItemsTable({
  slug,
  items,
  branchId,
  branchName,
  canManage,
  canBranchAvailability,
}: {
  slug: string;
  items: ItemRow[];
  branchId: string | null;
  branchName: string | null;
  canManage: boolean;
  canBranchAvailability: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Saved.");
      else toast.error(r.error);
    });

  if (items.length === 0) {
    return <EmptyState title="No items match" description="Change the filters, or add a new item." />;
  }

  return (
    <div className="rounded-lg border" aria-busy={pending}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-14" />
            <TableHead>Item</TableHead>
            <TableHead className="hidden md:table-cell">Category</TableHead>
            <TableHead className="text-right">Price</TableHead>
            <TableHead>Status</TableHead>
            {canManage && <TableHead className="text-center">On sale</TableHead>}
            {canBranchAvailability && branchId && (
              <TableHead className="hidden text-center lg:table-cell">In {branchName}</TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell>
                <div className="bg-muted relative size-10 overflow-hidden rounded-md">
                  {item.imageUrl ? (
                    <Image
                      src={item.imageUrl}
                      alt=""
                      fill
                      sizes="40px"
                      className="object-cover"
                      unoptimized={isLocalStorageUrl(item.imageUrl)}
                    />
                  ) : (
                    <ImageOff className="text-muted-foreground absolute inset-0 m-auto size-4" aria-hidden />
                  )}
                </div>
              </TableCell>
              <TableCell>
                <Link href={`/dashboard/${slug}/menu/${item.id}`} className="inline-flex items-center gap-2 font-medium underline-offset-4 hover:underline">
                  <DietMark diet={item.dietType} />
                  {item.name}
                </Link>
                {item.hasPendingChanges && (
                  <Badge variant="outline" className="border-warning text-warning ml-2">
                    Changes pending
                  </Badge>
                )}
              </TableCell>
              <TableCell className="text-muted-foreground hidden md:table-cell">{item.categoryName}</TableCell>
              <TableCell className="tabular text-right">{item.price}</TableCell>
              <TableCell>
                <Badge variant={STATUS_BADGE[item.status].variant}>{STATUS_BADGE[item.status].label}</Badge>
              </TableCell>
              {canManage && (
                <TableCell className="text-center">
                  <Switch
                    checked={item.isAvailable}
                    disabled={pending || item.status === "archived"}
                    aria-label={item.isAvailable ? `Mark ${item.name} sold out` : `Put ${item.name} back on sale`}
                    onCheckedChange={(v) => run(() => setItemAvailableAction(slug, item.id, v))}
                  />
                </TableCell>
              )}
              {canBranchAvailability && branchId && (
                <TableCell className="hidden text-center lg:table-cell">
                  <Switch
                    checked={item.branchAvailable}
                    disabled={pending || item.status === "archived"}
                    aria-label={`${item.name} available in ${branchName}`}
                    onCheckedChange={(v) => run(() => setBranchAvailabilityAction(slug, branchId, item.id, v))}
                  />
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

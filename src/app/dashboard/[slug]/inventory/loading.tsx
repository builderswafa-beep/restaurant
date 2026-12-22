import { PageLoadSignal } from "@/components/loader/grab-stage";
import { Skeleton } from "@/components/ui/skeleton";

export default function InventoryLoading() {
  return (
    <div className="space-y-4">
      <PageLoadSignal />
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-10 w-80" />
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}

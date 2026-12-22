import { PageLoadSignal } from "@/components/loader/grab-stage";
import { Skeleton } from "@/components/ui/skeleton";

export default function ReservationsLoading() {
  return (
    <div className="space-y-4">
      <PageLoadSignal />
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}

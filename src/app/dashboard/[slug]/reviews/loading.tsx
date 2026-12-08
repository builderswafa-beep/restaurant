import { Skeleton } from "@/components/ui/skeleton";

export default function ReviewsLoading() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-56 rounded-3xl" />
      <Skeleton className="h-40 rounded-2xl" />
    </div>
  );
}

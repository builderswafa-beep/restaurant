import { ChefHand } from "@/components/loader/chef-hand";
import { PageLoadSignal } from "@/components/loader/grab-stage";
import { Skeleton } from "@/components/ui/skeleton";

/** Fallback shown while a dashboard page streams in. */
export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="grid gap-6">
      <PageLoadSignal />
      <div className="space-y-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-72" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

/** Full-screen fallback used before the dashboard shell itself has loaded. */
export function ScreenSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="flex min-h-dvh">
      <div className="ink-rail hidden w-62 shrink-0 md:block" />
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div className="bg-background relative z-10 h-16 border-b" />
        {/* Same hand as GrabStage, CSS only, until the shell takes over. */}
        <div aria-hidden="true" className="chef-swing absolute -top-12 left-1/2 -ml-[66px] w-[132px]">
          <ChefHand className="w-full" />
        </div>
        <div className="px-4 pt-45 sm:px-6 lg:px-10">
          <PageSkeleton />
        </div>
      </div>
    </div>
  );
}

/** Centered fallback for small standalone pages (auth, onboarding, account). */
export function FormSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="mx-auto grid w-full max-w-sm gap-4 px-6 py-12">
      <Skeleton className="h-7 w-40" />
      <Skeleton className="h-4 w-64" />
      <Skeleton className="h-9" />
      <Skeleton className="h-9" />
      <Skeleton className="h-9" />
    </div>
  );
}

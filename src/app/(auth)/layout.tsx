import { Suspense } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ConfigGate } from "@/components/config-gate";
import { FormSkeleton } from "@/components/dashboard/page-skeleton";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <main className="flex flex-col px-6 py-8 sm:px-12">
        <Link href="/" className="w-fit">
          <Logo />
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <Suspense fallback={<FormSkeleton />}>
            <ConfigGate embedded>{children}</ConfigGate>
          </Suspense>
        </div>
      </main>
      <aside className="bg-sidebar hidden border-l lg:flex lg:flex-col lg:justify-end lg:p-12">
        <div className="max-w-md space-y-6">
          <p className="font-display text-3xl leading-tight font-medium tracking-tight">
            From the first scan at the table to the last receipt of the night.
          </p>
          <ul className="text-muted-foreground grid gap-2 text-sm">
            <li>QR ordering with live order tracking</li>
            <li>Kitchen display, waiter and cashier workspaces</li>
            <li>Inventory, reservations and analytics on one database</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}

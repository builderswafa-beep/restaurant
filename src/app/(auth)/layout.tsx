import { Suspense } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ConfigGate } from "@/components/config-gate";
import { FormSkeleton } from "@/components/dashboard/page-skeleton";
import { AuroraBackground } from "@/components/ui/aurora-background";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <AuroraBackground />
      <aside className="bg-sidebar/70 relative hidden overflow-hidden border-r lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 -left-24 h-96 w-96 rounded-full opacity-25 blur-[100px]"
          style={{ background: "radial-gradient(circle, var(--accent-start), transparent 70%)" }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -bottom-32 h-96 w-96 rounded-full opacity-20 blur-[110px]"
          style={{ background: "radial-gradient(circle, var(--accent-end), transparent 70%)" }}
        />
        <Link href="/" className="relative z-10 w-fit">
          <Logo />
        </Link>
        <div className="relative z-10 max-w-md space-y-6">
          <p className="font-display text-3xl leading-tight font-semibold tracking-tight">
            From the first scan at the table to the last receipt of the night.
          </p>
          <ul className="text-muted-foreground grid gap-2.5 text-sm">
            <li className="flex items-center gap-2.5">
              <span className="bg-primary size-1.5 rounded-full" aria-hidden="true" />
              QR ordering with live order tracking
            </li>
            <li className="flex items-center gap-2.5">
              <span className="bg-primary size-1.5 rounded-full" aria-hidden="true" />
              Kitchen display, waiter and cashier workspaces
            </li>
            <li className="flex items-center gap-2.5">
              <span className="bg-primary size-1.5 rounded-full" aria-hidden="true" />
              Inventory, reservations and analytics on one database
            </li>
          </ul>
        </div>
      </aside>
      <main className="flex flex-col px-6 py-8 sm:px-12">
        <Link href="/" className="w-fit lg:hidden">
          <Logo />
        </Link>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          <div className="glass-strong rounded-2xl p-6 shadow-elev-2 sm:p-8">
            <Suspense fallback={<FormSkeleton />}>
              <ConfigGate embedded>{children}</ConfigGate>
            </Suspense>
          </div>
        </div>
      </main>
    </div>
  );
}

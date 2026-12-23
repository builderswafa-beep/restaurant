import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/dashboard/page-header";
import { CopyLink } from "@/features/stations/components/copy-link";
import { InstallHere, InstallSteps } from "@/features/stations/components/install-app";
import { PosAppHead } from "@/features/stations/components/pos-app-head";
import { posAppPaths } from "@/features/stations/pos-app";
import { qrSvg } from "@/features/tables/qr";
import { requirePermission } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Install the POS app" };

export default async function InstallPage({ params }: PageProps<"/dashboard/[slug]/install">) {
  const { slug } = await params;
  const ctx = await requirePermission(slug, "dashboard.view");
  const url = new URL(posAppPaths(ctx.restaurant.slug).signIn, publicEnv().NEXT_PUBLIC_APP_URL).toString();
  const svg = await qrSvg(url);

  return (
    <>
      <PosAppHead slug={ctx.restaurant.slug} />
      <PageHeader
        title="Install the POS app"
        description="Put Dinezoq POS on the counter computer, kitchen tablet and waiters' phones. It opens in its own window, and updates by itself."
      />
      <div className="grid max-w-4xl gap-8 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="grid content-start gap-8">
          <section className="grid gap-3">
            <InstallHere />
            <h2 className="text-lg font-semibold">On each device</h2>
            <p className="text-muted-foreground text-sm">Open the staff link on the device, or scan the QR code. Then:</p>
            <InstallSteps />
          </section>
          <section className="grid gap-1.5 border-t pt-6 text-sm">
            <h2 className="text-lg font-semibold">Then sign in once</h2>
            <p className="text-muted-foreground">
              Staff use the username and password you gave them under{" "}
              <Link href={`/dashboard/${ctx.restaurant.slug}/staff`} className="text-foreground font-medium underline underline-offset-4">
                Staff and permissions
              </Link>
              . Each person sees only the screens their role allows, and the app reopens on the screen that device used last.
            </p>
            <p className="text-muted-foreground">The app needs the internet. Keep a mobile hotspot ready as a backup for the counter.</p>
          </section>
        </div>
        <section aria-label="Staff link" className="bg-card grid content-start gap-3 rounded-2xl border p-4">
          {/* SVG is generated server-side by the qrcode library from our own URL. */}
          <div className="rounded-xl bg-white p-3 [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label="QR code of the staff link" dangerouslySetInnerHTML={{ __html: svg }} />
          <p className="text-sm font-medium">Scan with the staff device</p>
          <p className="text-muted-foreground text-xs break-all">{url}</p>
          <CopyLink url={url} />
        </section>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Plus, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { ConfigRequired } from "@/components/config-required";
import { Button } from "@/components/ui/button";
import { signOutAction } from "@/features/auth/actions";
import { isPlatformAdmin, requireUser } from "@/lib/auth/session";
import { isConfiguredAtRuntime } from "@/components/config-gate";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Your restaurants" };

export default async function DashboardIndexPage() {
  if (!(await isConfiguredAtRuntime())) return <ConfigRequired />;
  const user = await requireUser("/dashboard");
  const supabase = await getSupabaseServerClient();
  await supabase.rpc("accept_staff_invitations");

  const { data: memberships } = await supabase
    .from("staff_memberships")
    .select("restaurant_id")
    .eq("user_id", user.id)
    .eq("status", "active");
  const ids = [...new Set((memberships ?? []).map((m) => m.restaurant_id))];
  const { data: restaurants } = ids.length
    ? await supabase.from("restaurants").select("id, slug, name, status").in("id", ids).order("name")
    : { data: [] };
  const platformAdmin = await isPlatformAdmin();

  if (restaurants?.length === 1 && !platformAdmin) redirect(`/dashboard/${restaurants[0].slug}`);

  return (
    <main className="mx-auto grid min-h-dvh max-w-xl content-start gap-8 px-6 py-12">
      <div className="flex items-center justify-between">
        <Logo />
        <form action={signOutAction}>
          <Button variant="ghost" size="sm" type="submit">
            Sign out
          </Button>
        </form>
      </div>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Your restaurants</h1>
        <p className="text-muted-foreground text-sm">Signed in as {user.email}</p>
      </div>

      {platformAdmin && !user.secondStepDone && (
        <p className="border-warning/40 bg-warning/10 rounded-lg border px-4 py-3 text-sm">
          Protect your admin account: set up two-step login. You need it to open the platform console.
        </p>
      )}

      {restaurants && restaurants.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {restaurants.map((r) => (
            <li key={r.id}>
              <Link href={`/dashboard/${r.slug}`} className="hover:bg-muted/50 flex items-center justify-between px-4 py-3">
                <span>
                  <span className="font-medium">{r.name}</span>
                  {r.status === "suspended" && <span className="text-destructive ml-2 text-xs">Suspended</span>}
                </span>
                <ChevronRight className="text-muted-foreground size-4" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="text-muted-foreground rounded-lg border border-dashed p-6 text-sm">
          You aren&apos;t a member of any restaurant yet. If you were invited, make sure you signed up with the invited
          email address and confirmed it. Otherwise, create your own restaurant.
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href="/onboarding">
            <Plus /> New restaurant
          </Link>
        </Button>
        {platformAdmin && (
          <Button asChild>
            <Link href="/platform">Platform console</Link>
          </Button>
        )}
        {platformAdmin && (
          <Button asChild variant="outline">
            <Link href="/account/two-step">
              <ShieldCheck /> Two-step login
            </Link>
          </Button>
        )}
      </div>
    </main>
  );
}

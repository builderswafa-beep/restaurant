import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { isConfiguredAtRuntime } from "@/components/config-gate";
import { ConfigRequired } from "@/components/config-required";
import { Button } from "@/components/ui/button";
import { TwoStepDevices } from "@/features/auth/components/two-step-forms";
import { verifiedDevices } from "@/features/auth/two-step";
import { isPlatformAdmin, requireUser } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Two-step login" };

export default async function AccountTwoStepPage() {
  if (!(await isConfiguredAtRuntime())) return <ConfigRequired />;
  const user = await requireUser("/account/two-step");
  if (!(await isPlatformAdmin())) notFound();
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.mfa.listFactors();
  return (
    <main className="mx-auto grid max-w-xl gap-8 px-6 py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard" className="w-fit">
          <Logo />
        </Link>
        <Button asChild variant="ghost" size="sm">
          <Link href="/dashboard">
            <ArrowLeft /> Back to restaurants
          </Link>
        </Button>
      </div>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Two-step login</h1>
        <p className="text-muted-foreground text-sm">
          After your password, you also type a code from your phone. Someone who learns your password still can&apos;t get in.
        </p>
        <p className="text-muted-foreground text-sm break-all">Signed in as {user.email}</p>
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          Your devices couldn&apos;t be loaded. Please reload the page.
        </p>
      ) : (
        <TwoStepDevices devices={verifiedDevices(data.all)} />
      )}
    </main>
  );
}

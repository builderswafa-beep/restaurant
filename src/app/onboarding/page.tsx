import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ConfigRequired } from "@/components/config-required";
import { OnboardingForm } from "@/features/onboarding/components/onboarding-form";
import { requireUser } from "@/lib/auth/session";
import { isConfiguredAtRuntime } from "@/components/config-gate";
import { publicEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Set up your restaurant" };

export default async function OnboardingPage() {
  if (!(await isConfiguredAtRuntime())) return <ConfigRequired />;
  await requireUser("/onboarding");
  return (
    <main className="mx-auto grid min-h-dvh max-w-lg content-center gap-8 px-6 py-12">
      <Link href="/dashboard" className="w-fit">
        <Logo />
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Set up your restaurant</h1>
        <p className="text-muted-foreground text-sm">
          This creates your restaurant workspace with a trial subscription. Everything can be changed later in settings.
        </p>
      </div>
      <OnboardingForm appUrl={publicEnv().NEXT_PUBLIC_APP_URL} defaultTimezone="Asia/Kolkata" />
    </main>
  );
}

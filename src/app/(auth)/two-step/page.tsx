import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { signOutAction } from "@/features/auth/actions";
import { TwoStepForm } from "@/features/auth/components/two-step-forms";
import { safeNextPath } from "@/lib/actions";
import { getCurrentUser, needsSecondStep } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Two-step login" };

export default async function TwoStepPage({ searchParams }: PageProps<"/two-step">) {
  const next = safeNextPath((await searchParams).next);
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!(await needsSecondStep())) redirect(next);
  return (
    <div className="grid gap-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Enter your code</h1>
        <p className="text-muted-foreground text-sm">
          Open the authenticator app on your phone and type the 6-digit code for Dinezoq. Signing in as{" "}
          <span className="text-foreground font-medium break-all">{user.email}</span>.
        </p>
      </div>
      <TwoStepForm next={next} />
      <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>Lost your phone? Use a backup device.</span>
        <form action={signOutAction}>
          <Button type="submit" variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
      </div>
    </div>
  );
}

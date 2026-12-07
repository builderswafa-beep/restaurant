import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { UpdatePasswordForm } from "@/features/auth/components/auth-forms";
import { requireUser } from "@/lib/auth/session";
import { ConfigRequired } from "@/components/config-required";
import { isConfiguredAtRuntime } from "@/components/config-gate";

export const metadata: Metadata = { title: "Change password" };

export default async function AccountPasswordPage() {
  if (!(await isConfiguredAtRuntime())) return <ConfigRequired />;
  const user = await requireUser("/account/password");
  return (
    <main className="mx-auto grid max-w-md gap-8 px-6 py-12">
      <Link href="/dashboard" className="w-fit">
        <Logo />
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Change password</h1>
        <p className="text-muted-foreground text-sm">Signed in as {user.email}</p>
      </div>
      <UpdatePasswordForm />
    </main>
  );
}

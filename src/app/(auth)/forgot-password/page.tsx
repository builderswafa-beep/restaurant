import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "@/features/auth/components/auth-forms";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return (
    <div className="grid gap-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
        <p className="text-muted-foreground text-sm">We&apos;ll email you a secure link to choose a new password.</p>
      </div>
      <ForgotPasswordForm />
      <Link href="/login" className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline">
        Back to sign in
      </Link>
    </div>
  );
}

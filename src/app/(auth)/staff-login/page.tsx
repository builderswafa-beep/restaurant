import type { Metadata } from "next";
import Link from "next/link";
import { StaffSignInForm } from "@/features/auth/components/auth-forms";

export const metadata: Metadata = { title: "Staff sign in" };

export default function StaffLoginPage() {
  return (
    <div className="grid gap-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Staff sign in</h1>
        <p className="text-muted-foreground text-sm">Use the username and password your manager gave you.</p>
      </div>
      <StaffSignInForm />
      <p className="text-muted-foreground text-sm">
        Signing in with an email?{" "}
        <Link href="/login" className="text-foreground font-medium underline-offset-4 hover:underline">
          Use email sign-in
        </Link>
      </p>
    </div>
  );
}

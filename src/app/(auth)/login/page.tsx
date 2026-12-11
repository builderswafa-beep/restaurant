import type { Metadata } from "next";
import Link from "next/link";
import { SignInForm } from "@/features/auth/components/auth-forms";
import { safeNextPath } from "@/lib/actions";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const linkError = params.error === "link";
  return (
    <div className="grid gap-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-muted-foreground text-sm">Staff and restaurant owners sign in here.</p>
      </div>
      {linkError && (
        <p role="alert" className="border-warning/40 bg-warning/10 rounded-md border px-3 py-2 text-sm">
          That link is invalid or has expired. Request a new one.
        </p>
      )}
      <SignInForm next={next} />
      <p className="text-muted-foreground text-sm">
        Staff with a username?{" "}
        <Link href="/staff-login" className="text-foreground font-medium underline-offset-4 hover:underline">
          Staff sign in
        </Link>
      </p>
      <p className="text-muted-foreground -mt-4 text-sm">
        New restaurant?{" "}
        <Link href="/signup" className="text-foreground font-medium underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
      <p className="text-muted-foreground -mt-4 text-sm">
        Dining with us?{" "}
        <Link href="/me" className="text-foreground font-medium underline-offset-4 hover:underline">
          Customer login
        </Link>
      </p>
    </div>
  );
}

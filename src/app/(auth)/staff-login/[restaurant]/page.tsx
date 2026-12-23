import type { Metadata } from "next";
import Link from "next/link";
import { StaffSignInForm } from "@/features/auth/components/auth-forms";
import { InstallOnSignIn } from "@/features/stations/components/install-app";
import { PosAppHead } from "@/features/stations/components/pos-app-head";
import { RESTAURANT_CODE_PATTERN } from "@/features/staff/staff-device";

export const metadata: Metadata = { title: "Staff sign in" };

/** Restaurant-specific staff sign-in: staff only type their username and password. */
export default async function RestaurantStaffLoginPage({ params }: PageProps<"/staff-login/[restaurant]">) {
  const { restaurant } = await params;
  const code = decodeURIComponent(restaurant).toLowerCase();
  return (
    <div className="grid gap-6">
      {RESTAURANT_CODE_PATTERN.test(code) && <PosAppHead slug={code} />}
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Staff sign in</h1>
        <p className="text-muted-foreground text-sm">Use the username and password your manager gave you.</p>
      </div>
      <StaffSignInForm restaurant={code} />
      <p className="text-muted-foreground text-sm">
        Forgot your password? Ask your manager to reset it.{" "}
        <Link href="/login" className="text-foreground font-medium underline-offset-4 hover:underline">
          Email sign-in
        </Link>
      </p>
      <p className="text-muted-foreground -mt-4 text-xs">
        Not {code}?{" "}
        <Link href="/staff-login?change=1" className="text-foreground underline-offset-4 hover:underline">
          Use a different restaurant
        </Link>
      </p>
      {RESTAURANT_CODE_PATTERN.test(code) && <InstallOnSignIn />}
    </div>
  );
}

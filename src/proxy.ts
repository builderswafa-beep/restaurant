import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "@/lib/supabase/database.types";
import {
  RESTAURANT_CODE_PATTERN, STAFF_RESTAURANT_COOKIE, STAFF_RESTAURANT_COOKIE_MAX_AGE,
} from "@/features/staff/staff-device";

/** Route prefixes that require a signed-in staff/platform user. */
const PROTECTED_PREFIXES = ["/dashboard", "/station", "/onboarding", "/platform", "/kitchen", "/waiter", "/pos", "/account"];
/** Auth pages a signed-in user should skip. */
const AUTH_PAGES = ["/login", "/signup"];

/**
 * Refreshes the Supabase session cookie on every matched request and performs a
 * coarse sign-in gate. Fine-grained authorization (restaurant, branch,
 * permission) happens server-side in layouts/actions and in Postgres RLS.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next(); // configuration screen handles this

  // Lets dashboard layouts know the requested page (always overwritten, never trusted from the client).
  request.headers.set("x-dineos-path", request.nextUrl.pathname);
  let response = NextResponse.next({ request });
  const supabase = createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  // getClaims() verifies the JWT signature; do not trust getSession() alone.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const { pathname, search } = request.nextUrl;

  // The installed staff app starts at /station/<restaurant>: staff sign in with a username, not an email.
  const appStart = /^\/station\/([^/]+)\/?$/.exec(pathname);
  if (!signedIn && appStart && RESTAURANT_CODE_PATTERN.test(appStart[1])) {
    const staffLogin = request.nextUrl.clone();
    staffLogin.pathname = `/staff-login/${appStart[1]}`;
    staffLogin.search = "";
    return NextResponse.redirect(staffLogin);
  }
  if (!signedIn && PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(login);
  }
  // Staff sign-in: a device that opened its restaurant's link once skips the restaurant code from then on.
  if (pathname === "/staff-login" && !request.nextUrl.searchParams.has("change")) {
    const saved = request.cookies.get(STAFF_RESTAURANT_COOKIE)?.value;
    if (saved && RESTAURANT_CODE_PATTERN.test(saved)) {
      const target = request.nextUrl.clone();
      target.pathname = `/staff-login/${saved}`;
      target.search = "";
      return NextResponse.redirect(target);
    }
  }
  const staffLink = /^\/staff-login\/([^/]+)\/?$/.exec(pathname);
  if (staffLink) {
    const code = decodeURIComponent(staffLink[1]).toLowerCase();
    if (RESTAURANT_CODE_PATTERN.test(code)) {
      response.cookies.set(STAFF_RESTAURANT_COOKIE, code, {
        path: "/", maxAge: STAFF_RESTAURANT_COOKIE_MAX_AGE, sameSite: "lax", httpOnly: true,
        secure: request.nextUrl.protocol === "https:",
      });
    }
  }
  if (signedIn && AUTH_PAGES.includes(pathname)) {
    const home = request.nextUrl.clone();
    home.pathname = "/dashboard";
    home.search = "";
    return NextResponse.redirect(home);
  }
  return response;
}

export const config = {
  matcher: [
    // Skip static assets, image optimisation, public files and the guest menu API
    // (QR diners are not Supabase users).
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icons/|api/public/|api/webhooks/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|mp4|glb|gltf|usdz)$).*)",
  ],
};

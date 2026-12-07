import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
import type { Database } from "./database.types";

/**
 * Per-request Supabase client acting as the signed-in user (RLS enforced).
 * Never cache or share across requests.
 */
export async function getSupabaseServerClient() {
  // Defer to request time (Cache Components) before anything else runs: the
  // Supabase auth client reads the clock (Date.now()) when it loads the session,
  // which Next.js rejects during prerendering. Reading cookies alone is not enough.
  await connection();
  const cookieStore = await cookies();
  const env = publicEnv();
  return createServerClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component: cookies are read-only there. The proxy
          // refreshes the session on every request, so this is safe to ignore.
        }
      },
    },
  });
}

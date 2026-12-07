import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/env.server";
import type { Database } from "./database.types";

/**
 * Privileged client that BYPASSES Row Level Security.
 *
 * Use only in server code paths that perform their own authorization first
 * (guest/QR endpoints validating a table session, verified payment webhooks,
 * platform jobs). Never import from a Client Component — `server-only` makes
 * that a build error.
 */
export function getSupabaseAdminClient() {
  return createClient<Database>(publicEnv().NEXT_PUBLIC_SUPABASE_URL, serverEnv().SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

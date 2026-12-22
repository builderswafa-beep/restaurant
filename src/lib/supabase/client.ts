"use client";

import { createBrowserClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
import type { Database } from "./database.types";

let client: ReturnType<typeof createBrowserClient<Database>> | undefined;

/** Browser Supabase client (publishable key; all access governed by RLS). */
export function getSupabaseBrowserClient() {
  if (!client) {
    const env = publicEnv();
    client = createBrowserClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  }
  return client;
}

/**
 * Hands the signed-in user's token to Realtime. Await this before subscribing:
 * a channel that joins first is checked as a visitor and the database refuses it.
 */
export async function authorizeRealtime() {
  await getSupabaseBrowserClient().realtime.setAuth();
}

let channelSeq = 0;
/** A topic no other channel uses. Reusing one returns the old channel while it is still closing. */
export const uniqueTopic = (name: string) => `${name}:${++channelSeq}`;

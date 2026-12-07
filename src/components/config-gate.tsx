import "server-only";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { ConfigRequired } from "@/components/config-required";
import { isSupabaseConfigured } from "@/lib/env";

/**
 * Configuration is checked at request time, never during prerendering, so a
 * build made without environment variables does not bake the setup screen into
 * static HTML. Must render inside a <Suspense> boundary (or loading.tsx).
 */
export async function isConfiguredAtRuntime(): Promise<boolean> {
  await connection();
  return isSupabaseConfigured();
}

export async function ConfigGate({ children, embedded = false }: { children: ReactNode; embedded?: boolean }) {
  return (await isConfiguredAtRuntime()) ? children : <ConfigRequired embedded={embedded} />;
}

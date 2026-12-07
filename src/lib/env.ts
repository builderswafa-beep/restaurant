import { z } from "zod";

/**
 * Public (browser-safe) configuration. Only NEXT_PUBLIC_* values may live here.
 * Values are read with literal `process.env.X` access so Next.js can inline them.
 */
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
});

export type PublicEnv = z.infer<typeof publicSchema>;

export class ConfigurationError extends Error {
  constructor(public readonly missing: string[]) {
    super(`Missing or invalid configuration: ${missing.join(", ")}`);
    this.name = "ConfigurationError";
  }
}

function readPublic() {
  return publicSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || undefined,
  });
}

export function isSupabaseConfigured(): boolean {
  return readPublic().success;
}

export function publicEnv(): PublicEnv {
  const parsed = readPublic();
  if (!parsed.success) {
    throw new ConfigurationError(parsed.error.issues.map((i) => String(i.path[0])));
  }
  return parsed.data;
}

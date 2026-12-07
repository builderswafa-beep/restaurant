import "server-only";
import { z } from "zod";
import { ConfigurationError } from "./env";

/** Server-only secrets. Importing this module from client code fails the build. */
const serverSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(20),
});

export function serverEnv() {
  const parsed = serverSchema.safeParse({
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY,
  });
  if (!parsed.success) {
    throw new ConfigurationError(parsed.error.issues.map((i) => String(i.path[0])));
  }
  return parsed.data;
}

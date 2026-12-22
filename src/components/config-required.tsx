import { Logo } from "@/components/brand/logo";

/** Shown instead of any data-backed page when Supabase credentials are missing. */
export function ConfigRequired({ embedded = false }: { embedded?: boolean }) {
  const body = (
    <div className="space-y-2">
      <h1 className="text-xl font-semibold">Configuration required</h1>
      <p className="text-muted-foreground text-sm">
        Dinezoq needs a Supabase project before it can run. Copy <code className="bg-muted rounded px-1">.env.example</code> to{" "}
        <code className="bg-muted rounded px-1">.env.local</code>, fill in your project URL and keys, apply the database
        migrations and restart the server. See <code className="bg-muted rounded px-1">DEPLOYMENT.md</code>.
      </p>
    </div>
  );
  if (embedded) return body;
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-6">
      <Logo />
      {body}
    </main>
  );
}

import type { ToolContext } from "@/features/assistant/tools";
import type { Permission } from "@/lib/auth/permissions";

// ---------------------------------------------------------------------------
// In-memory stand-in for the Supabase query builder. Only read methods exist,
// so any write attempt by a tool would fail the test.
// ---------------------------------------------------------------------------

export type Row = Record<string, unknown>;
export type Db = Record<string, Row[]>;

function field(row: Row, key: string): unknown {
  return key.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Row)[k] : undefined), row);
}

export function fakeSupabase(db: Db, log: string[] = []) {
  return {
    from(table: string) {
      log.push(table);
      let rows = [...(db[table] ?? [])];
      let slice: [number, number] | null = null;
      let limit: number | null = null;
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => ((rows = rows.filter((r) => field(r, k) === v)), b),
        neq: (k: string, v: unknown) => ((rows = rows.filter((r) => field(r, k) !== v)), b),
        gte: (k: string, v: string) => ((rows = rows.filter((r) => String(field(r, k)) >= v)), b),
        lte: (k: string, v: string) => ((rows = rows.filter((r) => String(field(r, k)) <= v)), b),
        lt: (k: string, v: string) => ((rows = rows.filter((r) => String(field(r, k)) < v)), b),
        in: (k: string, vs: unknown[]) => ((rows = rows.filter((r) => vs.includes(field(r, k)))), b),
        ilike: (k: string, p: string) => {
          const needle = p.replaceAll("%", "").toLowerCase();
          rows = rows.filter((r) => String(field(r, k)).toLowerCase().includes(needle));
          return b;
        },
        order: (k: string) => ((rows = [...rows].sort((x, y) => String(field(x, k)).localeCompare(String(field(y, k))))), b),
        range: (from: number, to: number) => ((slice = [from, to]), b),
        limit: (n: number) => ((limit = n), b),
        then<A = { data: Row[]; error: null }, B = never>(
          resolve?: ((v: { data: Row[]; error: null }) => A | PromiseLike<A>) | null,
          reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
        ): Promise<A | B> {
          let out = rows;
          if (slice) out = out.slice(slice[0], slice[1] + 1);
          if (limit !== null) out = out.slice(0, limit);
          return Promise.resolve({ data: out, error: null as null }).then(resolve, reject);
        },
      };
      return b;
    },
  };
}

export const BRANCH = "b1";
export const OTHER = "b2";
export const NOW = new Date("2026-12-21T09:30:00Z"); // 15:00 in Asia/Kolkata

export function ctx(db: Db, perms: Permission[] | "all" = "all", log: string[] = []): ToolContext {
  return {
    supabase: fakeSupabase(db, log) as unknown as ToolContext["supabase"],
    can: (p) => perms === "all" || perms.includes(p),
    restaurant: { id: "r1", name: "Zaviroq Resto", currency: "INR" },
    branch: { id: BRANCH, name: "Main", timeZone: "Asia/Kolkata" },
    today: "2026-12-21",
    now: NOW,
  };
}


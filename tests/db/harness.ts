import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

const here = import.meta.dirname;
const root = path.resolve(here, "../..");
const migrationsDir = path.join(root, "supabase", "migrations");

export type TestDb = PGlite;

/** Boots an in-memory Postgres, installs the Supabase shim and applies every migration in order. */
export async function createTestDb(options: { seed?: boolean } = {}): Promise<TestDb> {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(readFileSync(path.join(here, "supabase-shim.sql"), "utf8"));

  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    try {
      await db.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
    }
  }
  if (options.seed) {
    await db.exec(readFileSync(path.join(root, "supabase", "seed.sql"), "utf8"));
  }
  return db;
}

/** Creates an auth user (as superuser) and returns its id. */
export async function createUser(db: TestDb, email: string): Promise<string> {
  const res = await db.query<{ id: string }>(
    "insert into auth.users (email, email_confirmed_at, raw_user_meta_data) values ($1, now(), $2) returning id",
    [email, JSON.stringify({ full_name: email.split("@")[0] })],
  );
  return res.rows[0].id;
}

/**
 * Runs `fn` as a PostgREST-style authenticated user (or anon when userId is null),
 * inside a transaction that is always rolled back unless `commit` is true.
 */
export async function asUser<T>(
  db: TestDb,
  userId: string | null,
  fn: (tx: Transaction) => Promise<T>,
  { commit = false }: { commit?: boolean } = {},
): Promise<T> {
  return db.transaction(async (tx) => {
    const role = userId ? "authenticated" : "anon";
    await tx.exec(`set local role ${role}`);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(userId ? { sub: userId, role } : { role }),
    ]);
    const result = await fn(tx);
    if (!commit) await tx.rollback();
    return result;
  }) as Promise<T>;
}

/** Runs SQL as the database owner (service-role equivalent: bypasses RLS). */
export async function asService<T>(db: TestDb, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => fn(tx));
}

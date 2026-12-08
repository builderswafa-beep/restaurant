import { createHash, randomBytes } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Migration 20261208000600: restaurant UPI ID and the guest's amount due. */
let db: TestDb;
let restaurant: string;
let branch: string;

type Row = Record<string, unknown>;
async function one<T = Row>(tx: Transaction | TestDb, sql: string, params: unknown[] = []): Promise<T> {
  return (await tx.query<T>(sql, params)).rows[0];
}

async function newGuest(label: string) {
  const token = randomBytes(24).toString("base64url");
  const hash = createHash("sha256").update(randomBytes(32)).digest("hex");
  const s = await asService(db, async (tx) => {
    const table = (await one<{ id: string }>(tx, "insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, $3) returning id", [restaurant, branch, label])).id;
    await tx.query("insert into public.table_qr_tokens (restaurant_id, branch_id, table_id, token) values ($1, $2, $3, $4)", [restaurant, branch, table, token]);
    return (await one<{ s: { session_id: string } }>(tx, "select public.open_guest_session($1, $2) as s", [token, hash])).s;
  });
  return { session: s.session_id, hash };
}

const state = (hash: string) =>
  asService(db, async (tx) => (await one<{ s: { bill: Row | null; upi: Row | null } }>(tx, "select public.guest_session_state($1) as s", [hash])).s);

async function invoice(session: string, status: string, total: number, paid: number) {
  await asService(db, (tx) =>
    tx.query(
      "insert into public.invoices (restaurant_id, branch_id, table_session_id, invoice_number, status, currency, total_minor, paid_minor, issued_at) values ($1, $2, $3, $4, $5, 'INR', $6, $7, now())",
      [restaurant, branch, session, `U-${randomBytes(4).toString("hex")}`, status, total, paid],
    ),
  );
}

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  const owner = await createUser(db, "owner@upi.test");
  restaurant = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('UPI Co', 'upi-co', 'Main', 'MAIN', 'INR') as id")).id, { commit: true });
  branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
});

afterAll(async () => {
  await db?.close();
});

describe("UPI payments", () => {
  it("guest sees no bill and no UPI until both exist", async () => {
    const g = await newGuest("U1");
    expect(await state(g.hash)).toMatchObject({ bill: null, upi: null });
  });

  it("sums what is still due on issued bills and exposes the UPI ID", async () => {
    await asService(db, (tx) => tx.query("update public.restaurant_settings set upi_vpa = 'upico@okaxis' where restaurant_id = $1", [restaurant]));
    const g = await newGuest("U2");
    await invoice(g.session, "issued", 30000, 0);
    await invoice(g.session, "partially_paid", 20000, 5000);
    await invoice(g.session, "paid", 10000, 10000);
    await invoice(g.session, "draft", 9000, 0);
    const s = await state(g.hash);
    expect(s.bill).toMatchObject({ due_minor: 45000, currency: "INR" });
    expect((s.bill!.numbers as string[]).length).toBe(2);
    expect(s.upi).toEqual({ vpa: "upico@okaxis", payee: "UPI Co" });
  });

  it("rejects UPI IDs that aren't name@bank", async () => {
    for (const bad of ["upico", "a@1bank", "x@y", "bad id@okaxis", "upi://pay?pa=x@ok"]) {
      await expect(asService(db, (tx) => tx.query("update public.restaurant_settings set upi_vpa = $2 where restaurant_id = $1", [restaurant, bad]))).rejects.toThrow();
    }
  });
});

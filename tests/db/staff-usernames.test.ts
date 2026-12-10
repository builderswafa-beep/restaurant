import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Migration 20261210000100: owner-created staff accounts with a username. */
let db: TestDb;
let owner: string;
let restaurant: string;
let waiterRole: string;

async function one<T = Record<string, unknown>>(tx: Transaction | TestDb, sql: string, params: unknown[] = []): Promise<T> {
  return (await tx.query<T>(sql, params)).rows[0];
}
const addLogin = (tx: Transaction, user: string, username: string) =>
  tx.query(
    "insert into public.staff_memberships (restaurant_id, user_id, role_id, status, display_name, login_username) values ($1, $2, $3, 'active', 'Ravi', $4)",
    [restaurant, user, waiterRole, username],
  );

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@usernames.test");
  restaurant = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('User Co', 'user-co', 'Main', 'MAIN', 'INR') as id")).id, { commit: true });
  waiterRole = (await one<{ id: string }>(db, "select id from public.roles where restaurant_id = $1 and key = 'waiter'", [restaurant])).id;
});

afterAll(async () => {
  await db?.close();
});

describe("staff usernames", () => {
  it("lets the owner add a username account", async () => {
    const ravi = await createUser(db, "ravi@r.staff.dineos.invalid");
    await asUser(db, owner, (tx) => addLogin(tx, ravi, "ravi"), { commit: true });
    expect(await one(db, "select login_username, status from public.staff_memberships where user_id = $1", [ravi])).toEqual({ login_username: "ravi", status: "active" });
  });

  it("keeps usernames unique within a restaurant", async () => {
    const other = await createUser(db, "ravi2@r.staff.dineos.invalid");
    await expect(asUser(db, owner, (tx) => addLogin(tx, other, "ravi"))).rejects.toThrow(/staff_memberships_login_username_key|duplicate/);
  });

  it("rejects badly formed usernames", async () => {
    const bad = await createUser(db, "bad@r.staff.dineos.invalid");
    for (const name of ["Ab", "has space", "UPPER", "-dash"]) {
      await expect(asUser(db, owner, (tx) => addLogin(tx, bad, name))).rejects.toThrow(/check/i);
    }
  });

  it("does not let staff without staff.manage add accounts", async () => {
    const ravi = (await one<{ user_id: string }>(db, "select user_id from public.staff_memberships where login_username = 'ravi'")).user_id;
    const sneaky = await createUser(db, "sneaky@r.staff.dineos.invalid");
    await expect(asUser(db, ravi, (tx) => addLogin(tx, sneaky, "sneaky"))).rejects.toThrow(/row-level security|permission/i);
  });
});

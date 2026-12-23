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
const staffEmail = (username: string) => `${username}@r-${restaurant}.staff.dineos.invalid`;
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
    const ravi = await createUser(db, staffEmail("ravi"));
    await asUser(db, owner, (tx) => addLogin(tx, ravi, "ravi"), { commit: true });
    expect(await one(db, "select login_username, status from public.staff_memberships where user_id = $1", [ravi])).toEqual({ login_username: "ravi", status: "active" });
  });

  it("keeps usernames unique within a restaurant", async () => {
    const ravi = (await one<{ user_id: string }>(db, "select user_id from public.staff_memberships where login_username = 'ravi'")).user_id;
    const branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
    await expect(
      asUser(db, owner, (tx) =>
        tx.query(
          "insert into public.staff_memberships (restaurant_id, user_id, role_id, branch_id, status, login_username) values ($1, $2, $3, $4, 'active', 'ravi')",
          [restaurant, ravi, waiterRole, branch],
        ),
      ),
    ).rejects.toThrow(/staff_memberships_login_username_key/);
  });

  it("rejects badly formed usernames", async () => {
    for (const name of ["ab", "has space", "-dash"]) {
      const bad = await createUser(db, staffEmail(name));
      await expect(asUser(db, owner, (tx) => addLogin(tx, bad, name))).rejects.toThrow(/check/i);
    }
  });

  it("does not let staff without staff.manage add accounts", async () => {
    const ravi = (await one<{ user_id: string }>(db, "select user_id from public.staff_memberships where login_username = 'ravi'")).user_id;
    const sneaky = await createUser(db, staffEmail("sneaky"));
    await expect(asUser(db, ravi, (tx) => addLogin(tx, sneaky, "sneaky"))).rejects.toThrow(/row-level security|permission/i);
  });

  describe("a username never lands on somebody's own account", () => {
    let admin: string;
    let branch: string;
    const refused = /only be used with its own staff login/;

    beforeAll(async () => {
      admin = await createUser(db, "admin@usernames.test");
      branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
      await db.query(
        "insert into public.staff_memberships (restaurant_id, user_id, role_id, status) values ($1, $2, (select id from public.roles where restaurant_id = $1 and key = 'admin'), 'active')",
        [restaurant, admin],
      );
    });

    it("stops an admin attaching one to the owner", async () => {
      await expect(
        asUser(db, admin, (tx) =>
          tx.query(
            "insert into public.staff_memberships (restaurant_id, user_id, role_id, branch_id, status, login_username) values ($1, $2, $3, $4, 'active', 'victim')",
            [restaurant, owner, waiterRole, branch],
          ),
        ),
      ).rejects.toThrow(refused);
    });

    it("stops another restaurant's owner attaching one to a stranger or to our staff login", async () => {
      const other = await createUser(db, "other-owner@usernames.test");
      const theirs = await asUser(db, other, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Other Co', 'other-co', 'Main', 'MAIN', 'INR') as id")).id, { commit: true });
      const ravi = (await one<{ user_id: string }>(db, "select user_id from public.staff_memberships where login_username = 'ravi'")).user_id;
      for (const victim of [owner, ravi]) {
        await expect(
          asUser(db, other, (tx) =>
            tx.query(
              "insert into public.staff_memberships (restaurant_id, user_id, role_id, status, login_username) values ($1, $2, (select id from public.roles where restaurant_id = $1 and key = 'waiter'), 'active', 'ravi')",
              [theirs, victim],
            ),
          ),
        ).rejects.toThrow(refused);
      }
    });

    it("stops it on an invitation, a later edit, or by swapping the account", async () => {
      await expect(
        asUser(db, admin, (tx) =>
          tx.query(
            "insert into public.staff_memberships (restaurant_id, invited_email, role_id, status, login_username) values ($1, 'x@usernames.test', $2, 'invited', 'victim')",
            [restaurant, waiterRole],
          ),
        ),
      ).rejects.toThrow(refused);
      const cook = await createUser(db, "cook@usernames.test");
      await db.query("insert into public.staff_memberships (restaurant_id, user_id, role_id, status) values ($1, $2, $3, 'active')", [restaurant, cook, waiterRole]);
      await expect(asUser(db, admin, (tx) => tx.query("update public.staff_memberships set login_username = 'victim' where user_id = $1", [cook]))).rejects.toThrow(refused);
      const stranger = await createUser(db, "stranger@usernames.test");
      await expect(asUser(db, admin, (tx) => tx.query("update public.staff_memberships set user_id = $1 where login_username = 'ravi'", [stranger]))).rejects.toThrow(refused);
    });

    it("still lets an admin edit and switch off a real staff login", async () => {
      const rows = await asUser(db, admin, async (tx) =>
        (await tx.query("update public.staff_memberships set branch_id = $1, status = 'deactivated' where login_username = 'ravi' returning status", [branch])).rows,
      );
      expect(rows).toEqual([{ status: "deactivated" }]);
    });
  });
});

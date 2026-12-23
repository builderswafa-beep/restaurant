import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Migration 20261223000200: a password-only session has no access once an authenticator device is set up. */
let db: TestDb;
let admin: string;
let owner: string;
let restaurant: string;

const access = (user: string, aal?: "aal1" | "aal2") =>
  asUser(db, user, async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, role: "authenticated", ...(aal ? { aal } : {}) })]);
    const { rows } = await tx.query<{ admin: boolean; member: boolean; manage: boolean; branches: number; roles: number; restaurants: number; waiting: boolean }>(
      `select app.is_platform_admin() as admin, app.is_member($1) as member, app.has_permission($1, 'staff.manage') as manage,
              (select count(*)::int from public.branches) as branches, (select count(*)::int from public.roles where restaurant_id = $1) as roles,
              (select count(*)::int from public.restaurants) as restaurants, public.needs_second_step() as waiting`,
      [restaurant],
    );
    return rows[0];
  });
const addDevice = (user: string, status: string) =>
  db.query("insert into auth.mfa_factors (user_id, status) values ($1, $2::auth.factor_status)", [user, status]);

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  admin = await createUser(db, "admin@two-step.test");
  owner = await createUser(db, "owner@two-step.test");
  await db.query("insert into public.platform_admins (user_id) values ($1)", [admin]);
  const create = (user: string, slug: string) =>
    asUser(db, user, async (tx) => (await tx.query<{ id: string }>("select public.create_restaurant('Step Co', $1, 'Main', 'MAIN', 'INR') as id", [slug])).rows[0].id, { commit: true });
  restaurant = await create(admin, "step-co");
  await create(owner, "owner-co");
});

afterAll(async () => {
  await db?.close();
});

describe("two-step login", () => {
  it("changes nothing for an account without a device, or with setup not finished", async () => {
    expect(await access(admin, "aal1")).toMatchObject({ admin: true, member: true, manage: true });
    await addDevice(admin, "unverified");
    expect(await access(admin, "aal1")).toMatchObject({ admin: true, member: true, manage: true });
  });

  it("gives a password-only session nothing once a device is verified", async () => {
    await addDevice(admin, "verified");
    for (const aal of ["aal1", undefined] as const) {
      expect(await access(admin, aal)).toEqual({ admin: false, member: false, manage: false, branches: 0, roles: 0, restaurants: 0, waiting: true });
    }
  });

  it("gives full access after the code", async () => {
    const full = await access(admin, "aal2");
    expect(full).toMatchObject({ admin: true, member: true, manage: true, waiting: false });
    expect(full.branches).toBeGreaterThan(0);
  });

  it("does not affect other accounts", async () => {
    const other = await access(owner, "aal1");
    expect(other).toMatchObject({ admin: false, member: false, waiting: false });
    expect(other.branches).toBe(1);
  });
});

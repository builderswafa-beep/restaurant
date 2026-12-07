import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

/**
 * Security tests for tenant isolation, RBAC and data-integrity guards.
 * Each test runs inside a rolled-back transaction unless stated otherwise.
 */
let db: TestDb;
let ownerA: string;
let ownerB: string;
let waiterA: string;
let branchMgrA: string;
let outsider: string;
let restaurantA: string;
let restaurantB: string;
let branchA1: string;
let branchA2: string;

async function createRestaurant(userId: string, slug: string): Promise<string> {
  return asUser(
    db,
    userId,
    async (tx) => {
      const res = await tx.query<{ id: string }>(
        "select public.create_restaurant($1, $2, $3) as id",
        [`Restaurant ${slug}`, slug, "Main branch"],
      );
      return res.rows[0].id;
    },
    { commit: true },
  );
}

async function roleId(restaurant: string, key: string): Promise<string> {
  const r = await db.query<{ id: string }>("select id from public.roles where restaurant_id = $1 and key = $2", [restaurant, key]);
  return r.rows[0].id;
}

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  ownerA = await createUser(db, "owner-a@test.local");
  ownerB = await createUser(db, "owner-b@test.local");
  waiterA = await createUser(db, "waiter-a@test.local");
  branchMgrA = await createUser(db, "manager-a@test.local");
  outsider = await createUser(db, "outsider@test.local");

  restaurantA = await createRestaurant(ownerA, "restaurant-a");
  restaurantB = await createRestaurant(ownerB, "restaurant-b");

  // Upgrade A to the multi-branch dev plan so a second branch is allowed.
  await asService(db, async (tx) => {
    await tx.query(
      `update public.restaurant_subscriptions set plan_id = (select id from public.subscription_plans where code = 'dev-growth')
       where restaurant_id = $1`,
      [restaurantA],
    );
  });

  branchA1 = (await db.query<{ id: string }>("select id from public.branches where restaurant_id = $1", [restaurantA])).rows[0].id;
  branchA2 = await asUser(
    db,
    ownerA,
    async (tx) =>
      (await tx.query<{ id: string }>(
        "insert into public.branches (restaurant_id, name, code) values ($1, 'Second branch', 'B2') returning id",
        [restaurantA],
      )).rows[0].id,
    { commit: true },
  );

  // Staff: a waiter limited to branch 1, a branch manager limited to branch 2.
  // (PGlite is single-connection: resolve ids before opening a transaction.)
  const waiterRole = await roleId(restaurantA, "waiter");
  const managerRole = await roleId(restaurantA, "branch_manager");
  await asService(db, async (tx) => {
    await tx.query(
      "insert into public.staff_memberships (restaurant_id, user_id, role_id, branch_id, status) values ($1, $2, $3, $4, 'active')",
      [restaurantA, waiterA, waiterRole, branchA1],
    );
    await tx.query(
      "insert into public.staff_memberships (restaurant_id, user_id, role_id, branch_id, status) values ($1, $2, $3, $4, 'active')",
      [restaurantA, branchMgrA, managerRole, branchA2],
    );
  });

  // A table in each branch of A, and one in B.
  await asService(db, async (tx) => {
    await tx.query(
      "insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, 'T1'), ($1, $3, 'T1')",
      [restaurantA, branchA1, branchA2],
    );
    const bBranch = (await tx.query<{ id: string }>("select id from public.branches where restaurant_id = $1", [restaurantB])).rows[0].id;
    await tx.query("insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, 'B-T1')", [restaurantB, bBranch]);
  });
});

afterAll(async () => {
  await db?.close();
});

describe("restaurant onboarding", () => {
  it("creates settings, a branch, restaurant-scoped roles, owner membership and a trial", async () => {
    const r = await db.query<{ roles: number; settings: number; subs: string; members: number }>(
      `select
        (select count(*)::int from public.roles where restaurant_id = $1) as roles,
        (select count(*)::int from public.restaurant_settings where restaurant_id = $1) as settings,
        (select status::text from public.restaurant_subscriptions where restaurant_id = $1) as subs,
        (select count(*)::int from public.staff_memberships where restaurant_id = $1 and user_id = $2 and status = 'active') as members`,
      [restaurantB, ownerB],
    );
    expect(r.rows[0]).toEqual({ roles: 9, settings: 1, subs: "trialing", members: 1 });
  });

  it("rejects unauthenticated onboarding", async () => {
    await expect(
      asUser(db, null, (tx) => tx.query("select public.create_restaurant('X', 'x-co', 'Main')")),
    ).rejects.toThrow(/permission denied/);
  });

  it("rejects onboarding on behalf of another user unless platform admin", async () => {
    await expect(
      asUser(db, outsider, (tx) =>
        tx.query("select public.create_restaurant('X', 'x-co', 'Main', 'MAIN', 'INR', 'Asia/Kolkata', null, $1)", [ownerA]),
      ),
    ).rejects.toThrow(/platform administrators/);
  });

  it("rejects duplicate slugs", async () => {
    await expect(
      asUser(db, outsider, (tx) => tx.query("select public.create_restaurant('Dup', 'restaurant-a', 'Main')")),
    ).rejects.toThrow(/duplicate key/);
  });
});

describe("tenant isolation", () => {
  it("owner of A cannot see restaurant B or its tables", async () => {
    await asUser(db, ownerA, async (tx) => {
      const rs = await tx.query<{ id: string }>("select id from public.restaurants");
      expect(rs.rows.map((r) => r.id)).toEqual([restaurantA]);
      const tables = await tx.query<{ restaurant_id: string }>("select restaurant_id from public.restaurant_tables");
      expect(tables.rows.every((t) => t.restaurant_id === restaurantA)).toBe(true);
      expect(tables.rows).toHaveLength(2);
    });
  });

  it("owner of A cannot write into restaurant B", async () => {
    const bBranch = (await db.query<{ id: string }>("select id from public.branches where restaurant_id = $1", [restaurantB])).rows[0].id;
    await expect(
      asUser(db, ownerA, (tx) =>
        tx.query("insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, 'evil')", [restaurantB, bBranch]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot attach a row of A to a branch of B (composite FK)", async () => {
    const bBranch = (await db.query<{ id: string }>("select id from public.branches where restaurant_id = $1", [restaurantB])).rows[0].id;
    await expect(
      asService(db, (tx) =>
        tx.query("insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, 'cross')", [restaurantA, bBranch]),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("an outsider sees nothing", async () => {
    await asUser(db, outsider, async (tx) => {
      expect((await tx.query("select * from public.restaurants")).rows).toHaveLength(0);
      expect((await tx.query("select * from public.branches")).rows).toHaveLength(0);
      expect((await tx.query("select * from public.staff_memberships")).rows).toHaveLength(0);
      expect((await tx.query("select * from public.audit_logs")).rows).toHaveLength(0);
    });
  });
});

describe("role-based access", () => {
  it("branch-limited waiter only sees tables of their branch", async () => {
    await asUser(db, waiterA, async (tx) => {
      const t = await tx.query<{ branch_id: string }>("select branch_id from public.restaurant_tables");
      expect(t.rows.map((r) => r.branch_id)).toEqual([branchA1]);
    });
  });

  it("waiter cannot create tables or edit the menu", async () => {
    await expect(
      asUser(db, waiterA, (tx) =>
        tx.query("insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, 'W1')", [restaurantA, branchA1]),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asUser(db, waiterA, (tx) =>
        tx.query("insert into public.menu_categories (restaurant_id, name) values ($1, 'Hack')", [restaurantA]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("waiter cannot read billing or audit data", async () => {
    await asUser(db, waiterA, async (tx) => {
      expect((await tx.query("select * from public.invoices")).rows).toHaveLength(0);
      expect((await tx.query("select * from public.audit_logs")).rows).toHaveLength(0);
    });
  });

  it("branch manager of B2 can manage tables in B2 but not in B1", async () => {
    await asUser(db, branchMgrA, async (tx) => {
      await tx.query("insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, 'M1')", [restaurantA, branchA2]);
    });
    await expect(
      asUser(db, branchMgrA, (tx) =>
        tx.query("insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, 'M2')", [restaurantA, branchA1]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("owner can read the audit log of their restaurant", async () => {
    await asUser(db, ownerA, async (tx) => {
      const r = await tx.query<{ entity_type: string }>("select entity_type from public.audit_logs where restaurant_id = $1", [restaurantA]);
      expect(r.rows.length).toBeGreaterThan(0);
    });
  });

  it("deactivated members lose access immediately", async () => {
    await asService(db, async (tx) => {
      await tx.query("update public.staff_memberships set status = 'deactivated' where user_id = $1", [waiterA]);
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: waiterA })]);
      expect((await tx.query("select * from public.restaurant_tables")).rows).toHaveLength(0);
      await tx.rollback();
    });
  });

  it("suspending a restaurant revokes staff access", async () => {
    await asService(db, async (tx) => {
      await tx.query("update public.restaurants set status = 'suspended' where id = $1", [restaurantA]);
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ownerA })]);
      expect((await tx.query("select * from public.restaurant_tables")).rows).toHaveLength(0);
      await tx.rollback();
    });
  });
});

describe("privilege escalation guards", () => {
  it("admin (non-owner) cannot grant the owner role", async () => {
    const admin = await createUser(db, `admin-${Date.now()}@test.local`);
    const adminRole = await roleId(restaurantA, "admin");
    const ownerRole = await roleId(restaurantA, "owner");
    await asService(db, async (tx) => {
      await tx.query(
        "insert into public.staff_memberships (restaurant_id, user_id, role_id, status) values ($1, $2, $3, 'active')",
        [restaurantA, admin, adminRole],
      );
    });
    await expect(
      asUser(db, admin, async (tx) =>
        tx.query(
          "insert into public.staff_memberships (restaurant_id, invited_email, role_id, status) values ($1, 'x@test.local', $2, 'invited')",
          [restaurantA, ownerRole],
        ),
      ),
    ).rejects.toThrow(/row-level security|Only the restaurant owner/);
  });

  it("staff without staff.manage cannot change memberships (RLS filters the update)", async () => {
    const res = await asUser(db, branchMgrA, (tx) =>
      tx.query("update public.staff_memberships set branch_id = null where user_id = $1", [branchMgrA]),
    );
    expect(res.affectedRows).toBe(0);
  });

  it("a staff manager cannot change their own membership", async () => {
    const admin = await createUser(db, `self-admin-${Date.now()}@test.local`);
    const adminRole = await roleId(restaurantA, "admin");
    await asService(db, async (tx) => {
      await tx.query(
        "insert into public.staff_memberships (restaurant_id, user_id, role_id, branch_id, status) values ($1, $2, $3, $4, 'active')",
        [restaurantA, admin, adminRole, branchA1],
      );
    });
    await expect(
      asUser(db, admin, (tx) =>
        tx.query("update public.staff_memberships set branch_id = null where user_id = $1", [admin]),
      ),
    ).rejects.toThrow(/own membership/);
  });

  it("branch-limited managers cannot create restaurant-wide memberships", async () => {
    const admin = await createUser(db, `branch-admin-${Date.now()}@test.local`);
    const adminRole = await roleId(restaurantA, "admin");
    const waiterRole = await roleId(restaurantA, "waiter");
    await asService(db, async (tx) => {
      await tx.query(
        "insert into public.staff_memberships (restaurant_id, user_id, role_id, branch_id, status) values ($1, $2, $3, $4, 'active')",
        [restaurantA, admin, adminRole, branchA1],
      );
    });
    await expect(
      asUser(db, admin, (tx) =>
        tx.query(
          "insert into public.staff_memberships (restaurant_id, invited_email, role_id, branch_id, status) values ($1, 'new@test.local', $2, null, 'invited')",
          [restaurantA, waiterRole],
        ),
      ),
    ).rejects.toThrow(/row-level security|their branch/);
  });

  it("tenant admins cannot change restaurant status or ownership", async () => {
    await expect(
      asUser(db, ownerA, (tx) => tx.query("update public.restaurants set status = 'active' where id = $1", [restaurantA])),
    ).rejects.toThrow(/platform administrators/);
  });

  it("owner role permissions and owner flag cannot be tampered with", async () => {
    const ownerRole = await roleId(restaurantA, "owner");
    await expect(
      asUser(db, ownerA, (tx) => tx.query("update public.roles set is_owner = false where id = $1", [ownerRole])),
    ).rejects.toThrow(/owner flag/);
  });
});

describe("staff invitations", () => {
  it("an owner invites by email and the confirmed user claims the membership", async () => {
    const cashierRole = await roleId(restaurantA, "cashier");
    await asUser(
      db,
      ownerA,
      (tx) =>
        tx.query(
          "insert into public.staff_memberships (restaurant_id, invited_email, role_id, branch_id, status) values ($1, 'Cashier@Test.local', $2, $3, 'invited')",
          [restaurantA, cashierRole, branchA1],
        ),
      { commit: true },
    );
    const cashier = await createUser(db, "cashier@test.local");
    const accepted = await asUser(
      db,
      cashier,
      async (tx) => (await tx.query<{ n: number }>("select public.accept_staff_invitations() as n")).rows[0].n,
      { commit: true },
    );
    expect(accepted).toBe(1);
    await asUser(db, cashier, async (tx) => {
      const t = await tx.query<{ branch_id: string }>("select branch_id from public.restaurant_tables");
      expect(t.rows.map((r) => r.branch_id)).toEqual([branchA1]);
    });
  });

  it("unconfirmed emails cannot claim invitations", async () => {
    const waiterRole = await roleId(restaurantA, "waiter");
    await asService(db, (tx) =>
      tx.query(
        "insert into public.staff_memberships (restaurant_id, invited_email, role_id, status) values ($1, 'pending@test.local', $2, 'invited')",
        [restaurantA, waiterRole],
      ),
    );
    const res = await db.query<{ id: string }>(
      "insert into auth.users (email) values ('pending@test.local') returning id",
    );
    const accepted = await asUser(db, res.rows[0].id, async (tx) =>
      (await tx.query<{ n: number }>("select public.accept_staff_invitations() as n")).rows[0].n,
    );
    expect(accepted).toBe(0);
  });
});

describe("data integrity", () => {
  it("enforces plan limits on branches", async () => {
    await expect(
      asUser(db, ownerB, (tx) =>
        tx.query("insert into public.branches (restaurant_id, name, code) values ($1, 'Second', 'B2')", [restaurantB]),
      ),
    ).rejects.toThrow(/Plan limit reached/);
  });

  it("allows at most one open session per table", async () => {
    const table = (await db.query<{ id: string }>(
      "select id from public.restaurant_tables where branch_id = $1 limit 1",
      [branchA1],
    )).rows[0].id;
    await expect(
      asService(db, async (tx) => {
        await tx.query("insert into public.table_sessions (restaurant_id, branch_id, table_id) values ($1, $2, $3)", [restaurantA, branchA1, table]);
        await tx.query("insert into public.table_sessions (restaurant_id, branch_id, table_id) values ($1, $2, $3)", [restaurantA, branchA1, table]);
      }),
    ).rejects.toThrow(/duplicate key/);
  });

  it("prevents overlapping reservations on the same table", async () => {
    const table = (await db.query<{ id: string }>(
      "select id from public.restaurant_tables where branch_id = $1 limit 1",
      [branchA1],
    )).rows[0].id;
    await expect(
      asService(db, async (tx) => {
        const ins = `insert into public.reservations (restaurant_id, branch_id, table_id, guest_name, party_size, starts_at, ends_at, status)
                     values ($1, $2, $3, 'Guest', 2, $4, $5, 'confirmed')`;
        await tx.query(ins, [restaurantA, branchA1, table, "2027-01-01T19:00:00Z", "2027-01-01T20:30:00Z"]);
        await tx.query(ins, [restaurantA, branchA1, table, "2027-01-01T20:00:00Z", "2027-01-01T21:00:00Z"]);
      }),
    ).rejects.toThrow(/reservations_no_overlap/);
  });

  it("keeps stock levels in sync with an immutable, de-duplicated ledger", async () => {
    await asService(db, async (tx) => {
      const ing = (await tx.query<{ id: string }>(
        "insert into public.ingredients (restaurant_id, name, base_unit) values ($1, 'Paneer', 'g') returning id",
        [restaurantA],
      )).rows[0].id;
      const mv = `insert into public.stock_movements (restaurant_id, branch_id, ingredient_id, movement_type, quantity, dedupe_key)
                  values ($1, $2, $3, $4, $5, $6)`;
      await tx.query(mv, [restaurantA, branchA1, ing, "opening", 1000, null]);
      await tx.query(mv, [restaurantA, branchA1, ing, "sale_consumption", -150, "consume:item-1"]);
      const level = await tx.query<{ quantity: string }>(
        "select quantity from public.inventory_levels where branch_id = $1 and ingredient_id = $2",
        [branchA1, ing],
      );
      expect(Number(level.rows[0].quantity)).toBe(850);

      await expect(tx.query(mv, [restaurantA, branchA1, ing, "sale_consumption", -150, "consume:item-1"])).rejects.toThrow(/duplicate key/);
      await tx.rollback();
    });
    await expect(
      asService(db, (tx) => tx.query("update public.stock_movements set quantity = 1")),
    ).resolves.toBeDefined(); // no rows â†’ no trigger fire; verified below with a row
    await expect(
      asService(db, async (tx) => {
        const ing = (await tx.query<{ id: string }>(
          "insert into public.ingredients (restaurant_id, name, base_unit) values ($1, 'Rice', 'g') returning id",
          [restaurantA],
        )).rows[0].id;
        await tx.query(
          "insert into public.stock_movements (restaurant_id, branch_id, ingredient_id, movement_type, quantity) values ($1, $2, $3, 'opening', 10)",
          [restaurantA, branchA1, ing],
        );
        await tx.query("update public.stock_movements set quantity = 999");
      }),
    ).rejects.toThrow(/append-only/);
  });

  it("rejects sign-inconsistent stock movements", async () => {
    await expect(
      asService(db, async (tx) => {
        const ing = (await tx.query<{ id: string }>(
          "insert into public.ingredients (restaurant_id, name, base_unit) values ($1, 'Oil', 'ml') returning id",
          [restaurantA],
        )).rows[0].id;
        await tx.query(
          "insert into public.stock_movements (restaurant_id, branch_id, ingredient_id, movement_type, quantity) values ($1, $2, $3, 'wastage', 10)",
          [restaurantA, branchA1, ing],
        );
      }),
    ).rejects.toThrow(/check constraint/);
  });

  it("audit log is append-only", async () => {
    await expect(asService(db, (tx) => tx.query("delete from public.audit_logs"))).rejects.toThrow(/append-only/);
  });
});

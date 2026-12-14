import { randomBytes } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

let db: TestDb;
let owner: string;
let restaurant: string;
let branch: string;

type Row = Record<string, unknown>;
const newKey = () => randomBytes(8).toString("hex");

async function one<T = Row>(tx: Transaction | TestDb, sql: string, params: unknown[] = []): Promise<T> {
  return (await tx.query<T>(sql, params)).rows[0];
}

async function phoneUser(phone: string): Promise<string> {
  return (await one<{ id: string }>(db, "insert into auth.users (phone, phone_confirmed_at) values ($1, now()) returning id", [phone])).id;
}

async function addInvoice(customerId: string, status: "draft" | "issued" | "paid", total = 50000, issuedAt: string | null = null): Promise<string> {
  return asService(db, async (tx) =>
    (await one<{ id: string }>(
      tx,
      "insert into public.invoices (restaurant_id, branch_id, customer_id, invoice_number, status, currency, total_minor, paid_minor, issued_at, created_at) values ($1, $2, $3, $4, $5, 'INR', $6, $7, $8, coalesce($8, now())) returning id",
      [restaurant, branch, customerId, status === "draft" ? null : `SC-${newKey()}`, status, total, status === "paid" ? total : 0, issuedAt],
    )).id,
  );
}

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@scratch.test");
  restaurant = await asUser(
    db,
    owner,
    async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Scratch Bistro', 'scratch-bistro', 'Main') as id")).id,
    { commit: true },
  );
  branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
});

afterAll(async () => {
  await db?.close();
});

async function claim(phone: string, name: string): Promise<{ user: string; customerId: string }> {
  const user = await phoneUser(phone);
  const r = await asUser(
    db,
    user,
    async (tx) => (await one<{ r: Row }>(tx, "select public.claim_customer_account('scratch-bistro', null, $1, false) as r", [name])).r,
    { commit: true },
  );
  return { user, customerId: r.customer_id as string };
}

const scratch = (user: string, round: number) =>
  asUser(db, user, async (tx) => (await one<{ r: Row }>(tx, "select public.scratch_loyalty_pill('scratch-bistro', $1) as r", [round])).r, {
    commit: true,
  });
const card = async (user: string) =>
  (await asUser(db, user, async (tx) => (await one<{ a: Row }>(tx, "select public.customer_account('scratch-bistro') as a")).a)).scratch_card as Row | null;
const configure = (enabled: boolean, points: number, title: string | null, note: string | null = null) =>
  asUser(db, owner, (tx) => tx.query("select public.update_scratch_card_config($1, $2, $3, $4, $5)", [restaurant, enabled, points, title, note]), {
    commit: true,
  });
const setLoyalty = (enabled: boolean) =>
  asUser(db, owner, (tx) => tx.query("select public.update_loyalty_config($1, $2, 1, 100, 0)", [restaurant, enabled]), { commit: true });

describe("loyalty scratch card", () => {
  it("stays hidden until the owner turns it on, and only while loyalty is on", async () => {
    const { user, customerId } = await claim("919822220001", "Meera");
    await addInvoice(customerId, "paid", 35000, "2026-01-01T00:00:00Z"); // before the card existed
    expect(await card(user)).toBeNull();
    await expect(scratch(user, 1)).rejects.toThrow("scratch_card_off");

    await expect(configure(true, 100, null)).rejects.toThrow("invalid_request"); // a reward is required
    await expect(configure(true, 0, "Free dessert")).rejects.toThrow("invalid_request");
    const stranger = await createUser(db, "stranger@scratch.test");
    await expect(
      asUser(db, stranger, (tx) => tx.query("select public.update_scratch_card_config($1, true, 50, 'Free dessert', null)", [restaurant])),
    ).rejects.toThrow("forbidden");

    await setLoyalty(true);
    await configure(true, 50, "Free dessert", "Any dessert from the menu");
    // Bills from before the card was switched on don't count.
    expect(await card(user)).toMatchObject({ cycle: 1, paid_dinings: 0, scratched_rounds: [], points_per_pill: 50, reward_title: "Free dessert", reward_unlocked: false });
    await addInvoice(customerId, "paid", 35000);
    expect(await card(user)).toMatchObject({ paid_dinings: 1 });
    // Switching it off and on again keeps the original start.
    await configure(false, 50, "Free dessert");
    await configure(true, 50, "Free dessert", "Any dessert from the menu");
    expect(await card(user)).toMatchObject({ paid_dinings: 1 });

    await setLoyalty(false);
    expect(await card(user)).toBeNull();
    await setLoyalty(true);
  });

  it("unlocks one circle per paid bill and gives the owner's points once", async () => {
    const { user, customerId } = await claim("919822220002", "Kabir");
    await expect(asUser(db, user, (tx) => tx.query("select * from public.loyalty_scratch_rounds"))).resolves.toMatchObject({ rows: [] });
    await expect(asUser(db, null, (tx) => tx.query("select public.scratch_loyalty_pill('scratch-bistro', 1)"))).rejects.toThrow();

    await addInvoice(customerId, "issued", 30000); // unpaid: unlocks nothing
    await expect(scratch(user, 1)).rejects.toThrow("pill_locked");
    await addInvoice(customerId, "paid", 30000);
    await expect(scratch(user, 2)).rejects.toThrow("pill_locked");

    const first = await scratch(user, 1);
    expect(first).toMatchObject({ newly_scratched: true, points_awarded: 50, scratched_rounds: [1] });
    const again = await scratch(user, 1);
    expect(again).toMatchObject({ newly_scratched: false, points_awarded: 0, loyalty_points: first.loyalty_points });
  });

  it("unlocks the reward after 5 circles; staff give it and a new card starts", async () => {
    const { user, customerId } = await claim("919822220003", "Ria");
    for (let i = 0; i < 6; i++) await addInvoice(customerId, "paid", 40000);
    await expect(asUser(db, owner, (tx) => tx.query("select public.give_scratch_reward($1)", [customerId]))).rejects.toThrow("reward_not_ready");
    for (let round = 1; round <= 5; round++) await scratch(user, round);
    expect(await card(user)).toMatchObject({ cycle: 1, scratched_rounds: [1, 2, 3, 4, 5], reward_unlocked: true, reward_title: "Free dessert" });

    // Staff can see it; customers can't give themselves the reward.
    const seen = await asUser(db, owner, async (tx) => (await tx.query("select cycle, given_at from public.loyalty_scratch_rewards where customer_id = $1", [customerId])).rows);
    expect(seen).toEqual([{ cycle: 1, given_at: null }]);
    await expect(asUser(db, user, (tx) => tx.query("select public.give_scratch_reward($1)", [customerId]))).rejects.toThrow("forbidden");

    await asUser(db, owner, (tx) => tx.query("select public.give_scratch_reward($1)", [customerId]), { commit: true });
    // The 6th paid bill already unlocks circle 1 of the new card.
    expect(await card(user)).toMatchObject({ cycle: 2, paid_dinings: 1, scratched_rounds: [], reward_unlocked: false, rewards_given: 1 });
    expect(await scratch(user, 1)).toMatchObject({ newly_scratched: true, cycle: 2 });
    await expect(asUser(db, owner, (tx) => tx.query("select public.give_scratch_reward($1)", [customerId]))).rejects.toThrow("reward_not_ready");
  });

  it("takes back a circle and its points when a counted bill is fully refunded", async () => {
    const { user, customerId } = await claim("919822220004", "Dev");
    const bills: string[] = [];
    for (let i = 0; i < 5; i++) bills.push(await addInvoice(customerId, "paid", 20000));
    for (let round = 1; round <= 5; round++) await scratch(user, round);
    expect(await card(user)).toMatchObject({ scratched_rounds: [1, 2, 3, 4, 5], reward_unlocked: true });
    const points = async () => (await one<{ p: number }>(db, "select loyalty_points as p from public.customers where id = $1", [customerId])).p;
    const before = await points();

    await asService(db, (tx) => tx.query("update public.invoices set status = 'refunded', refunded_minor = total_minor where id = $1", [bills[0]]));
    expect(await card(user)).toMatchObject({ paid_dinings: 4, scratched_rounds: [1, 2, 3, 4], reward_unlocked: false });
    expect(await points()).toBe(before - 50);

    // A new paid bill unlocks circle 5 again, and scratching it pays again.
    await addInvoice(customerId, "paid", 20000);
    expect(await scratch(user, 5)).toMatchObject({ newly_scratched: true, points_awarded: 50, reward_unlocked: true });
  });
});

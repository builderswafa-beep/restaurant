import { createHash, randomBytes } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Migration 20261211000200: guest customer accounts, the welcome wallet credit and offers. */
let db: TestDb;
let owner: string;
let restaurant: string;
let branch: string;
let dosa: string;

type Row = Record<string, unknown>;
const newHash = () => createHash("sha256").update(randomBytes(32)).digest("hex");
const newKey = () => randomBytes(8).toString("hex");

async function one<T = Row>(tx: Transaction | TestDb, sql: string, params: unknown[] = []): Promise<T> {
  return (await tx.query<T>(sql, params)).rows[0];
}

/** An auth user who signed in with a verified phone (digits only, as Supabase stores it). */
async function phoneUser(phone: string): Promise<string> {
  return (await one<{ id: string }>(db, "insert into auth.users (phone, phone_confirmed_at) values ($1, now()) returning id", [phone])).id;
}

async function newTableGuest(label: string) {
  const token = randomBytes(24).toString("base64url");
  const hash = newHash();
  const r = await asService(db, async (tx) => {
    const table = (await one<{ id: string }>(tx, "insert into public.restaurant_tables (restaurant_id, branch_id, label) values ($1, $2, $3) returning id", [restaurant, branch, label])).id;
    await tx.query("insert into public.table_qr_tokens (restaurant_id, branch_id, table_id, token) values ($1, $2, $3, $4)", [restaurant, branch, table, token]);
    return (await one<{ s: { session_id: string; guest_id: string } }>(tx, "select public.open_guest_session($1, $2) as s", [token, hash])).s;
  });
  return { ...r, hash };
}

async function paidBill(sessionId: string | null, customerId: string | null = null, total = 50000): Promise<string> {
  return asService(db, async (tx) =>
    (await one<{ id: string }>(
      tx,
      "insert into public.invoices (restaurant_id, branch_id, table_session_id, customer_id, invoice_number, status, currency, total_minor, paid_minor) values ($1, $2, $3, $4, $5, 'paid', 'INR', $6, $6) returning id",
      [restaurant, branch, sessionId, customerId, `T-${newKey()}`, total],
    )).id,
  );
}

/** A draft bill with one line, linked to a customer. */
async function draftBill(customerId: string | null, sessionId: string | null = null, lineMinor = 30000): Promise<string> {
  return asService(db, async (tx) => {
    const id = (await one<{ id: string }>(
      tx,
      "insert into public.invoices (restaurant_id, branch_id, table_session_id, customer_id, status, currency) values ($1, $2, $3, $4, 'draft', 'INR') returning id",
      [restaurant, branch, sessionId, customerId],
    )).id;
    await tx.query(
      "insert into public.invoice_items (restaurant_id, invoice_id, description, quantity, unit_price_minor, total_minor) values ($1, $2, 'Thali', 1, $3, $3)",
      [restaurant, id, lineMinor],
    );
    await tx.query("select app.recalculate_invoice($1)", [id]);
    return id;
  });
}

const claim = (user: string, hash: string | null = null, name: string | null = null, consent = false) =>
  asUser(db, user, async (tx) => (await one<{ r: Row }>(tx, "select public.claim_customer_account('wallet-co', $1, $2, $3) as r", [hash, name, consent])).r, { commit: true });

const account = (user: string) =>
  asUser(db, user, async (tx) => (await one<{ a: Row }>(tx, "select public.customer_account('wallet-co') as a")).a);

const applyCredit = (user: string, invoiceId: string, creditId: string) =>
  asUser(db, user, async (tx) => (await one<{ id: string }>(tx, "select public.apply_wallet_credit($1, $2) as id", [invoiceId, creditId])).id, { commit: true });

const creditOf = (customerId: string) =>
  one<Row & { id: string }>(db, "select * from public.customer_wallet_credits where customer_id = $1", [customerId]);

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@wallet.test");
  restaurant = await asUser(db, owner, async (tx) => (await one<{ id: string }>(tx, "select public.create_restaurant('Wallet Co', 'wallet-co', 'Main') as id")).id, { commit: true });
  branch = (await one<{ id: string }>(db, "select id from public.branches where restaurant_id = $1", [restaurant])).id;
  dosa = await asService(db, async (tx) => {
    const category = (await one<{ id: string }>(tx, "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])).id;
    return (await one<{ id: string }>(tx, "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status) values ($1, $2, 'Dosa', 'dosa', 12000, 'published') returning id", [restaurant, category])).id;
  });
  await asUser(db, owner, (tx) => tx.query("select public.update_loyalty_config($1, true, 1, 100, 0)", [restaurant]), { commit: true });
});

afterAll(async () => {
  await db?.close();
});

describe("signing up", () => {
  it("needs a signed-in user with a verified phone", async () => {
    await expect(asUser(db, null, (tx) => tx.query("select public.claim_customer_account('wallet-co')"))).rejects.toThrow();
    const noContact = (await one<{ id: string }>(db, "insert into auth.users (email) values ('unconfirmed@wallet.test') returning id")).id;
    await expect(claim(noContact)).rejects.toThrow("phone_required");
    const unverified = (await one<{ id: string }>(db, "insert into auth.users (phone) values ('919000000001') returning id")).id;
    await expect(claim(unverified)).rejects.toThrow("phone_required");
    await expect(
      asUser(db, await phoneUser("919000000002"), (tx) => tx.query("select public.claim_customer_account('no-such-place')")),
    ).rejects.toThrow("not_found");
  });

  it("after a paid table bill: links the visit, starts loyalty from that bill and grants the welcome credit once", async () => {
    const g = await newTableGuest("A1");
    await asService(db, (tx) =>
      tx.query("select public.place_guest_order($1, $2, $3::jsonb, null, null, null)", [g.hash, newKey(), JSON.stringify([{ menu_item_id: dosa, quantity: 1 }])]),
    );
    const bill = await paidBill(g.session_id, null, 45000);
    const user = await phoneUser("919811111111");

    const r = await claim(user, g.hash, "Asha", true);
    expect(r).toMatchObject({ credit_granted: true, credit_amount_minor: 10000 });
    const customerId = r.customer_id as string;

    const c = await one<Row>(db, "select user_id, phone, full_name, marketing_consent, loyalty_points from public.customers where id = $1", [customerId]);
    expect(c).toMatchObject({ user_id: user, phone: "+919811111111", full_name: "Asha", marketing_consent: true, loyalty_points: 450 });
    expect((await one<Row>(db, "select customer_id from public.invoices where id = $1", [bill])).customer_id).toBe(customerId);
    expect((await one<Row>(db, "select customer_id from public.table_session_guests where id = $1", [g.guest_id])).customer_id).toBe(customerId);

    const credit = await creditOf(customerId);
    expect(credit).toMatchObject({ kind: "welcome", claimed_phone: "919811111111", earned_invoice_id: bill, earned_session_id: g.session_id, redeemed_at: null });
    const days = (new Date(credit.expires_at as string).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89);
    expect(days).toBeLessThan(91);

    // Signing in again changes nothing.
    expect(await claim(user, g.hash)).toMatchObject({ customer_id: customerId, credit_granted: false });
    expect((await one<{ n: number }>(db, "select count(*)::int n from public.customer_wallet_credits where restaurant_id = $1 and claimed_phone = '919811111111'", [restaurant])).n).toBe(1);
    expect((await one<{ n: number }>(db, "select count(*)::int n from public.loyalty_transactions where invoice_id = $1", [bill])).n).toBe(1);
    const events = (await db.query<Row>("select kind, amount_minor from public.customer_wallet_events where credit_id = $1", [credit.id])).rows;
    expect(events).toEqual([{ kind: "granted", amount_minor: 10000 }]);
  });

  it("joins the record staff already made for the same number", async () => {
    const existing = await asService(db, async (tx) =>
      (await one<{ id: string }>(tx, "insert into public.customers (restaurant_id, full_name, phone) values ($1, 'Ravi K', '9822222222') returning id", [restaurant])).id,
    );
    await paidBill(null, existing);
    const user = await phoneUser("919822222222");
    const r = await claim(user, null, "Someone Else");
    expect(r).toMatchObject({ customer_id: existing, credit_granted: true });
    expect(await one<Row>(db, "select user_id, full_name, phone from public.customers where id = $1", [existing])).toEqual({
      user_id: user,
      full_name: "Ravi K",
      phone: "9822222222",
    });
  });

  it("gives no credit until there is a paid bill, then grants it on the next sign-in", async () => {
    const user = await phoneUser("919833333333");
    const r = await claim(user);
    expect(r).toMatchObject({ credit_granted: false });
    expect(await creditOf(r.customer_id as string)).toBeUndefined();
    await paidBill(null, r.customer_id as string);
    expect(await claim(user)).toMatchObject({ credit_granted: true });
  });

  it("can't be earned twice by the same phone, even after the customer record is deleted", async () => {
    const user = await phoneUser("919844444444");
    const first = await claim(user);
    await paidBill(null, first.customer_id as string);
    expect(await claim(user)).toMatchObject({ credit_granted: true });
    await asUser(db, owner, (tx) => tx.query("delete from public.customers where id = $1", [first.customer_id]), { commit: true });

    const again = await claim(user);
    expect(again.customer_id).not.toBe(first.customer_id);
    await paidBill(null, again.customer_id as string);
    expect(await claim(user)).toMatchObject({ credit_granted: false });
  });

  it("follows the owner's settings, and grants nothing when turned off", async () => {
    await expect(
      asUser(db, await phoneUser("919855555550"), (tx) => tx.query("select public.update_welcome_credit_config($1, true, 20000, 0, null)", [restaurant])),
    ).rejects.toThrow("forbidden");
    await expect(asUser(db, owner, (tx) => tx.query("select public.update_welcome_credit_config($1, true, 50, 0, 30)", [restaurant]))).rejects.toThrow("invalid_request");

    await asUser(db, owner, (tx) => tx.query("select public.update_welcome_credit_config($1, true, 25000, 100000, null)", [restaurant]), { commit: true });
    const user = await phoneUser("919855555555");
    const r = await claim(user);
    await paidBill(null, r.customer_id as string);
    expect(await claim(user)).toMatchObject({ credit_granted: true, credit_amount_minor: 25000, credit_expires_at: null });
    expect(await creditOf(r.customer_id as string)).toMatchObject({ min_bill_minor: 100000, expires_at: null });

    await asUser(db, owner, (tx) => tx.query("select public.update_welcome_credit_config($1, false, 10000, 0, 90)", [restaurant]), { commit: true });
    const off = await phoneUser("919855555556");
    const r2 = await claim(off);
    await paidBill(null, r2.customer_id as string);
    expect(await claim(off)).toMatchObject({ credit_granted: false });
    await asUser(db, owner, (tx) => tx.query("select public.update_welcome_credit_config($1, true, 10000, 0, 90)", [restaurant]), { commit: true });
  });
});

describe("using the credit at the till", () => {
  async function member(phone: string) {
    const g = await newTableGuest(`W${phone.slice(-4)}`);
    await paidBill(g.session_id, null, 40000);
    const user = await phoneUser(phone);
    const r = await claim(user, g.hash);
    const customerId = r.customer_id as string;
    return { user, customerId, sessionId: g.session_id, credit: await creditOf(customerId) };
  }

  it("is never usable on the visit it was earned on", async () => {
    const m = await member("919866666661");
    const sameVisit = await draftBill(m.customerId, m.sessionId);
    await expect(applyCredit(owner, sameVisit, m.credit.id)).rejects.toThrow("wallet_credit_same_visit");
    await expect(applyCredit(owner, m.credit.earned_invoice_id as string, m.credit.id)).rejects.toThrow("invalid_transition");
  });

  it("takes the credit off a later bill once, and keeps an audit trail", async () => {
    const m = await member("919866666662");
    const bill = await draftBill(m.customerId);
    await applyCredit(owner, bill, m.credit.id);

    const inv = await one<Row>(db, "select subtotal_minor, discount_minor from public.invoices where id = $1", [bill]);
    expect(inv).toMatchObject({ subtotal_minor: 30000, discount_minor: 10000 });
    expect(await creditOf(m.customerId)).toMatchObject({ redeemed_invoice_id: bill, redeemed_amount_minor: 10000 });

    await expect(applyCredit(owner, bill, m.credit.id)).rejects.toThrow("wallet_credit_used");
    const other = await draftBill(m.customerId);
    await expect(applyCredit(owner, other, m.credit.id)).rejects.toThrow("wallet_credit_used");

    const events = (await db.query<Row>("select kind, amount_minor, invoice_id from public.customer_wallet_events where credit_id = $1 order by created_at", [m.credit.id])).rows;
    expect(events.map((e) => e.kind)).toEqual(["granted", "applied"]);
    await expect(asService(db, (tx) => tx.query("delete from public.customer_wallet_events where credit_id = $1", [m.credit.id]))).rejects.toThrow();
  });

  it("only uses what the bill can take, and only for the bill's own customer", async () => {
    const m = await member("919866666663");
    const n = await member("919866666664");
    const small = await draftBill(m.customerId, null, 6000);
    await expect(applyCredit(owner, small, n.credit.id)).rejects.toThrow("wallet_credit_invalid");
    await applyCredit(owner, small, m.credit.id);
    expect(await one<Row>(db, "select discount_minor, total_minor from public.invoices where id = $1", [small])).toMatchObject({ discount_minor: 6000 });
    expect(await creditOf(m.customerId)).toMatchObject({ redeemed_amount_minor: 6000 });

    // The credit can't move to another customer with the bill.
    await expect(
      asUser(db, owner, (tx) => tx.query("select public.set_invoice_customer($1, $2)", [small, n.customerId])),
    ).rejects.toThrow("wallet_applied");
    const noCustomer = await draftBill(null);
    await expect(applyCredit(owner, noCustomer, n.credit.id)).rejects.toThrow("customer_not_linked");
  });

  it("comes back when the discount is removed or the bill is voided", async () => {
    const m = await member("919866666665");
    const bill = await draftBill(m.customerId);
    const discountId = await applyCredit(owner, bill, m.credit.id);
    await asUser(db, owner, (tx) => tx.query("select public.remove_invoice_discount($1)", [discountId]), { commit: true });
    expect(await creditOf(m.customerId)).toMatchObject({ redeemed_at: null, redeemed_invoice_id: null });

    await applyCredit(owner, bill, m.credit.id);
    await asUser(db, owner, (tx) => tx.query("select public.void_invoice($1, 'Wrong table')", [bill]), { commit: true });
    expect(await creditOf(m.customerId)).toMatchObject({ redeemed_at: null });

    const kinds = (await db.query<{ kind: string }>("select kind from public.customer_wallet_events where credit_id = $1 order by created_at", [m.credit.id])).rows.map((e) => e.kind);
    expect(kinds).toEqual(["granted", "applied", "released", "applied", "released"]);

    const next = await draftBill(m.customerId);
    await applyCredit(owner, next, m.credit.id);
    expect(await creditOf(m.customerId)).toMatchObject({ redeemed_invoice_id: next });
  });

  it("respects the minimum bill and the expiry", async () => {
    const m = await member("919866666666");
    await asService(db, (tx) => tx.query("update public.customer_wallet_credits set min_bill_minor = 50000 where id = $1", [m.credit.id]));
    const bill = await draftBill(m.customerId, null, 30000);
    await expect(applyCredit(owner, bill, m.credit.id)).rejects.toThrow("wallet_min_bill");
    await asService(db, (tx) => tx.query("update public.customer_wallet_credits set min_bill_minor = 0, expires_at = now() - interval '1 minute' where id = $1", [m.credit.id]));
    await expect(applyCredit(owner, bill, m.credit.id)).rejects.toThrow("wallet_credit_expired");
  });

  it("customers can't apply credits themselves or read wallet tables directly", async () => {
    const m = await member("919866666667");
    const bill = await draftBill(m.customerId);
    await expect(applyCredit(m.user, bill, m.credit.id)).rejects.toThrow("forbidden");
    const rows = await asUser(db, m.user, async (tx) => (await tx.query("select id from public.customer_wallet_credits")).rows);
    expect(rows).toEqual([]);
    const customers = await asUser(db, m.user, async (tx) => (await tx.query("select id from public.customers")).rows);
    expect(customers).toEqual([]);
  });
});

describe("the customer's page", () => {
  it("shows only their own wallet, visits, points and offers", async () => {
    const g = await newTableGuest("D1");
    await paidBill(g.session_id, null, 52000);
    const user = await phoneUser("919877777777");
    const r = await claim(user, g.hash, "Meera");
    const stranger = await phoneUser("919877777778");

    const a = await account(user);
    expect(a.customer).toMatchObject({ id: r.customer_id, full_name: "Meera", loyalty_points: 520 });
    expect(a.wallet).toEqual([expect.objectContaining({ amount_minor: 10000, status: "available" })]);
    expect(a.visits).toEqual([expect.objectContaining({ total_minor: 52000, points_earned: 520, status: "paid" })]);
    expect(a.points_history).toEqual([expect.objectContaining({ kind: "earn", points: 520 })]);

    expect(await account(stranger)).toEqual({ customer: null });
    await expect(asUser(db, null, (tx) => tx.query("select public.customer_account('wallet-co')"))).rejects.toThrow();
  });

  it("lets the customer turn offer messages off", async () => {
    const user = await phoneUser("919877777779");
    const r = await claim(user, null, null, true);
    await asUser(db, user, (tx) => tx.query("select public.set_customer_marketing_consent('wallet-co', false)"), { commit: true });
    expect((await one<Row>(db, "select marketing_consent from public.customers where id = $1", [r.customer_id])).marketing_consent).toBe(false);
  });
});

describe("offers", () => {
  it("go to every registered customer and show on their page", async () => {
    const coupon = await asService(db, async (tx) =>
      (await one<{ id: string }>(tx, "insert into public.coupons (restaurant_id, code, discount_type, value) values ($1, 'FEAST20', 'percentage', 2000) returning id", [restaurant])).id,
    );
    await asService(db, (tx) => tx.query("insert into public.customers (restaurant_id, full_name, phone) values ($1, 'Walk-in', '9888888880')", [restaurant]));
    const user = await phoneUser("919888888888");
    await claim(user);

    const registered = (await one<{ n: number }>(db, "select count(*)::int n from public.customers where restaurant_id = $1 and user_id is not null", [restaurant])).n;
    const sent = await asUser(
      db,
      owner,
      async (tx) => (await one<{ r: { recipients: number } }>(tx, "select public.send_customer_offer($1, 'Weekend feast', '20% off thalis this weekend.', $2, now() + interval '3 days') as r", [restaurant, coupon])).r,
      { commit: true },
    );
    expect(sent.recipients).toBe(registered);

    const a = await account(user);
    expect(a.offers).toEqual([expect.objectContaining({ title: "Weekend feast", coupon_code: "FEAST20" })]);
  });

  it("need customers.manage, a real title and a live coupon", async () => {
    const user = await phoneUser("919888888889");
    await claim(user);
    await expect(
      asUser(db, user, (tx) => tx.query("select public.send_customer_offer($1, 'Free dessert', 'On us')", [restaurant])),
    ).rejects.toThrow("forbidden");
    await expect(asUser(db, owner, (tx) => tx.query("select public.send_customer_offer($1, 'Hi', 'x')", [restaurant]))).rejects.toThrow("invalid_request");
    const paused = await asService(db, async (tx) =>
      (await one<{ id: string }>(tx, "insert into public.coupons (restaurant_id, code, discount_type, value, is_active) values ($1, 'OLD10', 'fixed', 1000, false) returning id", [restaurant])).id,
    );
    await expect(
      asUser(db, owner, (tx) => tx.query("select public.send_customer_offer($1, 'Old deal', 'Gone', $2)", [restaurant, paused])),
    ).rejects.toThrow("coupon_invalid");
  });
});

/** Migration 20261211000300: email sign-in, profile editing and the all-restaurants home. */
describe("email sign-in", () => {
  const emailUser = async (email: string, confirmed = true) =>
    (await one<{ id: string }>(db, "insert into auth.users (email, email_confirmed_at) values ($1, $2) returning id", [email, confirmed ? new Date().toISOString() : null])).id;

  it("works with a verified email, never with a staff username login", async () => {
    await expect(claim(await emailUser("unverified@guest.test", false))).rejects.toThrow("phone_required");
    await expect(claim(await emailUser("waiter.ab12@wallet-co.staff.dineos.invalid"))).rejects.toThrow("phone_required");

    const user = await emailUser("Priya@Guest.test");
    const r = await claim(user, null, "Priya");
    expect(await one<Row>(db, "select email, phone, user_id from public.customers where id = $1", [r.customer_id])).toEqual({
      email: "priya@guest.test",
      phone: null,
      user_id: user,
    });
    await paidBill(null, r.customer_id as string);
    expect(await claim(user)).toMatchObject({ credit_granted: true });
    expect(await creditOf(r.customer_id as string)).toMatchObject({ claimed_email: "priya@guest.test", claimed_phone: null });
  });

  it("joins the record staff made with the same email, and the credit stays once per email", async () => {
    const existing = await asService(db, async (tx) =>
      (await one<{ id: string }>(tx, "insert into public.customers (restaurant_id, full_name, email) values ($1, 'Kiran', 'kiran@guest.test') returning id", [restaurant])).id,
    );
    await paidBill(null, existing);
    const user = await emailUser("kiran@guest.test");
    expect(await claim(user)).toMatchObject({ customer_id: existing, credit_granted: true });

    await asUser(db, owner, (tx) => tx.query("delete from public.customers where id = $1", [existing]), { commit: true });
    const again = await claim(user);
    await paidBill(null, again.customer_id as string);
    expect(await claim(user)).toMatchObject({ credit_granted: false });
  });
});

describe("profile", () => {
  const save = (user: string, p: { name?: string | null; birthday?: string | null; city?: string | null; email?: string | null; phone?: string | null; bday?: boolean | null }) =>
    asUser(
      db,
      user,
      (tx) =>
        tx.query("select public.update_customer_profile('wallet-co', $1, $2::date, $3, $4, $5, $6)", [
          p.name ?? null, p.birthday ?? null, p.city ?? null, p.email ?? null, p.phone ?? null, p.bday ?? null,
        ]),
      { commit: true },
    );

  it("lets customers edit their own name, birthday, city and the contact they didn't sign in with", async () => {
    const user = await phoneUser("919899999991");
    const r = await claim(user, null, "Old Name");
    await save(user, { name: " Neha Sharma ", birthday: "1994-08-15", city: "Pune", email: "Neha@Mail.test", phone: "+10000000000", bday: true });
    expect(await one<Row>(db, "select full_name, to_char(birthday, 'YYYY-MM-DD') as birthday, city, email, phone, birthday_offers_consent from public.customers where id = $1", [r.customer_id])).toEqual({
      full_name: "Neha Sharma",
      birthday: "1994-08-15",
      city: "Pune",
      email: "neha@mail.test",
      phone: "+919899999991", // signed in with this number: not editable here
      birthday_offers_consent: true,
    });
    const a = await account(user);
    expect(a.customer).toMatchObject({ city: "Pune", birthday: "1994-08-15", signed_in_with: "phone" });
  });

  it("refuses bad values, someone else's email, and strangers", async () => {
    const user = await phoneUser("919899999992");
    await claim(user);
    await expect(save(user, { birthday: "2999-01-01" })).rejects.toThrow("invalid_request");
    await expect(save(user, { email: "not-an-email" })).rejects.toThrow("invalid_request");
    await expect(save(user, { email: "neha@mail.test" })).rejects.toThrow("email_taken");
    await expect(save(await phoneUser("919899999993"), { name: "Nobody" })).rejects.toThrow("not_found");
  });
});

describe("all-restaurants home", () => {
  it("lists only the signed-in customer's restaurants with wallet, points and offers", async () => {
    const g = await newTableGuest("M1");
    await paidBill(g.session_id, null, 20000);
    const user = await phoneUser("919899999994");
    await claim(user, g.hash);
    const list = await asUser(db, user, async (tx) => (await one<{ m: Row[] }>(tx, "select public.customer_memberships() as m")).m);
    expect(list).toEqual([expect.objectContaining({ slug: "wallet-co", wallet_minor: 10000, loyalty_points: 200 })]);
    const none = await asUser(db, await phoneUser("919899999995"), async (tx) => (await one<{ m: Row[] }>(tx, "select public.customer_memberships() as m")).m);
    expect(none).toEqual([]);
  });
});

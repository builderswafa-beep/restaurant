import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, createTestDb, createUser, type TestDb } from "./harness";

/** Menu publishing guards (migration 0012). */
let db: TestDb;
let owner: string;
let editor: string; // menu.view + menu.manage, no menu.publish
let kitchen: string; // kitchen_manager template: menu.availability, branch-limited
let restaurant: string;
let branch: string;
let category: string;
let draftItem: string;
let publishedItem: string;
let addonGroup: string;

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@menu.test");
  editor = await createUser(db, "editor@menu.test");
  kitchen = await createUser(db, "kitchen@menu.test");

  restaurant = await asUser(
    db,
    owner,
    async (tx) => (await tx.query<{ id: string }>("select public.create_restaurant('Menu Co', 'menu-co', 'Main') as id")).rows[0].id,
    { commit: true },
  );
  branch = (await db.query<{ id: string }>("select id from public.branches where restaurant_id = $1", [restaurant])).rows[0].id;
  const kitchenRole = (
    await db.query<{ id: string }>("select id from public.roles where restaurant_id = $1 and key = 'kitchen_manager'", [restaurant])
  ).rows[0].id;

  await asService(db, async (tx) => {
    const editorRole = (
      await tx.query<{ id: string }>(
        "insert into public.roles (restaurant_id, key, name) values ($1, 'menu_editor', 'Menu editor') returning id",
        [restaurant],
      )
    ).rows[0].id;
    await tx.query(
      "insert into public.role_permissions (role_id, permission_key) values ($1, 'menu.view'), ($1, 'menu.manage')",
      [editorRole],
    );
    await tx.query(
      "insert into public.staff_memberships (restaurant_id, user_id, role_id, status) values ($1, $2, $3, 'active')",
      [restaurant, editor, editorRole],
    );
    await tx.query(
      "insert into public.staff_memberships (restaurant_id, user_id, role_id, branch_id, status) values ($1, $2, $3, $4, 'active')",
      [restaurant, kitchen, kitchenRole, branch],
    );
    category = (
      await tx.query<{ id: string }>("insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id", [restaurant])
    ).rows[0].id;
    draftItem = (
      await tx.query<{ id: string }>(
        "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor) values ($1, $2, 'Dal', 'dal', 20000) returning id",
        [restaurant, category],
      )
    ).rows[0].id;
    publishedItem = (
      await tx.query<{ id: string }>(
        "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status) values ($1, $2, 'Paneer', 'paneer', 30000, 'published') returning id",
        [restaurant, category],
      )
    ).rows[0].id;
    addonGroup = (
      await tx.query<{ id: string }>("insert into public.addon_groups (restaurant_id, name) values ($1, 'Extras') returning id", [restaurant])
    ).rows[0].id;
    await tx.query(
      "insert into public.menu_item_addon_groups (restaurant_id, item_id, group_id) values ($1, $2, $3)",
      [restaurant, publishedItem, addonGroup],
    );
  });
});

afterAll(async () => {
  await db?.close();
});

describe("menu item publishing", () => {
  it("sets published_at when a trusted context publishes", async () => {
    const r = await db.query<{ published_at: string | null }>("select published_at from public.menu_items where id = $1", [publishedItem]);
    expect(r.rows[0].published_at).not.toBeNull();
  });

  it("lets an editor create drafts but not published items", async () => {
    await asUser(db, editor, (tx) =>
      tx.query("insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor) values ($1, $2, 'Roti', 'roti', 3000)", [
        restaurant,
        category,
      ]),
    );
    await expect(
      asUser(db, editor, (tx) =>
        tx.query(
          "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor, status) values ($1, $2, 'Naan', 'naan', 4000, 'published')",
          [restaurant, category],
        ),
      ),
    ).rejects.toThrow(/menu\.publish/);
  });

  it("stops an editor from publishing or editing live columns of a published item", async () => {
    await expect(
      asUser(db, editor, (tx) => tx.query("update public.menu_items set status = 'published' where id = $1", [draftItem])),
    ).rejects.toThrow(/menu\.publish/);
    await expect(
      asUser(db, editor, (tx) => tx.query("update public.menu_items set price_minor = 1 where id = $1", [publishedItem])),
    ).rejects.toThrow(/staged/);
  });

  it("lets an editor stage changes, toggle sold-out and edit drafts", async () => {
    const r = await asUser(db, editor, async (tx) => {
      await tx.query(`update public.menu_items set pending_changes = '{"price_minor": 32000}' where id = $1`, [publishedItem]);
      await tx.query("update public.menu_items set is_available = false where id = $1", [publishedItem]);
      await tx.query("update public.menu_items set price_minor = 21000 where id = $1", [draftItem]);
      return tx.query<{ price_minor: number }>("select price_minor from public.menu_items where id = $1", [publishedItem]);
    });
    expect(Number(r.rows[0].price_minor)).toBe(30000);
  });

  it("lets the owner publish and edit published items", async () => {
    const r = await asUser(db, owner, async (tx) => {
      await tx.query("update public.menu_items set status = 'published' where id = $1", [draftItem]);
      await tx.query("update public.menu_items set price_minor = 31000 where id = $1", [publishedItem]);
      return tx.query<{ status: string; published_at: string | null }>("select status, published_at from public.menu_items where id = $1", [
        draftItem,
      ]);
    });
    expect(r.rows[0].status).toBe("published");
    expect(r.rows[0].published_at).not.toBeNull();
  });
});

describe("variants and add-ons", () => {
  it("blocks editors from changing variants of published items", async () => {
    await expect(
      asUser(db, editor, (tx) =>
        tx.query("insert into public.menu_item_variants (restaurant_id, item_id, name, price_minor) values ($1, $2, 'Half', 15000)", [
          restaurant,
          publishedItem,
        ]),
      ),
    ).rejects.toThrow(/publisher/);
    await asUser(db, editor, (tx) =>
      tx.query("insert into public.menu_item_variants (restaurant_id, item_id, name, price_minor) values ($1, $2, 'Half', 10000)", [
        restaurant,
        draftItem,
      ]),
    );
  });

  it("blocks editors from pricing add-ons used by published items", async () => {
    await expect(
      asUser(db, editor, (tx) =>
        tx.query("insert into public.addons (restaurant_id, group_id, name, price_minor) values ($1, $2, 'Cheese', 5000)", [
          restaurant,
          addonGroup,
        ]),
      ),
    ).rejects.toThrow(/publisher/);
  });
});

describe("branch overrides", () => {
  it("lets availability staff pause an item but not set a price", async () => {
    await asUser(db, kitchen, (tx) =>
      tx.query("insert into public.menu_item_branch_overrides (restaurant_id, item_id, branch_id, is_available) values ($1, $2, $3, false)", [
        restaurant,
        publishedItem,
        branch,
      ]),
    );
    await expect(
      asUser(db, kitchen, (tx) =>
        tx.query(
          "insert into public.menu_item_branch_overrides (restaurant_id, item_id, branch_id, price_minor) values ($1, $2, $3, 100)",
          [restaurant, publishedItem, branch],
        ),
      ),
    ).rejects.toThrow(/menu\.manage/);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asService,
  asUser,
  createTestDb,
  createUser,
  type TestDb,
} from "./harness";

/** 3D food library guards (migration 20261207000300_food_3d). */
let db: TestDb;
let owner: string;
let editor: string; // menu.view + menu.manage, no menu.publish
let restaurant: string;
let item: string;
let otherItem: string;

const path = (file: string, forItem = item) =>
  `${restaurant}/items/${forItem}/${file}`;

async function insertAsset(uid: string, values: Record<string, unknown>) {
  const cols = Object.keys(values);
  return asUser(
    db,
    uid,
    async (tx) =>
      (
        await tx.query<{ id: string; is_published: boolean }>(
          `insert into public.food_3d_assets (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id, is_published`,
          Object.values(values),
        )
      ).rows[0],
    { commit: true },
  );
}

beforeAll(async () => {
  db = await createTestDb({ seed: true });
  owner = await createUser(db, "owner@3d.test");
  editor = await createUser(db, "editor@3d.test");
  restaurant = await asUser(
    db,
    owner,
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          "select public.create_restaurant('Model Co', 'model-co', 'Main') as id",
        )
      ).rows[0].id,
    { commit: true },
  );
  await asService(db, async (tx) => {
    const role = (
      await tx.query<{ id: string }>(
        "insert into public.roles (restaurant_id, key, name) values ($1, 'menu_editor', 'Menu editor') returning id",
        [restaurant],
      )
    ).rows[0].id;
    await tx.query(
      "insert into public.role_permissions (role_id, permission_key) values ($1, 'menu.view'), ($1, 'menu.manage')",
      [role],
    );
    await tx.query(
      "insert into public.staff_memberships (restaurant_id, user_id, role_id, status) values ($1, $2, $3, 'active')",
      [restaurant, editor, role],
    );
    const category = (
      await tx.query<{ id: string }>(
        "insert into public.menu_categories (restaurant_id, name) values ($1, 'Mains') returning id",
        [restaurant],
      )
    ).rows[0].id;
    [item, otherItem] = (
      await tx.query<{ id: string }>(
        "insert into public.menu_items (restaurant_id, category_id, name, slug, price_minor) values ($1, $2, 'Biryani', 'biryani', 30000), ($1, $2, 'Kulfi', 'kulfi', 9000) returning id",
        [restaurant, category],
      )
    ).rows.map((r) => r.id);
  });
});

afterAll(async () => {
  await db?.close();
});

describe("3D asset file rules", () => {
  it("accepts a GLB under the item's folder", async () => {
    const row = await insertAsset(editor, {
      restaurant_id: restaurant,
      item_id: item,
      kind: "glb",
      storage_path: path("a.glb"),
      is_enabled: true,
    });
    expect(row.is_published).toBe(false);
  });

  it("rejects a path for another item, a wrong extension and unsupported kinds", async () => {
    await expect(
      insertAsset(owner, {
        restaurant_id: restaurant,
        item_id: item,
        kind: "usdz",
        storage_path: path("b.usdz", otherItem),
      }),
    ).rejects.toThrow(/does not match/);
    await expect(
      insertAsset(owner, {
        restaurant_id: restaurant,
        item_id: item,
        kind: "usdz",
        storage_path: path("b.glb"),
      }),
    ).rejects.toThrow(/does not match/);
    await expect(
      insertAsset(owner, {
        restaurant_id: restaurant,
        item_id: item,
        kind: "gltf",
        storage_path: path("b.gltf"),
      }),
    ).rejects.toThrow(/Only GLB and USDZ/);
    await expect(
      insertAsset(owner, {
        restaurant_id: restaurant,
        item_id: item,
        kind: "usdz",
        storage_path: path("b.usdz"),
        poster_path: path("p.gif"),
      }),
    ).rejects.toThrow(/Poster/);
  });
});

describe("publishing 3D models", () => {
  it("only lets publishers show a model to guests", async () => {
    const { id } = (
      await db.query<{ id: string }>(
        "select id from public.food_3d_assets where item_id = $1 and kind = 'glb'",
        [item],
      )
    ).rows[0];
    await expect(
      asUser(db, editor, (tx) =>
        tx.query(
          "update public.food_3d_assets set is_published = true where id = $1",
          [id],
        ),
      ),
    ).rejects.toThrow(/menu.publish/);
    await asUser(
      db,
      owner,
      (tx) =>
        tx.query(
          "update public.food_3d_assets set is_published = true where id = $1",
          [id],
        ),
      { commit: true },
    );
    const r = await db.query<{ is_published: boolean }>(
      "select is_published from public.food_3d_assets where id = $1",
      [id],
    );
    expect(r.rows[0].is_published).toBe(true);
  });

  it("hides a published model again when a non-publisher changes it", async () => {
    const { id } = (
      await db.query<{ id: string }>(
        "select id from public.food_3d_assets where item_id = $1 and kind = 'glb'",
        [item],
      )
    ).rows[0];
    const after = await asUser(db, editor, async (tx) => {
      await tx.query(
        "update public.food_3d_assets set scale = 2 where id = $1",
        [id],
      );
      return (
        await tx.query<{ is_published: boolean }>(
          "select is_published from public.food_3d_assets where id = $1",
          [id],
        )
      ).rows[0];
    });
    expect(after.is_published).toBe(false);
  });

  it("stops non-publishers deleting a published model, and disabling hides it", async () => {
    const { id } = (
      await db.query<{ id: string }>(
        "select id from public.food_3d_assets where item_id = $1 and kind = 'glb'",
        [item],
      )
    ).rows[0];
    await expect(
      asUser(db, editor, (tx) =>
        tx.query("delete from public.food_3d_assets where id = $1", [id]),
      ),
    ).rejects.toThrow(/menu.publish/);
    const after = await asUser(db, editor, async (tx) => {
      await tx.query(
        "update public.food_3d_assets set is_enabled = false where id = $1",
        [id],
      );
      return (
        await tx.query<{ is_published: boolean }>(
          "select is_published from public.food_3d_assets where id = $1",
          [id],
        )
      ).rows[0];
    });
    expect(after.is_published).toBe(false);
  });

  it("never shows a development model to guests", async () => {
    await expect(
      insertAsset(owner, {
        restaurant_id: restaurant,
        item_id: otherItem,
        kind: "glb",
        storage_path: path("dev.glb", otherItem),
        is_enabled: true,
        is_dev_asset: true,
        is_published: true,
      }),
    ).rejects.toThrow(/dev_never_published/);
  });
});

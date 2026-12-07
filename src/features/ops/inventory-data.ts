import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type IngredientRow = {
  id: string;
  name: string;
  sku: string | null;
  category: string | null;
  base_unit: "g" | "ml" | "pcs";
  cost_per_unit_minor: number;
  reorder_level: number;
  shelf_life_days: number | null;
  is_active: boolean;
  quantity: number;
};

export type StockMovementRow = {
  id: number;
  ingredient_id: string;
  ingredient_name: string;
  base_unit: string;
  movement_type: string;
  quantity: number;
  reason: string | null;
  created_at: string;
};

export type StockTransferRow = {
  id: string;
  from_branch_id: string;
  to_branch_id: string;
  from_branch_name: string;
  to_branch_name: string;
  status: string;
  notes: string | null;
  dispatched_at: string | null;
  received_at: string | null;
  items: { ingredient_id: string; ingredient_name: string; base_unit: string; quantity: number }[];
};

export type RecipeRow = {
  id: string;
  menu_item_id: string;
  menu_item_name: string;
  notes: string | null;
  ingredients: { id: string; ingredient_id: string; ingredient_name: string; base_unit: string; quantity: number; waste_bps: number }[];
};

export type SupplierRow = {
  id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  tax_id: string | null;
  payment_terms: string | null;
  is_active: boolean;
};

export type PurchaseOrderRow = {
  id: string;
  po_number: string;
  supplier_id: string;
  supplier_name: string;
  status: string;
  expected_on: string | null;
  total_minor: number;
  notes: string | null;
  created_at: string;
  items: {
    id: string;
    ingredient_id: string;
    ingredient_name: string;
    base_unit: string;
    quantity_ordered: number;
    quantity_received: number;
    unit_cost_minor: number;
  }[];
};

export async function loadInventoryData(restaurantId: string, branchId: string) {
  const supabase = await getSupabaseServerClient();
  const [
    { data: ingredients },
    { data: levels },
    { data: movements },
    { data: transfers },
    { data: branches },
    { data: recipes },
    { data: menuItems },
  ] = await Promise.all([
    supabase
      .from("ingredients")
      .select("id, name, sku, category, base_unit, cost_per_unit_minor, reorder_level, shelf_life_days, is_active")
      .eq("restaurant_id", restaurantId)
      .order("name"),
    supabase
      .from("inventory_levels")
      .select("ingredient_id, quantity")
      .eq("branch_id", branchId),
    supabase
      .from("stock_movements")
      .select("id, ingredient_id, movement_type, quantity, reason, created_at, ingredients!inner(name, base_unit)")
      .eq("branch_id", branchId)
      .order("created_at", { ascending: false })
      .limit(60),
    supabase
      .from("stock_transfers")
      .select("id, from_branch_id, to_branch_id, status, notes, dispatched_at, received_at, stock_transfer_items(ingredient_id, quantity, ingredients!inner(name, base_unit))")
      .eq("restaurant_id", restaurantId)
      .or(`from_branch_id.eq.${branchId},to_branch_id.eq.${branchId}`)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("branches")
      .select("id, name")
      .eq("restaurant_id", restaurantId)
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("recipes")
      .select("id, menu_item_id, notes, menu_items!inner(name), recipe_ingredients(id, ingredient_id, quantity, waste_bps, ingredients!inner(name, base_unit))")
      .eq("restaurant_id", restaurantId),
    supabase
      .from("menu_items")
      .select("id, name")
      .eq("restaurant_id", restaurantId)
      .neq("status", "archived")
      .order("name"),
  ]);

  const levelMap = new Map((levels ?? []).map((l) => [l.ingredient_id, Number(l.quantity)]));
  const branchMap = new Map((branches ?? []).map((b) => [b.id, b.name]));

  const mappedIngredients: IngredientRow[] = (ingredients ?? []).map((i) => ({
    id: i.id,
    name: i.name,
    sku: i.sku,
    category: i.category,
    base_unit: i.base_unit as "g" | "ml" | "pcs",
    cost_per_unit_minor: Number(i.cost_per_unit_minor),
    reorder_level: Number(i.reorder_level),
    shelf_life_days: i.shelf_life_days,
    is_active: i.is_active,
    quantity: levelMap.get(i.id) ?? 0,
  }));

  const mappedMovements: StockMovementRow[] = (movements ?? []).map((m) => {
    const ing = m.ingredients as unknown as { name: string; base_unit: string };
    return {
      id: m.id,
      ingredient_id: m.ingredient_id,
      ingredient_name: ing.name,
      base_unit: ing.base_unit,
      movement_type: m.movement_type,
      quantity: Number(m.quantity),
      reason: m.reason,
      created_at: m.created_at,
    };
  });

  const mappedTransfers: StockTransferRow[] = (transfers ?? []).map((t) => ({
    id: t.id,
    from_branch_id: t.from_branch_id,
    to_branch_id: t.to_branch_id,
    from_branch_name: branchMap.get(t.from_branch_id) ?? "Branch",
    to_branch_name: branchMap.get(t.to_branch_id) ?? "Branch",
    status: t.status,
    notes: t.notes,
    dispatched_at: t.dispatched_at,
    received_at: t.received_at,
    items: ((t.stock_transfer_items ?? []) as unknown as {
      ingredient_id: string;
      quantity: number;
      ingredients: { name: string; base_unit: string };
    }[]).map((it) => ({
      ingredient_id: it.ingredient_id,
      ingredient_name: it.ingredients.name,
      base_unit: it.ingredients.base_unit,
      quantity: Number(it.quantity),
    })),
  }));

  const mappedRecipes: RecipeRow[] = (recipes ?? []).map((r) => {
    const mi = r.menu_items as unknown as { name: string };
    return {
      id: r.id,
      menu_item_id: r.menu_item_id,
      menu_item_name: mi.name,
      notes: r.notes,
      ingredients: ((r.recipe_ingredients ?? []) as unknown as {
        id: string;
        ingredient_id: string;
        quantity: number;
        waste_bps: number;
        ingredients: { name: string; base_unit: string };
      }[]).map((ri) => ({
        id: ri.id,
        ingredient_id: ri.ingredient_id,
        ingredient_name: ri.ingredients.name,
        base_unit: ri.ingredients.base_unit,
        quantity: Number(ri.quantity),
        waste_bps: ri.waste_bps,
      })),
    };
  });

  return {
    ingredients: mappedIngredients,
    movements: mappedMovements,
    transfers: mappedTransfers,
    branches: branches ?? [],
    recipes: mappedRecipes,
    menuItems: menuItems ?? [],
  };
}

export async function loadSuppliersData(restaurantId: string, branchId: string) {
  const supabase = await getSupabaseServerClient();
  const [{ data: suppliers }, { data: pos }, { data: ingredients }] = await Promise.all([
    supabase
      .from("suppliers")
      .select("id, name, contact_name, phone, email, tax_id, payment_terms, is_active")
      .eq("restaurant_id", restaurantId)
      .order("name"),
    supabase
      .from("purchase_orders")
      .select(`
        id, po_number, supplier_id, status, expected_on, total_minor, notes, created_at,
        suppliers!inner(name),
        purchase_order_items(id, ingredient_id, quantity_ordered, quantity_received, unit_cost_minor, ingredients!inner(name, base_unit))
      `)
      .eq("branch_id", branchId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("ingredients")
      .select("id, name, base_unit, cost_per_unit_minor")
      .eq("restaurant_id", restaurantId)
      .eq("is_active", true)
      .order("name"),
  ]);

  const mappedPos: PurchaseOrderRow[] = (pos ?? []).map((po) => {
    const sup = po.suppliers as unknown as { name: string };
    return {
      id: po.id,
      po_number: po.po_number,
      supplier_id: po.supplier_id,
      supplier_name: sup.name,
      status: po.status,
      expected_on: po.expected_on,
      total_minor: Number(po.total_minor),
      notes: po.notes,
      created_at: po.created_at,
      items: ((po.purchase_order_items ?? []) as unknown as {
        id: string;
        ingredient_id: string;
        quantity_ordered: number;
        quantity_received: number;
        unit_cost_minor: number;
        ingredients: { name: string; base_unit: string };
      }[]).map((it) => ({
        id: it.id,
        ingredient_id: it.ingredient_id,
        ingredient_name: it.ingredients.name,
        base_unit: it.ingredients.base_unit,
        quantity_ordered: Number(it.quantity_ordered),
        quantity_received: Number(it.quantity_received),
        unit_cost_minor: Number(it.unit_cost_minor),
      })),
    };
  });

  return {
    suppliers: (suppliers ?? []) as SupplierRow[],
    purchaseOrders: mappedPos,
    ingredients: (ingredients ?? []).map((i) => ({
      ...i,
      cost_per_unit_minor: Number(i.cost_per_unit_minor),
    })),
  };
}

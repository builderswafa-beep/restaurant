"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions";
import { requirePermission } from "@/lib/auth/session";
import { describeOrderError } from "@/lib/order-errors";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const id = z.uuid();

export async function createIngredientAction(
  slug: string,
  input: {
    name: string;
    sku?: string;
    category?: string;
    baseUnit: "g" | "ml" | "pcs";
    costPerUnitMinor: number;
    reorderLevel: number;
  },
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "inventory.manage");
  if (!input.name.trim()) return fail("Ingredient name is required.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("ingredients").insert({
    restaurant_id: ctx.restaurant.id,
    name: input.name.trim(),
    sku: input.sku?.trim() || null,
    category: input.category?.trim() || null,
    base_unit: input.baseUnit,
    cost_per_unit_minor: Math.max(0, input.costPerUnitMinor),
    reorder_level: Math.max(0, input.reorderLevel),
  });
  if (error) return fail(error.message.includes("unique") ? "An ingredient with this name or SKU already exists." : "Could not add ingredient.");
  refresh();
  return ok(null, "Ingredient added.");
}

export async function recordManualMovementAction(
  slug: string,
  branchId: string,
  input: {
    ingredientId: string;
    movementType: "opening" | "adjustment" | "wastage";
    quantity: number;
    reason?: string;
  },
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "inventory.manage", branchId);
  if (!id.safeParse(branchId).success || !id.safeParse(input.ingredientId).success || input.quantity === 0) {
    return fail("Enter a valid non-zero quantity.");
  }
  const signedQty = input.movementType === "wastage" ? -Math.abs(input.quantity) : input.movementType === "opening" ? Math.abs(input.quantity) : input.quantity;
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("stock_movements").insert({
    restaurant_id: ctx.restaurant.id,
    branch_id: branchId,
    ingredient_id: input.ingredientId,
    movement_type: input.movementType,
    quantity: signedQty,
    reason: input.reason?.trim() || null,
    created_by: ctx.user.id,
  });
  if (error) return fail("Could not record stock movement.");
  refresh();
  return ok(null, "Stock updated.");
}

export async function addRecipeIngredientAction(
  slug: string,
  menuItemId: string,
  ingredientId: string,
  quantity: number,
  wasteBps = 0,
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "inventory.manage");
  if (!id.safeParse(menuItemId).success || !id.safeParse(ingredientId).success || quantity <= 0) {
    return fail("Select a dish, ingredient, and positive quantity.");
  }
  const supabase = await getSupabaseServerClient();
  let { data: recipe } = await supabase
    .from("recipes")
    .select("id")
    .eq("menu_item_id", menuItemId)
    .is("variant_id", null)
    .maybeSingle();

  if (!recipe) {
    const { data: created, error: rErr } = await supabase
      .from("recipes")
      .insert({ restaurant_id: ctx.restaurant.id, menu_item_id: menuItemId })
      .select("id")
      .single();
    if (rErr || !created) return fail("Could not create recipe.");
    recipe = created;
  }

  const { error } = await supabase.from("recipe_ingredients").upsert(
    {
      restaurant_id: ctx.restaurant.id,
      recipe_id: recipe.id,
      ingredient_id: ingredientId,
      quantity,
      waste_bps: Math.min(5000, Math.max(0, wasteBps)),
    },
    { onConflict: "recipe_id,ingredient_id" },
  );
  if (error) return fail("Could not save recipe ingredient.");
  refresh();
  return ok(null, "Recipe updated.");
}

export async function removeRecipeIngredientAction(slug: string, recipeIngredientId: string): Promise<ActionResult> {
  await requirePermission(slug, "inventory.manage");
  if (!id.safeParse(recipeIngredientId).success) return fail("Unknown recipe item.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("recipe_ingredients").delete().eq("id", recipeIngredientId);
  if (error) return fail("Could not remove ingredient from recipe.");
  refresh();
  return ok(null, "Removed from recipe.");
}

export async function createStockTransferAction(
  slug: string,
  fromBranchId: string,
  toBranchId: string,
  items: { ingredient_id: string; quantity: number }[],
  notes?: string,
): Promise<ActionResult> {
  await requirePermission(slug, "inventory.manage", fromBranchId);
  if (!id.safeParse(fromBranchId).success || !id.safeParse(toBranchId).success || items.length === 0) {
    return fail("Choose destination branch and at least one item.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("create_stock_transfer", {
    p_from_branch_id: fromBranchId,
    p_to_branch_id: toBranchId,
    p_items: items,
    p_notes: notes?.trim() || undefined,
  });
  if (error) return fail(describeOrderError(error) ?? "Could not dispatch transfer.");
  refresh();
  return ok(null, "Stock transfer dispatched.");
}

export async function receiveStockTransferAction(slug: string, transferId: string): Promise<ActionResult> {
  await requirePermission(slug, "inventory.view");
  if (!id.safeParse(transferId).success) return fail("Unknown transfer.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("receive_stock_transfer", { p_transfer_id: transferId });
  if (error) return fail(describeOrderError(error) ?? "Could not receive transfer.");
  refresh();
  return ok(null, "Transfer received into branch stock.");
}

export async function createSupplierAction(
  slug: string,
  input: { name: string; contactName?: string; phone?: string; email?: string; taxId?: string; paymentTerms?: string },
): Promise<ActionResult> {
  const ctx = await requirePermission(slug, "purchasing.manage");
  if (!input.name.trim()) return fail("Supplier name is required.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("suppliers").insert({
    restaurant_id: ctx.restaurant.id,
    name: input.name.trim(),
    contact_name: input.contactName?.trim() || null,
    phone: input.phone?.trim() || null,
    email: input.email?.trim() || null,
    tax_id: input.taxId?.trim() || null,
    payment_terms: input.paymentTerms?.trim() || null,
  });
  if (error) return fail("Could not add supplier.");
  refresh();
  return ok(null, "Supplier added.");
}

export async function createPurchaseOrderAction(
  slug: string,
  branchId: string,
  supplierId: string,
  items: { ingredient_id: string; quantity: number; unit_cost_minor: number }[],
  expectedOn?: string,
  notes?: string,
): Promise<ActionResult> {
  await requirePermission(slug, "purchasing.manage", branchId);
  if (!id.safeParse(branchId).success || !id.safeParse(supplierId).success || items.length === 0) {
    return fail("Select a supplier and at least one item.");
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("create_purchase_order", {
    p_branch_id: branchId,
    p_supplier_id: supplierId,
    p_expected_on: expectedOn || undefined,
    p_notes: notes?.trim() || undefined,
    p_items: items,
  });
  if (error) return fail(describeOrderError(error) ?? "Could not create purchase order.");
  refresh();
  return ok(null, "Purchase order created.");
}

export async function receivePurchaseOrderAction(
  slug: string,
  poId: string,
  invoiceRef: string,
  items: { po_item_id: string; quantity_received: number; expires_on?: string }[],
): Promise<ActionResult> {
  await requirePermission(slug, "inventory.view");
  if (!id.safeParse(poId).success || items.length === 0) return fail("Enter quantities to receive.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("receive_purchase_order", {
    p_po_id: poId,
    p_supplier_invoice_ref: invoiceRef.trim() || undefined,
    p_items: items,
  });
  if (error) return fail(describeOrderError(error) ?? "Could not receive goods.");
  refresh();
  return ok(null, "Goods received and stock updated.");
}

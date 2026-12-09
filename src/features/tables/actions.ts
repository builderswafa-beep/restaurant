"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, fromZodError, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext, type StaffContext } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  bulkTablesSchema,
  diningAreaSchema,
  tableSchema,
  type BulkTablesInput,
  type DiningAreaInput,
  type TableInput,
} from "@/lib/validation/tables";
import { generateQrToken } from "./qr";
import { floorPlanSchema, type FloorPlanInput } from "./floor-plan";

const NO_PERMISSION = "You don't have permission to manage tables.";
const idSchema = z.uuid();
type Supabase = Awaited<ReturnType<typeof getSupabaseServerClient>>;

function guard(ctx: StaffContext, branchId: string): ActionResult<never> | null {
  if (!idSchema.safeParse(branchId).success || !ctx.branches.some((b) => b.id === branchId)) return fail("Unknown branch.");
  if (!ctx.can("tables.manage", branchId)) return fail(NO_PERMISSION);
  return null;
}

async function checkArea(supabase: Supabase, branchId: string, areaId: string | null) {
  if (!areaId) return true;
  const { data } = await supabase.from("dining_areas").select("id").eq("id", areaId).eq("branch_id", branchId).maybeSingle();
  return Boolean(data);
}

function tableError(error: { code?: string; message: string; hint?: string | null }) {
  if (error.code === "23505") return fail("A table with that label already exists in this branch.", { label: ["Already used"] });
  return fail(describeDbError(error, "Could not save the table."));
}

// --- Dining areas ------------------------------------------------------------

export async function saveDiningAreaAction(
  slug: string,
  branchId: string,
  areaId: string | null,
  input: DiningAreaInput,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const denied = guard(ctx, branchId);
  if (denied) return denied;
  const parsed = diningAreaSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const row = { name: parsed.data.name, floor_label: parsed.data.floorLabel || null };

  const supabase = await getSupabaseServerClient();
  const { data, error } = areaId
    ? await supabase.from("dining_areas").update(row).eq("id", areaId).eq("branch_id", branchId).select("id")
    : await supabase.from("dining_areas").insert({ ...row, restaurant_id: ctx.restaurant.id, branch_id: branchId }).select("id");
  if (error) {
    if (error.code === "23505") return fail("An area with that name already exists.", { name: ["Already used"] });
    return fail(describeDbError(error, "Could not save the area."));
  }
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, areaId ? "Area updated." : "Area created.");
}

export async function deleteDiningAreaAction(slug: string, branchId: string, areaId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const denied = guard(ctx, branchId);
  if (denied) return denied;
  if (!idSchema.safeParse(areaId).success) return fail("Unknown area.");
  const supabase = await getSupabaseServerClient();
  // Tables in the area are kept and become "unassigned" (FK on delete set null).
  const { data, error } = await supabase.from("dining_areas").delete().eq("id", areaId).eq("branch_id", branchId).select("id");
  if (error) return fail(describeDbError(error, "Could not delete the area."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, "Area deleted. Its tables are now unassigned.");
}

// --- Tables ------------------------------------------------------------------

export async function saveTableAction(
  slug: string,
  branchId: string,
  tableId: string | null,
  input: TableInput,
): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const denied = guard(ctx, branchId);
  if (denied) return denied;
  const parsed = tableSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  const supabase = await getSupabaseServerClient();
  if (!(await checkArea(supabase, branchId, v.diningAreaId))) return fail("Choose an area in this branch.", { diningAreaId: ["Unknown area"] });
  const row = { label: v.label, table_number: v.tableNumber, capacity: v.capacity, dining_area_id: v.diningAreaId };

  if (tableId) {
    if (!idSchema.safeParse(tableId).success) return fail("Unknown table.");
    const { data, error } = await supabase.from("restaurant_tables").update(row).eq("id", tableId).eq("branch_id", branchId).select("id");
    if (error) return tableError(error);
    if (!data?.length) return fail(NO_PERMISSION);
    refresh();
    return ok(null, "Table updated.");
  }

  const { data, error } = await supabase
    .from("restaurant_tables")
    .insert({ ...row, restaurant_id: ctx.restaurant.id, branch_id: branchId })
    .select("id")
    .single();
  if (error) return tableError(error);
  const qr = await issueTokens(supabase, ctx, branchId, [data.id]);
  refresh();
  return ok(null, qr ? "Table created with its QR code." : "Table created. Generate its QR code from the table menu.");
}

export async function bulkCreateTablesAction(slug: string, branchId: string, input: BulkTablesInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const denied = guard(ctx, branchId);
  if (denied) return denied;
  const parsed = bulkTablesSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;

  const supabase = await getSupabaseServerClient();
  if (!(await checkArea(supabase, branchId, v.diningAreaId))) return fail("Choose an area in this branch.", { diningAreaId: ["Unknown area"] });

  const rows = [];
  for (let n = v.from; n <= v.to; n++) {
    rows.push({
      restaurant_id: ctx.restaurant.id,
      branch_id: branchId,
      label: `${v.prefix}${n}`.trim(),
      table_number: n,
      capacity: v.capacity,
      dining_area_id: v.diningAreaId,
      sort_order: n,
    });
  }
  // Single statement: either every table is created or none (plan limit / duplicate label).
  const { data, error } = await supabase.from("restaurant_tables").insert(rows).select("id");
  if (error) {
    if (error.code === "23505") return fail("One or more of these labels already exist in this branch.", { from: ["Labels already used"] });
    return fail(describeDbError(error, "Could not create the tables."));
  }
  await issueTokens(supabase, ctx, branchId, (data ?? []).map((t) => t.id));
  refresh();
  return ok(null, `${rows.length} tables created with QR codes.`);
}

export async function setTableEnabledAction(slug: string, branchId: string, tableId: string, enabled: boolean): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const denied = guard(ctx, branchId);
  if (denied) return denied;
  if (!idSchema.safeParse(tableId).success) return fail("Unknown table.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("restaurant_tables")
    .update({ is_enabled: enabled })
    .eq("id", tableId)
    .eq("branch_id", branchId)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not change the table."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, enabled ? "Table enabled." : "Table disabled. Its QR code stops accepting guests.");
}

export async function deleteTableAction(slug: string, branchId: string, tableId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const denied = guard(ctx, branchId);
  if (denied) return denied;
  if (!idSchema.safeParse(tableId).success) return fail("Unknown table.");
  const supabase = await getSupabaseServerClient();

  // Tables with history are disabled instead of deleted so orders and reports keep their table.
  const { count } = await supabase.from("table_sessions").select("id", { count: "exact", head: true }).eq("table_id", tableId);
  if ((count ?? 0) > 0) return fail("This table has order history. Disable it instead of deleting it.");

  const { data, error } = await supabase.from("restaurant_tables").delete().eq("id", tableId).eq("branch_id", branchId).select("id");
  if (error) return fail(describeDbError(error, "Could not delete the table."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, "Table deleted.");
}

// --- QR tokens ---------------------------------------------------------------

/** Creates active tokens for tables that have none. Returns false if nothing could be issued. */
async function issueTokens(supabase: Supabase, ctx: StaffContext, branchId: string, tableIds: string[]): Promise<boolean> {
  if (tableIds.length === 0) return false;
  const { error } = await supabase.from("table_qr_tokens").insert(
    tableIds.map((tableId) => ({
      restaurant_id: ctx.restaurant.id,
      branch_id: branchId,
      table_id: tableId,
      token: generateQrToken(),
      created_by: ctx.user.id,
    })),
  );
  if (error) console.error("[tables] issuing QR tokens failed", { code: error.code });
  return !error;
}

export async function generateMissingQrCodesAction(slug: string, branchId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const denied = guard(ctx, branchId);
  if (denied) return denied;
  const supabase = await getSupabaseServerClient();
  const [{ data: tables }, { data: tokens }] = await Promise.all([
    supabase.from("restaurant_tables").select("id").eq("branch_id", branchId),
    supabase.from("table_qr_tokens").select("table_id").eq("branch_id", branchId).eq("is_active", true),
  ]);
  const withToken = new Set((tokens ?? []).map((t) => t.table_id));
  const missing = (tables ?? []).map((t) => t.id).filter((id) => !withToken.has(id));
  if (missing.length === 0) return ok(null, "Every table already has a QR code.");
  if (!(await issueTokens(supabase, ctx, branchId, missing))) return fail("Could not generate QR codes.");
  refresh();
  return ok(null, `Generated ${missing.length} QR code${missing.length === 1 ? "" : "s"}.`);
}

/** Revokes the table's current QR code and issues a new one. Printed cards for the old code stop working. */
export async function regenerateQrCodeAction(slug: string, branchId: string, tableId: string): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const denied = guard(ctx, branchId);
  if (denied) return denied;
  if (!idSchema.safeParse(tableId).success) return fail("Unknown table.");
  const supabase = await getSupabaseServerClient();

  const { data: table } = await supabase.from("restaurant_tables").select("id").eq("id", tableId).eq("branch_id", branchId).maybeSingle();
  if (!table) return fail("Unknown table.");

  const { error: revokeError } = await supabase
    .from("table_qr_tokens")
    .update({ is_active: false, revoked_at: new Date().toISOString(), revoked_by: ctx.user.id })
    .eq("table_id", tableId)
    .eq("is_active", true);
  if (revokeError) return fail(describeDbError(revokeError, "Could not revoke the old QR code."));
  if (!(await issueTokens(supabase, ctx, branchId, [tableId]))) {
    return fail("The old QR code was revoked but a new one could not be created. Use “Generate missing QR codes”.");
  }
  refresh();
  return ok(null, "New QR code generated. Reprint this table's card; the old one no longer works.");
}

// --- Floor plan --------------------------------------------------------------

export async function saveFloorPlanAction(slug: string, branchId: string, input: FloorPlanInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  const denied = guard(ctx, branchId);
  if (denied) return denied;
  const parsed = floorPlanSchema.safeParse(input);
  if (!parsed.success) return fail("Some items on the plan are outside the floor. Move them back inside and try again.");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("save_floor_plan", {
    p_branch: branchId,
    p_tables: parsed.data.tables,
    p_elements: parsed.data.elements.map((e) => ({ ...e, label: e.label || null })),
  });
  if (error) {
    if (error.message === "forbidden") return fail(NO_PERMISSION);
    return fail(describeDbError(error, "Could not save the floor plan."));
  }
  refresh();
  return ok(null, "Floor plan saved.");
}

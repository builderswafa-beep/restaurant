"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { describeDbError, fail, fromZodError, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { slugify } from "@/lib/slug";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const NO_PERMISSION = "You don't have permission to edit kitchen stations.";
const stationSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
  branchId: z.uuid().nullable(),
});
export type StationInput = z.infer<typeof stationSchema>;

export async function saveStationAction(slug: string, stationId: string | null, input: StationInput): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (stationId && !z.uuid().safeParse(stationId).success) return fail("Unknown station.");
  const parsed = stationSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const v = parsed.data;
  if (v.branchId && !ctx.branches.some((b) => b.id === v.branchId)) return fail("Unknown branch.");
  const supabase = await getSupabaseServerClient();
  const row = { name: v.name, color: v.color, branch_id: v.branchId };
  const { data, error } = stationId
    ? await supabase.from("kitchen_stations").update(row).eq("id", stationId).eq("restaurant_id", ctx.restaurant.id).select("id")
    : await supabase
        .from("kitchen_stations")
        .insert({ ...row, restaurant_id: ctx.restaurant.id, code: (slugify(v.name, 24).replace(/-/g, "_") || "station").padEnd(2, "_") })
        .select("id");
  if (error) return fail(error.code === "23505" ? "A station with this name already exists." : describeDbError(error, "Could not save the station."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, stationId ? "Station updated." : "Station created.");
}

export async function setStationActiveAction(slug: string, stationId: string, active: boolean): Promise<ActionResult> {
  const ctx = await getStaffContext(slug);
  if (!ctx.can("menu.manage")) return fail(NO_PERMISSION);
  if (!z.uuid().safeParse(stationId).success) return fail("Unknown station.");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("kitchen_stations")
    .update({ is_active: active })
    .eq("id", stationId)
    .eq("restaurant_id", ctx.restaurant.id)
    .select("id");
  if (error) return fail(describeDbError(error, "Could not change the station."));
  if (!data?.length) return fail(NO_PERMISSION);
  refresh();
  return ok(null, active ? "Station active." : "Station hidden. Items keep it; their tickets show as unassigned until you pick another.");
}

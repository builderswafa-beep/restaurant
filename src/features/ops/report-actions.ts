"use server";

import { getActiveBranch } from "@/features/dashboard/branch";
import { fail, ok, type ActionResult } from "@/lib/actions";
import { getStaffContext } from "@/lib/auth/session";
import { loadReportRows, REPORT_KINDS, type ReportKind } from "./analytics-data";

/** All rows of one 30-day report for the active branch, for the CSV download. */
export async function exportReportAction(
  slug: string,
  kind: ReportKind,
): Promise<ActionResult<Record<string, string | number | null>[]>> {
  const ctx = await getStaffContext(slug);
  if (!REPORT_KINDS.includes(kind)) return fail("Unknown report.");
  const branch = await getActiveBranch(ctx);
  if (!branch || !ctx.can("reports.export", branch.id)) return fail("You don't have permission to export reports.");
  try {
    return ok(await loadReportRows(kind, branch.id, branch.timezone ?? ctx.restaurant.timezone));
  } catch (err) {
    console.error("[reports] export failed", err);
    return fail("Could not prepare the export. Please try again.");
  }
}

import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

export type FloorTable = {
  id: string;
  label: string;
  capacity: number;
  status: Database["public"]["Enums"]["table_status"];
  area: string | null;
  isEnabled: boolean;
  session: {
    id: string;
    pin: string | null;
    openedAt: string;
    partySize: number | null;
    guestCount: number;
  } | null;
};
export type ServiceRequestRow = {
  id: string;
  tableId: string;
  type: Database["public"]["Enums"]["service_request_type"];
  status: Database["public"]["Enums"]["service_request_status"];
  note: string | null;
  createdAt: string;
};
export type PendingGuest = {
  id: string;
  tableId: string;
  createdAt: string;
  userAgent: string | null;
};

/** Tables, open sessions, service requests and phones waiting for approval in one branch (RLS: tables.view). */
export async function loadFloor(restaurantId: string, branchId: string) {
  const supabase = await getSupabaseServerClient();
  const [tables, areas, sessions, requests] = await Promise.all([
    supabase
      .from("restaurant_tables")
      .select(
        "id, label, capacity, status, is_enabled, dining_area_id, sort_order",
      )
      .eq("restaurant_id", restaurantId)
      .eq("branch_id", branchId)
      .is("merged_into_table_id", null)
      .order("sort_order")
      .order("label"),
    supabase
      .from("dining_areas")
      .select("id, name")
      .eq("restaurant_id", restaurantId)
      .eq("branch_id", branchId),
    supabase
      .from("table_sessions")
      .select("id, table_id, join_pin, opened_at, party_size")
      .eq("restaurant_id", restaurantId)
      .eq("branch_id", branchId)
      .in("status", ["active", "closing"]),
    supabase
      .from("service_requests")
      .select("id, table_id, type, status, note, created_at")
      .eq("restaurant_id", restaurantId)
      .eq("branch_id", branchId)
      .in("status", ["open", "acknowledged"])
      .order("created_at"),
  ]);
  const sessionIds = (sessions.data ?? []).map((s) => s.id);
  const { data: guests } = sessionIds.length
    ? await supabase
        .from("table_session_guests")
        .select("id, session_id, status, created_at, user_agent")
        .in("session_id", sessionIds)
        .in("status", ["pending", "approved"])
    : { data: [] };
  const areaName = new Map((areas.data ?? []).map((a) => [a.id, a.name]));
  const sessionByTable = new Map(
    (sessions.data ?? []).map((s) => [s.table_id, s]),
  );
  const tableBySession = new Map(
    (sessions.data ?? []).map((s) => [s.id, s.table_id]),
  );

  const floor: FloorTable[] = (tables.data ?? []).map((t) => {
    const s = sessionByTable.get(t.id);
    return {
      id: t.id,
      label: t.label,
      capacity: t.capacity,
      status: t.status,
      area: t.dining_area_id ? (areaName.get(t.dining_area_id) ?? null) : null,
      isEnabled: t.is_enabled,
      session: s
        ? {
            id: s.id,
            pin: s.join_pin,
            openedAt: s.opened_at,
            partySize: s.party_size,
            guestCount: (guests ?? []).filter(
              (g) => g.session_id === s.id && g.status === "approved",
            ).length,
          }
        : null,
    };
  });
  const pendingGuests: PendingGuest[] = (guests ?? [])
    .filter((g) => g.status === "pending")
    .map((g) => ({
      id: g.id,
      tableId: tableBySession.get(g.session_id) ?? "",
      createdAt: g.created_at,
      userAgent: g.user_agent,
    }));
  const serviceRequests: ServiceRequestRow[] = (requests.data ?? []).map(
    (r) => ({
      id: r.id,
      tableId: r.table_id,
      type: r.type,
      status: r.status,
      note: r.note,
      createdAt: r.created_at,
    }),
  );
  return { floor, pendingGuests, serviceRequests };
}

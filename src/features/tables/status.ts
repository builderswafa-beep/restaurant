import type { Enums } from "@/lib/supabase/database.types";

export type TableStatus = Enums<"table_status">;

export const TABLE_STATUS_LABEL: Record<TableStatus, string> = {
  available: "Available",
  occupied: "Occupied",
  ordering: "Ordering",
  preparing: "Preparing",
  food_ready: "Food ready",
  served: "Served",
  bill_requested: "Bill requested",
  payment_pending: "Payment pending",
  reserved: "Reserved",
  cleaning: "Cleaning",
  disabled: "Disabled",
};

/** Tailwind classes for the status dot. */
export const TABLE_STATUS_TONE: Record<TableStatus, string> = {
  available: "bg-success",
  occupied: "bg-info",
  ordering: "bg-info",
  preparing: "bg-warning",
  food_ready: "bg-warning",
  served: "bg-info",
  bill_requested: "bg-primary",
  payment_pending: "bg-primary",
  reserved: "bg-muted-foreground",
  cleaning: "bg-muted-foreground",
  disabled: "bg-border",
};

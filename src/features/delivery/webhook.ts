/** Pure helpers for the UrbanPiper webhook (unit-tested; no server imports). */

// Documented X-UPR-Event-Type codes.
const ORDER_PLACED = "18";
const ORDER_STATUS_UPDATE = "60008";

export type UrbanPiperEvent =
  | { kind: "order"; externalOrderId: string | null }
  | { kind: "status"; externalOrderId: string | null }
  | { kind: "other"; externalOrderId: null };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const idOf = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : null);

/** Uses the event header when present, else the payload shape (order relay vs status update). */
export function classifyUrbanPiperEvent(eventType: string | null, payload: unknown): UrbanPiperEvent {
  if (!isObject(payload)) return { kind: "other", externalOrderId: null };
  const order = isObject(payload.order) ? payload.order : null;
  const details = order && isObject(order.details) ? order.details : null;
  const isOrder = eventType === ORDER_PLACED || (eventType === null && details !== null);
  const isStatus = eventType === ORDER_STATUS_UPDATE || (eventType === null && typeof payload.new_state === "string");
  if (isOrder && details) return { kind: "order", externalOrderId: idOf(details.id) };
  if (isStatus && typeof payload.new_state === "string") return { kind: "status", externalOrderId: idOf(payload.order_id) };
  return { kind: "other", externalOrderId: null };
}

type DbError = { message?: string; details?: string | null };

const PERMANENT = new Set(["unmapped_items", "unknown_store", "unsupported_channel", "integration_disabled", "invalid_payload", "restaurant_inactive"]);

export function ingestErrorIsPermanent(error: DbError): boolean {
  return PERMANENT.has(error.message ?? "");
}

/** Human message stored with a failed import (shown to the owner). */
export function describeIngestError(error: DbError): string {
  switch (error.message) {
    case "unmapped_items": {
      let names: string[] = [];
      try {
        const list = JSON.parse(error.details ?? "[]") as { ref?: string; title?: string }[];
        names = list.map((i) => `${i.title || "Untitled"}${i.ref ? ` (id ${i.ref})` : ""}`);
      } catch {
        names = [];
      }
      return `Items not linked to your menu: ${names.join(", ") || "unknown"}.`;
    }
    case "unknown_store":
      return `The order is for another UrbanPiper store (${error.details || "no store id"}).`;
    case "unsupported_channel":
      return `Only Swiggy and Zomato orders are imported (got "${error.details || "none"}").`;
    case "integration_disabled":
      return "The integration is switched off in Dinezoq.";
    case "invalid_payload":
      return `The order could not be read (${error.details || "missing data"}).`;
    case "restaurant_inactive":
      return "The restaurant account is not active.";
    default:
      return "Dinezoq could not save the order. UrbanPiper will retry.";
  }
}

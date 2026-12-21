import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * UrbanPiper POS API (https://api-docs.urbanpiper.com/downstream).
 *
 * - Outbound calls: `Authorization: apikey <username>:<api_key>` + `X-UPR-Biz-Id`.
 * - Inbound webhooks are NOT signed by UrbanPiper; they are authenticated with a
 *   custom header we register on the webhook (documented "headers" field).
 */

/** Header UrbanPiper sends on every webhook call, carrying our secret. */
export const WEBHOOK_SECRET_HEADER = "x-dineos-token";
export const STAGING_API_BASE = "https://pos-int.urbanpiper.com";

export type UrbanPiperCredentials = {
  integrationId: string;
  restaurantId: string;
  branchId: string;
  bizId: string;
  locationRefId: string;
  apiBaseUrl: string;
  apiUsername: string;
  apiKey: string;
  enabled: boolean;
};

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function newWebhookSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && ab.length > 0 && timingSafeEqual(ab, bb);
}

/** Loads credentials with the service role. Callers must authorise the request first. */
export async function loadCredentials(restaurantId: string): Promise<UrbanPiperCredentials | null> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc("delivery_integration_credentials", { p_restaurant: restaurantId });
  if (error || !data || typeof data !== "object") return null;
  const c = data as Record<string, unknown>;
  if (typeof c.api_username !== "string" || typeof c.api_key !== "string") return null;
  return {
    integrationId: String(c.integration_id),
    restaurantId: String(c.restaurant_id),
    branchId: String(c.branch_id),
    bizId: String(c.biz_id),
    locationRefId: String(c.location_ref_id),
    apiBaseUrl: String(c.api_base_url),
    apiUsername: c.api_username,
    apiKey: c.api_key,
    enabled: c.enabled === true,
  };
}

export type UrbanPiperResponse = { ok: boolean; status: number; body: Record<string, unknown> | null; error: string | null };

async function call(creds: UrbanPiperCredentials, method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<UrbanPiperResponse> {
  // The base URL is restricted to https://*.urbanpiper.com by a database check.
  const url = new URL(path, creds.apiBaseUrl);
  if (url.protocol !== "https:" || !/(^|\.)urbanpiper\.com$/.test(url.hostname)) {
    return { ok: false, status: 0, body: null, error: "API address is not an UrbanPiper host." };
  }
  try {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `apikey ${creds.apiUsername}:${creds.apiKey}`,
        "X-UPR-Biz-Id": creds.bizId,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      const json: unknown = text ? JSON.parse(text) : null;
      parsed = json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }
    const message =
      (typeof parsed?.message === "string" && parsed.message) ||
      (typeof parsed?.err_code === "string" && parsed.err_code) ||
      (res.status === 401 ? "UrbanPiper rejected the API username or key." : res.status === 429 ? "UrbanPiper rate limit reached; try again in a minute." : null);
    const ok = res.ok && parsed?.status !== "error";
    return { ok, status: res.status, body: parsed, error: ok ? null : (message ?? `UrbanPiper returned HTTP ${res.status}.`) };
  } catch (err) {
    const timeout = err instanceof Error && err.name === "TimeoutError";
    return { ok: false, status: 0, body: null, error: timeout ? "UrbanPiper did not answer in time." : "Could not reach UrbanPiper." };
  }
}

export type OutboundStatus = "Acknowledged" | "Food Ready" | "Cancelled";

/** PUT /external/api/v1/orders/:id/status/ */
export async function updateOrderStatus(
  creds: UrbanPiperCredentials,
  urbanPiperOrderId: string,
  update: { status: OutboundStatus; message: string; reasonCode?: string | null; extra?: Record<string, unknown> },
): Promise<UrbanPiperResponse> {
  const body: Record<string, unknown> = { new_status: update.status, message: update.message.slice(0, 200) };
  if (update.status === "Cancelled" && update.reasonCode) body.reason_code = update.reasonCode;
  if (update.extra && Object.keys(update.extra).length) body.extra = update.extra;
  const res = await call(creds, "PUT", `/external/api/v1/orders/${encodeURIComponent(urbanPiperOrderId)}/status/`, body);
  // Documented as idempotent: re-sending the current status is not a failure.
  if (!res.ok && res.body?.err_code === "err_order_already_in_status") return { ...res, ok: true, error: null };
  return res;
}

/** POST /external/api/v1/webhooks/ (create) or PUT /external/api/v1/webhooks/{id}/ (update). */
export async function upsertWebhook(
  creds: UrbanPiperCredentials,
  input: { webhookId: string | null; eventType: "order_placed" | "order_status_update"; url: string; secret: string },
): Promise<{ ok: true; webhookId: string } | { ok: false; error: string }> {
  const body = {
    active: true,
    event_type: input.eventType,
    url: input.url,
    retrial_interval_units: "minutes",
    headers: { [WEBHOOK_SECRET_HEADER]: input.secret },
  };
  const res = input.webhookId
    ? await call(creds, "PUT", `/external/api/v1/webhooks/${encodeURIComponent(input.webhookId)}/`, body)
    : await call(creds, "POST", "/external/api/v1/webhooks/", body);
  if (!res.ok) return { ok: false, error: res.error ?? "UrbanPiper did not accept the webhook." };
  const id = res.body?.webhook_id ?? input.webhookId;
  return id === null || id === undefined ? { ok: false, error: "UrbanPiper did not return a webhook id." } : { ok: true, webhookId: String(id) };
}

/** POST /hub/api/v1/items/ — turns items or options on/off on every platform (max 400 ids per call). */
export async function toggleStock(
  creds: UrbanPiperCredentials,
  input: { kind: "item" | "option"; refIds: string[]; available: boolean },
): Promise<UrbanPiperResponse[]> {
  const results: UrbanPiperResponse[] = [];
  for (let i = 0; i < input.refIds.length; i += 400) {
    const chunk = input.refIds.slice(i, i + 400);
    results.push(
      await call(creds, "POST", "/hub/api/v1/items/", {
        location_ref_id: creds.locationRefId,
        [input.kind === "item" ? "item_ref_ids" : "option_ref_ids"]: chunk,
        action: input.available ? "enable" : "disable",
      }),
    );
  }
  return results;
}

import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { parseLoyaltyConfig, type LoyaltyConfig } from "@/features/ops/loyalty-config";

export type CashRegisterRow = {
  id: string;
  register_name: string;
  status: "open" | "closed";
  opened_at: string;
  opening_float_minor: number;
  closed_at: string | null;
  expected_cash_minor: number | null;
  counted_cash_minor: number | null;
  variance_minor: number | null;
  notes: string | null;
};

export type InvoiceItemRow = {
  id: string;
  order_item_id: string | null;
  description: string;
  quantity: number;
  unit_price_minor: number;
  discount_minor: number;
  tax_rate_bps: number;
  tax_minor: number;
  total_minor: number;
  is_complimentary: boolean;
};

export type InvoiceDiscountRow = {
  id: string;
  discount_type: "percentage" | "fixed";
  value: number;
  amount_minor: number;
  reason: string | null;
  requires_approval: boolean;
  approved_at: string | null;
  /** Set when the discount was paid for with loyalty points. */
  loyalty_points: number | null;
  /** Set when the discount is the customer's wallet (welcome) credit. */
  wallet_credit_id: string | null;
};

export type InvoiceCustomer = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  loyalty_points: number;
};

export type PaymentRow = {
  id: string;
  invoice_id: string;
  method: "cash" | "card" | "upi" | "online" | "other";
  provider: "manual" | "razorpay" | "stripe";
  status: "pending" | "succeeded" | "failed" | "cancelled" | "refunded" | "partially_refunded";
  amount_minor: number;
  tip_minor: number;
  reference: string | null;
  succeeded_at: string | null;
  created_at: string;
  refunds: {
    id: string;
    amount_minor: number;
    status: string;
    reason: string;
    created_at: string;
  }[];
};

export type InvoiceRow = {
  id: string;
  table_session_id: string | null;
  invoice_number: string | null;
  status: "draft" | "issued" | "partially_paid" | "paid" | "void" | "refunded";
  split_group_id: string | null;
  bill_to_name: string | null;
  bill_to_tax_id: string | null;
  currency: string;
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  tax_minor: number;
  total_minor: number;
  paid_minor: number;
  refunded_minor: number;
  tax_breakdown: { name: string; rate_bps: number; amount_minor: number }[];
  prices_include_tax: boolean;
  issued_at: string | null;
  void_reason: string | null;
  notes: string | null;
  created_at: string;
  customer_id: string | null;
  /** Order channel for bills created from Swiggy / Zomato orders, else null. */
  source: "qr" | "waiter" | "pos" | "swiggy" | "zomato" | null;
  /** Null when no customer is linked, or the viewer may not see customers. */
  customer: InvoiceCustomer | null;
  items: InvoiceItemRow[];
  discounts: InvoiceDiscountRow[];
  payments: PaymentRow[];
};

export type ActiveSessionBilling = {
  sessionId: string;
  tableId: string;
  tableCode: string;
  areaName: string;
  tableStatus: string;
  partySize: number;
  openedAt: string;
  ordersCount: number;
  inProgressCount: number;
  unbilledItemsCount: number;
  unbilledTotalMinor: number;
  /** The most recent payment plan a guest gave with a QR order (information only). */
  guestPayment: { timing: "now" | "later"; method: string; status?: "pending" | "claimed" | null } | null;
  invoices: InvoiceRow[];
};

export type PosWorkspaceData = {
  openRegister: CashRegisterRow | null;
  sessions: ActiveSessionBilling[];
  standaloneInvoices: InvoiceRow[];
  coupons: { id: string; code: string; description: string | null; discount_type: string; value: number; min_order_minor: number }[];
  settings: {
    receiptHeader: string | null;
    receiptFooter: string | null;
    serviceChargeLabel: string;
    serviceChargeBps: number;
    pricesIncludeTax: boolean;
    taxRegistrationNumber: string | null;
    /** UPI ID for the POS QR code (INR only). */
    upiVpa: string | null;
  };
  loyalty: LoyaltyConfig;
};

type RawInvoice = Omit<InvoiceRow, "items" | "discounts" | "payments" | "tax_breakdown" | "customer"> & {
  customers: InvoiceCustomer | null;
  tax_breakdown: unknown;
  invoice_items: InvoiceItemRow[];
  invoice_discounts: InvoiceDiscountRow[];
  payments: (Omit<PaymentRow, "refunds"> & { refunds?: PaymentRow["refunds"] })[];
};

function mapInvoice(raw: RawInvoice): InvoiceRow {
  return {
    id: raw.id,
    table_session_id: raw.table_session_id,
    invoice_number: raw.invoice_number,
    status: raw.status,
    split_group_id: raw.split_group_id,
    bill_to_name: raw.bill_to_name,
    bill_to_tax_id: raw.bill_to_tax_id,
    currency: raw.currency,
    subtotal_minor: Number(raw.subtotal_minor),
    discount_minor: Number(raw.discount_minor),
    service_charge_minor: Number(raw.service_charge_minor),
    tax_minor: Number(raw.tax_minor),
    total_minor: Number(raw.total_minor),
    paid_minor: Number(raw.paid_minor),
    refunded_minor: Number(raw.refunded_minor),
    tax_breakdown: Array.isArray(raw.tax_breakdown)
      ? (raw.tax_breakdown as InvoiceRow["tax_breakdown"])
      : [],
    prices_include_tax: raw.prices_include_tax,
    issued_at: raw.issued_at,
    void_reason: raw.void_reason,
    notes: raw.notes,
    created_at: raw.created_at,
    customer_id: raw.customer_id,
    source: raw.source ?? null,
    customer: raw.customers ?? null,
    items: (raw.invoice_items ?? []).map((it) => ({
      ...it,
      quantity: Number(it.quantity),
      unit_price_minor: Number(it.unit_price_minor),
      discount_minor: Number(it.discount_minor),
      tax_minor: Number(it.tax_minor),
      total_minor: Number(it.total_minor),
    })),
    discounts: (raw.invoice_discounts ?? []).map((d) => ({
      ...d,
      amount_minor: Number(d.amount_minor),
    })),
    payments: (raw.payments ?? []).map((p) => ({
      ...p,
      amount_minor: Number(p.amount_minor),
      tip_minor: Number(p.tip_minor),
      refunds: (p.refunds ?? []).map((r) => ({ ...r, amount_minor: Number(r.amount_minor) })),
    })),
  };
}

const INVOICE_SELECT = `
        id, table_session_id, invoice_number, status, split_group_id, bill_to_name, bill_to_tax_id,
        currency, subtotal_minor, discount_minor, service_charge_minor, tax_minor, total_minor,
        paid_minor, refunded_minor, tax_breakdown, prices_include_tax, issued_at, void_reason, notes, created_at,
        customer_id, source, customers(id, full_name, phone, email, loyalty_points),
        invoice_items(id, order_item_id, description, quantity, unit_price_minor, discount_minor, tax_rate_bps, tax_minor, total_minor, is_complimentary),
        invoice_discounts(id, discount_type, value, amount_minor, reason, requires_approval, approved_at, loyalty_points, wallet_credit_id),
        payments(id, invoice_id, method, provider, status, amount_minor, tip_minor, reference, succeeded_at, created_at, refunds(id, amount_minor, status, reason, created_at))
      `;

export async function loadPosWorkspace(restaurantId: string, branchId: string): Promise<PosWorkspaceData> {
  const supabase = await getSupabaseServerClient();

  const [
    { data: register },
    { data: sessions },
    { data: activeInvoices },
    { data: coupons },
    { data: rest },
    { data: settings },
  ] = await Promise.all([
    supabase
      .from("cash_register_sessions")
      .select("id, register_name, status, opened_at, opening_float_minor, closed_at, expected_cash_minor, counted_cash_minor, variance_minor, notes")
      .eq("branch_id", branchId)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("table_sessions")
      .select(`
        id, table_id, party_size, opened_at,
        restaurant_tables!inner(label, status, dining_areas(name)),
        orders(id, status, total_minor, placed_at, guest_pay_timing, guest_pay_method, guest_pay_status, order_items(id, status, line_total_minor, is_complimentary))
      `)
      .eq("branch_id", branchId)
      .in("status", ["active", "closing"])
      .order("opened_at", { ascending: true }),
    supabase
      .from("invoices")
      .select(INVOICE_SELECT)
      .eq("branch_id", branchId)
      .in("status", ["draft", "issued", "partially_paid"])
      .order("created_at", { ascending: false }),
    supabase
      .from("coupons")
      .select("id, code, description, discount_type, value, min_order_minor")
      .eq("restaurant_id", restaurantId)
      .eq("is_active", true)
      .order("code"),
    supabase
      .from("restaurants")
      .select("tax_registration_id")
      .eq("id", restaurantId)
      .maybeSingle(),
    supabase
      .from("restaurant_settings")
      .select("receipt_header, receipt_footer, service_charge_label, service_charge_bps, prices_include_tax, loyalty_config, upi_vpa")
      .eq("restaurant_id", restaurantId)
      .maybeSingle(),
  ]);

  // Paid bills of tables that are still open: their items are billed (same rule as
  // the billing RPCs: only void or refunded invoices release items), and staff need
  // them on screen to print the receipt before closing the table.
  const openSessionIds = (sessions ?? []).map((s) => s.id);
  const { data: paidInvoices } = openSessionIds.length
    ? await supabase
        .from("invoices")
        .select(INVOICE_SELECT)
        .eq("branch_id", branchId)
        .eq("status", "paid")
        .in("table_session_id", openSessionIds)
        .order("created_at", { ascending: false })
    : { data: [] };

  const mappedInvoices = ([...(activeInvoices ?? []), ...(paidInvoices ?? [])] as unknown as RawInvoice[]).map(mapInvoice);
  const billedOrderItemIds = new Set<string>();
  for (const inv of mappedInvoices) {
    for (const item of inv.items) {
      if (item.order_item_id) billedOrderItemIds.add(item.order_item_id);
    }
  }

  const invoicesBySession = new Map<string, InvoiceRow[]>();
  const standaloneInvoices: InvoiceRow[] = [];
  for (const inv of mappedInvoices) {
    if (inv.table_session_id) {
      const list = invoicesBySession.get(inv.table_session_id) ?? [];
      list.push(inv);
      invoicesBySession.set(inv.table_session_id, list);
    } else {
      standaloneInvoices.push(inv);
    }
  }

  const mappedSessions: ActiveSessionBilling[] = (sessions ?? []).map((s) => {
    const tbl = s.restaurant_tables as unknown as { label: string; status: string; dining_areas: { name: string } | null };
    const orders = (s.orders ?? []) as unknown as {
      id: string;
      status: string;
      total_minor: number;
      placed_at: string;
      guest_pay_timing: string | null;
      guest_pay_method: string | null;
      guest_pay_status: string | null;
      order_items: { id: string; status: string; line_total_minor: number; is_complimentary: boolean }[];
    }[];
    const activeOrders = orders.filter((o) => !["rejected", "cancelled"].includes(o.status));
    const inProgressCount = activeOrders.filter((o) =>
      ["placed", "accepted", "preparing", "partially_ready", "ready"].includes(o.status),
    ).length;

    let unbilledItemsCount = 0;
    let unbilledTotalMinor = 0;
    for (const o of activeOrders) {
      for (const oi of o.order_items ?? []) {
        if (!["rejected", "cancelled"].includes(oi.status) && !billedOrderItemIds.has(oi.id)) {
          unbilledItemsCount += 1;
          if (!oi.is_complimentary) unbilledTotalMinor += Number(oi.line_total_minor);
        }
      }
    }

    return {
      sessionId: s.id,
      tableId: s.table_id,
      tableCode: tbl.label,
      areaName: tbl.dining_areas?.name ?? "",
      tableStatus: tbl.status,
      partySize: s.party_size ?? 1,
      openedAt: s.opened_at,
      ordersCount: activeOrders.length,
      inProgressCount,
      unbilledItemsCount,
      unbilledTotalMinor,
      guestPayment: (() => {
        const latest = activeOrders
          .filter((o) => o.guest_pay_timing && o.guest_pay_method)
          .sort((a, b) => b.placed_at.localeCompare(a.placed_at))[0];
        return latest
          ? {
              timing: latest.guest_pay_timing === "now" ? ("now" as const) : ("later" as const),
              method: latest.guest_pay_method!,
              // Any pay-now order the guest left unpaid wins over a "says paid" one.
              status: activeOrders.some((o) => o.guest_pay_timing === "now" && o.guest_pay_status === "pending")
                ? ("pending" as const)
                : activeOrders.some((o) => o.guest_pay_timing === "now" && o.guest_pay_status === "claimed")
                  ? ("claimed" as const)
                  : null,
            }
          : null;
      })(),
      invoices: invoicesBySession.get(s.id) ?? [],
    };
  });

  return {
    openRegister: register
      ? {
          ...register,
          opening_float_minor: Number(register.opening_float_minor),
          expected_cash_minor: register.expected_cash_minor != null ? Number(register.expected_cash_minor) : null,
          counted_cash_minor: register.counted_cash_minor != null ? Number(register.counted_cash_minor) : null,
          variance_minor: register.variance_minor != null ? Number(register.variance_minor) : null,
        }
      : null,
    sessions: mappedSessions,
    standaloneInvoices,
    coupons: (coupons ?? []).map((c) => ({ ...c, min_order_minor: Number(c.min_order_minor) })),
    settings: {
      receiptHeader: settings?.receipt_header ?? null,
      receiptFooter: settings?.receipt_footer ?? null,
      serviceChargeLabel: settings?.service_charge_label ?? "Service charge",
      serviceChargeBps: settings?.service_charge_bps ?? 0,
      pricesIncludeTax: settings?.prices_include_tax ?? false,
      taxRegistrationNumber: rest?.tax_registration_id ?? null,
      upiVpa: settings?.upi_vpa ?? null,
    },
    loyalty: parseLoyaltyConfig(settings?.loyalty_config),
  };
}

export async function loadPaymentsLedger(branchId: string): Promise<{
  invoices: InvoiceRow[];
  registers: CashRegisterRow[];
}> {
  const supabase = await getSupabaseServerClient();
  const [{ data: invoices }, { data: registers }] = await Promise.all([
    supabase
      .from("invoices")
      .select(INVOICE_SELECT)
      .eq("branch_id", branchId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("cash_register_sessions")
      .select("id, register_name, status, opened_at, opening_float_minor, closed_at, expected_cash_minor, counted_cash_minor, variance_minor, notes")
      .eq("branch_id", branchId)
      .order("opened_at", { ascending: false })
      .limit(30),
  ]);

  return {
    invoices: ((invoices ?? []) as unknown as RawInvoice[]).map(mapInvoice),
    registers: (registers ?? []).map((r) => ({
      ...r,
      opening_float_minor: Number(r.opening_float_minor),
      expected_cash_minor: r.expected_cash_minor != null ? Number(r.expected_cash_minor) : null,
      counted_cash_minor: r.counted_cash_minor != null ? Number(r.counted_cash_minor) : null,
      variance_minor: r.variance_minor != null ? Number(r.variance_minor) : null,
    })),
  };
}

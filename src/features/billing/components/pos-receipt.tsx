"use client";

import { createPortal } from "react-dom";
import { formatMoney } from "@/lib/money";
import { tableTitle } from "@/lib/table-label";
import type { InvoiceRow, PaymentRow, PosWorkspaceData } from "../data";

const METHOD_LABEL: Record<PaymentRow["method"], string> = {
  cash: "Cash",
  card: "Card",
  upi: "UPI",
  online: "Online",
  other: "Other",
};

/** Money that was actually received, including payments refunded afterwards. */
const RECEIVED: ReadonlySet<PaymentRow["status"]> = new Set(["succeeded", "partially_refunded", "refunded"]);

type PosReceiptProps = {
  restaurantName: string;
  currency: string;
  timezone: string;
  settings: PosWorkspaceData["settings"];
  invoice: InvoiceRow;
  /** Null for takeaway and delivery bills. */
  tableLabel: string | null;
};

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="min-w-0 wrap-anywhere">{label}</span>
      <span className="shrink-0 whitespace-nowrap">{value}</span>
    </div>
  );
}

export function PosReceipt({ restaurantName, currency, timezone, settings, invoice, tableLabel }: PosReceiptProps) {
  const money = (minor: number) => formatMoney(minor, currency);
  const date = new Intl.DateTimeFormat("en-IN", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" }).format(
    new Date(invoice.issued_at ?? invoice.created_at),
  );
  const payments = invoice.payments.filter((p) => RECEIVED.has(p.status));
  const balanceMinor = Math.max(0, invoice.total_minor - invoice.paid_minor);
  const included = invoice.prices_include_tax ? " (incl.)" : "";

  return (
    <div className="space-y-3 font-mono text-xs">
      <div className="text-center wrap-anywhere">
        <p className="text-sm font-bold">{restaurantName}</p>
        {settings.taxRegistrationNumber ? <p>Tax ID: {settings.taxRegistrationNumber}</p> : null}
        {settings.receiptHeader ? <p className="mt-1 whitespace-pre-line">{settings.receiptHeader}</p> : null}
        <p className="mt-1 font-semibold">{invoice.invoice_number ?? "PROFORMA DRAFT"}</p>
        <p>{date}</p>
        {tableLabel ? <p>{tableTitle(tableLabel)}</p> : null}
        {invoice.bill_to_name ? <p>Bill to: {invoice.bill_to_name}</p> : null}
        {invoice.bill_to_tax_id ? <p>Customer tax ID: {invoice.bill_to_tax_id}</p> : null}
      </div>
      <div className="space-y-1 border-y border-dashed py-2">
        {invoice.items.map((it) => (
          <Line
            key={it.id}
            label={`${it.quantity}x ${it.description}${it.is_complimentary ? " (Comp)" : ""}`}
            value={money(it.total_minor)}
          />
        ))}
      </div>
      <div className="space-y-1">
        <Line label="Subtotal" value={money(invoice.subtotal_minor)} />
        {invoice.discount_minor > 0 ? <Line label="Discount" value={`-${money(invoice.discount_minor)}`} /> : null}
        {invoice.service_charge_minor > 0 ? (
          <Line label={settings.serviceChargeLabel} value={money(invoice.service_charge_minor)} />
        ) : null}
        {invoice.tax_breakdown.length > 0 ? (
          invoice.tax_breakdown.map((tb, idx) => (
            <Line
              key={idx}
              label={`${tb.name} (${(tb.rate_bps / 100).toFixed(2)}%)${included}`}
              value={money(tb.amount_minor)}
            />
          ))
        ) : invoice.tax_minor > 0 ? (
          <Line label={`Tax${included}`} value={money(invoice.tax_minor)} />
        ) : null}
        <div className="border-t border-dashed pt-1 text-sm font-bold">
          <Line label="TOTAL" value={money(invoice.total_minor)} />
        </div>
      </div>
      {payments.length > 0 ? (
        <div className="space-y-1 border-t border-dashed pt-2">
          {payments.map((p) => (
            <div key={p.id}>
              <Line label={`Paid (${METHOD_LABEL[p.method]})`} value={money(p.amount_minor)} />
              {p.tip_minor > 0 ? <Line label="Tip" value={money(p.tip_minor)} /> : null}
              {p.reference ? <p className="wrap-anywhere">Ref: {p.reference}</p> : null}
            </div>
          ))}
          {invoice.refunded_minor > 0 ? <Line label="Refunded" value={`-${money(invoice.refunded_minor)}`} /> : null}
          {balanceMinor > 0 ? (
            <div className="font-bold">
              <Line label="Balance due" value={money(balanceMinor)} />
            </div>
          ) : null}
        </div>
      ) : null}
      {settings.receiptFooter ? (
        <p className="pt-2 text-center whitespace-pre-line wrap-anywhere">{settings.receiptFooter}</p>
      ) : null}
    </div>
  );
}

/**
 * The copy that goes to the printer. It is a direct child of <body>, hidden on screen;
 * the `.receipt-print` rules in globals.css hide everything else while printing.
 * Render it only while the receipt dialog is open.
 */
export function PosReceiptPrintCopy(props: PosReceiptProps) {
  return createPortal(
    <div className="receipt-print" aria-hidden="true">
      <PosReceipt {...props} />
    </div>,
    document.body,
  );
}

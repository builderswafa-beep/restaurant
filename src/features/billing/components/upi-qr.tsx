"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { formatMoney } from "@/lib/money";
import { upiPayLink } from "@/lib/upi";

/**
 * QR code of a UPI payment request for the guest to scan with their own phone.
 * Staff still confirm the money arrived and record the payment below.
 */
export function UpiQr({
  vpa,
  payee,
  amountMinor,
  note,
}: {
  vpa: string;
  payee: string;
  amountMinor: number;
  note?: string;
}) {
  const link = amountMinor > 0 ? upiPayLink({ vpa, payee, amountMinor, note }) : null;
  const [svg, setSvg] = useState<{ link: string; markup: string } | null>(null);

  useEffect(() => {
    if (!link) return;
    let cancelled = false;
    QRCode.toString(link, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#1c1917", light: "#ffffff" } })
      .then((markup) => !cancelled && setSvg({ link, markup }))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [link]);

  if (!link) return null;
  const ready = svg?.link === link;
  return (
    <div className="bg-muted/40 flex items-center gap-4 rounded-2xl p-3.5">
      <div
        role="img"
        aria-label={`UPI QR code for ${formatMoney(amountMinor, "INR")} to ${vpa}`}
        className="size-32 shrink-0 overflow-hidden rounded-xl bg-white p-1.5 [&_svg]:size-full"
        // SVG generated locally by the qrcode library from our own link.
        dangerouslySetInnerHTML={ready ? { __html: svg.markup } : undefined}
      />
      <div className="min-w-0 space-y-1 text-sm">
        <p className="font-semibold">Scan to pay {formatMoney(amountMinor, "INR")}</p>
        <p className="text-muted-foreground truncate font-mono text-xs">{vpa}</p>
        <p className="text-muted-foreground text-xs leading-relaxed">
          Check the payment arrived in your UPI app, add the UPI reference below, then record it.
        </p>
      </div>
    </div>
  );
}

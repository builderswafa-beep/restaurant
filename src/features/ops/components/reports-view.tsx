"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]!);
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReportsView({
  slug,
  invoices,
  payments,
  movements,
}: {
  slug: string;
  invoices: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  movements: Record<string, unknown>[];
}) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Invoices &amp; Tax Report</CardTitle>
          <CardDescription>{invoices.length} invoices in the last 30 days</CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            className="w-full"
            variant="outline"
            disabled={invoices.length === 0}
            onClick={() => downloadCsv(`${slug}-invoices-30d.csv`, invoices)}
          >
            <Download className="mr-2 size-4" />
            Export CSV
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Payments Ledger</CardTitle>
          <CardDescription>{payments.length} payments in the last 30 days</CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            className="w-full"
            variant="outline"
            disabled={payments.length === 0}
            onClick={() => downloadCsv(`${slug}-payments-30d.csv`, payments)}
          >
            <Download className="mr-2 size-4" />
            Export CSV
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Stock Movements</CardTitle>
          <CardDescription>{movements.length} movements in the last 30 days</CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            className="w-full"
            variant="outline"
            disabled={movements.length === 0}
            onClick={() => downloadCsv(`${slug}-stock-movements-30d.csv`, movements)}
          >
            <Download className="mr-2 size-4" />
            Export CSV
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

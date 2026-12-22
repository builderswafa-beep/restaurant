"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ReportKind } from "../analytics-data";
import { exportReportAction } from "../report-actions";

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

const REPORTS: { kind: ReportKind; title: string; noun: string }[] = [
  { kind: "invoices", title: "Invoices & Tax Report", noun: "invoices" },
  { kind: "payments", title: "Payments Ledger", noun: "payments" },
  { kind: "stock-movements", title: "Stock Movements", noun: "movements" },
];

export function ReportsView({ slug, counts }: { slug: string; counts: Record<ReportKind, number> }) {
  const [loading, setLoading] = useState<ReportKind | null>(null);

  async function download(kind: ReportKind) {
    setLoading(kind);
    try {
      const res = await exportReportAction(slug, kind);
      if (!res.ok) toast.error(res.error);
      else downloadCsv(`${slug}-${kind}-30d.csv`, res.data);
    } catch {
      toast.error("Could not prepare the export. Check your connection and try again.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {REPORTS.map((r) => (
        <Card key={r.kind}>
          <CardHeader>
            <CardTitle className="text-base">{r.title}</CardTitle>
            <CardDescription>
              {counts[r.kind]} {r.noun} in the last 30 days
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              className="w-full"
              variant="outline"
              disabled={counts[r.kind] === 0 || loading !== null}
              onClick={() => void download(r.kind)}
            >
              {loading === r.kind ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Download className="mr-2 size-4" />}
              Export CSV
            </Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

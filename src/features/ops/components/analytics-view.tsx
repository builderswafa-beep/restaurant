"use client";

import { useState } from "react";
import { BarChart3, CheckCircle2, IndianRupee, ShoppingBag, Table as TableIcon, TrendingUp } from "lucide-react";
import { StatTile } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import type { AnalyticsData } from "../analytics-data";

export function AnalyticsView({ currency, data }: { currency: string; data: AnalyticsData }) {
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const maxDayRev = Math.max(1, ...data.dailyRevenue.map((d) => d.revenueMinor));

  return (
    <div className="space-y-6">
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={`Gross Sales (${data.days}d)`} value={formatMoney(data.revenueMinor, currency)} icon={<IndianRupee className="size-4" />} tone="success" />
        <StatTile label={`Orders (${data.days}d)`} value={data.ordersCount} icon={<ShoppingBag className="size-4" />} />
        <StatTile label="Average Order Value" value={formatMoney(data.aovMinor, currency)} icon={<TrendingUp className="size-4" />} />
        <StatTile label="Settled Payments" value={data.paidInvoicesCount} icon={<CheckCircle2 className="size-4" />} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-sm font-semibold">Top Dishes by Revenue</CardTitle></CardHeader>
          <CardContent>
            {data.topItems.length === 0 ? (
              <p className="text-muted-foreground py-6 text-center text-sm">No order data in this period.</p>
            ) : (
              <div className="space-y-2.5">
                {data.topItems.map((it) => (
                  <div key={it.name} className="flex items-center justify-between text-sm">
                    <span>{it.name} <span className="text-muted-foreground text-xs">({it.quantity} sold)</span></span>
                    <span className="tabular font-medium">{formatMoney(it.revenueMinor, currency)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-sm font-semibold">Payment Methods</CardTitle></CardHeader>
          <CardContent>
            {data.byMethod.length === 0 ? (
              <p className="text-muted-foreground py-6 text-center text-sm">No payments recorded in this period.</p>
            ) : (
              <div className="space-y-2.5">
                {data.byMethod.map((m) => (
                  <div key={m.method} className="flex items-center justify-between text-sm">
                    <span className="font-medium uppercase">{m.method} <span className="text-muted-foreground text-xs font-normal">({m.count})</span></span>
                    <span className="tabular font-medium">{formatMoney(m.totalMinor, currency)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="text-sm font-semibold">Daily Revenue Trend</CardTitle>
          {data.dailyRevenue.length > 0 && (
            <div className="flex gap-1" role="group" aria-label="Revenue view mode">
              <Button
                type="button"
                size="sm"
                variant={viewMode === "chart" ? "default" : "outline"}
                aria-pressed={viewMode === "chart"}
                onClick={() => setViewMode("chart")}
              >
                <BarChart3 className="size-3.5" /> Chart
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewMode === "table" ? "default" : "outline"}
                aria-pressed={viewMode === "table"}
                onClick={() => setViewMode("table")}
              >
                <TableIcon className="size-3.5" /> Table
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent>
          {data.dailyRevenue.length === 0 ? (
            <p className="text-muted-foreground py-6 text-center text-sm">No daily data in this period.</p>
          ) : viewMode === "chart" ? (
            <figure aria-label={`Daily revenue bar chart for the last ${data.days} days`}>
              <div className="flex h-44 items-end gap-2 overflow-x-auto pt-4">
                {data.dailyRevenue.map((d) => {
                  const pct = Math.max(4, Math.round((d.revenueMinor / maxDayRev) * 100));
                  return (
                    <div key={d.date} className="flex min-w-[36px] flex-1 flex-col items-center gap-1.5">
                      <div
                        role="img"
                        aria-label={`${d.date}: ${formatMoney(d.revenueMinor, currency)}, ${d.ordersCount} orders`}
                        className="bg-primary/85 hover:bg-primary w-full rounded-t transition-colors"
                        style={{ height: `${pct}%` }}
                        title={`${d.date}: ${formatMoney(d.revenueMinor, currency)} (${d.ordersCount} orders)`}
                      />
                      <span className="text-muted-foreground tabular text-[10px]">{d.date.slice(5)}</span>
                    </div>
                  );
                })}
              </div>
              <figcaption className="sr-only">
                {data.dailyRevenue.map((d) => `${d.date}: ${formatMoney(d.revenueMinor, currency)} (${d.ordersCount} orders)`).join("; ")}
              </figcaption>
            </figure>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Orders</TableHead>
                  <TableHead className="text-right">Revenue</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.dailyRevenue.map((d) => (
                  <TableRow key={d.date}>
                    <TableCell className="tabular">{d.date}</TableCell>
                    <TableCell className="tabular text-right">{d.ordersCount}</TableCell>
                    <TableCell className="tabular text-right font-medium">{formatMoney(d.revenueMinor, currency)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

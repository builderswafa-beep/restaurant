"use client";

import { useState } from "react";
import { BarChart3, CheckCircle2, IndianRupee, ShoppingBag, Table as TableIcon, TrendingUp } from "lucide-react";
import { AreaChart } from "@/components/charts/area-chart";
import { BarChart } from "@/components/charts/bar-chart";
import { DonutChart } from "@/components/charts/donut-chart";
import { Sparkline } from "@/components/charts/sparkline";
import { StatTile } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageReveal, StaggerGrid, StaggerItem } from "@/components/ui/page-motion";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import type { AnalyticsData } from "../analytics-data";

export function AnalyticsView({ currency, data }: { currency: string; data: AnalyticsData }) {
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const revSeries = data.dailyRevenue.map((d) => d.revenueMinor);
  const ordSeries = data.dailyRevenue.map((d) => d.ordersCount);

  return (
    <PageReveal className="space-y-6">
      <StaggerGrid className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <StaggerItem>
          <StatTile
            label={`Gross Sales (${data.days}d)`}
            value={formatMoney(data.revenueMinor, currency)}
            icon={<IndianRupee className="size-4" />}
            tone="success"
            sparkline={revSeries.length >= 2 ? <Sparkline values={revSeries} ariaLabel="Revenue trend" /> : undefined}
          />
        </StaggerItem>
        <StaggerItem>
          <StatTile
            label={`Orders (${data.days}d)`}
            value={data.ordersCount}
            icon={<ShoppingBag className="size-4" />}
            sparkline={ordSeries.length >= 2 ? <Sparkline values={ordSeries} ariaLabel="Orders trend" /> : undefined}
          />
        </StaggerItem>
        <StaggerItem>
          <StatTile label="Average Order Value" value={formatMoney(data.aovMinor, currency)} icon={<TrendingUp className="size-4" />} />
        </StaggerItem>
        <StaggerItem>
          <StatTile label="Settled Payments" value={data.paidInvoicesCount} icon={<CheckCircle2 className="size-4" />} />
        </StaggerItem>
      </StaggerGrid>

      <Card className="glass">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="font-display text-base font-semibold">Daily Revenue Trend</CardTitle>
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
            <p className="text-muted-foreground py-8 text-center text-sm">No daily data in this period.</p>
          ) : viewMode === "chart" ? (
            <AreaChart
              currency={currency}
              ariaLabel={`Daily revenue area chart for the last ${data.days} days`}
              data={data.dailyRevenue.map((d) => ({
                label: d.date,
                value: d.revenueMinor,
                sublabel: `${d.ordersCount} orders`,
              }))}
            />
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

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="glass">
          <CardHeader className="pb-3"><CardTitle className="font-display text-base font-semibold">Top Dishes by Revenue</CardTitle></CardHeader>
          <CardContent>
            {data.topItems.length === 0 ? (
              <p className="text-muted-foreground py-6 text-center text-sm">No order data in this period.</p>
            ) : (
              <BarChart
                currency={currency}
                ariaLabel="Top dishes by revenue"
                data={data.topItems.map((it) => ({
                  label: it.name,
                  value: it.revenueMinor,
                  sublabel: `(${it.quantity} sold)`,
                }))}
              />
            )}
          </CardContent>
        </Card>

        <Card className="glass">
          <CardHeader className="pb-3"><CardTitle className="font-display text-base font-semibold">Payment Methods</CardTitle></CardHeader>
          <CardContent>
            {data.byMethod.length === 0 ? (
              <p className="text-muted-foreground py-6 text-center text-sm">No payments recorded in this period.</p>
            ) : (
              <DonutChart
                currency={currency}
                ariaLabel="Payment methods breakdown"
                data={data.byMethod.map((m) => ({
                  label: m.method,
                  value: m.totalMinor,
                  count: m.count,
                }))}
              />
            )}
            {data.refundedMinor > 0 && (
              <p className="text-muted-foreground mt-4 text-center text-xs">
                After {formatMoney(data.refundedMinor, currency)} in refunds
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </PageReveal>
  );
}

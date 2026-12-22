import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight, ArrowUpRight, CalendarClock, ChefHat, Receipt, Tag, UtensilsCrossed, Zap, LayoutGrid, type LucideIcon,
} from "lucide-react";
import { ColumnChart, HeroSparkline, type ColumnDatum } from "@/components/charts/column-chart";
import { CountUp } from "@/components/ui/count-up";
import { isLocalStorageUrl } from "@/lib/storage";
import { cn } from "@/lib/utils";

/** Small-caps label used above sections and figures. */
const EYEBROW = "text-muted-foreground text-[11px] font-medium tracking-[0.14em] uppercase";
/** The one card surface on this page: paper-white with a hairline. */
const SURFACE = "bg-card ring-border rounded-xl ring-1";

/** Page masthead: date line, then a two-tone serif headline. */
export function OverviewGreeting({
  greeting,
  name,
  branchName,
  date,
}: {
  greeting: string;
  name: string;
  branchName: string;
  date: string;
}) {
  return (
    <header className="border-border mb-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-4 border-b pb-7">
      <div className="min-w-0">
        <p className={EYEBROW}>{date}</p>
        <h1 className="font-display mt-3 text-[2rem] leading-[1.08] font-medium text-balance sm:text-[2.6rem]">
          {greeting}. <span className="text-muted-foreground">Here&apos;s today at {name}.</span>
        </h1>
      </div>
      <dl className="flex shrink-0 items-baseline gap-2 text-sm">
        <dt className="text-muted-foreground">Branch</dt>
        <dd className="font-medium">{branchName}</dd>
      </dl>
    </header>
  );
}

/** Change vs. the same time yesterday, as plain text with a direction mark. */
function Delta({ pct, className }: { pct: number; className?: string }) {
  const up = pct >= 0;
  return (
    <span className={cn("tabular inline-flex items-center gap-1 font-semibold", up ? "text-success" : "text-destructive", className)}>
      <span aria-hidden="true">{up ? "↑" : "↓"}</span>
      <span className="sr-only">{up ? "Up" : "Down"}</span>
      {up ? "+" : ""}
      {pct.toFixed(1)}%
    </span>
  );
}

/** Lead figure: revenue (or orders) today, running-total line, change vs. the same time yesterday. */
export function RevenueHero({
  label,
  value,
  deltaPct,
  spark,
  sparkLabel,
}: {
  label: string;
  value: ReactNode;
  /** Null when there's nothing to compare with. */
  deltaPct: number | null;
  spark: number[];
  sparkLabel: string;
}) {
  return (
    <section aria-label="Today at a glance" className={cn(SURFACE, "flex min-h-60 flex-col justify-between p-6 sm:p-8")}>
      <div className="flex items-center justify-between gap-4">
        <p className={EYEBROW}>{label}</p>
        <span className="text-success inline-flex items-center gap-1.5 text-xs font-medium">
          <span className="animate-pulse-dot bg-success size-1.5 rounded-full" aria-hidden="true" />
          Live
        </span>
      </div>
      <p className="font-display tabular mt-5 text-5xl leading-none font-medium tracking-tight sm:text-[4rem]">{value}</p>
      <div className="mt-8 flex items-end justify-between gap-6">
        {deltaPct !== null ? (
          <p className="text-muted-foreground shrink-0 text-sm">
            <Delta pct={deltaPct} /> <span className="ml-1">vs. this time yesterday</span>
          </p>
        ) : (
          <span />
        )}
        <div className="w-1/2 max-w-72 min-w-32">
          <HeroSparkline values={spark} ariaLabel={sparkLabel} />
        </div>
      </div>
    </section>
  );
}

/**
 * One cell of the figures ledger: small label with its icon, then the number.
 * Cells sit in a hairline grid (see the Overview page), so they carry their own right and bottom rules.
 */
export function MiniStat({
  label,
  value,
  icon,
  href,
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  href?: string;
}) {
  const body = (
    <>
      <span className="text-muted-foreground flex items-center justify-between gap-2 text-xs font-medium">
        <span className="flex min-w-0 items-center gap-2 [&_svg]:size-3.5 [&_svg]:shrink-0">
          {icon}
          <span className="truncate">{label}</span>
        </span>
        {href && (
          <ArrowUpRight
            className="size-3.5 shrink-0 opacity-0 transition-opacity duration-150 group-hover/stat:opacity-100 group-focus-visible/stat:opacity-100"
            aria-hidden="true"
          />
        )}
      </span>
      <span className="tabular block truncate text-[1.7rem] leading-none font-semibold tracking-tight">
        {typeof value === "number" ? <CountUp value={value} /> : value}
      </span>
    </>
  );
  const cls = "group/stat border-border flex h-full min-h-28 flex-col justify-between gap-5 border-r border-b p-5";
  return href ? (
    <Link
      href={href}
      className={cn(cls, "hover:bg-muted/50 focus-visible:bg-muted/50 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset")}
    >
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export type QuickIcon = "orders" | "kitchen" | "pos" | "tables" | "reservations" | "menu" | "coupons";
const QUICK_ICON: Record<QuickIcon, LucideIcon> = {
  orders: Zap, kitchen: ChefHat, pos: Receipt, tables: LayoutGrid, reservations: CalendarClock, menu: UtensilsCrossed,
  coupons: Tag,
};

/** Shortcut strip: equal cells in one hairline card. A badge shows live counts (e.g. open orders). */
export function QuickActions({ items }: { items: { href: string; label: string; icon: QuickIcon; badge?: number }[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="quick-actions" className="mt-10">
      <h2 id="quick-actions" className={cn(EYEBROW, "mb-3 font-sans")}>Quick actions</h2>
      <div className={cn(SURFACE, "overflow-hidden")}>
        <div className="-mr-px -mb-px grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-7">
          {items.map((it) => {
            const Icon = QUICK_ICON[it.icon];
            return (
              <Link
                key={it.href}
                href={it.href}
                className="group/qa border-border hover:bg-muted/50 focus-visible:bg-muted/50 flex h-22 flex-col justify-between border-r border-b p-4 text-[13px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:h-24"
              >
                <span className="flex items-start justify-between gap-2">
                  <Icon
                    strokeWidth={1.75}
                    className="text-muted-foreground group-hover/qa:text-primary size-[18px] transition-colors"
                    aria-hidden="true"
                  />
                  {it.badge ? (
                    <span className="bg-primary text-primary-foreground tabular min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-semibold">
                      {it.badge > 99 ? "99+" : it.badge}
                      <span className="sr-only"> open</span>
                    </span>
                  ) : null}
                </span>
                <span className="flex items-center justify-between gap-1">
                  <span className="truncate">{it.label}</span>
                  <ArrowRight
                    className="text-muted-foreground hidden size-3.5 shrink-0 -translate-x-1 opacity-0 transition-all duration-150 group-hover/qa:translate-x-0 group-hover/qa:opacity-100 sm:block"
                    aria-hidden="true"
                  />
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/** Card with a serif title row; the base for the lower panels. */
export function Panel({
  title,
  action,
  aside,
  children,
  className,
}: {
  title: string;
  action?: { href: string; label: string };
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = `panel-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className={cn(SURFACE, "min-w-0 p-5 sm:p-7", className)}>
      <div className="mb-6 flex items-baseline justify-between gap-3">
        <h2 id={id} className="font-display text-xl font-medium">{title}</h2>
        {aside}
        {action && (
          <Link
            href={action.href}
            className="text-foreground/80 hover:text-primary inline-flex items-center gap-1 text-[13px] font-medium underline-offset-4 transition-colors hover:underline"
          >
            {action.label} <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** Revenue per hour for today, from settled payments. */
export function RevenuePerformance({
  total,
  deltaPct,
  data,
  currency,
}: {
  total: string;
  deltaPct: number | null;
  data: ColumnDatum[];
  currency: string;
}) {
  return (
    <Panel title="Revenue performance" aside={<span className={cn(EYEBROW, "ml-auto")}>Today · by hour</span>}>
      <div className="mb-6 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-display tabular text-[2rem] leading-none font-medium tracking-tight">{total}</p>
        {deltaPct !== null && (
          <p className="text-muted-foreground text-sm">
            <Delta pct={deltaPct} /> <span className="ml-0.5">vs. yesterday</span>
          </p>
        )}
      </div>
      {data.some((d) => d.value > 0) ? (
        <ColumnChart data={data} currency={currency} ariaLabel="Revenue collected per hour today" />
      ) : (
        <p className="text-muted-foreground border-border grid h-[220px] place-items-center rounded-lg border border-dashed text-sm">
          No payments collected yet today.
        </p>
      )}
    </Panel>
  );
}

export type TableTile = { id: string; label: string; group: "available" | "occupied" | "reserved" | "cleaning" };

const TABLE_TONE: Record<TableTile["group"], { tile: string; state: string; dot: string; name: string }> = {
  available: { tile: "bg-card border-border text-foreground", state: "text-muted-foreground", dot: "bg-success", name: "Available" },
  occupied: { tile: "bg-foreground border-foreground text-background dark:bg-primary/15 dark:border-primary/40 dark:text-foreground", state: "text-background/70 dark:text-muted-foreground", dot: "bg-primary", name: "Occupied" },
  reserved: { tile: "bg-info-muted border-info/25 text-info", state: "text-info", dot: "bg-info", name: "Reserved" },
  cleaning: { tile: "bg-muted border-border border-dashed text-muted-foreground", state: "text-muted-foreground", dot: "bg-muted-foreground", name: "Cleaning" },
};

/** Live floor: every enabled table with its current state. */
export function TableOverview({ tables, href }: { tables: TableTile[]; href?: string }) {
  const MAX = 24;
  const shown = tables.slice(0, MAX);
  const counts = (Object.keys(TABLE_TONE) as TableTile["group"][])
    .map((g) => ({ g, n: tables.filter((t) => t.group === g).length }))
    .filter((c) => c.n > 0);
  const available = tables.filter((t) => t.group === "available").length;
  return (
    <Panel
      title="Table overview"
      aside={
        <span className="text-muted-foreground ml-auto text-[13px]">
          <span className="text-success tabular font-semibold">{available}</span> available
        </span>
      }
    >
      {tables.length === 0 ? (
        <p className="text-muted-foreground border-border grid h-40 place-items-center rounded-lg border border-dashed text-sm">
          No tables set up yet.
        </p>
      ) : (
        <>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-3 2xl:grid-cols-4">
            {shown.map((t) => {
              const tone = TABLE_TONE[t.group];
              return (
                <li
                  key={t.id}
                  className={cn("flex h-16 flex-col justify-between rounded-lg border px-3 py-2.5", tone.tile)}
                  title={`${t.label}: ${tone.name}`}
                >
                  <span className="truncate text-sm font-semibold">{t.label}</span>
                  <span className={cn("flex items-center gap-1.5 text-[11px]", tone.state)}>
                    <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", tone.dot)} />
                    {tone.name}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="border-border mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-4 text-[13px]">
            {counts.map(({ g, n }) => (
              <span key={g} className="text-muted-foreground flex items-center gap-2">
                <span aria-hidden className={cn("size-2 rounded-full", TABLE_TONE[g].dot)} />
                {TABLE_TONE[g].name}
                <span className="text-foreground tabular font-medium">{n}</span>
              </span>
            ))}
            {tables.length > MAX && <span className="text-muted-foreground text-xs">+{tables.length - MAX} more</span>}
            {href && (
              <Link
                href={href}
                className="text-foreground/80 hover:text-primary ml-auto inline-flex items-center gap-1 font-medium underline-offset-4 transition-colors hover:underline"
              >
                Manage tables <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}

export type RecentOrderRow = {
  id: string;
  number: string;
  table: string;
  items: string;
  amount: string;
  status: string;
  tone: "success" | "warning" | "info" | "danger" | "muted";
};

const STATUS_TONE: Record<RecentOrderRow["tone"], { text: string; dot: string }> = {
  success: { text: "text-success", dot: "bg-success" },
  warning: { text: "text-warning", dot: "bg-warning" },
  info: { text: "text-info", dot: "bg-info" },
  danger: { text: "text-destructive", dot: "bg-destructive" },
  muted: { text: "text-muted-foreground", dot: "bg-muted-foreground" },
};

export function RecentOrders({ rows, href }: { rows: RecentOrderRow[]; href?: string }) {
  return (
    <Panel title="Recent orders" action={href ? { href, label: "View all" } : undefined}>
      {rows.length === 0 ? (
        <p className="text-muted-foreground border-border grid h-40 place-items-center rounded-lg border border-dashed text-sm">
          No orders yet today.
        </p>
      ) : (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr className="border-border border-b text-left">
                <th className={cn(EYEBROW, "px-1 pb-3 font-medium")}>Order</th>
                <th className={cn(EYEBROW, "px-1 pb-3 font-medium")}>Table</th>
                <th className={cn(EYEBROW, "px-1 pb-3 font-medium")}>Items</th>
                <th className={cn(EYEBROW, "px-1 pb-3 text-right font-medium")}>Amount</th>
                <th className={cn(EYEBROW, "px-1 pb-3 text-right font-medium")}>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-border border-b last:border-0">
                  <td className="tabular px-1 py-3.5 font-semibold whitespace-nowrap">{r.number}</td>
                  <td className="px-1 py-3.5 whitespace-nowrap">{r.table}</td>
                  <td className="text-muted-foreground max-w-48 truncate px-1 py-3.5">{r.items}</td>
                  <td className="tabular px-1 py-3.5 text-right font-medium whitespace-nowrap">{r.amount}</td>
                  <td className="px-1 py-3.5 text-right">
                    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap", STATUS_TONE[r.tone].text)}>
                      <span aria-hidden className={cn("size-1.5 rounded-full", STATUS_TONE[r.tone].dot)} />
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export type TopDish = { id: string; name: string; quantity: number; revenue: string; imageUrl: string | null };

/** Today's best sellers from real order lines, as numbered photo cards. */
export function TopDishes({ dishes, href }: { dishes: TopDish[]; href?: string }) {
  return (
    <Panel title="Top dishes today" action={href ? { href, label: "View all" } : undefined}>
      {dishes.length === 0 ? (
        <p className="text-muted-foreground border-border grid h-40 place-items-center rounded-lg border border-dashed text-sm">
          Best sellers show up here after the first orders.
        </p>
      ) : (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {dishes.slice(0, 4).map((d, i) => (
            <li key={d.id} className="bg-muted relative aspect-[4/5] overflow-hidden rounded-lg">
              {d.imageUrl ? (
                <Image src={d.imageUrl} alt="" fill sizes="(min-width: 640px) 160px, 45vw" className="object-cover" unoptimized={isLocalStorageUrl(d.imageUrl)} />
              ) : (
                <div className="text-muted-foreground grid h-full place-items-center pb-10">
                  <UtensilsCrossed className="size-7" strokeWidth={1.5} aria-hidden="true" />
                </div>
              )}
              <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-3 text-white">
                <p className="font-display tabular text-xs text-white/85">
                  <span className="sr-only">Rank </span>
                  {String(i + 1).padStart(2, "0")}
                </p>
                <p className="mt-0.5 line-clamp-2 text-sm leading-tight font-semibold">{d.name}</p>
                <p className="mt-1 text-xs text-white/75">
                  {d.quantity} sold · <span className="tabular">{d.revenue}</span>
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

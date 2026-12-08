import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight, CalendarClock, ChefHat, Receipt, Tag, TrendingDown, TrendingUp, UtensilsCrossed, Zap,
  LayoutGrid, type LucideIcon,
} from "lucide-react";
import { ColumnChart, HeroSparkline, type ColumnDatum } from "@/components/charts/column-chart";
import { CountUp } from "@/components/ui/count-up";
import { isLocalStorageUrl } from "@/lib/storage";
import { cn } from "@/lib/utils";

export const HERO_GRADIENT =
  "linear-gradient(135deg, var(--accent-end), color-mix(in oklch, var(--accent-end) 58%, black))";

/** Greeting row. A photo of today's top dish (when there is one) fades in on the right. */
export function OverviewGreeting({
  greeting,
  name,
  branchName,
  date,
  imageUrl,
}: {
  greeting: string;
  name: string;
  branchName: string;
  date: string;
  imageUrl?: string | null;
}) {
  return (
    <div className="relative mb-6 min-h-24">
      {imageUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-6 -right-4 hidden h-40 w-[420px] overflow-hidden opacity-80 sm:block lg:-right-8 [mask-composite:intersect] [mask-image:linear-gradient(to_left,black_35%,transparent),linear-gradient(to_top,transparent,black_45%)]"
        >
          <Image src={imageUrl} alt="" fill sizes="420px" className="object-cover" unoptimized={isLocalStorageUrl(imageUrl)} />
        </div>
      )}
      <div className="relative">
        <p className="text-muted-foreground text-sm font-medium">
          {greeting} <span aria-hidden="true">👋</span>
        </p>
        <h1 className="font-display mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">Here&apos;s today at {name}</h1>
        <p className="text-muted-foreground mt-1.5 text-sm">
          <span className="text-foreground/80 font-medium">{branchName}</span> · {date}
        </p>
      </div>
    </div>
  );
}

/** Big revenue (or orders) card with a running-total sparkline and change vs the same time yesterday. */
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
  const up = (deltaPct ?? 0) >= 0;
  return (
    <section
      aria-label="Today at a glance"
      className="shadow-elev-3 relative isolate flex min-h-48 flex-col justify-between overflow-hidden rounded-[28px] p-5 text-white sm:p-6"
      style={{ backgroundImage: HERO_GRADIENT }}
    >
      <div aria-hidden="true" className="absolute -top-16 -right-10 -z-10 size-56 rounded-full bg-white/10 blur-2xl" />
      <UtensilsCrossed aria-hidden="true" className="absolute top-5 right-5 size-9 text-white/20" />
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold tracking-wide uppercase backdrop-blur">
          <span className="animate-pulse-dot size-1.5 rounded-full bg-emerald-300" aria-hidden="true" />
          Live today
        </span>
        <p className="mt-4 text-sm text-white/80">{label}</p>
        <p className="font-display tabular mt-1 text-4xl font-semibold tracking-tight sm:text-5xl">{value}</p>
      </div>
      <div className="mt-4 flex items-end justify-between gap-4">
        {deltaPct !== null ? (
          <p className="flex shrink-0 items-center gap-2 text-sm text-white/80">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold",
                up ? "bg-emerald-400/25 text-emerald-100" : "bg-red-400/25 text-red-100",
              )}
            >
              {up ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
              {up ? "+" : ""}
              {deltaPct.toFixed(1)}%
            </span>
            vs. this time yesterday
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

type Tone = "default" | "success" | "warning" | "info";
const CHIP: Record<Tone, string> = {
  default: "bg-primary/10 text-primary",
  success: "bg-success/12 text-success",
  warning: "bg-warning/14 text-warning",
  info: "bg-info/12 text-info",
};

/** Compact stat tile: icon chip on the left, label and number on the right. */
export function MiniStat({
  label,
  value,
  icon,
  tone = "default",
  href,
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  tone?: Tone;
  href?: string;
}) {
  const body = (
    <>
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl transition-transform duration-200 group-hover/stat:scale-105", CHIP[tone])}>
        {icon}
      </span>
      <span className="min-w-0">
        <span className="text-muted-foreground block truncate text-xs font-medium">{label}</span>
        <span className="font-display tabular mt-0.5 block truncate text-xl font-semibold tracking-tight">
          {typeof value === "number" ? <CountUp value={value} /> : value}
        </span>
      </span>
    </>
  );
  const cls =
    "group/stat bg-card shadow-elev-1 ring-border/60 flex h-full items-center gap-3 rounded-2xl p-3.5 ring-1 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elev-2";
  return href ? (
    <Link href={href} className={cn(cls, "focus-visible:ring-ring outline-none focus-visible:ring-3")}>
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

/** Row of shortcut buttons. The first one is highlighted. */
export function QuickActions({ items }: { items: { href: string; label: string; icon: QuickIcon; badge?: number }[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="quick-actions" className="mt-6">
      <h2 id="quick-actions" className="font-display mb-3 text-lg font-semibold">Quick actions</h2>
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-4 sm:px-0 lg:grid-cols-7 [&::-webkit-scrollbar]:hidden">
        {items.map((it, i) => {
          const Icon = QUICK_ICON[it.icon];
          const lead = i === 0;
          return (
            <Link
              key={it.href}
              href={it.href}
              className={cn(
                "relative flex h-[74px] w-28 shrink-0 flex-col items-center justify-center gap-1.5 rounded-2xl text-sm font-semibold transition-all duration-200 outline-none hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-ring/50 sm:w-auto",
                lead ? "text-white shadow-elev-2" : "bg-card shadow-elev-1 ring-border/60 text-foreground/85 hover:shadow-elev-2 hover:text-foreground ring-1",
              )}
              style={lead ? { backgroundImage: HERO_GRADIENT } : undefined}
            >
              <Icon className={cn("size-5", !lead && "text-primary")} aria-hidden="true" />
              {it.label}
              {it.badge ? (
                <span
                  className={cn(
                    "absolute top-2 right-2 grid min-w-5 place-items-center rounded-full px-1 text-[10px] leading-5 font-bold",
                    lead ? "bg-white text-stone-900" : "bg-primary text-primary-foreground",
                  )}
                >
                  {it.badge > 99 ? "99+" : it.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

/** Rounded card with a title row; the base for the lower panels. */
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
    <section aria-labelledby={id} className={cn("bg-card shadow-elev-1 ring-border/60 rounded-3xl p-4 ring-1 sm:p-5", className)}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id={id} className="font-display text-lg font-semibold">{title}</h2>
        {aside}
        {action && (
          <Link href={action.href} className="text-primary inline-flex items-center gap-1 text-sm font-semibold hover:underline">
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
    <Panel
      title="Revenue performance"
      aside={<span className="bg-muted text-muted-foreground ml-auto rounded-full px-3 py-1 text-xs font-semibold">Today</span>}
    >
      <div className="mb-4 flex items-center gap-2.5">
        <p className="font-display tabular text-3xl font-semibold tracking-tight">{total}</p>
        {deltaPct !== null && (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold",
              deltaPct >= 0 ? "bg-success/12 text-success" : "bg-destructive/12 text-destructive",
            )}
          >
            {deltaPct >= 0 ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
            {deltaPct >= 0 ? "+" : ""}
            {deltaPct.toFixed(1)}%
          </span>
        )}
      </div>
      {data.some((d) => d.value > 0) ? (
        <ColumnChart data={data} currency={currency} ariaLabel="Revenue collected per hour today" />
      ) : (
        <p className="text-muted-foreground grid h-[220px] place-items-center rounded-2xl border border-dashed text-sm">
          No payments collected yet today.
        </p>
      )}
    </Panel>
  );
}

export type TableTile = { id: string; label: string; group: "available" | "occupied" | "reserved" | "cleaning" };

const TABLE_TONE: Record<TableTile["group"], { tile: string; dot: string; name: string }> = {
  available: { tile: "bg-success/12 text-success ring-success/30", dot: "bg-success", name: "Available" },
  occupied: { tile: "text-white ring-transparent", dot: "bg-[var(--accent-end)]", name: "Occupied" },
  reserved: { tile: "bg-info/12 text-info ring-info/30", dot: "bg-info", name: "Reserved" },
  cleaning: { tile: "bg-muted text-muted-foreground ring-border", dot: "bg-muted-foreground", name: "Cleaning" },
};

/** Live table map: every enabled table with its current state. */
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
        <span className="bg-success/12 text-success ml-auto rounded-full px-3 py-1 text-xs font-semibold">
          {available} available
        </span>
      }
    >
      {tables.length === 0 ? (
        <p className="text-muted-foreground grid h-40 place-items-center rounded-2xl border border-dashed text-sm">
          No tables set up yet.
        </p>
      ) : (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <ul className="grid flex-1 grid-cols-3 gap-x-5 gap-y-4 sm:grid-cols-5 xl:grid-cols-3 2xl:grid-cols-4">
            {shown.map((t) => {
              const tone = TABLE_TONE[t.group];
              return (
                <li key={t.id} className="relative mx-1.5">
                  {/* Chairs on both sides */}
                  <span aria-hidden className={cn("absolute top-1/2 -left-2 h-6 w-1.5 -translate-y-1/2 rounded-full opacity-80", tone.dot)} />
                  <span aria-hidden className={cn("absolute top-1/2 -right-2 h-6 w-1.5 -translate-y-1/2 rounded-full opacity-80", tone.dot)} />
                  <span
                    className={cn("grid h-12 place-items-center truncate rounded-xl px-1 text-base font-bold ring-1", tone.tile)}
                    style={t.group === "occupied" ? { backgroundImage: HERO_GRADIENT } : undefined}
                    title={`${t.label}: ${tone.name}`}
                  >
                    {t.label}
                    <span className="sr-only">, {tone.name}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-row flex-wrap gap-x-4 gap-y-2 sm:w-32 sm:flex-col">
            {counts.map(({ g, n }) => (
              <span key={g} className="flex items-center gap-2 text-sm">
                <span aria-hidden className={cn("size-2.5 rounded-full", TABLE_TONE[g].dot)} />
                {TABLE_TONE[g].name} ({n})
              </span>
            ))}
            {tables.length > MAX && <span className="text-muted-foreground text-xs">+{tables.length - MAX} more</span>}
            {href && (
              <Link href={href} className="text-primary text-sm font-semibold hover:underline">
                Manage tables
              </Link>
            )}
          </div>
        </div>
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

const STATUS_PILL: Record<RecentOrderRow["tone"], string> = {
  success: "bg-success/12 text-success",
  warning: "bg-warning/14 text-warning",
  info: "bg-info/12 text-info",
  danger: "bg-destructive/12 text-destructive",
  muted: "bg-muted text-muted-foreground",
};

export function RecentOrders({ rows, href }: { rows: RecentOrderRow[]; href?: string }) {
  return (
    <Panel title="Recent orders" action={href ? { href, label: "View all" } : undefined}>
      {rows.length === 0 ? (
        <p className="text-muted-foreground grid h-40 place-items-center rounded-2xl border border-dashed text-sm">
          No orders yet today.
        </p>
      ) : (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr className="text-muted-foreground border-b text-left text-xs">
                <th className="px-1 pb-2 font-medium">#</th>
                <th className="px-1 pb-2 font-medium">Table</th>
                <th className="px-1 pb-2 font-medium">Items</th>
                <th className="px-1 pb-2 text-right font-medium">Amount</th>
                <th className="px-1 pb-2 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="tabular px-1 py-2.5 font-semibold whitespace-nowrap">{r.number}</td>
                  <td className="px-1 py-2.5 whitespace-nowrap">{r.table}</td>
                  <td className="text-muted-foreground max-w-48 truncate px-1 py-2.5">{r.items}</td>
                  <td className="tabular px-1 py-2.5 text-right font-medium whitespace-nowrap">{r.amount}</td>
                  <td className="px-1 py-2.5 text-right">
                    <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", STATUS_PILL[r.tone])}>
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

/** Today's best sellers from real order lines, as photo cards. */
export function TopDishes({ dishes, href }: { dishes: TopDish[]; href?: string }) {
  return (
    <Panel title="Top dishes today" action={href ? { href, label: "View all" } : undefined}>
      {dishes.length === 0 ? (
        <p className="text-muted-foreground grid h-40 place-items-center rounded-2xl border border-dashed text-sm">
          Best sellers show up here after the first orders.
        </p>
      ) : (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {dishes.slice(0, 4).map((d, i) => (
            <li key={d.id} className="bg-muted ring-border/60 relative aspect-[4/5] overflow-hidden rounded-2xl ring-1">
              {d.imageUrl ? (
                <Image src={d.imageUrl} alt="" fill sizes="(min-width: 640px) 160px, 45vw" className="object-cover" unoptimized={isLocalStorageUrl(d.imageUrl)} />
              ) : (
                <div className="text-muted-foreground grid h-full place-items-center pb-10">
                  <UtensilsCrossed className="size-8" aria-hidden="true" />
                </div>
              )}
              <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
              {i === 0 && (
                <span className="absolute top-2 right-2 rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-stone-900 shadow">
                  #1
                </span>
              )}
              <div className="absolute inset-x-0 bottom-0 p-2.5 text-white">
                <p className="line-clamp-2 text-sm leading-tight font-semibold">{d.name}</p>
                <p className="mt-0.5 text-xs text-white/75">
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


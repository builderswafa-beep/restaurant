import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowUpRight, BarChart3, CalendarClock, ChefHat, ClipboardList, CreditCard, LayoutGrid, Package, QrCode, Receipt,
  Tag, Users, UtensilsCrossed, type LucideIcon,
} from "lucide-react";
import { CountUp } from "@/components/ui/count-up";
import { isLocalStorageUrl } from "@/lib/storage";
import { cn } from "@/lib/utils";

/** Big greeting with the hand-drawn underline, matching the guest home screen. */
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
    <div className="mb-6">
      <p className="text-muted-foreground text-sm font-medium">
        {greeting} <span aria-hidden="true">👋</span>
      </p>
      <h1 className="font-display mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
        Here&apos;s{" "}
        <span className="relative inline-block whitespace-nowrap">
          today
          <svg
            aria-hidden="true"
            viewBox="0 0 120 12"
            preserveAspectRatio="none"
            className="text-primary absolute -bottom-1.5 left-0 h-2.5 w-full"
          >
            <path d="M2 8 C 30 2, 70 2, 118 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
          </svg>
        </span>{" "}
        at {name}
      </h1>
      <p className="text-muted-foreground mt-2.5 text-sm">
        <span className="text-foreground/80 font-medium">{branchName}</span> · {date}
      </p>
    </div>
  );
}

export type HeroFigure = { label: string; value: ReactNode };
export type HeroLink = { href: string; label: string; icon: "kitchen" | "pos" | "orders" };

const HERO_ICON: Record<HeroLink["icon"], LucideIcon> = { kitchen: ChefHat, pos: Receipt, orders: ClipboardList };

/** The brown gradient card at the top, like the guest featured slider. */
export function OverviewHero({
  eyebrow,
  headline,
  headlineLabel,
  figures,
  links,
}: {
  eyebrow: string;
  headline: ReactNode;
  headlineLabel: string;
  figures: HeroFigure[];
  links: HeroLink[];
}) {
  return (
    <section
      aria-label="Today at a glance"
      className="shadow-elev-3 relative isolate overflow-hidden rounded-[28px] p-5 text-white sm:p-7"
      style={{ backgroundImage: "linear-gradient(135deg, var(--accent-end), color-mix(in oklch, var(--accent-end) 62%, black))" }}
    >
      <div aria-hidden="true" className="absolute -top-16 -right-10 -z-10 size-56 rounded-full bg-white/10 blur-2xl" />
      <div aria-hidden="true" className="absolute -bottom-20 left-1/3 -z-10 size-64 rounded-full bg-[var(--accent-start)]/25 blur-3xl" />
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold tracking-wide uppercase backdrop-blur">
            <span className="animate-pulse-dot size-1.5 rounded-full bg-emerald-300" aria-hidden="true" />
            {eyebrow}
          </span>
          <p className="mt-4 text-sm text-white/75">{headlineLabel}</p>
          <p className="font-display tabular mt-1 text-4xl font-semibold tracking-tight sm:text-5xl">{headline}</p>
        </div>
        {links.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {links.map((l) => {
              const Icon = HERO_ICON[l.icon];
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  className="inline-flex h-10 text-stone-900 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold shadow-sm transition-transform hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-white/60 focus-visible:outline-none"
                >
                  <Icon className="size-4 text-[var(--accent-end)]" aria-hidden="true" />
                  {l.label}
                </Link>
              );
            })}
          </div>
        )}
      </div>
      {figures.length > 0 && (
        <dl className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {figures.map((f) => (
            <div key={f.label} className="rounded-2xl bg-white/12 px-3.5 py-3 backdrop-blur">
              <dt className="text-xs text-white/70">{f.label}</dt>
              <dd className="font-display tabular mt-1 text-lg font-semibold">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export type QuickIcon =
  | "orders" | "tables" | "kitchen" | "pos" | "reservations" | "menu" | "categories" | "payments" | "inventory"
  | "customers" | "coupons" | "analytics";

const QUICK_ICON: Record<QuickIcon, LucideIcon> = {
  orders: ClipboardList, tables: QrCode, kitchen: ChefHat, pos: Receipt, reservations: CalendarClock,
  menu: UtensilsCrossed, categories: LayoutGrid, payments: CreditCard, inventory: Package, customers: Users,
  coupons: Tag, analytics: BarChart3,
};

/** Round shortcut tiles, like the guest category tiles. Only sections the user can open are passed in. */
export function QuickActions({ items }: { items: { href: string; label: string; icon: QuickIcon; badge?: number }[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="quick-actions" className="mt-8">
      <h2 id="quick-actions" className="font-display mb-3 text-lg font-semibold">Jump to</h2>
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-6 sm:px-0 lg:grid-cols-8 [&::-webkit-scrollbar]:hidden">
        {items.map((it) => {
          const Icon = QUICK_ICON[it.icon];
          return (
            <Link
              key={it.href}
              href={it.href}
              className="group/quick flex w-20 shrink-0 flex-col items-center gap-2 rounded-2xl text-center outline-none sm:w-auto"
            >
              <span className="bg-card shadow-elev-1 ring-border/70 group-hover/quick:shadow-elev-2 group-focus-visible/quick:ring-ring relative grid size-16 place-items-center rounded-full ring-1 transition-all duration-200 group-hover/quick:-translate-y-0.5 group-focus-visible/quick:ring-3">
                <Icon className="text-primary size-6" aria-hidden="true" />
                {it.badge ? (
                  <span className="bg-primary text-primary-foreground absolute -top-0.5 -right-0.5 grid min-w-5 place-items-center rounded-full px-1 text-[10px] leading-5 font-bold">
                    {it.badge > 99 ? "99+" : it.badge}
                  </span>
                ) : null}
              </span>
              <span className="text-foreground/85 line-clamp-2 text-xs leading-tight font-medium">{it.label}</span>
            </Link>
          );
        })}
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

/** Rounded stat card with a coloured icon chip. */
export function OverviewStat({
  label,
  value,
  hint,
  icon,
  tone = "default",
  href,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: ReactNode;
  tone?: Tone;
  href?: string;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className={cn("grid size-11 place-items-center rounded-2xl transition-transform duration-200 group-hover/stat:scale-105", CHIP[tone])}>
          {icon}
        </span>
        {href && (
          <ArrowUpRight
            className="text-muted-foreground size-4 transition-transform duration-200 group-hover/stat:translate-x-0.5 group-hover/stat:-translate-y-0.5"
            aria-hidden="true"
          />
        )}
      </div>
      <p className="text-muted-foreground mt-4 text-xs font-medium">{label}</p>
      <p className="font-display tabular mt-1 text-2xl font-semibold tracking-tight">
        {typeof value === "number" ? <CountUp value={value} /> : value}
      </p>
      {hint && <p className="text-muted-foreground mt-1 text-xs">{hint}</p>}
    </>
  );
  const cls =
    "group/stat bg-card shadow-elev-1 ring-border/60 block h-full rounded-3xl p-4 ring-1 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elev-2 sm:p-5";
  return href ? (
    <Link href={href} className={cn(cls, "focus-visible:ring-ring outline-none focus-visible:ring-3")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export type TopDish = { id: string; name: string; quantity: number; revenue: string; imageUrl: string | null };

/** Today's best sellers from real order lines, in the guest "Popular picks" card style. */
export function TopDishes({ dishes, href }: { dishes: TopDish[]; href?: string }) {
  if (dishes.length === 0) return null;
  return (
    <section aria-labelledby="top-dishes" className="mt-8">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id="top-dishes" className="font-display text-lg font-semibold">
          Top dishes today <span aria-hidden="true">🔥</span>
        </h2>
        {href && (
          <Link href={href} className="text-primary text-sm font-semibold hover:underline">
            View orders
          </Link>
        )}
      </div>
      <ol className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        {dishes.map((d, i) => (
          <li key={d.id} className="bg-card shadow-elev-1 ring-border/60 w-44 shrink-0 overflow-hidden rounded-3xl ring-1">
            <div className="bg-muted relative aspect-[4/3]">
              {d.imageUrl ? (
                <Image
                  src={d.imageUrl}
                  alt=""
                  fill
                  sizes="176px"
                  className="object-cover"
                  unoptimized={isLocalStorageUrl(d.imageUrl)}
                />
              ) : (
                <div className="text-muted-foreground grid h-full place-items-center">
                  <UtensilsCrossed className="size-7" aria-hidden="true" />
                </div>
              )}
              <span className="bg-background/90 text-foreground absolute top-2 left-2 rounded-full px-2 py-0.5 text-[11px] font-bold shadow-sm">
                #{i + 1}
              </span>
            </div>
            <div className="p-3">
              <p className="line-clamp-1 text-sm font-semibold">{d.name}</p>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">{d.quantity} sold</span>
                <span className="tabular font-semibold">{d.revenue}</span>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Image from "next/image";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Bell,
  Copy,
  Flame,
  Home,
  LayoutGrid,
  Plus,
  ShoppingBag,
  Star,
  Tag,
  TicketPercent,
} from "lucide-react";
import { toast } from "sonner";
import { DietMark } from "@/components/menu/diet-mark";
import { formatMoney } from "@/lib/money";
import { isLocalStorageUrl } from "@/lib/storage";
import type { GuestMenu, GuestMenuItem, GuestOffer } from "../menu-data";
import { offerText } from "./offer-strip";

export type GuestInfo = {
  restaurantName: string;
  /** For the sign-up invite and the customer account link. */
  restaurantSlug?: string;
  logoUrl?: string | null;
  branchName: string;
  tableLabel: string;
  welcomeMessage: string | null;
  kitchenClosed: boolean;
};

const BRAND_GRADIENT =
  "linear-gradient(135deg, var(--brand), color-mix(in oklch, var(--brand) 70%, black))";

/** Smooth scroll, falling back to an instant jump if the browser didn't move. */
function smoothScroll(go: (behavior: ScrollBehavior) => void) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return go("auto");
  const start = window.scrollY;
  go("smooth");
  window.setTimeout(() => {
    if (window.scrollY === start) go("auto");
  }, 350);
}

export function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  smoothScroll((behavior) => el.scrollIntoView({ behavior, block: "start" }));
}

export function scrollToTop() {
  if (window.scrollY === 0) return;
  smoothScroll((behavior) => window.scrollTo({ top: 0, behavior }));
}

function tableName(label: string) {
  return label.replace(/^table\s*/i, "") || label;
}

/** Percent saved from the real compare-at price, or null. */
export function savePercent(item: GuestMenuItem): number | null {
  if (item.variants.length > 0) return null;
  if (item.compareAtMinor === null || item.compareAtMinor <= item.priceMinor)
    return null;
  const pct = Math.round(
    ((item.compareAtMinor - item.priceMinor) / item.compareAtMinor) * 100,
  );
  return pct >= 1 ? pct : null;
}

function itemPrice(item: GuestMenuItem, currency: string) {
  if (item.variants.length > 0) {
    const min = Math.min(...item.variants.map((v) => v.priceMinor));
    return `from ${formatMoney(min, currency)}`;
  }
  return formatMoney(item.priceMinor, currency);
}

function itemTag(
  item: GuestMenuItem,
): { label: string; icon: ReactNode } | null {
  if (item.isBestseller)
    return { label: "Bestseller", icon: <Flame className="size-3" /> };
  if (item.isChefRecommended)
    return { label: "Chef's pick", icon: <Star className="size-3" /> };
  if (item.isPopular)
    return { label: "Popular", icon: <Star className="size-3" /> };
  return null;
}

function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      className="absolute -top-1.5 -right-1.5 flex min-w-5 items-center justify-center rounded-full px-1 text-[11px] leading-5 font-bold text-white ring-2 ring-[var(--background)] tabular-nums"
      style={{ backgroundColor: "var(--brand)" }}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

/* ───────────────────────── Top bar + greeting ───────────────────────── */

export function GuestTopBar({
  info,
  activeOrders,
  onOrders,
  cartCount,
  onCart,
}: {
  info: GuestInfo;
  /** Orders still in progress; shown on the bell. */
  activeOrders: number;
  onOrders?: () => void;
  cartCount: number;
  onCart?: () => void;
}) {
  return (
    <header className="px-4 pt-5">
      <div className="flex items-center gap-3">
        {info.logoUrl ? (
          <div className="bg-card shadow-elev-2 ring-border/60 relative size-12 shrink-0 overflow-hidden rounded-full ring-1">
            <Image
              src={info.logoUrl}
              alt={`${info.restaurantName} logo`}
              fill
              sizes="48px"
              className="object-cover"
              unoptimized={isLocalStorageUrl(info.logoUrl)}
              priority
            />
          </div>
        ) : (
          <div
            aria-hidden
            className="font-display shadow-elev-2 flex size-12 shrink-0 items-center justify-center rounded-full text-xl font-bold text-white"
            style={{ background: BRAND_GRADIENT }}
          >
            {info.restaurantName.trim().charAt(0).toUpperCase()}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="font-display truncate text-2xl leading-tight font-bold tracking-tight">
            {info.restaurantName}
          </h1>
          <p className="text-muted-foreground truncate text-xs">
            {info.branchName} ·{" "}
            <span className="font-semibold" style={{ color: "var(--brand)" }}>
              Table {tableName(info.tableLabel)}
            </span>
          </p>
        </div>
        {onOrders && (
          <button
            type="button"
            onClick={onOrders}
            className="bg-card shadow-elev-1 hover:shadow-elev-2 relative flex size-11 shrink-0 items-center justify-center rounded-2xl border transition-shadow"
            aria-label={
              activeOrders > 0
                ? `Your orders, ${activeOrders} in progress`
                : "Your orders"
            }
          >
            <Bell className="size-5" />
            <CountBadge count={activeOrders} />
          </button>
        )}
        {onCart && (
          <button
            type="button"
            onClick={onCart}
            className="bg-card shadow-elev-1 hover:shadow-elev-2 relative flex size-11 shrink-0 items-center justify-center rounded-2xl border transition-shadow"
            aria-label={cartCount > 0 ? `Cart, ${cartCount} ${cartCount === 1 ? "item" : "items"}` : "Cart"}
          >
            <ShoppingBag className="size-5" />
            <CountBadge count={cartCount} />
          </button>
        )}
      </div>

      <div className="mt-5">
        <p className="text-muted-foreground text-sm font-medium">
          Hey there <span aria-hidden>👋</span>
        </p>
        <p className="font-display mt-0.5 text-[26px] leading-tight font-bold tracking-tight">
          Craving something{" "}
          <span
            className="relative inline-block"
            style={{ color: "var(--brand)" }}
          >
            delicious?
            <svg
              aria-hidden
              viewBox="0 0 120 10"
              preserveAspectRatio="none"
              className="absolute -bottom-1.5 left-0 h-2 w-full"
            >
              <path
                d="M2 7 C 30 2, 70 2, 118 6"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </svg>
          </span>
        </p>
        {info.welcomeMessage && (
          <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
            {info.welcomeMessage}
          </p>
        )}
        {info.kitchenClosed && (
          <p className="border-warning/30 bg-warning-muted text-warning mt-3 rounded-xl border px-3 py-2.5 text-sm font-medium">
            The kitchen is closed right now, so ordering is paused. You can
            still browse the menu.
          </p>
        )}
      </div>
    </header>
  );
}

/* ───────────────────────── Featured slider ───────────────────────── */

export function FeaturedSlider({
  items,
  currency,
  onOpen,
}: {
  items: GuestMenuItem[];
  currency: string;
  onOpen: (item: GuestMenuItem) => void;
}) {
  const reduce = useReducedMotion();
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const paused = useRef(false);

  const goTo = useCallback((i: number) => {
    const el = track.current;
    if (!el) return;
    const left = i * el.clientWidth;
    el.scrollTo({ left, behavior: "smooth" });
    // Some browsers stall smooth scrolling; make sure the slide lands.
    window.setTimeout(() => {
      if (Math.abs(el.scrollLeft - left) > 4)
        el.scrollTo({ left, behavior: "auto" });
    }, 700);
  }, []);

  useEffect(() => {
    if (reduce || items.length < 2) return;
    const t = window.setInterval(() => {
      if (paused.current || document.hidden) return;
      const el = track.current;
      if (!el) return;
      const current = Math.round(el.scrollLeft / el.clientWidth);
      goTo((current + 1) % items.length);
    }, 5000);
    return () => window.clearInterval(t);
  }, [reduce, items.length, goTo]);

  if (items.length === 0) return null;

  return (
    <section aria-label="Featured dishes" className="px-4 pt-5">
      <div
        ref={track}
        className="flex snap-x snap-mandatory overflow-x-auto rounded-3xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
        onPointerDown={() => (paused.current = true)}
        onPointerUp={() => (paused.current = false)}
        onFocus={() => (paused.current = true)}
        onBlur={() => (paused.current = false)}
      >
        {items.map((item, i) => {
          const tag = itemTag(item);
          return (
            <div
              key={item.id}
              className="relative w-full shrink-0 snap-center overflow-hidden"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${items.length}: ${item.name}`}
            >
              <div
                className="relative flex min-h-48 items-stretch overflow-hidden rounded-3xl"
                style={{
                  background:
                    "linear-gradient(120deg, color-mix(in oklch, var(--brand) 45%, #1c0f08) 0%, #2a160c 55%, color-mix(in oklch, var(--brand) 30%, #1c0f08) 100%)",
                }}
              >
                <div
                  aria-hidden
                  className="absolute -right-10 -bottom-12 size-40 rounded-full opacity-60 blur-2xl"
                  style={{ backgroundColor: "var(--brand)" }}
                />
                <div className="relative z-10 flex w-[55%] flex-col justify-center gap-2 p-5 text-white">
                  {tag && (
                    <span className="flex items-center gap-1 text-xs font-semibold text-white/85">
                      {tag.icon} {tag.label}
                    </span>
                  )}
                  <h2 className="font-display line-clamp-2 text-2xl leading-[1.1] font-extrabold tracking-tight">
                    {item.name}
                  </h2>
                  {item.description && (
                    <p className="line-clamp-2 text-xs leading-snug text-white/80">
                      {item.description}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpen(item)}
                    className="shadow-elev-2 mt-1 inline-flex w-fit items-center gap-2 rounded-full py-1.5 pr-1.5 pl-4 text-sm font-semibold text-white transition-transform active:scale-95"
                    style={{ background: BRAND_GRADIENT }}
                  >
                    {itemPrice(item, currency)}
                    <span
                      className="flex size-7 items-center justify-center rounded-full bg-white/95"
                      style={{ color: "var(--brand)" }}
                    >
                      <ArrowRight className="size-4" />
                    </span>
                  </button>
                </div>
                {item.image && (
                  <div className="absolute inset-y-0 right-0 w-[52%]">
                    <Image
                      src={item.image.url}
                      alt={item.image.alt}
                      fill
                      sizes="(max-width: 672px) 55vw, 360px"
                      priority={i === 0}
                      className="object-cover [mask-image:linear-gradient(to_right,transparent,black_35%)]"
                      placeholder={item.image.blurDataUrl ? "blur" : "empty"}
                      blurDataURL={item.image.blurDataUrl ?? undefined}
                      unoptimized={isLocalStorageUrl(item.image.url)}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {items.length > 1 && (
        <div
          className="mt-3 flex justify-center gap-1.5"
          role="tablist"
          aria-label="Choose slide"
        >
          {items.map((item, i) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`Show ${item.name}`}
              onClick={() => goTo(i)}
              className="flex h-6 items-center"
            >
              <span
                className="block h-2 rounded-full transition-all duration-300"
                style={{
                  width: i === index ? 22 : 8,
                  backgroundColor:
                    i === index
                      ? "var(--brand)"
                      : "color-mix(in oklch, var(--foreground) 20%, transparent)",
                }}
              />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/* ───────────────────────── Category tiles ───────────────────────── */

export function CategoryTiles({
  categories,
  active,
  onSelect,
}: {
  categories: GuestMenu["categories"];
  active: string | null;
  onSelect: (id: string | null) => void;
}) {
  if (categories.length === 0) return null;
  const tiles = [
    {
      id: null as string | null,
      name: "All",
      image:
        categories.flatMap((c) => c.items).find((i) => i.image)?.image ?? null,
    },
    ...categories.map((c) => ({
      id: c.id as string | null,
      name: c.name,
      image: c.items.find((i) => i.image)?.image ?? null,
    })),
  ];
  return (
    <nav aria-label="Menu categories" className="pt-5">
      <ul className="flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tiles.map((t) => {
          const isActive = active === t.id;
          return (
            <li key={t.id ?? "all"} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelect(t.id)}
                aria-current={isActive ? "true" : undefined}
                className="group flex w-[68px] flex-col items-center gap-1.5"
              >
                <span
                  className={`relative flex size-[68px] items-center justify-center overflow-hidden rounded-2xl border transition-all duration-200 group-hover:-translate-y-0.5 ${
                    isActive ? "shadow-elev-2" : "bg-card shadow-elev-1"
                  }`}
                  style={
                    isActive
                      ? {
                          borderColor: "var(--brand)",
                          backgroundColor:
                            "color-mix(in oklch, var(--brand) 14%, var(--card))",
                        }
                      : undefined
                  }
                >
                  {t.image ? (
                    <Image
                      src={t.image.url}
                      alt=""
                      fill
                      sizes="68px"
                      className="object-cover p-1.5 [border-radius:14px]"
                      unoptimized={isLocalStorageUrl(t.image.url)}
                    />
                  ) : (
                    <span
                      className="font-display text-xl font-bold"
                      style={{ color: "var(--brand)" }}
                    >
                      {t.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                </span>
                <span
                  className={`w-full truncate text-center text-xs ${isActive ? "font-bold" : "font-medium"}`}
                  style={isActive ? { color: "var(--brand)" } : undefined}
                >
                  {t.name}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/* ───────────────────────── Popular picks ───────────────────────── */

export function PopularPicks({
  items,
  currency,
  onOpen,
  onViewAll,
}: {
  items: GuestMenuItem[];
  currency: string;
  onOpen: (item: GuestMenuItem) => void;
  onViewAll: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="popular-h" className="pt-7">
      <div className="flex items-center justify-between px-4">
        <h2
          id="popular-h"
          className="font-display text-xl font-bold tracking-tight"
        >
          Popular Picks
        </h2>
        <button
          type="button"
          onClick={onViewAll}
          className="flex items-center gap-1 text-sm font-semibold"
          style={{ color: "var(--brand)" }}
        >
          View all <ArrowRight className="size-4" />
        </button>
      </div>
      <ul className="mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item) => {
          const tag = itemTag(item);
          const save = savePercent(item);
          return (
            <li key={item.id} className="w-44 shrink-0 snap-start">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => onOpen(item)}
                className="bg-card shadow-elev-1 hover:shadow-elev-2 group flex h-full w-full flex-col rounded-3xl border p-3 text-left transition-shadow"
                aria-label={`${item.name}, ${itemPrice(item, currency)}${item.soldOut ? ", sold out" : ""}. Show details`}
              >
                <div className="flex min-h-5 flex-wrap gap-1">
                  {save !== null && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                      style={{ backgroundColor: "var(--brand)" }}
                    >
                      <Tag className="size-2.5" /> Save {save}%
                    </span>
                  )}
                  {tag && save === null && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                      style={{
                        backgroundColor:
                          "color-mix(in oklch, var(--brand) 75%, black)",
                      }}
                    >
                      {tag.icon} {tag.label}
                    </span>
                  )}
                </div>
                <div className="bg-muted relative mt-2 aspect-[4/3] w-full overflow-hidden rounded-2xl">
                  {item.image ? (
                    <Image
                      src={item.image.url}
                      alt={item.image.alt}
                      fill
                      sizes="176px"
                      className={`object-cover transition-transform duration-300 group-hover:scale-105 ${item.soldOut ? "grayscale" : ""}`}
                      placeholder={item.image.blurDataUrl ? "blur" : "empty"}
                      blurDataURL={item.image.blurDataUrl ?? undefined}
                      unoptimized={isLocalStorageUrl(item.image.url)}
                    />
                  ) : (
                    <span
                      className="font-display flex size-full items-center justify-center text-3xl font-bold"
                      style={{ color: "var(--brand)" }}
                    >
                      {item.name.charAt(0)}
                    </span>
                  )}
                </div>
                <p className="font-display mt-2.5 flex items-center gap-1.5 text-[15px] leading-snug font-bold">
                  <DietMark diet={item.dietType} />
                  <span className="truncate">{item.name}</span>
                </p>
                {item.description && (
                  <p className="text-muted-foreground mt-1 line-clamp-2 text-xs leading-snug">
                    {item.description}
                  </p>
                )}
                <div className="mt-auto flex items-end justify-between gap-2 pt-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-base font-bold tabular-nums">
                      {itemPrice(item, currency)}
                    </span>
                    {save !== null && item.compareAtMinor !== null && (
                      <s className="text-muted-foreground block text-[11px] tabular-nums">
                        {formatMoney(item.compareAtMinor, currency)}
                      </s>
                    )}
                  </span>
                  {item.soldOut ? (
                    <span className="text-destructive text-[11px] font-semibold">
                      Sold out
                    </span>
                  ) : (
                    <span
                      aria-hidden
                      className="shadow-elev-2 flex size-9 shrink-0 items-center justify-center rounded-full text-white transition-transform group-hover:scale-110"
                      style={{ background: BRAND_GRADIENT }}
                    >
                      <Plus className="size-5" strokeWidth={2.5} />
                    </span>
                  )}
                </div>
              </motion.button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ───────────────────────── Offer banner ───────────────────────── */

export function OfferBanner({
  offers,
  currency,
}: {
  offers: GuestOffer[];
  currency: string;
}) {
  if (offers.length === 0) return null;
  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success(`Code ${code} copied`, {
        description: "Mention it to your server when you pay.",
      });
    } catch {
      toast.info(`Use code ${code}`, {
        description: "Mention it to your server when you pay.",
      });
    }
  };
  return (
    <section id="offers" aria-label="Offers" className="scroll-mt-24 px-4 pt-4">
      <ul className="flex snap-x gap-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {offers.map((o) => (
          <li
            key={o.code}
            className={`${offers.length > 1 ? "w-[88%]" : "w-full"} shrink-0 snap-start`}
          >
            <div
              className="relative overflow-hidden rounded-3xl border p-5"
              style={{
                background:
                  "linear-gradient(120deg, color-mix(in oklch, var(--brand) 16%, var(--card)), color-mix(in oklch, var(--brand) 6%, var(--card)))",
              }}
            >
              <TicketPercent
                aria-hidden
                className="absolute -right-4 -bottom-5 size-28 rotate-[-15deg] opacity-15"
                style={{ color: "var(--brand)" }}
              />
              <p className="font-display text-sm font-bold tracking-tight">
                Today&apos;s offer
              </p>
              <p
                className="font-display mt-0.5 text-2xl leading-tight font-extrabold"
                style={{ color: "var(--brand)" }}
              >
                {offerText(o, currency)}
              </p>
              {o.description && (
                <p className="text-muted-foreground mt-1 line-clamp-2 text-xs">
                  {o.description}
                </p>
              )}
              <button
                type="button"
                onClick={() => void copy(o.code)}
                className="shadow-elev-2 mt-3 inline-flex items-center gap-2 rounded-full py-1.5 pr-3 pl-4 text-sm font-semibold text-white transition-transform active:scale-95"
                style={{ background: BRAND_GRADIENT }}
                aria-label={`Copy code ${o.code}`}
              >
                <span className="font-mono tracking-wider">{o.code}</span>
                <Copy className="size-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ───────────────────────── Bottom navigation ───────────────────────── */

export function GuestBottomNav({
  hasOffers,
  cartCount,
  cartTotal,
  onCart,
  service,
  top,
}: {
  hasOffers: boolean;
  cartCount: number;
  cartTotal: string | null;
  /** Opens the cart; omitted while the guest can't order. */
  onCart?: () => void;
  /** Service-request control (a dropdown trigger), shown when allowed. */
  service?: ReactNode;
  /** A row shown just above the navigation (the guest's total and payment reminder). */
  top?: ReactNode;
}) {
  const [active, setActive] = useState<"home" | "menu" | "offers">("home");
  const tab = (
    key: "home" | "menu" | "offers",
    label: string,
    Icon: typeof Home,
    target: string,
  ) => (
    <button
      type="button"
      onClick={() => {
        setActive(key);
        if (key === "home") scrollToTop();
        else scrollToId(target);
      }}
      className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors"
      style={{ color: active === key ? "var(--brand)" : undefined }}
      aria-current={active === key ? "page" : undefined}
    >
      <Icon
        className={`size-5 ${active === key ? "" : "text-muted-foreground"}`}
      />
      <span className={active === key ? "" : "text-muted-foreground"}>
        {label}
      </span>
    </button>
  );

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {top}
      <nav
        aria-label="Guest navigation"
        className="glass-strong shadow-elev-3 pointer-events-auto relative mx-auto flex max-w-2xl items-center rounded-3xl bg-[color-mix(in_oklch,var(--card)_95%,transparent)] px-1"
      >
        {tab("home", "Home", Home, "")}
        {tab("menu", "Menu", LayoutGrid, "full-menu")}
        {onCart && (
          <div className="flex flex-1 justify-center">
            <button
              type="button"
              onClick={() =>
                cartCount > 0 ? onCart() : scrollToId("full-menu")
              }
              className="shadow-elev-3 relative -mt-7 flex size-16 flex-col items-center justify-center rounded-full text-white ring-4 ring-[var(--background)] transition-transform active:scale-95"
              style={{ background: BRAND_GRADIENT }}
              aria-label={
                cartCount > 0
                  ? `Order: ${cartCount} ${cartCount === 1 ? "item" : "items"}, ${cartTotal ?? ""}. Open cart`
                  : "Order: cart is empty. Go to the menu"
              }
            >
              <ShoppingBag className="size-5" />
              <span className="text-[10px] font-bold">Order</span>
              <CountBadge count={cartCount} />
            </button>
          </div>
        )}
        {hasOffers && tab("offers", "Offers", Tag, "offers")}
        {service}
      </nav>
    </div>
  );
}

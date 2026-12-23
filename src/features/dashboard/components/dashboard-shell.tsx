"use client";

import { useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { useTheme } from "next-themes";
import {
  BarChart3, Bell, Download, MonitorSmartphone, Box, Building2, CalendarClock, ChefHat, ChevronsLeft, ChevronsRight, ClipboardList, CreditCard,
  FileText, Gift, LayoutDashboard, LayoutGrid, LogOut, Menu as MenuIcon, Monitor, Moon, Package, QrCode, Receipt,
  Settings, Star, Sun, Tag, Truck, UserCog, Users, UtensilsCrossed, KeyRound,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { GrabStage } from "@/components/loader/grab-stage";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { signOutAction } from "@/features/auth/actions";
import { selectBranchAction } from "../actions";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import type { NavIcon, NavItem } from "../nav";
import { STATIONS, stationHref, type StationKey } from "@/features/stations/stations";

const ICONS: Record<NavIcon, typeof LayoutDashboard> = {
  overview: LayoutDashboard, orders: ClipboardList, menu: UtensilsCrossed, categories: LayoutGrid, food3d: Box,
  tables: QrCode, kitchen: ChefHat, waiters: Users, pos: Receipt, payments: CreditCard, reservations: CalendarClock,
  inventory: Package, suppliers: Truck, customers: Users, reviews: Star, loyalty: Gift, coupons: Tag, staff: UserCog,
  branches: Building2, analytics: BarChart3, reports: FileText, notifications: Bell, settings: Settings,
};

type Props = {
  slug: string;
  restaurantName: string;
  /** Public URL of the uploaded logo, if any. */
  logoUrl?: string | null;
  userEmail: string | null;
  roleNames: string[];
  nav: NavItem[];
  branches: { id: string; name: string; isActive: boolean }[];
  activeBranchId: string | null;
  unreadCount: number;
  restaurantId: string;
  userId: string;
  children: ReactNode;
  /** Station screens this user can open. */
  stations: StationKey[];
};

function NavLinks({
  slug,
  nav,
  collapsed,
  tiles = false,
  layoutIdPrefix = "nav-pill",
  onNavigate,
}: {
  slug: string;
  nav: NavItem[];
  collapsed: boolean;
  /** Phone menu: two columns of tiles, so every section fits with little or no scrolling. */
  tiles?: boolean;
  layoutIdPrefix?: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const base = `/dashboard/${slug}`;
  const groups = [...new Set(nav.map((n) => n.group))];
  return (
    <nav aria-label="Main" className="grid gap-5">
      {groups.map((group) => (
        <div key={group} className={cn("grid gap-0.5", tiles && "max-sm:grid-cols-2 max-sm:gap-1.5")}>
          {!collapsed && (
            <p className={cn("px-2.5 pb-1.5 text-xs font-medium tracking-wider text-(color:--sidebar-muted) uppercase", tiles && "max-sm:col-span-full max-sm:px-0.5 max-sm:pb-0")}>
              {group}
            </p>
          )}
          {nav
            .filter((n) => n.group === group)
            .map((item) => {
              const href = item.segment ? `${base}/${item.segment}` : base;
              const active = item.segment ? pathname.startsWith(href) : pathname === base;
              const Icon = ICONS[item.icon];
              const link = (
                <Link
                  key={item.segment}
                  href={href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group/nav relative flex h-11 items-center md:h-9 gap-3 rounded-md px-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring/70",
                    active
                      ? "text-sidebar-accent-foreground font-medium"
                      : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:bg-sidebar-accent focus-visible:text-sidebar-foreground",
                    collapsed && "justify-center px-0",
                    tiles && "max-sm:h-auto max-sm:min-h-11 max-sm:gap-2.5 max-sm:bg-white/4 max-sm:py-2",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={layoutIdPrefix}
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      aria-hidden="true"
                      className="bg-sidebar-accent absolute inset-0 rounded-md before:bg-sidebar-primary before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full"
                    />
                  )}
                  <Icon
                    strokeWidth={1.75}
                    className={cn("relative z-10 size-4 shrink-0", active && "text-sidebar-primary")}
                  />
                  {!collapsed && <span className={cn("relative z-10 truncate", tiles && "max-sm:leading-tight max-sm:whitespace-normal")}>{item.label}</span>}
                </Link>
              );
              return collapsed ? (
                <Tooltip key={item.segment}>
                  <TooltipTrigger asChild>{link}</TooltipTrigger>
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              ) : (
                link
              );
            })}
        </div>
      ))}
    </nav>
  );
}

function ThemeMenu() {
  const { setTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Change theme">
          <Sun className="size-4 dark:hidden" />
          <Moon className="hidden size-4 dark:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => setTheme("light")}><Sun /> Light</DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme("dark")}><Moon /> Dark</DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme("system")}><Monitor /> System</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Theme choices inside the account menu on phones, where the header has no room for its own button. */
function PhoneThemeItems() {
  const { setTheme } = useTheme();
  return (
    <>
      <DropdownMenuSeparator className="sm:hidden" />
      <DropdownMenuLabel className="text-muted-foreground text-xs font-normal sm:hidden">Theme</DropdownMenuLabel>
      <DropdownMenuItem className="sm:hidden" onClick={() => setTheme("light")}><Sun /> Light</DropdownMenuItem>
      <DropdownMenuItem className="sm:hidden" onClick={() => setTheme("dark")}><Moon /> Dark</DropdownMenuItem>
      <DropdownMenuItem className="sm:hidden" onClick={() => setTheme("system")}><Monitor /> System</DropdownMenuItem>
    </>
  );
}

const SIDEBAR_KEY = "dineos.sidebar";
const SIDEBAR_EVENT = "dineos:sidebar";

function subscribeSidebar(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(SIDEBAR_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(SIDEBAR_EVENT, onChange);
  };
}

function readSidebarCollapsed() {
  return window.localStorage.getItem(SIDEBAR_KEY) === "collapsed";
}

export function DashboardShell(props: Props) {
  const { slug, restaurantName, nav, branches, activeBranchId, unreadCount, children } = props;
  const collapsed = useSyncExternalStore(subscribeSidebar, readSidebarCollapsed, () => false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const toggle = () => {
    window.localStorage.setItem(SIDEBAR_KEY, collapsed ? "expanded" : "collapsed");
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  };

  const initial = (props.userEmail?.trim()[0] ?? "D").toUpperCase();

  // One branch picker: in the header on wider screens, in the drawer on phones.
  const branchSelect = (className: string) => (
    <Select
      value={activeBranchId ?? undefined}
      disabled={pending || branches.length < 2}
      onValueChange={(id) => startTransition(() => selectBranchAction(slug, id))}
    >
      <SelectTrigger size="sm" className={cn("bg-background/50", className)} aria-label="Active branch">
        <SelectValue placeholder="Branch" />
      </SelectTrigger>
      <SelectContent>
        {branches.map((b) => (
          <SelectItem key={b.id} value={b.id}>
            {b.name}
            {!b.isActive && " (inactive)"}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div data-dash-shell className="relative flex min-h-dvh">
      <aside
        className={cn(
          "ink-rail sticky top-0 hidden h-dvh shrink-0 flex-col transition-[width] duration-200 md:flex print:hidden",
          collapsed ? "w-15" : "w-62",
        )}
      >
        <div className={cn("border-sidebar-border flex h-16 items-center border-b px-4", collapsed && "justify-center px-0")}>
          <Logo compact={collapsed} />
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-5 [scrollbar-color:rgb(255_255_255/0.15)_transparent] [scrollbar-width:thin]">
          <NavLinks slug={slug} nav={nav} collapsed={collapsed} layoutIdPrefix="nav-pill" />
        </div>
        <div className="border-sidebar-border border-t p-2">
          <Button
            variant="ghost"
            size="sm"
            className="text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground dark:hover:bg-sidebar-accent w-full"
            onClick={toggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronsRight /> : <><ChevronsLeft /> <span className="mr-auto">Collapse</span></>}
          </Button>
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="ink-rail gap-0 border-0 p-0 data-[side=left]:w-full data-[side=left]:sm:w-80 [&>button]:size-11 [&>button]:text-sidebar-foreground/70 [&>button]:top-2.5">
          <SheetTitle className="border-sidebar-border text-sidebar-foreground flex h-16 shrink-0 items-center border-b px-4">
            <Logo />
          </SheetTitle>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            {branches.length > 0 && (
              <div className="mb-4 sm:hidden">
                {branchSelect("text-sidebar-foreground w-full border-white/12 bg-white/5 dark:bg-white/5")}
              </div>
            )}
            <NavLinks slug={slug} nav={nav} collapsed={false} tiles layoutIdPrefix="nav-pill-mobile" onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="bg-background/85 border-border sticky top-0 z-30 flex h-16 items-center gap-1.5 border-b px-3 backdrop-blur-md sm:gap-3 sm:px-6 lg:px-10 print:hidden">
          <Button variant="ghost" size="icon" className="rounded-full md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <MenuIcon />
          </Button>
          {props.logoUrl ? (
            <span className="bg-muted ring-border relative size-8 shrink-0 overflow-hidden rounded-md ring-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- small public logo, any storage host */}
              <img src={props.logoUrl} alt="" className="size-full object-cover" />
            </span>
          ) : null}
          <span className="min-w-0 truncate text-sm font-semibold tracking-tight">{restaurantName}</span>
          {branches.length > 0 && (
            <div className="hidden items-center gap-3 sm:flex">
              <span aria-hidden="true" className="bg-border h-5 w-px" />
              {branchSelect("max-w-48 border-transparent bg-transparent shadow-none hover:bg-muted dark:bg-transparent")}
            </div>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
            {props.stations.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="bg-card dark:bg-card">
                    <MonitorSmartphone /> <span className="hidden lg:inline">Staff screens</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
                    Full-screen screens for staff devices
                  </DropdownMenuLabel>
                  {STATIONS.filter((s) => props.stations.includes(s.key)).map((s) => (
                    <DropdownMenuItem key={s.key} asChild>
                      <Link href={stationHref(slug, s.key)} className="flex flex-col items-start gap-0">
                        <span className="font-medium">{s.label}</span>
                        <span className="text-muted-foreground text-xs">{s.description}</span>
                      </Link>
                    </DropdownMenuItem>
                  ))}
                  {nav.some((n) => n.segment === "") && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild>
                        <Link href={`/dashboard/${slug}/install`}><Download /> Install on devices</Link>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <NotificationBell
              slug={slug}
              restaurantId={props.restaurantId}
              userId={props.userId}
              activeBranchId={activeBranchId}
              unreadCount={unreadCount}
            />
            <div className="hidden sm:block">
              <ThemeMenu />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="max-w-56 gap-2 pl-1 pr-2.5">
                  <span
                    aria-hidden="true"
                    className="bg-foreground text-background grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold"
                  >
                    {initial}
                  </span>
                  <span className="text-muted-foreground hidden truncate text-sm font-normal sm:inline">{props.userEmail}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <span className="block truncate text-sm">{props.userEmail}</span>
                  <span className="text-muted-foreground block truncate text-xs">{props.roleNames.join(", ") || "Platform admin"}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/dashboard"><Building2 /> Switch restaurant</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/account/password"><KeyRound /> Change password</Link>
                </DropdownMenuItem>
                <PhoneThemeItems />
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => startTransition(() => signOutAction())}>
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="flex-1 px-4 pt-8 pb-28 sm:px-6 md:pb-10 lg:px-10 lg:pt-10 print:p-0">
          <GrabStage>{children}</GrabStage>
        </main>
      </div>
      <MobileTabBar slug={slug} nav={nav} onMore={() => setMobileOpen(true)} />
    </div>
  );
}

/**
 * App-style bottom bar on phones. Shows only sections this user can open; the
 * raised middle button is POS (or Kitchen) when allowed. "More" opens the full menu.
 */
function MobileTabBar({ slug, nav, onMore }: { slug: string; nav: NavItem[]; onMore: () => void }) {
  const pathname = usePathname();
  const base = `/dashboard/${slug}`;
  const has = (segment: string) => nav.find((n) => n.segment === segment);
  const center = has("pos") ?? has("kitchen");
  const sides = ["", "orders", "tables", "kitchen"]
    .map(has)
    .filter((n): n is NavItem => !!n && n !== center)
    .slice(0, 3);
  if (sides.length === 0 && !center) return null;
  const left = sides.slice(0, Math.min(2, sides.length));
  const right = sides.slice(left.length);

  const tab = (item: NavItem) => {
    const href = item.segment ? `${base}/${item.segment}` : base;
    const active = item.segment ? pathname.startsWith(href) : pathname === base;
    const Icon = ICONS[item.icon];
    const label = item.segment === "" ? "Home" : item.segment === "orders" ? "Orders" : item.segment === "tables" ? "Tables" : item.label.split(" ")[0];
    return (
      <Link
        key={item.segment}
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-xs font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          active ? "text-primary" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Icon className="size-5" aria-hidden="true" />
        {label}
      </Link>
    );
  };

  return (
    <nav
      aria-label="Quick navigation"
      className="border-border shadow-elev-2 fixed inset-x-3 bottom-3 z-40 flex items-end gap-1 rounded-2xl border bg-[color-mix(in_oklch,var(--card)_96%,transparent)] px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden print:hidden"
    >
      {left.map(tab)}
      {center && (() => {
        const href = `${base}/${center.segment}`;
        const Icon = ICONS[center.icon];
        return (
          <Link
            href={href}
            aria-label={center.label}
            aria-current={pathname.startsWith(href) ? "page" : undefined}
            className="bg-primary text-primary-foreground shadow-elev-2 ring-background mx-1 -mt-7 grid size-14 shrink-0 place-items-center rounded-full ring-4 transition-[filter] outline-none hover:brightness-90 focus-visible:ring-ring/60"
          >
            <Icon className="size-6" aria-hidden="true" />
          </Link>
        );
      })()}
      {right.map(tab)}
      <button
        type="button"
        onClick={onMore}
        className="text-muted-foreground hover:text-foreground flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <MenuIcon className="size-5" aria-hidden="true" />
        More
      </button>
    </nav>
  );
}

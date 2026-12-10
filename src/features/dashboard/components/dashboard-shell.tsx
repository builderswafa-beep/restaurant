"use client";

import { useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { useTheme } from "next-themes";
import {
  BarChart3, Bell, MonitorSmartphone, Box, Building2, CalendarClock, ChefHat, ChevronsLeft, ChevronsRight, ClipboardList, CreditCard,
  FileText, Gift, LayoutDashboard, LayoutGrid, LogOut, Menu as MenuIcon, Monitor, Moon, Package, QrCode, Receipt,
  Settings, Star, Sun, Tag, Truck, UserCog, Users, UtensilsCrossed, KeyRound,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { AuroraBackground } from "@/components/ui/aurora-background";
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
  layoutIdPrefix = "nav-pill",
  onNavigate,
}: {
  slug: string;
  nav: NavItem[];
  collapsed: boolean;
  layoutIdPrefix?: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const base = `/dashboard/${slug}`;
  const groups = [...new Set(nav.map((n) => n.group))];
  return (
    <nav aria-label="Main" className="grid gap-5">
      {groups.map((group) => (
        <div key={group} className="grid gap-0.5">
          {!collapsed && (
            <p className="text-muted-foreground/75 px-2.5 pb-1 text-[10px] font-semibold tracking-[0.08em] uppercase">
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
                    "group/nav relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    active
                      ? "text-primary-foreground font-medium"
                      : "text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground focus-visible:bg-sidebar-accent/70 focus-visible:text-sidebar-foreground",
                    collapsed && "justify-center px-0",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={layoutIdPrefix}
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      aria-hidden="true"
                      className="shadow-elev-1 absolute inset-0 rounded-lg"
                      style={{ backgroundImage: "var(--accent-gradient)" }}
                    />
                  )}
                  <Icon
                    className={cn(
                      "relative z-10 size-4 shrink-0 transition-transform duration-150",
                      !collapsed && "group-hover/nav:translate-x-0.5 group-focus-visible/nav:translate-x-0.5",
                    )}
                  />
                  {!collapsed && <span className="relative z-10 truncate">{item.label}</span>}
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

  return (
    <div className="relative flex min-h-dvh">
      <AuroraBackground />
      <aside
        className={cn(
          "glass-strong sticky top-0 hidden h-dvh shrink-0 flex-col border-y-0 border-l-0 transition-[width] duration-200 md:flex print:hidden",
          collapsed ? "w-15" : "w-62",
        )}
      >
        <div className={cn("border-sidebar-border/80 flex h-14 items-center border-b px-3.5", collapsed && "justify-center px-0")}>
          <Logo compact={collapsed} />
        </div>
        <div className="flex-1 overflow-y-auto px-2.5 py-4">
          <NavLinks slug={slug} nav={nav} collapsed={collapsed} layoutIdPrefix="nav-pill" />
        </div>
        <div className="border-sidebar-border/80 border-t p-2">
          <Button variant="ghost" size="sm" className="w-full" onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <ChevronsRight /> : <><ChevronsLeft /> <span className="mr-auto">Collapse</span></>}
          </Button>
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetTitle className="border-sidebar-border/80 flex h-14 items-center border-b px-4">
            <Logo />
          </SheetTitle>
          <div className="overflow-y-auto px-2.5 py-4">
            <NavLinks slug={slug} nav={nav} collapsed={false} layoutIdPrefix="nav-pill-mobile" onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass-strong sticky top-0 z-30 flex h-14 items-center gap-2.5 border-x-0 border-t-0 px-3 sm:px-5 print:hidden">
          <Button variant="ghost" size="icon" className="rounded-full md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <MenuIcon />
          </Button>
          {props.logoUrl ? (
            <span className="bg-muted ring-border/70 relative size-8 shrink-0 overflow-hidden rounded-full ring-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- small public logo, any storage host */}
              <img src={props.logoUrl} alt="" className="size-full object-cover" />
            </span>
          ) : null}
          <span className="font-display truncate text-sm font-semibold">{restaurantName}</span>
          {branches.length > 0 && (
            <Select
              value={activeBranchId ?? undefined}
              disabled={pending || branches.length < 2}
              onValueChange={(id) => startTransition(() => selectBranchAction(slug, id))}
            >
              <SelectTrigger size="sm" className="bg-background/50 ml-1 max-w-48" aria-label="Active branch">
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
          )}
          <div className="ml-auto flex items-center gap-1.5">
            {props.stations.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="bg-background/50 rounded-full">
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
            <ThemeMenu />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="max-w-52 gap-2 rounded-full pl-1.5 pr-2.5">
                  <span
                    aria-hidden="true"
                    className="text-primary-foreground ring-primary/30 grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold ring-2"
                    style={{ backgroundImage: "var(--accent-gradient)" }}
                  >
                    {initial}
                  </span>
                  <span className="hidden truncate sm:inline">{props.userEmail}</span>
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
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => startTransition(() => signOutAction())}>
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="flex-1 px-4 pt-6 pb-28 sm:px-6 md:pb-6 lg:px-8 print:p-0">{children}</main>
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
          "flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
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
      className="border-border/60 shadow-elev-3 fixed inset-x-3 border bg-[color-mix(in_oklch,var(--card)_95%,transparent)] backdrop-blur-xl bottom-3 z-40 flex items-end gap-1 rounded-3xl px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:hidden print:hidden"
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
            className="text-primary-foreground shadow-elev-2 ring-background mx-1 -mt-7 grid size-14 shrink-0 place-items-center rounded-full ring-4 transition-transform outline-none hover:-translate-y-0.5 focus-visible:ring-ring/60"
            style={{ backgroundImage: "linear-gradient(135deg, var(--accent-end), color-mix(in oklch, var(--accent-end) 62%, black))" }}
          >
            <Icon className="size-6" aria-hidden="true" />
          </Link>
        );
      })()}
      {right.map(tab)}
      <button
        type="button"
        onClick={onMore}
        className="text-muted-foreground hover:text-foreground flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <MenuIcon className="size-5" aria-hidden="true" />
        More
      </button>
    </nav>
  );
}

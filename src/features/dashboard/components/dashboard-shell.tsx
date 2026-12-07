"use client";

import { useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import {
  BarChart3, Bell, Box, Building2, CalendarClock, ChefHat, ChevronsLeft, ChevronsRight, ClipboardList, CreditCard,
  FileText, Gift, LayoutDashboard, LayoutGrid, LogOut, Menu as MenuIcon, Monitor, Moon, Package, QrCode, Receipt,
  Settings, Sun, Tag, Truck, UserCog, Users, UtensilsCrossed, KeyRound,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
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
import type { NavIcon, NavItem } from "../nav";

const ICONS: Record<NavIcon, typeof LayoutDashboard> = {
  overview: LayoutDashboard, orders: ClipboardList, menu: UtensilsCrossed, categories: LayoutGrid, food3d: Box,
  tables: QrCode, kitchen: ChefHat, waiters: Users, pos: Receipt, payments: CreditCard, reservations: CalendarClock,
  inventory: Package, suppliers: Truck, customers: Users, loyalty: Gift, coupons: Tag, staff: UserCog,
  branches: Building2, analytics: BarChart3, reports: FileText, notifications: Bell, settings: Settings,
};

type Props = {
  slug: string;
  restaurantName: string;
  userEmail: string | null;
  roleNames: string[];
  nav: NavItem[];
  branches: { id: string; name: string; isActive: boolean }[];
  activeBranchId: string | null;
  unreadCount: number;
  children: ReactNode;
};

function NavLinks({ slug, nav, collapsed, onNavigate }: { slug: string; nav: NavItem[]; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const base = `/dashboard/${slug}`;
  const groups = [...new Set(nav.map((n) => n.group))];
  return (
    <nav aria-label="Main" className="grid gap-4">
      {groups.map((group) => (
        <div key={group} className="grid gap-0.5">
          {!collapsed && <p className="text-muted-foreground px-2 pb-1 text-[11px] font-medium tracking-wide uppercase">{group}</p>}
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
                    "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors",
                    active
                      ? "bg-primary/10 text-primary font-medium"
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
                    collapsed && "justify-center px-0",
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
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
        <Button variant="ghost" size="icon" aria-label="Change theme">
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

  return (
    <div className="flex min-h-dvh">
      <aside
        className={cn(
          "bg-sidebar sticky top-0 hidden h-dvh shrink-0 flex-col border-r transition-[width] duration-200 md:flex print:hidden",
          collapsed ? "w-14" : "w-60",
        )}
      >
        <div className={cn("flex h-14 items-center border-b px-3", collapsed && "justify-center px-0")}>
          <Logo compact={collapsed} />
        </div>
        <div className="flex-1 overflow-y-auto px-2 py-3">
          <NavLinks slug={slug} nav={nav} collapsed={collapsed} />
        </div>
        <div className="border-t p-2">
          <Button variant="ghost" size="sm" className="w-full" onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <ChevronsRight /> : <><ChevronsLeft /> <span className="mr-auto">Collapse</span></>}
          </Button>
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="bg-sidebar w-72 p-0">
          <SheetTitle className="flex h-14 items-center border-b px-4">
            <Logo />
          </SheetTitle>
          <div className="overflow-y-auto px-2 py-3">
            <NavLinks slug={slug} nav={nav} collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-0 z-30 flex h-14 print:hidden items-center gap-2 border-b px-3 backdrop-blur sm:px-5">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <MenuIcon />
          </Button>
          <span className="truncate text-sm font-semibold">{restaurantName}</span>
          {branches.length > 0 && (
            <Select
              value={activeBranchId ?? undefined}
              disabled={pending || branches.length < 2}
              onValueChange={(id) => startTransition(() => selectBranchAction(slug, id))}
            >
              <SelectTrigger size="sm" className="ml-1 max-w-48" aria-label="Active branch">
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
          <div className="ml-auto flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="relative inline-flex">
                  <Bell className="text-muted-foreground m-2 size-4" aria-label={`${unreadCount} unread notifications`} />
                  {unreadCount > 0 && (
                    <span className="bg-primary text-primary-foreground tabular absolute top-0.5 right-0.5 min-w-4 rounded-full px-1 text-center text-[10px] leading-4 font-semibold">
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  )}
                </span>
              </TooltipTrigger>
              <TooltipContent>{unreadCount} unread notifications</TooltipContent>
            </Tooltip>
            <ThemeMenu />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="max-w-48">
                  <span className="truncate">{props.userEmail}</span>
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
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 print:p-0">{children}</main>
      </div>
    </div>
  );
}

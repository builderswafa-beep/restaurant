"use client";

import { useEffect, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Building2, ChefHat, ConciergeBell, CreditCard, Download, KeyRound, LayoutDashboard, LogOut, Maximize2, Minimize2, Moon, Sun, UtensilsCrossed, WifiOff,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { signOutAction } from "@/features/auth/actions";
import { selectBranchAction } from "@/features/dashboard/actions";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { cn } from "@/lib/utils";
import { STATION_COOKIE } from "../pos-app";
import { STATIONS, stationHref, type StationKey } from "../stations";
import { InstallSteps, promptInstall, useInstallState } from "./install-app";
import { PosAppHead } from "./pos-app-head";

const STATION_ICON: Record<StationKey, LucideIcon> = { waiter: ConciergeBell, kitchen: ChefHat, pos: CreditCard };

type Props = {
  slug: string;
  restaurantName: string;
  logoUrl: string | null;
  userEmail: string | null | undefined;
  roleNames: string[];
  stations: StationKey[];
  canOpenDashboard: boolean;
  /** Station-only staff who may still mark dishes available / sold out. */
  canManageMenu?: boolean;
  branches: { id: string; name: string; isActive: boolean }[];
  activeBranchId: string | null;
  restaurantId: string;
  userId: string;
  unreadCount: number;
  children: ReactNode;
};

// --- Small external stores (no effects, hydration-safe) ------------------------
function subscribeClock(cb: () => void) {
  const id = window.setInterval(cb, 15_000);
  return () => window.clearInterval(id);
}
const readClock = () =>
  new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function subscribeFullscreen(cb: () => void) {
  document.addEventListener("fullscreenchange", cb);
  return () => document.removeEventListener("fullscreenchange", cb);
}
const readFullscreen = () => Boolean(document.fullscreenElement);

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}
const readOnline = () => navigator.onLine;

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      className="rounded-full"
      aria-label="Switch light or dark mode"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <Sun className="size-4 dark:hidden" />
      <Moon className="hidden size-4 dark:block" />
    </Button>
  );
}

/**
 * Full-screen layout for floor staff: no admin sidebar, just the stations this
 * person can use, the branch, a clock and their account menu.
 */
export function StationShell(props: Props) {
  const { slug, stations, branches, activeBranchId, children } = props;
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const clock = useSyncExternalStore(subscribeClock, readClock, () => "");
  const fullscreen = useSyncExternalStore(subscribeFullscreen, readFullscreen, () => false);
  const initial = (props.userEmail?.trim()[0] ?? "D").toUpperCase();

  const online = useSyncExternalStore(subscribeOnline, readOnline, () => true);
  const install = useInstallState();
  const canInstall = install === "ready" || install === "manual";
  const [stepsOpen, setStepsOpen] = useState(false);
  const installApp = () => {
    if (install === "ready") void promptInstall();
    else setStepsOpen(true);
  };

  // The installed app reopens on the screen this device used last.
  const current = STATIONS.find((s) => pathname.startsWith(stationHref(slug, s.key)))?.key;
  useEffect(() => {
    if (current) document.cookie = `${STATION_COOKIE}=${current}; path=/station; max-age=31536000; samesite=lax`;
  }, [current]);

  // Shows a clear "No internet" page instead of a browser error (see public/sw.js).
  useEffect(() => {
    if (process.env.NODE_ENV === "production") navigator.serviceWorker?.register("/sw.js", { scope: "/station/" }).catch(() => {});
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };

  return (
    <div className="bg-background flex min-h-dvh flex-col">
      <PosAppHead slug={slug} />
      <header className="glass-strong sticky top-0 z-30 border-x-0 border-t-0 print:hidden">
        <div className="flex h-14 items-center gap-2 px-3 sm:px-5">
          {props.logoUrl ? (
            <span className="bg-muted ring-border/70 relative size-8 shrink-0 overflow-hidden rounded-full ring-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- small public logo, any storage host */}
              <img src={props.logoUrl} alt="" className="size-full object-cover" />
            </span>
          ) : null}
          <span className="font-display hidden truncate text-sm font-semibold sm:inline">{props.restaurantName}</span>

          <nav aria-label="Stations" className="mx-auto flex items-center gap-1 rounded-full border bg-muted/40 p-1">
            {STATIONS.filter((s) => stations.includes(s.key)).map((s) => {
              const href = stationHref(slug, s.key);
              const active = pathname === href || pathname.startsWith(`${href}/`);
              const Icon = STATION_ICON[s.key];
              return (
                <Link
                  key={s.key}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  title={s.description}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
                    active ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" aria-hidden />
                  <span className={cn(!active && "hidden sm:inline")}>{s.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1">
            {clock && (
              <span className="text-muted-foreground hidden px-2 font-mono text-sm tabular-nums lg:inline" aria-label="Current time">
                {clock}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="hidden rounded-full sm:inline-flex"
              aria-label={fullscreen ? "Exit full screen" : "Full screen"}
              onClick={toggleFullscreen}
            >
              {fullscreen ? <Minimize2 /> : <Maximize2 />}
            </Button>
            <NotificationBell
              slug={slug}
              restaurantId={props.restaurantId}
              userId={props.userId}
              activeBranchId={activeBranchId}
              unreadCount={props.unreadCount}
            />
            <ThemeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="rounded-full" aria-label="Account">
                  <span
                    aria-hidden="true"
                    className="text-primary-foreground ring-primary/30 grid size-7 place-items-center rounded-full text-xs font-semibold ring-2"
                    style={{ backgroundImage: "var(--accent-gradient)" }}
                  >
                    {initial}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="font-normal">
                  <span className="block truncate text-sm">{props.userEmail}</span>
                  <span className="text-muted-foreground block truncate text-xs">{props.roleNames.join(", ") || "Platform admin"}</span>
                </DropdownMenuLabel>
                {branches.length > 0 && (
                  <div className="px-2 pb-2">
                    <Select
                      value={activeBranchId ?? undefined}
                      disabled={pending || branches.length < 2}
                      onValueChange={(id) => startTransition(() => selectBranchAction(slug, id))}
                    >
                      <SelectTrigger size="sm" className="w-full" aria-label="Active branch">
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
                  </div>
                )}
                <DropdownMenuSeparator />
                {props.canOpenDashboard && (
                  <DropdownMenuItem asChild>
                    <Link href={`/dashboard/${slug}`}><LayoutDashboard /> Admin dashboard</Link>
                  </DropdownMenuItem>
                )}
                {props.canManageMenu && (
                  <DropdownMenuItem asChild>
                    <Link href={`/dashboard/${slug}/menu`}><UtensilsCrossed /> Dish availability</Link>
                  </DropdownMenuItem>
                )}
                {canInstall && (
                  <DropdownMenuItem onClick={installApp}>
                    <Download /> Install app
                  </DropdownMenuItem>
                )}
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
        </div>
        {!online && (
          <p role="alert" className="bg-destructive flex items-center justify-center gap-2 px-3 py-2 text-center text-sm font-medium text-white dark:text-black">
            <WifiOff className="size-4 shrink-0" aria-hidden /> No internet. Orders and payments can&apos;t be saved until it is back.
          </p>
        )}
      </header>
      <Dialog open={stepsOpen} onOpenChange={setStepsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Install Dinezoq POS</DialogTitle>
            <DialogDescription>Open it from an icon, in its own window, like any other app.</DialogDescription>
          </DialogHeader>
          <InstallSteps />
        </DialogContent>
      </Dialog>
      <main className="flex-1 px-3 pt-4 pb-6 sm:px-5 lg:px-6 print:p-0">{children}</main>
    </div>
  );
}

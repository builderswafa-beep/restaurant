"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { BellOff, CheckCheck, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { markNotificationsReadAction } from "../actions";
import { notificationHref, SOUND_KEY, type StaffNotification } from "../shared";

const KIND: Record<string, string> = {
  "order.new": "New order",
  "order.ready": "Ready to serve",
  "guest.pending": "Guest waiting",
  "payment.received": "Payment",
  "payment.pending": "Payment pending",
  "payment.claimed": "Check payment",
  "stock.low": "Low stock",
};
const kindLabel = (type: string) => KIND[type] ?? (type.startsWith("service.") ? "Table request" : "Notice");

function when(iso: string) {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleString();
}

export function NotificationsList({
  slug,
  items,
  branches,
}: {
  slug: string;
  items: StaffNotification[];
  branches: Record<string, string>;
}) {
  const [pending, start] = useTransition();
  const [sound, setSound] = useState(true);
  useEffect(() => {
    // localStorage is only available in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSound(localStorage.getItem(SOUND_KEY) !== "off");
  }, []);
  const unread = items.filter((n) => !n.read);

  const markRead = (ids: string[] | null) =>
    start(async () => {
      const res = await markNotificationsReadAction(slug, ids);
      if (!res.ok) toast.error(res.error);
    });
  const toggleSound = () => {
    const next = !sound;
    localStorage.setItem(SOUND_KEY, next ? "on" : "off");
    setSound(next);
    toast.success(next ? "Alert sound on." : "Alert sound off.");
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-muted-foreground mr-auto text-sm">
          {unread.length ? `${unread.length} unread` : "You're all caught up."} New alerts also pop up on any dashboard screen.
        </p>
        <Button variant="outline" size="sm" onClick={toggleSound} aria-pressed={sound}>
          {sound ? <Volume2 /> : <VolumeX />} Sound {sound ? "on" : "off"}
        </Button>
        <Button size="sm" disabled={pending || !unread.length} onClick={() => markRead(null)}>
          <CheckCheck /> Mark all as read
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="text-muted-foreground flex flex-col items-center gap-2 rounded-xl border border-dashed p-10 text-center text-sm">
          <BellOff className="size-6" />
          No notifications yet. New orders, table requests, guests waiting, online payments and low stock will appear here.
        </div>
      ) : (
        <ul className="divide-y rounded-xl border">
          {items.map((n) => (
            <li key={n.id} className={cn("flex items-start gap-3 p-3.5 sm:p-4", !n.read && "bg-primary/5")}>
              <span
                className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")}
                aria-label={n.read ? undefined : "Unread"}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={n.type === "stock.low" ? "destructive" : "secondary"}>{kindLabel(n.type)}</Badge>
                  <span className="text-muted-foreground text-xs">
                    {when(n.createdAt)}
                    {n.branchId && branches[n.branchId] ? ` · ${branches[n.branchId]}` : ""}
                  </span>
                </div>
                <Link
                  href={notificationHref(slug, n.type)}
                  onClick={() => !n.read && markRead([n.id])}
                  className={cn("mt-1 block hover:underline", !n.read && "font-semibold")}
                >
                  {n.title}
                </Link>
                {n.body && <p className="text-muted-foreground mt-0.5 text-sm">{n.body}</p>}
              </div>
              {!n.read && (
                <Button variant="ghost" size="sm" disabled={pending} onClick={() => markRead([n.id])}>
                  Mark read
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

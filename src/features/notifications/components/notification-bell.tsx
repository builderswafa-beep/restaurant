"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { authorizeRealtime, getSupabaseBrowserClient, uniqueTopic } from "@/lib/supabase/client";
import { isUrgent, notificationHref } from "../shared";

type Row = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  branch_id: string | null;
  data: { actor_id?: string | null } | null;
};

/**
 * Dashboard bell. Listens for new notifications this user may see (Realtime applies
 * the same RLS as the database), pops up an alert for each one in the active branch,
 * and keeps the unread count current. ToastSound plays the tone.
 */
export function NotificationBell({
  slug,
  restaurantId,
  userId,
  activeBranchId,
  unreadCount,
}: {
  slug: string;
  restaurantId: string;
  userId: string;
  activeBranchId: string | null;
  unreadCount: number;
}) {
  const router = useRouter();
  const [extra, setExtra] = useState(0);
  const [base, setBase] = useState(unreadCount);
  // A new server count (after navigation or marking read) replaces the live tally.
  if (base !== unreadCount) {
    setBase(unreadCount);
    setExtra(0);
  }
  const seen = useRef(new Set<string>());

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    let stopped = false;
    let wasDown = false;
    const channel = supabase
      .channel(uniqueTopic(`notifications:${restaurantId}:${userId}`))
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `restaurant_id=eq.${restaurantId}` },
        (payload) => {
          const n = payload.new as Row;
          if (seen.current.has(n.id)) return;
          seen.current.add(n.id);
          if (n.data?.actor_id === userId) return; // your own action
          setExtra((c) => c + 1);
          if (activeBranchId && n.branch_id && n.branch_id !== activeBranchId) return;
          const urgent = isUrgent(n.type);
          const href = notificationHref(slug, n.type);
          const show = n.type === "stock.low" || n.type === "payment.pending" ? toast.warning : n.type === "payment.received" ? toast.success : toast.info;
          show(n.title, {
            id: n.id,
            description: n.body ?? undefined,
            duration: urgent ? 15_000 : 8_000,
            action: { label: "Open", onClick: () => router.push(href) },
          });
          // Screens such as Orders and Waiters refresh themselves; refresh the rest.
          router.refresh();
        },
      );
    void authorizeRealtime()
      .catch(() => {}) // the channel reports the failure and keeps retrying
      .then(() => {
        if (stopped) return;
        channel.subscribe((status) => {
          if (status === "SUBSCRIBED") {
            if (wasDown) router.refresh(); // pick up anything that arrived while disconnected
            wasDown = false;
          } else if (!stopped) {
            wasDown = true;
          }
        });
      });
    return () => {
      stopped = true;
      void supabase.removeChannel(channel);
    };
  }, [restaurantId, userId, activeBranchId, slug, router]);

  const count = base + extra;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          href={`/dashboard/${slug}/notifications`}
          className="hover:bg-accent/70 focus-visible:ring-ring/50 relative inline-flex size-8 items-center justify-center rounded-full transition-colors outline-none focus-visible:ring-3"
          aria-label={count ? `${count} unread notifications` : "Notifications"}
        >
          <Bell className="text-muted-foreground size-4" />
          {count > 0 && (
            <motion.span
              key={count}
              initial={{ scale: 0.65, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 460, damping: 22 }}
              className="bg-primary text-primary-foreground tabular shadow-elev-1 absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 text-center text-[10px] leading-4 font-semibold"
            >
              {count > 99 ? "99+" : count}
            </motion.span>
          )}
        </Link>
      </TooltipTrigger>
      <TooltipContent>{count ? `${count} unread notifications` : "Notifications"}</TooltipContent>
    </Tooltip>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
import { toast } from "sonner";

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  type: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

export function NotificationsPanel() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  async function loadNotifications() {
    const res = await fetch("/api/notifications");
    if (res.ok) {
      const data = await res.json();
      setItems(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadNotifications();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function markAllRead() {
    const res = await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (res.ok) {
      toast.success("All notifications marked as read");
      loadNotifications();
    }
  }

  return (
    <Card className="rounded-2xl border-border/80 shadow-xs">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-primary" /> Notifications
          {unreadCount > 0 && <Badge>{unreadCount} unread</Badge>}
        </CardTitle>
        {unreadCount > 0 && (
          <Button size="sm" variant="outline" onClick={markAllRead} className="gap-1.5">
            <CheckCheck className="h-4 w-4" /> Mark All Read
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <EmptyStateCard
            icon={<Bell className="h-6 w-6" />}
            title="No notifications yet"
            description="Booking confirmations, messages, and payout updates will show up here."
          />
        ) : (
          <div className="divide-y">
            {items.map((n) => (
              <div
                key={n.id}
                className={`py-3.5 flex items-start justify-between gap-4 ${
                  !n.isRead ? "bg-accent/20 px-3 rounded-lg" : ""
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold">{n.title}</p>
                    {!n.isRead && <span className="h-2 w-2 rounded-full bg-primary" />}
                  </div>
                  <p className="text-xs text-muted-foreground">{n.body}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatDate(n.createdAt, true)}
                  </p>
                </div>
                {n.link && (
                  <Button size="sm" variant="ghost" asChild>
                    <Link href={n.link}>View</Link>
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

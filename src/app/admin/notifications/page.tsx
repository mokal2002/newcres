"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";

interface NotifRow {
  id: string;
  title: string;
  body: string;
  type: string;
  isRead: boolean;
  createdAt: string;
  user: { name: string; role: string };
}

export default function AdminNotificationsPage() {
  const [items, setItems] = useState<NotifRow[]>([]);

  useEffect(() => {
    fetch("/api/admin/communication?kind=notifications")
      .then((r) => (r.ok ? r.json() : { notifications: [] }))
      .then((d) => setItems(d.notifications || []));
  }, []);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Notification History"
        description="Track delivered in-app notifications and read/unread status across users."
        breadcrumbs={[{ label: "Communication" }, { label: "Notifications" }]}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>User</TableHead><TableHead>Title</TableHead><TableHead>Type</TableHead><TableHead>Read</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
              <TableBody>
                {items.map((n) => (
                  <TableRow key={n.id}>
                    <TableCell className="text-xs font-medium">{n.user.name} ({n.user.role})</TableCell>
                    <TableCell className="text-xs">{n.title}</TableCell>
                    <TableCell><Badge variant="secondary" className="text-[10px]">{n.type}</Badge></TableCell>
                    <TableCell><Badge variant={n.isRead ? "outline" : "default"} className="text-[10px]">{n.isRead ? "Read" : "Unread"}</Badge></TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDate(n.createdAt, true)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

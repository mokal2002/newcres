"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";

interface ConvoRow {
  id: string;
  lastMessageAt: string;
  customer: { name: string; email: string };
  provider: { name: string; businessName: string | null };
  service?: { title: string } | null;
  _count: { messages: number };
}

export default function AdminMessagesPage() {
  const [conversations, setConversations] = useState<ConvoRow[]>([]);

  useEffect(() => {
    fetch("/api/admin/communication?kind=messages")
      .then((r) => (r.ok ? r.json() : { conversations: [] }))
      .then((d) => setConversations(d.conversations || []));
  }, []);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Marketplace Conversations"
        description="Privacy-respecting metadata overview of customer-provider messaging threads (Admin-only)."
        breadcrumbs={[{ label: "Communication" }, { label: "Messages" }]}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <Table>
            <TableHeader><TableRow><TableHead>Customer</TableHead><TableHead>Provider</TableHead><TableHead>Service</TableHead><TableHead>Messages</TableHead><TableHead>Last Activity</TableHead></TableRow></TableHeader>
            <TableBody>
              {conversations.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="text-xs font-medium">{c.customer.name}</TableCell>
                  <TableCell className="text-xs">{c.provider.businessName || c.provider.name}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{c.service?.title || "General"}</TableCell>
                  <TableCell><Badge variant="secondary">{c._count.messages}</Badge></TableCell>
                  <TableCell className="text-xs">{formatDate(c.lastMessageAt, true)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

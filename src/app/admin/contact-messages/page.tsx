"use client";

import { useEffect, useState } from "react";
import { Reply } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { toast } from "sonner";

interface ContactRow {
  id: string;
  name: string;
  email: string;
  message: string;
  status: string;
  createdAt: string;
}

export default function AdminContactMessagesPage() {
  const [messages, setMessages] = useState<ContactRow[]>([]);
  const [replyTarget, setReplyTarget] = useState<ContactRow | null>(null);
  const [replyText, setReplyText] = useState("");

  async function load() {
    const res = await fetch("/api/admin/communication?kind=contact-messages");
    if (res.ok) setMessages((await res.json()).messages || []);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function sendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!replyTarget) return;
    const res = await fetch("/api/admin/communication", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "reply-contact", id: replyTarget.id, email: replyTarget.email, reply: replyText }),
    });
    if (res.ok) {
      toast.success("Reply sent via email");
      setReplyTarget(null); setReplyText(""); load();
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Contact Messages"
        description="View and reply to inquiries submitted from Crescent's Contact page."
        breadcrumbs={[{ label: "Communication" }, { label: "Contact Messages" }]}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <Table>
            <TableHeader><TableRow><TableHead>From</TableHead><TableHead>Email</TableHead><TableHead>Message</TableHead><TableHead>Status</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {messages.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium text-xs">{m.name}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{m.email}</TableCell>
                  <TableCell className="text-xs max-w-sm truncate">{m.message}</TableCell>
                  <TableCell><Badge variant="secondary">{m.status}</Badge></TableCell>
                  <TableCell className="text-xs">{formatDate(m.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => setReplyTarget(m)}><Reply className="h-3.5 w-3.5 mr-1" /> Reply</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Dialog open={Boolean(replyTarget)} onOpenChange={(o) => !o && setReplyTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reply to {replyTarget?.name}</DialogTitle></DialogHeader>
          <form onSubmit={sendReply} className="space-y-4">
            <p className="text-xs text-muted-foreground bg-muted/50 p-3 rounded-lg">{replyTarget?.message}</p>
            <Textarea rows={4} required placeholder="Write your reply..." value={replyText} onChange={(e) => setReplyText(e.target.value)} />
            <Button type="submit" className="w-full">Send Email Reply</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

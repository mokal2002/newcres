"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { toast } from "sonner";

export default function AdminAnnouncementsPage() {
  const [items, setItems] = useState<{ id: string; title: string; body: string; targetRole: string; isActive: boolean; createdAt: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [targetRole, setTargetRole] = useState("ALL");

  async function load() {
    const res = await fetch("/api/admin/marketing?kind=announcements");
    if (res.ok) setItems((await res.json()).announcements || []);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/marketing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "announcement", title, body, targetRole }),
    });
    const d = await res.json();
    if (res.ok) { toast.success(`Announcement published (${d.notifiedCount} notified)`); setOpen(false); setTitle(""); setBody(""); load(); }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="System Announcements"
        description="Broadcast targeted announcements to all users, customers, or service providers."
        breadcrumbs={[{ label: "Marketing" }, { label: "Announcements" }]}
        actions={<Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1" /> New Announcement</Button>}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <Table>
            <TableHeader><TableRow><TableHead>Title</TableHead><TableHead>Target</TableHead><TableHead>Message</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
            <TableBody>
              {items.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium text-sm">{a.title}</TableCell>
                  <TableCell><Badge variant="secondary">{a.targetRole}</Badge></TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-md truncate">{a.body}</TableCell>
                  <TableCell className="text-xs">{formatDate(a.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Broadcast Announcement</DialogTitle></DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-1.5"><Label>Title</Label><Input required value={title} onChange={(e) => setTitle(e.target.value)} /></div>
            <div className="space-y-1.5">
              <Label>Target Audience</Label>
              <select value={targetRole} onChange={(e) => setTargetRole(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                <option value="ALL">All Users</option>
                <option value="CUSTOMER">Customers Only</option>
                <option value="PROVIDER">Providers Only</option>
              </select>
            </div>
            <div className="space-y-1.5"><Label>Message</Label><Textarea rows={4} required value={body} onChange={(e) => setBody(e.target.value)} /></div>
            <Button type="submit" className="w-full">Publish &amp; Notify</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

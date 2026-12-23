"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

export default function AdminSmsTemplatesPage() {
  const [templates, setTemplates] = useState<{ id: string; key: string; name: string; body: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [body, setBody] = useState("");

  async function load() {
    const res = await fetch("/api/admin/communication?kind=sms-templates");
    if (res.ok) setTemplates((await res.json()).templates || []);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/communication", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "sms-template", key, name, body }),
    });
    if (res.ok) { toast.success("SMS template saved"); setOpen(false); load(); }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="SMS Templates"
        description="Manage SMS alert templates (requires Twilio integration credentials to send live SMS)."
        breadcrumbs={[{ label: "Communication" }, { label: "SMS Templates" }]}
        actions={<Button size="sm" onClick={() => { setKey(""); setName(""); setBody(""); setOpen(true); }}><Plus className="h-4 w-4 mr-1" /> Add SMS Template</Button>}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {templates.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No SMS templates saved yet.</p>
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Key</TableHead><TableHead>Name</TableHead><TableHead>Message Body</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
              <TableBody>
                {templates.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-mono text-xs">{t.key}</TableCell>
                    <TableCell className="text-sm font-medium">{t.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-md truncate">{t.body}</TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => { setKey(t.key); setName(t.name); setBody(t.body); setOpen(true); }}>Edit</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Save SMS Template</DialogTitle></DialogHeader>
          <form onSubmit={save} className="space-y-4">
            <div className="space-y-1.5"><Label>Key</Label><Input required placeholder="otp_verification" value={key} onChange={(e) => setKey(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Name</Label><Input required value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>SMS Body</Label><Textarea rows={3} required value={body} onChange={(e) => setBody(e.target.value)} /></div>
            <Button type="submit" className="w-full">Save Template</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

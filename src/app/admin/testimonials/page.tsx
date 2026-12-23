"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

export default function AdminTestimonialsPage() {
  const [items, setItems] = useState<{ id: string; name: string; role: string | null; quote: string; rating: number; isActive: boolean }[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [quote, setQuote] = useState("");

  async function load() {
    const res = await fetch("/api/admin/cms?kind=testimonials");
    if (res.ok) setItems((await res.json()).testimonials || []);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/cms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "testimonial", name, role, quote, rating: 5 }),
    });
    if (res.ok) { toast.success("Testimonial added"); setOpen(false); setName(""); setRole(""); setQuote(""); load(); }
  }

  async function toggle(id: string, isActive: boolean) {
    await fetch("/api/admin/cms", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "testimonial", id, isActive: !isActive }) });
    load();
  }

  async function remove(id: string) {
    await fetch(`/api/admin/cms?kind=testimonial&id=${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Testimonials"
        description="Manage featured customer and provider testimonials."
        breadcrumbs={[{ label: "Reviews & Content" }, { label: "Testimonials" }]}
        actions={<Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1" /> Add Testimonial</Button>}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <Table>
            <TableHeader><TableRow><TableHead>Author</TableHead><TableHead>Role</TableHead><TableHead>Quote</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {items.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium text-sm">{t.name}</TableCell>
                  <TableCell className="text-xs">{t.role || "Customer"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-sm truncate">{t.quote}</TableCell>
                  <TableCell><button type="button" onClick={() => toggle(t.id, t.isActive)}><Badge variant={t.isActive ? "default" : "secondary"}>{t.isActive ? "Active" : "Hidden"}</Badge></button></TableCell>
                  <TableCell className="text-right"><Button size="icon" variant="ghost" className="text-destructive" onClick={() => remove(t.id)}><Trash2 className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add Testimonial</DialogTitle></DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-1.5"><Label>Name</Label><Input required value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Role / City</Label><Input placeholder="Homeowner, London" value={role} onChange={(e) => setRole(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Quote</Label><Textarea rows={3} required value={quote} onChange={(e) => setQuote(e.target.value)} /></div>
            <Button type="submit" className="w-full">Save Testimonial</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

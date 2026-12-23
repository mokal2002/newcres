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

export default function AdminFaqsPage() {
  const [faqs, setFaqs] = useState<{ id: string; question: string; answer: string; category: string; isActive: boolean }[]>([]);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [category, setCategory] = useState("General");

  async function load() {
    const res = await fetch("/api/admin/cms?kind=faqs");
    if (res.ok) setFaqs((await res.json()).faqs || []);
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
      body: JSON.stringify({ kind: "faq", question, answer, category }),
    });
    if (res.ok) { toast.success("FAQ added"); setOpen(false); setQuestion(""); setAnswer(""); load(); }
  }

  async function toggle(id: string, isActive: boolean) {
    await fetch("/api/admin/cms", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "faq", id, isActive: !isActive }) });
    load();
  }

  async function remove(id: string) {
    await fetch(`/api/admin/cms?kind=faq&id=${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="FAQ Management"
        description="Manage frequently asked questions for customers and providers."
        breadcrumbs={[{ label: "Reviews & Content" }, { label: "FAQs" }]}
        actions={<Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1" /> Add FAQ</Button>}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <Table>
            <TableHeader><TableRow><TableHead>Question</TableHead><TableHead>Category</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {faqs.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="font-medium text-sm">{f.question}</TableCell>
                  <TableCell className="text-xs">{f.category}</TableCell>
                  <TableCell><button type="button" onClick={() => toggle(f.id, f.isActive)}><Badge variant={f.isActive ? "default" : "secondary"}>{f.isActive ? "Active" : "Hidden"}</Badge></button></TableCell>
                  <TableCell className="text-right"><Button size="icon" variant="ghost" className="text-destructive" onClick={() => remove(f.id)}><Trash2 className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add FAQ Item</DialogTitle></DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-1.5"><Label>Category</Label><Input value={category} onChange={(e) => setCategory(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Question</Label><Input required value={question} onChange={(e) => setQuestion(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Answer</Label><Textarea rows={4} required value={answer} onChange={(e) => setAnswer(e.target.value)} /></div>
            <Button type="submit" className="w-full">Save FAQ</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

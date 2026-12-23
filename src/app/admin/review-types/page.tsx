"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

export default function AdminReviewTypesPage() {
  const [types, setTypes] = useState<{ id: string; name: string; isActive: boolean }[]>([]);
  const [name, setName] = useState("");

  async function load() {
    const res = await fetch("/api/admin/reviews?kind=types");
    if (res.ok) setTypes((await res.json()).types || []);
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (res.ok) {
      toast.success("Review type added");
      setName("");
      load();
    }
  }

  async function toggle(id: string, isActive: boolean) {
    await fetch("/api/admin/reviews", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "type", id, isActive: !isActive }),
    });
    load();
  }

  async function remove(id: string) {
    await fetch(`/api/admin/reviews?kind=type&id=${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Review Types"
        description="Configure review criteria labels (e.g. Punctuality, Quality, Communication)."
        breadcrumbs={[{ label: "Reviews & Content" }, { label: "Review Types" }]}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs max-w-2xl">
        <CardContent className="p-5 space-y-4">
          <form onSubmit={add} className="flex gap-2">
            <Input required placeholder="e.g. Value for Money" value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" className="gap-1"><Plus className="h-4 w-4" /> Add</Button>
          </form>
          <Table>
            <TableHeader><TableRow><TableHead>Criteria</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {types.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium text-sm">{t.name}</TableCell>
                  <TableCell><button type="button" onClick={() => toggle(t.id, t.isActive)}><Badge variant={t.isActive ? "default" : "secondary"}>{t.isActive ? "Active" : "Inactive"}</Badge></button></TableCell>
                  <TableCell className="text-right"><Button size="icon" variant="ghost" className="text-destructive" onClick={() => remove(t.id)}><Trash2 className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

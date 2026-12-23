"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

export default function AdminBlogCategoriesPage() {
  const [cats, setCats] = useState<{ id: string; name: string; slug: string; _count: { posts: number } }[]>([]);
  const [name, setName] = useState("");

  async function load() {
    const res = await fetch("/api/admin/cms?kind=blog-categories");
    if (res.ok) setCats((await res.json()).categories || []);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/cms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "blog-category", name }),
    });
    if (res.ok) { toast.success("Category created"); setName(""); load(); }
  }

  async function remove(id: string) {
    await fetch(`/api/admin/cms?kind=blog-category&id=${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Blog Categories" description="Organize marketplace blog articles." breadcrumbs={[{ label: "Reviews & Content" }, { label: "Blog Categories" }]} />
      <Card className="rounded-2xl border-border/80 shadow-xs max-w-2xl">
        <CardContent className="p-5 space-y-4">
          <form onSubmit={add} className="flex gap-2"><Input required placeholder="New blog category" value={name} onChange={(e) => setName(e.target.value)} /><Button type="submit"><Plus className="h-4 w-4 mr-1" /> Add</Button></form>
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Posts</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {cats.map((c) => (
                <TableRow key={c.id}><TableCell className="font-medium text-sm">{c.name}</TableCell><TableCell className="text-xs">{c._count.posts}</TableCell><TableCell className="text-right"><Button size="icon" variant="ghost" className="text-destructive" onClick={() => remove(c.id)}><Trash2 className="h-4 w-4" /></Button></TableCell></TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

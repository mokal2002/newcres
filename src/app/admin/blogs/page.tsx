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

interface PostRow { id: string; title: string; slug: string; isPublished: boolean; category?: { name: string } | null }

export default function AdminBlogsPage() {
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [content, setContent] = useState("");

  async function load() {
    const res = await fetch("/api/admin/cms?kind=blogs");
    if (res.ok) {
      const d = await res.json();
      setPosts(d.posts || []);
      setCategories(d.categories || []);
    }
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
      body: JSON.stringify({ kind: "blog", title, categoryId: categoryId || null, content }),
    });
    if (res.ok) {
      toast.success("Blog post published");
      setOpen(false); setTitle(""); setContent("");
      load();
    }
  }

  async function toggle(id: string, isPublished: boolean) {
    await fetch("/api/admin/cms", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "blog", id, isPublished: !isPublished }),
    });
    load();
  }

  async function remove(id: string) {
    await fetch(`/api/admin/cms?kind=blog&id=${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Blog Posts"
        description="Publish marketplace guides, home-care tips, and announcements."
        breadcrumbs={[{ label: "Reviews & Content" }, { label: "Blog Posts" }]}
        actions={<Button size="sm" onClick={() => setOpen(true)} className="gap-1.5"><Plus className="h-4 w-4" /> Add Post</Button>}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <Table>
            <TableHeader><TableRow><TableHead>Title</TableHead><TableHead>Category</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {posts.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium text-sm">{p.title}</TableCell>
                  <TableCell className="text-xs">{p.category?.name || "Uncategorized"}</TableCell>
                  <TableCell><button type="button" onClick={() => toggle(p.id, p.isPublished)}><Badge variant={p.isPublished ? "default" : "secondary"}>{p.isPublished ? "Published" : "Draft"}</Badge></button></TableCell>
                  <TableCell className="text-right"><Button size="icon" variant="ghost" className="text-destructive" onClick={() => remove(p.id)}><Trash2 className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create Blog Post</DialogTitle></DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-1.5"><Label>Title</Label><Input required value={title} onChange={(e) => setTitle(e.target.value)} /></div>
            <div className="space-y-1.5">
              <Label>Category</Label>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                <option value="">Uncategorized</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5"><Label>Content</Label><Textarea rows={5} required value={content} onChange={(e) => setContent(e.target.value)} /></div>
            <Button type="submit" className="w-full">Publish Post</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

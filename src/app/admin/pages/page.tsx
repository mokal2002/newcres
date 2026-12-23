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

interface PageRow { id: string; title: string; slug: string; isPublished: boolean; seoTitle: string | null }

export default function AdminPagesListPage() {
  const [pages, setPages] = useState<PageRow[]>([]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [content, setContent] = useState("");
  const [seoTitle, setSeoTitle] = useState("");

  async function load() {
    const res = await fetch("/api/admin/cms?kind=pages");
    if (res.ok) setPages((await res.json()).pages || []);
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
      body: JSON.stringify({ kind: "page", title, slug, content, seoTitle }),
    });
    if (res.ok) {
      toast.success("CMS page created");
      setOpen(false);
      setTitle(""); setSlug(""); setContent(""); setSeoTitle("");
      load();
    } else toast.error("Failed to create page");
  }

  async function toggle(id: string, isPublished: boolean) {
    await fetch("/api/admin/cms", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "page", id, isPublished: !isPublished }),
    });
    load();
  }

  async function remove(id: string) {
    await fetch(`/api/admin/cms?kind=page&id=${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="CMS Pages"
        description="Manage dynamic static/landing pages with sanitized HTML content and SEO metadata."
        breadcrumbs={[{ label: "Reviews & Content" }, { label: "CMS Pages" }]}
        actions={<Button size="sm" onClick={() => setOpen(true)} className="gap-1.5"><Plus className="h-4 w-4" /> Add Page</Button>}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <Table>
            <TableHeader><TableRow><TableHead>Title</TableHead><TableHead>Slug</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {pages.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium text-sm">{p.title}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">/{p.slug}</TableCell>
                  <TableCell><button type="button" onClick={() => toggle(p.id, p.isPublished)}><Badge variant={p.isPublished ? "default" : "secondary"}>{p.isPublished ? "Published" : "Draft"}</Badge></button></TableCell>
                  <TableCell className="text-right"><Button size="icon" variant="ghost" className="text-destructive" onClick={() => remove(p.id)}><Trash2 className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Create CMS Page</DialogTitle></DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-1.5"><Label>Title</Label><Input required value={title} onChange={(e) => setTitle(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Slug (optional)</Label><Input placeholder="e.g. safety-guidelines" value={slug} onChange={(e) => setSlug(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>SEO Title</Label><Input value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Content</Label><Textarea rows={5} required value={content} onChange={(e) => setContent(e.target.value)} /></div>
            <Button type="submit" className="w-full">Publish Page</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

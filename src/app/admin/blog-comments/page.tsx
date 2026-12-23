"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

export default function AdminBlogCommentsPage() {
  const [comments, setComments] = useState<{ id: string; authorName: string; content: string; status: string; post: { title: string } }[]>([]);

  async function load() {
    const res = await fetch("/api/admin/cms?kind=blog-comments");
    if (res.ok) setComments((await res.json()).comments || []);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function setStatus(id: string, status: "APPROVED" | "REJECTED") {
    await fetch("/api/admin/cms", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "blog-comment", id, status }),
    });
    toast.success(`Comment ${status.toLowerCase()}`);
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Blog Comments" description="Moderate reader comments on blog posts." breadcrumbs={[{ label: "Reviews & Content" }, { label: "Blog Comments" }]} />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {comments.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No blog comments yet.</p>
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Post</TableHead><TableHead>Author</TableHead><TableHead>Comment</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
              <TableBody>
                {comments.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="text-xs font-medium">{c.post.title}</TableCell>
                    <TableCell className="text-xs">{c.authorName}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{c.content}</TableCell>
                    <TableCell><Badge variant="secondary">{c.status}</Badge></TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button size="sm" variant="outline" onClick={() => setStatus(c.id, "APPROVED")}>Approve</Button>
                      <Button size="sm" variant="ghost" onClick={() => setStatus(c.id, "REJECTED")}>Hide</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

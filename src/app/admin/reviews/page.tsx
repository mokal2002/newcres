"use client";

import { useEffect, useState } from "react";
import { Star, Trash2 } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { toast } from "sonner";

interface ReviewRow {
  id: string;
  rating: number;
  comment: string;
  status: string;
  createdAt: string;
  service: { title: string };
  author: { name: string; email: string };
}

export default function AdminReviewsPage() {
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/admin/reviews");
    if (res.ok) setReviews((await res.json()).reviews || []);
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function moderate(id: string, status: "APPROVED" | "REJECTED") {
    const res = await fetch("/api/admin/reviews", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) {
      toast.success(`Review ${status.toLowerCase()}`);
      load();
    }
  }

  async function confirmDelete() {
    if (!deleteId) return;
    await fetch(`/api/admin/reviews?id=${deleteId}`, { method: "DELETE" });
    toast.success("Review removed");
    setDeleteId(null);
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Review Moderation"
        description="Approve, hide, or remove abusive customer reviews with audit tracking."
        breadcrumbs={[{ label: "Reviews & Content" }, { label: "Reviews" }]}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Service</TableHead><TableHead>Author</TableHead><TableHead>Rating</TableHead><TableHead>Comment</TableHead><TableHead>Status</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
              <TableBody>
                {reviews.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs font-medium">{r.service.title}</TableCell>
                    <TableCell className="text-xs">{r.author.name}</TableCell>
                    <TableCell className="text-xs"><span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" /> {r.rating}</span></TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-xs truncate">{r.comment}</TableCell>
                    <TableCell><Badge variant="secondary">{r.status}</Badge></TableCell>
                    <TableCell className="text-xs">{formatDate(r.createdAt)}</TableCell>
                    <TableCell className="text-right space-x-1 whitespace-nowrap">
                      {r.status !== "APPROVED" && <Button size="sm" variant="outline" onClick={() => moderate(r.id, "APPROVED")}>Approve</Button>}
                      {r.status !== "REJECTED" && <Button size="sm" variant="ghost" onClick={() => moderate(r.id, "REJECTED")}>Hide</Button>}
                      <Button size="icon" variant="ghost" className="text-destructive" onClick={() => setDeleteId(r.id)}><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      <ConfirmDialog open={Boolean(deleteId)} onOpenChange={(o) => !o && setDeleteId(null)} title="Delete Review" description="Permanently remove this review?" onConfirm={confirmDelete} />
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Search, Star, Eye, Pencil, Trash2, CheckCircle2, Ban } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/lib/format";
import { toast } from "sonner";

interface AdminServiceItem {
  id: string;
  title: string;
  slug: string;
  price: string | number;
  status: string;
  featured: boolean;
  city: string | null;
  category: { id: string; name: string };
  provider: { name: string; businessName: string | null };
  _count: { bookings: number; reviews: number };
}

export default function AdminServicesPage() {
  const [services, setServices] = useState<AdminServiceItem[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<AdminServiceItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ page: String(page) });
      if (q.trim()) sp.set("q", q.trim());
      if (status) sp.set("status", status);
      if (categoryId) sp.set("categoryId", categoryId);
      const res = await fetch(`/api/admin/services?${sp.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setServices(d.services || []);
        setCategories(d.categories || []);
        setTotalPages(d.totalPages || 1);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [page, status, categoryId]);

  async function patchService(id: string, payload: Record<string, unknown>, msg: string) {
    const res = await fetch(`/api/admin/services/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      toast.success(msg);
      load();
    } else {
      const err = await res.json().catch(() => ({}));
      toast.error(err.error || "Action failed");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/services/${deleteTarget.id}`, { method: "DELETE" });
      const d = await res.json();
      if (res.ok) {
        toast.success(d.archived ? "Service archived (has existing bookings)" : "Service deleted");
        setDeleteTarget(null);
        load();
      } else {
        toast.error(d.error || "Failed to remove service");
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Marketplace Services"
        description="Search, approve, feature, edit, or archive all services across Crescent."
        breadcrumbs={[{ label: "Marketplace" }, { label: "Services" }]}
        actions={
          <Button asChild size="sm" className="gap-1.5">
            <Link href="/admin/services/new">
              <Plus className="h-4 w-4" /> Add Service
            </Link>
          </Button>
        }
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                load();
              }}
              className="flex-1 flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search service title or city..."
                  className="pl-9"
                />
              </div>
              <Button type="submit" variant="secondary">
                Search
              </Button>
            </form>

            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">All Statuses</option>
              <option value="PUBLISHED">Published</option>
              <option value="PENDING">Pending Approval</option>
              <option value="DRAFT">Draft</option>
              <option value="ARCHIVED">Archived</option>
            </select>

            <select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading services...</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Service</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead>Price</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Bookings</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {services.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium max-w-[220px] truncate">{s.title}</TableCell>
                      <TableCell className="text-xs">{s.category.name}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {s.provider.businessName || s.provider.name}
                      </TableCell>
                      <TableCell className="font-semibold text-xs">
                        {formatCurrency(s.price)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            s.status === "PUBLISHED"
                              ? "default"
                              : s.status === "PENDING"
                                ? "secondary"
                                : "outline"
                          }
                          className="text-[10px]"
                        >
                          {s.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">{s._count.bookings}</TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          {s.status !== "PUBLISHED" ? (
                            <Button
                              size="icon"
                              variant="ghost"
                              title="Approve & Publish"
                              onClick={() => patchService(s.id, { status: "PUBLISHED" }, "Service published")}
                            >
                              <CheckCircle2 className="h-4 w-4 text-success" />
                            </Button>
                          ) : (
                            <Button
                              size="icon"
                              variant="ghost"
                              title="Unpublish"
                              onClick={() => patchService(s.id, { status: "DRAFT" }, "Service unpublished")}
                            >
                              <Ban className="h-4 w-4 text-muted-foreground" />
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            title={s.featured ? "Unfeature" : "Feature"}
                            onClick={() =>
                              patchService(
                                s.id,
                                { featured: !s.featured },
                                s.featured ? "Removed from featured" : "Marked as featured"
                              )
                            }
                          >
                            <Star
                              className={`h-4 w-4 ${
                                s.featured ? "fill-amber-400 text-amber-400" : "text-muted-foreground"
                              }`}
                            />
                          </Button>
                          <Button size="icon" variant="ghost" asChild title="View">
                            <Link href={`/admin/services/${s.id}`}>
                              <Eye className="h-4 w-4" />
                            </Link>
                          </Button>
                          <Button size="icon" variant="ghost" asChild title="Edit">
                            <Link href={`/admin/services/${s.id}/edit`}>
                              <Pencil className="h-4 w-4" />
                            </Link>
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="text-destructive"
                            title="Delete / Archive"
                            onClick={() => setDeleteTarget(s)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Remove Service"
        description={`Are you sure you want to remove "${deleteTarget?.title}"? Services with existing bookings will be safely archived.`}
        confirmLabel="Remove"
        loading={deleting}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

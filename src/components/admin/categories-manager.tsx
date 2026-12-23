"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2, Pencil } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";

interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  featured: boolean;
  parentId: string | null;
  parent?: { id: string; name: string } | null;
  _count: { services: number; children: number };
}

export function CategoriesManager({ mode }: { mode: "categories" | "subcategories" }) {
  const [allCategories, setAllCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CategoryRow | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [parentId, setParentId] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [featured, setFeatured] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/categories");
      if (res.ok) {
        const d = await res.json();
        setAllCategories(d.categories || []);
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
  }, []);

  const topCategories = allCategories.filter((c) => !c.parentId);
  const rows =
    mode === "categories"
      ? topCategories
      : allCategories.filter((c) => Boolean(c.parentId));

  function openCreate() {
    setEditing(null);
    setName("");
    setDescription("");
    setSortOrder("0");
    setParentId(mode === "subcategories" ? topCategories[0]?.id || "" : "");
    setIsActive(true);
    setFeatured(false);
    setOpen(true);
  }

  function openEdit(c: CategoryRow) {
    setEditing(c);
    setName(c.name);
    setDescription(c.description || "");
    setSortOrder(String(c.sortOrder));
    setParentId(c.parentId || "");
    setIsActive(c.isActive);
    setFeatured(c.featured);
    setOpen(true);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      id: editing?.id,
      name,
      description: description || null,
      sortOrder: Number(sortOrder),
      parentId: parentId || null,
      isActive,
      featured,
    };

    const res = await fetch("/api/admin/categories", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Save failed");
      return;
    }
    toast.success(editing ? "Updated successfully" : "Created successfully");
    setOpen(false);
    load();
  }

  async function toggleActive(c: CategoryRow) {
    const res = await fetch("/api/admin/categories", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: c.id, isActive: !c.isActive }),
    });
    if (res.ok) {
      toast.success("Status updated");
      load();
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/admin/categories?id=${deleteTarget.id}`, {
      method: "DELETE",
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Could not delete");
      return;
    }
    toast.success("Deleted");
    setDeleteTarget(null);
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={mode === "categories" ? "Service Categories" : "Subcategories"}
        description={
          mode === "categories"
            ? "Manage top-level marketplace categories, ordering, and homepage visibility."
            : "Manage child subcategories linked to parent service categories."
        }
        breadcrumbs={[
          { label: "Marketplace" },
          { label: mode === "categories" ? "Categories" : "Subcategories" },
        ]}
        actions={
          <Button size="sm" onClick={openCreate} className="gap-1.5">
            <Plus className="h-4 w-4" />
            {mode === "categories" ? "Add Category" : "Add Subcategory"}
          </Button>
        }
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading...</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No {mode} created yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Slug</TableHead>
                    {mode === "subcategories" && <TableHead>Parent Category</TableHead>}
                    <TableHead>Order</TableHead>
                    <TableHead>Services</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {c.slug}
                      </TableCell>
                      {mode === "subcategories" && (
                        <TableCell className="text-xs">{c.parent?.name || "—"}</TableCell>
                      )}
                      <TableCell className="text-xs">{c.sortOrder}</TableCell>
                      <TableCell className="text-xs">{c._count.services}</TableCell>
                      <TableCell>
                        <button type="button" onClick={() => toggleActive(c)}>
                          <Badge variant={c.isActive ? "default" : "secondary"}>
                            {c.isActive ? "Active" : "Inactive"}
                          </Badge>
                        </button>
                      </TableCell>
                      <TableCell className="text-right space-x-1">
                        <Button size="icon" variant="ghost" onClick={() => openEdit(c)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => setDeleteTarget(c)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit" : "Create"} {mode === "categories" ? "Category" : "Subcategory"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="cat-n">Name</Label>
              <Input id="cat-n" required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            {(mode === "subcategories" || editing?.parentId) && (
              <div className="space-y-1.5">
                <Label htmlFor="cat-p">Parent Category</Label>
                <select
                  id="cat-p"
                  required={mode === "subcategories"}
                  value={parentId}
                  onChange={(e) => setParentId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">None (Top-level)</option>
                  {topCategories.map((tc) => (
                    <option key={tc.id} value={tc.id}>
                      {tc.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="cat-d">Description</Label>
              <Textarea
                id="cat-d"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cat-o">Display Order</Label>
              <Input
                id="cat-o"
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
              />
            </div>
            <div className="flex gap-6">
              <div className="flex items-center gap-2">
                <Switch id="cat-act" checked={isActive} onCheckedChange={setIsActive} />
                <Label htmlFor="cat-act">Active</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch id="cat-feat" checked={featured} onCheckedChange={setFeatured} />
                <Label htmlFor="cat-feat">Featured</Label>
              </div>
            </div>
            <Button type="submit" className="w-full">
              {editing ? "Save Changes" : "Create"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Category"
        description={`Delete "${deleteTarget?.name}"? Categories with linked services or subcategories cannot be deleted.`}
        confirmLabel="Delete"
        onConfirm={confirmDelete}
      />
    </div>
  );
}

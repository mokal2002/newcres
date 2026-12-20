"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Trash2, ExternalLink, Loader2, Briefcase } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/format";
import { toast } from "sonner";

interface ServiceItem {
  id: string;
  title: string;
  slug: string;
  price: string | number;
  status: string;
  city: string | null;
  instantBooking: boolean;
  category: { id: string; name: string };
}

interface CategoryOption {
  id: string;
  name: string;
}

export function ServicesPanel({ userId, role }: { userId: string; role: string }) {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("75");
  const [categoryId, setCategoryId] = useState("");
  const [city, setCity] = useState("");
  const [instantBooking, setInstantBooking] = useState(true);

  async function loadData() {
    setLoading(true);
    try {
      const [sRes, cRes] = await Promise.all([
        fetch(role === "ADMIN" ? "/api/services?limit=50" : `/api/services?providerId=${userId}&limit=50`),
        fetch("/api/categories"),
      ]);
      const sData = await sRes.json();
      const cData = await cRes.json();
      setServices(sData.services || []);
      const cats = cData.categories || [];
      setCategories(cats);
      if (cats[0] && !categoryId) setCategoryId(cats[0].id);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [userId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          price: Number(price),
          categoryId,
          city,
          instantBooking,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to create service");
        return;
      }
      toast.success("Service published!");
      setTitle("");
      setDescription("");
      setOpen(false);
      loadData();
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/services/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Service deleted");
      loadData();
    } else {
      toast.error("Could not delete service");
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Briefcase className="h-5 w-5 text-primary" />
          {role === "ADMIN" ? "All Marketplace Services" : "My Services"}
        </CardTitle>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" className="gap-1.5">
              <Plus className="h-4 w-4" /> Add Service
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Create New Service</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="srv-title">Service Title</Label>
                <Input
                  id="srv-title"
                  required
                  placeholder="e.g. Deep Home Cleaning"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="srv-cat">Category</Label>
                  <select
                    id="srv-cat"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="srv-price">Price (GBP)</Label>
                  <Input
                    id="srv-price"
                    type="number"
                    min={1}
                    required
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="srv-city">City / Service Area</Label>
                <Input
                  id="srv-city"
                  placeholder="e.g. London, UK"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="srv-desc">Description</Label>
                <Textarea
                  id="srv-desc"
                  rows={4}
                  required
                  minLength={20}
                  placeholder="Describe what is included, your experience, and equipment provided..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <p className="text-sm font-medium">Instant Booking</p>
                  <p className="text-xs text-muted-foreground">
                    Allow customers to pay immediately without manual approval
                  </p>
                </div>
                <Switch checked={instantBooking} onCheckedChange={setInstantBooking} />
              </div>
              <Button type="submit" disabled={creating} className="w-full">
                {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Publish Service
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </CardHeader>

      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground py-8 text-center">Loading services...</p>
        ) : services.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            You haven&apos;t listed any services yet. Click &quot;Add Service&quot; to get started.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {services.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border p-4 flex items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold truncate">{s.title}</h3>
                    <Badge variant="secondary">{s.category.name}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {formatCurrency(s.price)} • {s.city || "Remote / Local"}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button variant="ghost" size="icon" asChild>
                    <Link href={`/services/${s.slug}`}>
                      <ExternalLink className="h-4 w-4" />
                    </Link>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive"
                    onClick={() => handleDelete(s.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

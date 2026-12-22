"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

export default function AdminEditServicePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("0");
  const [durationMinutes, setDurationMinutes] = useState("60");
  const [city, setCity] = useState("");
  const [status, setStatus] = useState("PUBLISHED");
  const [instantBooking, setInstantBooking] = useState(false);
  const [featured, setFeatured] = useState(false);

  useEffect(() => {
    fetch(`/api/admin/services/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.service) return;
        const s = d.service;
        setTitle(s.title);
        setDescription(s.description);
        setPrice(String(s.price));
        setDurationMinutes(String(s.durationMinutes));
        setCity(s.city || "");
        setStatus(s.status);
        setInstantBooking(Boolean(s.instantBooking));
        setFeatured(Boolean(s.featured));
      })
      .finally(() => setLoading(false));
  }, [id]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/services/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          price: Number(price),
          durationMinutes: Number(durationMinutes),
          city,
          status,
          instantBooking,
          featured,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error || "Update failed");
        return;
      }
      toast.success("Service updated");
      router.push(`/admin/services/${id}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Edit Service"
        description="Update service details, pricing, status, and visibility."
        breadcrumbs={[
          { label: "Marketplace" },
          { label: "Services", href: "/admin/services" },
          { label: "Edit" },
        ]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs max-w-3xl">
        <CardContent className="p-6">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading service...</p>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="es-title">Title</Label>
                <Input id="es-title" required value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="es-price">Price (INR)</Label>
                  <Input
                    id="es-price"
                    type="number"
                    min={1}
                    required
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="es-dur">Duration (mins)</Label>
                  <Input
                    id="es-dur"
                    type="number"
                    min={15}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="es-status">Status</Label>
                  <select
                    id="es-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="PUBLISHED">Published</option>
                    <option value="PENDING">Pending Approval</option>
                    <option value="DRAFT">Draft</option>
                    <option value="ARCHIVED">Archived</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="es-city">City</Label>
                <Input id="es-city" value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="es-desc">Description</Label>
                <Textarea
                  id="es-desc"
                  rows={5}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-6 pt-2">
                <div className="flex items-center gap-2">
                  <Switch checked={instantBooking} onCheckedChange={setInstantBooking} id="es-inst" />
                  <Label htmlFor="es-inst">Instant Booking</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch checked={featured} onCheckedChange={setFeatured} id="es-feat" />
                  <Label htmlFor="es-feat">Featured</Label>
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Save Changes"}
                </Button>
                <Button type="button" variant="outline" onClick={() => router.back()}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

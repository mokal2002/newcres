"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

export default function AdminAddServicePage() {
  const router = useRouter();
  const [providers, setProviders] = useState<{ id: string; name: string; businessName: string | null }[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("99");
  const [priceType, setPriceType] = useState("FIXED");
  const [durationMinutes, setDurationMinutes] = useState("60");
  const [providerId, setProviderId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [city, setCity] = useState("");
  const [status, setStatus] = useState("PUBLISHED");
  const [instantBooking, setInstantBooking] = useState(true);
  const [featured, setFeatured] = useState(false);

  useEffect(() => {
    fetch("/api/admin/services")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setProviders(d.providers || []);
        setCategories(d.categories || []);
        if (d.providers?.[0]) setProviderId(d.providers[0].id);
        if (d.categories?.[0]) setCategoryId(d.categories[0].id);
      });
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          price: Number(price),
          priceType,
          durationMinutes: Number(durationMinutes),
          providerId,
          categoryId,
          city: city || undefined,
          status,
          instantBooking,
          featured,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast.error(d.error || "Failed to create service");
        return;
      }
      toast.success("Service created");
      router.push("/admin/services");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Add Marketplace Service"
        description="Create and publish a new service on behalf of any verified provider."
        breadcrumbs={[
          { label: "Marketplace" },
          { label: "Services", href: "/admin/services" },
          { label: "Add Service" },
        ]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs max-w-3xl">
        <CardContent className="p-6">
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="s-title">Service Title</Label>
              <Input id="s-title" required value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="s-prov">Provider</Label>
                <select
                  id="s-prov"
                  value={providerId}
                  onChange={(e) => setProviderId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.businessName || p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-cat">Category</Label>
                <select
                  id="s-cat"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="s-price">Price (INR)</Label>
                <Input
                  id="s-price"
                  type="number"
                  min={1}
                  required
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-ptype">Pricing Type</Label>
                <select
                  id="s-ptype"
                  value={priceType}
                  onChange={(e) => setPriceType(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="FIXED">Fixed</option>
                  <option value="HOURLY">Hourly</option>
                  <option value="STARTING_FROM">Starting From</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-dur">Duration (mins)</Label>
                <Input
                  id="s-dur"
                  type="number"
                  min={15}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="s-city">City / Location</Label>
                <Input id="s-city" value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-status">Status</Label>
                <select
                  id="s-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="PUBLISHED">Published</option>
                  <option value="PENDING">Pending Approval</option>
                  <option value="DRAFT">Draft</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="s-desc">Description</Label>
              <Textarea
                id="s-desc"
                rows={4}
                required
                minLength={10}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap gap-6 pt-2">
              <div className="flex items-center gap-2">
                <Switch checked={instantBooking} onCheckedChange={setInstantBooking} id="s-inst" />
                <Label htmlFor="s-inst">Instant Booking</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch checked={featured} onCheckedChange={setFeatured} id="s-feat" />
                <Label htmlFor="s-feat">Featured on Homepage</Label>
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <Button type="submit" disabled={saving}>
                {saving ? "Creating..." : "Create Service"}
              </Button>
              <Button type="button" variant="outline" onClick={() => router.back()}>
                Cancel
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

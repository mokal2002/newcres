"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Trash2, ExternalLink, Loader2, Briefcase, Pencil, Upload } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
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
} from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/format";
import { toast } from "sonner";

interface ServiceItem {
  id: string;
  title: string;
  slug: string;
  description: string;
  price: string | number;
  priceType?: "FIXED" | "HOURLY" | "STARTING_FROM";
  durationMinutes?: number;
  status: string;
  address?: string | null;
  city: string | null;
  instantBooking: boolean;
  includes?: string[];
  gallery?: string[];
  servicePinCodes?: string[];
  inheritProviderPinCodes?: boolean;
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("75");
  const [priceType, setPriceType] = useState<"FIXED" | "HOURLY" | "STARTING_FROM">("FIXED");
  const [durationMinutes, setDurationMinutes] = useState("60");
  const [categoryId, setCategoryId] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [includesText, setIncludesText] = useState("");
  const [instantBooking, setInstantBooking] = useState(true);
  const [galleryUrl, setGalleryUrl] = useState("");
  const [pinCodesText, setPinCodesText] = useState("");
  const [inheritProviderPinCodes, setInheritProviderPinCodes] = useState(true);
  const [serviceStatus, setServiceStatus] = useState<"DRAFT" | "PUBLISHED">("PUBLISHED");
  const [entitlements, setEntitlements] = useState<{
    isVerifiedProvider: boolean;
    isExpiredOrInactive: boolean;
    usedServices: number;
    maxServices: number | null;
    remainingServices: number | null;
    atLimit: boolean;
    canCreateDraft: boolean;
    canPublish: boolean;
    restrictionReason: string | null;
    activeSubscription: {
      status: string;
      startsAt: string;
      endsAt: string;
      plan: { name: string; price: number; maxServices: number };
    } | null;
    latestSubscription: {
      status: string;
      startsAt: string;
      endsAt: string;
      planName: string;
      maxServices: number;
    } | null;
  } | null>(null);

  async function loadData() {
    setLoading(true);
    try {
      const [sRes, cRes, eRes] = await Promise.all([
        fetch("/api/services?scope=mine&limit=50"),
        fetch("/api/categories"),
        role === "PROVIDER" ? fetch("/api/provider/entitlements") : Promise.resolve(null),
      ]);
      const sData = await sRes.json();
      const cData = await cRes.json();
      setServices(sData.services || []);
      const cats = cData.categories || [];
      setCategories(cats);
      if (cats[0] && !categoryId) setCategoryId(cats[0].id);
      if (eRes && eRes.ok) {
        const eData = await eRes.json();
        setEntitlements(eData.entitlements || null);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [userId]);

  function openCreate() {
    setEditingId(null);
    setTitle("");
    setDescription("");
    setPrice("75");
    setPriceType("FIXED");
    setDurationMinutes("60");
    setAddress("");
    setCity("");
    setIncludesText("");
    setInstantBooking(true);
    setGalleryUrl("");
    setPinCodesText("");
    setInheritProviderPinCodes(true);
    setServiceStatus(entitlements?.isVerifiedProvider === false ? "DRAFT" : "PUBLISHED");
    if (categories[0]) setCategoryId(categories[0].id);
    setOpen(true);
  }

  function openEdit(s: ServiceItem) {
    setEditingId(s.id);
    setTitle(s.title);
    setDescription(s.description);
    setPrice(String(s.price));
    setPriceType(s.priceType || "FIXED");
    setDurationMinutes(String(s.durationMinutes || 60));
    setCategoryId(s.category.id);
    setAddress(s.address || "");
    setCity(s.city || "");
    setIncludesText((s.includes || []).join(", "));
    setInstantBooking(s.instantBooking);
    setGalleryUrl(s.gallery?.[0] || "");
    setPinCodesText((s.servicePinCodes || []).join(", "));
    setInheritProviderPinCodes(s.inheritProviderPinCodes !== false);
    setOpen(true);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", "services");
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Upload failed");
        return;
      }
      setGalleryUrl(data.file.url);
      toast.success("Image uploaded!");
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        title,
        description,
        price: Number(price),
        priceType,
        durationMinutes: Number(durationMinutes || 60),
        categoryId,
        address: address || undefined,
        city,
        instantBooking,
        includes: includesText
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        gallery: galleryUrl ? [galleryUrl] : [],
        servicePinCodes: pinCodesText
          .split(/[\s,;]+/)
          .map((x) => x.trim())
          .filter(Boolean),
        inheritProviderPinCodes,
        ...(!editingId ? { status: serviceStatus } : {}),
      };

      const res = await fetch(editingId ? `/api/services/${editingId}` : "/api/services", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to save service");
        return;
      }
      toast.success(editingId ? "Service updated!" : "Service published!");
      setOpen(false);
      loadData();
    } finally {
      setSaving(false);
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
    <Card className="rounded-2xl border-border/80 shadow-xs">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Briefcase className="h-5 w-5 text-primary" />
          {role === "ADMIN" || role === "SUPER_ADMIN" ? "All Marketplace Services" : "My Services"}
        </CardTitle>

        <Button size="sm" onClick={openCreate} className="gap-1.5">
          <Plus className="h-4 w-4" /> Add Service
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {role === "PROVIDER" && entitlements && (
          <div className="rounded-xl border border-border/80 bg-muted/30 p-3.5 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={entitlements.isVerifiedProvider ? "default" : "secondary"}>
                  {entitlements.isVerifiedProvider ? "Verified Provider" : "Verification Required to Publish"}
                </Badge>
                {entitlements.activeSubscription ? (
                  <Badge variant="outline" className="whitespace-normal text-left h-auto py-1 max-w-full">
                    Plan: {entitlements.activeSubscription.plan.name} ({formatCurrency(entitlements.activeSubscription.plan.price)}) •{" "}
                    {entitlements.usedServices}/{entitlements.maxServices} slots used ({entitlements.remainingServices} left) • Expires{" "}
                    {new Date(entitlements.activeSubscription.endsAt).toLocaleDateString()}
                  </Badge>
                ) : entitlements.latestSubscription ? (
                  <Badge variant="destructive" className="whitespace-normal text-left h-auto py-1 max-w-full">
                    Subscription {entitlements.latestSubscription.status} ({entitlements.latestSubscription.planName})
                  </Badge>
                ) : (
                  <Badge variant="outline">
                    Active Services: {entitlements.usedServices}
                  </Badge>
                )}
              </div>
              {!entitlements.isVerifiedProvider && (
                <Button size="sm" variant="outline" asChild className="h-7 text-xs">
                  <Link href="/dashboard?tab=profile">Submit KYC Verification</Link>
                </Button>
              )}
            </div>
            {entitlements.restrictionReason && (
              <p className="text-amber-600 dark:text-amber-400 font-medium">
                {entitlements.restrictionReason}
              </p>
            )}
          </div>
        )}
        {loading ? (
          <p className="text-sm text-muted-foreground py-8 text-center">Loading services...</p>
        ) : services.length === 0 ? (
          <EmptyStateCard
            icon={<Briefcase className="h-6 w-6" />}
            title="No services listed yet"
            description='Click "Add Service" to publish your first service listing on Crescent.'
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {services.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-border/80 bg-card p-4 flex items-center justify-between gap-4 hover:shadow-xs transition-all"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold truncate">{s.title}</h3>
                    <Badge variant="secondary">{s.category.name}</Badge>
                    <Badge variant={s.status === "PUBLISHED" ? "default" : "outline"} className="text-[10px]">
                      {s.status}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {formatCurrency(s.price)} • {s.city || "Remote / Local"}
                    {s.servicePinCodes?.length ? ` • PINs: ${s.servicePinCodes.join(", ")}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      const nextStatus = s.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
                      const r = await fetch(`/api/services/${s.id}`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ status: nextStatus }),
                      });
                      if (r.ok) {
                        toast.success(`Service ${nextStatus === "PUBLISHED" ? "published" : "unpublished"}`);
                        loadData();
                      }
                    }}
                  >
                    {s.status === "PUBLISHED" ? "Unpublish" : "Publish"}
                  </Button>
                  <Button variant="ghost" size="icon" asChild>
                    <Link href={`/services/${s.slug}`}>
                      <ExternalLink className="h-4 w-4" />
                    </Link>
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => openEdit(s)}>
                    <Pencil className="h-4 w-4" />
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

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingId ? "Edit Service" : "Create New Service"}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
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
                  <Label htmlFor="srv-price">Price (INR)</Label>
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
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="srv-ptype">Pricing Type</Label>
                  <select
                    id="srv-ptype"
                    value={priceType}
                    onChange={(e) => setPriceType(e.target.value as "FIXED" | "HOURLY" | "STARTING_FROM")}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  >
                    <option value="FIXED">Fixed</option>
                    <option value="HOURLY">Hourly</option>
                    <option value="STARTING_FROM">Starting From</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="srv-dur">Duration (mins)</Label>
                  <Input
                    id="srv-dur"
                    type="number"
                    min={15}
                    step={15}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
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
                  <Label htmlFor="srv-addr">Address (optional)</Label>
                  <Input
                    id="srv-addr"
                    placeholder="Street / neighborhood"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="srv-inc">What&apos;s Included (comma-separated)</Label>
                <Input
                  id="srv-inc"
                  placeholder="Eco supplies, Post-clean check"
                  value={includesText}
                  onChange={(e) => setIncludesText(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="srv-img">Cover Image</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="srv-img"
                    placeholder="/uploads/services/... or image URL"
                    value={galleryUrl}
                    onChange={(e) => setGalleryUrl(e.target.value)}
                  />
                  <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs font-medium hover:bg-muted shrink-0">
                    <Upload className="h-3.5 w-3.5" />
                    {uploading ? "..." : "Upload"}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleFileUpload}
                    />
                  </label>
                </div>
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
              <div className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">Inherit Provider PIN Codes</p>
                    <p className="text-xs text-muted-foreground">
                      Also serve PIN codes configured on your provider profile
                    </p>
                  </div>
                  <Switch checked={inheritProviderPinCodes} onCheckedChange={setInheritProviderPinCodes} />
                </div>
                <div className="space-y-1.5 pt-2">
                  <Label htmlFor="srv-pins">Service-Specific Indian PIN Codes (optional, comma-separated)</Label>
                  <Input
                    id="srv-pins"
                    placeholder="e.g. 400001, 400002"
                    value={pinCodesText}
                    onChange={(e) => setPinCodesText(e.target.value)}
                  />
                </div>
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
              <Button type="submit" disabled={saving || uploading} className="w-full">
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editingId ? "Save Changes" : "Publish Service"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

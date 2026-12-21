"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

export default function AdminServiceSettingsPage() {
  const [requireServiceApproval, setRequireServiceApproval] = useState(false);
  const [requireEditApproval, setRequireEditApproval] = useState(false);
  const [minPrice, setMinPrice] = useState("10");
  const [maxPrice, setMaxPrice] = useState("5000");
  const [maxImages, setMaxImages] = useState("6");
  const [maxImageMb, setMaxImageMb] = useState("5");
  const [minDuration, setMinDuration] = useState("30");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/admin/overview")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const s = d?.settings?.serviceSettings;
        if (!s) return;
        if (typeof s.requireServiceApproval === "boolean") setRequireServiceApproval(s.requireServiceApproval);
        if (typeof s.requireEditApproval === "boolean") setRequireEditApproval(s.requireEditApproval);
        if (s.minPrice !== undefined) setMinPrice(String(s.minPrice));
        if (s.maxPrice !== undefined) setMaxPrice(String(s.maxPrice));
        if (s.maxImages !== undefined) setMaxImages(String(s.maxImages));
        if (s.maxImageMb !== undefined) setMaxImageMb(String(s.maxImageMb));
        if (s.minDuration !== undefined) setMinDuration(String(s.minDuration));
      });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (Number(minPrice) >= Number(maxPrice)) {
      toast.error("Minimum price must be less than maximum price");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: "serviceSettings",
          value: {
            requireServiceApproval,
            requireEditApproval,
            minPrice: Number(minPrice),
            maxPrice: Number(maxPrice),
            maxImages: Number(maxImages),
            maxImageMb: Number(maxImageMb),
            minDuration: Number(minDuration),
          },
        }),
      });
      if (!res.ok) {
        toast.error("Failed to save service settings");
        return;
      }
      toast.success("Service rules saved to PostgreSQL");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Service Settings"
        description="Configure listing approval rules, pricing bounds, image limits, and booking durations."
        breadcrumbs={[{ label: "Marketplace" }, { label: "Service Settings" }]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs max-w-2xl">
        <CardContent className="p-6">
          <form onSubmit={save} className="space-y-5">
            <div className="flex items-center justify-between gap-4 border-b border-border/60 pb-4">
              <div>
                <Label className="text-sm font-semibold">Require Admin Approval for New Services</Label>
                <p className="text-xs text-muted-foreground">
                  New provider listings enter PENDING queue until approved.
                </p>
              </div>
              <Switch checked={requireServiceApproval} onCheckedChange={setRequireServiceApproval} />
            </div>

            <div className="flex items-center justify-between gap-4 border-b border-border/60 pb-4">
              <div>
                <Label className="text-sm font-semibold">Require Approval on Service Edits</Label>
                <p className="text-xs text-muted-foreground">
                  Edited listings require admin review before re-publishing.
                </p>
              </div>
              <Switch checked={requireEditApproval} onCheckedChange={setRequireEditApproval} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="min-p">Minimum Price (GBP)</Label>
                <Input id="min-p" type="number" min={1} value={minPrice} onChange={(e) => setMinPrice(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="max-p">Maximum Price (GBP)</Label>
                <Input id="max-p" type="number" min={1} value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="max-img">Max Images per Listing</Label>
                <Input id="max-img" type="number" min={1} max={20} value={maxImages} onChange={(e) => setMaxImages(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="max-mb">Max Image Size (MB)</Label>
                <Input id="max-mb" type="number" min={1} max={25} value={maxImageMb} onChange={(e) => setMaxImageMb(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="min-dur">Min Booking Duration (mins)</Label>
                <Input id="min-dur" type="number" min={15} step={15} value={minDuration} onChange={(e) => setMinDuration(e.target.value)} />
              </div>
            </div>

            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Service Settings"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

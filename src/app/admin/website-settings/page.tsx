"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function AdminWebsiteSettingsPage() {
  const [siteName, setSiteName] = useState("Crescent");
  const [heroTitle, setHeroTitle] = useState("Connect with Nearby Top-rated Professional");
  const [heroSubtitle, setHeroSubtitle] = useState("We can connect you to the right Service, first time and every time.");
  const [supportEmail, setSupportEmail] = useState("support@crescent.com");
  const [supportPhone, setSupportPhone] = useState("(888) 888-8888");
  const [commissionRate, setCommissionRate] = useState("10");
  const [initialCommissionRate, setInitialCommissionRate] = useState("10");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/admin/overview")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.settings) return;
        if (d.settings.heroTitle?.text) setHeroTitle(d.settings.heroTitle.text);
        if (d.settings.heroSubtitle?.text) setHeroSubtitle(d.settings.heroSubtitle.text);
        if (d.settings.commissionRate?.rate !== undefined) {
          const rateStr = String(d.settings.commissionRate.rate);
          setCommissionRate(rateStr);
          setInitialCommissionRate(rateStr);
        }
        if (d.settings.websiteSettings?.siteName) setSiteName(d.settings.websiteSettings.siteName);
        if (d.settings.websiteSettings?.supportEmail) setSupportEmail(d.settings.websiteSettings.supportEmail);
        if (d.settings.websiteSettings?.supportPhone) setSupportPhone(d.settings.websiteSettings.supportPhone);
      });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        heroTitle: { text: heroTitle },
        heroSubtitle: { text: heroSubtitle },
        websiteSettings: { siteName, supportEmail, supportPhone },
      };
      if (commissionRate !== initialCommissionRate) {
        payload.commissionRate = { rate: Number(commissionRate) };
      }
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error || "Failed to save website settings");
        return;
      }
      setInitialCommissionRate(commissionRate);
      toast.success("Website settings saved to PostgreSQL");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Website Settings"
        description="Configure Crescent brand identity, homepage hero copy, commission rate, and support details."
        breadcrumbs={[{ label: "Website & System" }, { label: "Website Settings" }]}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs max-w-2xl">
        <CardContent className="p-6">
          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5"><Label>Brand Name</Label><Input value={siteName} onChange={(e) => setSiteName(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Platform Commission (%)</Label><Input type="number" min={0} max={50} step="0.5" value={commissionRate} onChange={(e) => setCommissionRate(e.target.value)} /></div>
            </div>
            <div className="space-y-1.5"><Label>Homepage Hero Headline</Label><Input value={heroTitle} onChange={(e) => setHeroTitle(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Homepage Hero Subtitle</Label><Input value={heroSubtitle} onChange={(e) => setHeroSubtitle(e.target.value)} /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5"><Label>Support Email</Label><Input value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Support Phone</Label><Input value={supportPhone} onChange={(e) => setSupportPhone(e.target.value)} /></div>
            </div>
            <Button type="submit" disabled={saving}>{saving ? "Saving..." : "Save Website Settings"}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

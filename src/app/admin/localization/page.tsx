"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function AdminLocalizationPage() {
  const [defaultCountry, setDefaultCountry] = useState("United Kingdom");
  const [currencyCode, setCurrencyCode] = useState("GBP");
  const [currencySymbol, setCurrencySymbol] = useState("£");
  const [timezone, setTimezone] = useState("Europe/London");
  const [dateFormat, setDateFormat] = useState("DD MMM YYYY");

  useEffect(() => {
    fetch("/api/admin/overview")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const l = d?.settings?.localization;
        if (!l) return;
        if (l.defaultCountry) setDefaultCountry(l.defaultCountry);
        if (l.currencyCode) setCurrencyCode(l.currencyCode);
        if (l.currencySymbol) setCurrencySymbol(l.currencySymbol);
        if (l.timezone) setTimezone(l.timezone);
        if (l.dateFormat) setDateFormat(l.dateFormat);
      });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key: "localization",
        value: { defaultCountry, currencyCode, currencySymbol, timezone, dateFormat },
      }),
    });
    if (res.ok) toast.success("Localization settings saved");
    else toast.error("Save failed");
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Localization & Currency"
        description="Configure default country, display currency, timezone, and date formatting."
        breadcrumbs={[{ label: "Locations & Locale" }, { label: "Localization" }]}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs max-w-2xl">
        <CardContent className="p-6">
          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5"><Label>Default Country</Label><Input value={defaultCountry} onChange={(e) => setDefaultCountry(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Timezone</Label><Input value={timezone} onChange={(e) => setTimezone(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Display Currency Code</Label><Input value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Currency Symbol</Label><Input value={currencySymbol} onChange={(e) => setCurrencySymbol(e.target.value)} /></div>
            </div>
            <div className="space-y-1.5"><Label>Date Format</Label><Input value={dateFormat} onChange={(e) => setDateFormat(e.target.value)} /></div>
            <Button type="submit">Save Localization</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

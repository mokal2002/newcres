"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

export default function AdminPayoutSettingsPage() {
  const [minPayoutAmount, setMinPayoutAmount] = useState("25");
  const [payoutSchedule, setPayoutSchedule] = useState("WEEKLY");
  const [bankTransferEnabled, setBankTransferEnabled] = useState(true);
  const [stripeConnectEnabled, setStripeConnectEnabled] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/admin/overview")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const ps = d?.settings?.payoutSettings;
        if (!ps) return;
        if (ps.minPayoutAmount !== undefined) setMinPayoutAmount(String(ps.minPayoutAmount));
        if (ps.payoutSchedule) setPayoutSchedule(ps.payoutSchedule);
        if (typeof ps.bankTransferEnabled === "boolean") setBankTransferEnabled(ps.bankTransferEnabled);
        if (typeof ps.stripeConnectEnabled === "boolean") setStripeConnectEnabled(ps.stripeConnectEnabled);
      });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: "payoutSettings",
          value: {
            minPayoutAmount: Number(minPayoutAmount),
            payoutSchedule,
            bankTransferEnabled,
            stripeConnectEnabled,
          },
        }),
      });
      if (res.ok) toast.success("Payout settings saved");
      else toast.error("Failed to save payout settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Payout Settings"
        description="Configure minimum withdrawal amounts, payout cadence, and supported payout methods."
        breadcrumbs={[{ label: "Finance & Reports" }, { label: "Payout Settings" }]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs max-w-2xl">
        <CardContent className="p-6">
          <form onSubmit={save} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="min-po">Minimum Payout Amount (GBP)</Label>
                <Input
                  id="min-po"
                  type="number"
                  min={1}
                  value={minPayoutAmount}
                  onChange={(e) => setMinPayoutAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sched">Payout Schedule</Label>
                <select
                  id="sched"
                  value={payoutSchedule}
                  onChange={(e) => setPayoutSchedule(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="MANUAL">Manual / On-Demand</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="BIWEEKLY">Bi-Weekly</option>
                  <option value="MONTHLY">Monthly</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-border/60 pt-4">
              <div>
                <Label className="text-sm font-semibold">Bank Transfer Payouts</Label>
                <p className="text-xs text-muted-foreground">Allow providers to request BACS/IBAN transfers.</p>
              </div>
              <Switch checked={bankTransferEnabled} onCheckedChange={setBankTransferEnabled} />
            </div>

            <div className="flex items-center justify-between border-t border-border/60 pt-4">
              <div>
                <Label className="text-sm font-semibold">Stripe Connect Payouts</Label>
                <p className="text-xs text-muted-foreground">Requires configured Stripe Connect credentials.</p>
              </div>
              <Switch checked={stripeConnectEnabled} onCheckedChange={setStripeConnectEnabled} />
            </div>

            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Payout Settings"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

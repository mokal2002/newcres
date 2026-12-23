"use client";

import { useEffect, useState } from "react";
import { Plus, Crown } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/format";
import { toast } from "sonner";

interface PlanRow {
  id: string;
  name: string;
  price: string | number;
  durationDays: number;
  maxServices: number;
  isActive: boolean;
  _count: { subscriptions: number };
}

export default function AdminMembershipsPage() {
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [providers, setProviders] = useState<{ id: string; name: string; businessName: string | null }[]>([]);
  const [open, setOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("29");
  const [durationDays, setDurationDays] = useState("30");
  const [maxServices, setMaxServices] = useState("20");
  const [assignProviderId, setAssignProviderId] = useState("");
  const [assignPlanId, setAssignPlanId] = useState("");

  async function load() {
    const res = await fetch("/api/admin/memberships?kind=plans");
    if (res.ok) {
      const d = await res.json();
      setPlans(d.plans || []);
      setProviders(d.providers || []);
      if (d.providers?.[0]) setAssignProviderId(d.providers[0].id);
      if (d.plans?.[0]) setAssignPlanId(d.plans[0].id);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function createPlan(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/memberships", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "plan", name, price: Number(price), durationDays: Number(durationDays), maxServices: Number(maxServices) }),
    });
    if (res.ok) {
      toast.success("Membership plan created");
      setOpen(false);
      setName("");
      load();
    } else toast.error("Failed to create plan");
  }

  async function assignPlan(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/memberships", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "assign", providerId: assignProviderId, planId: assignPlanId }),
    });
    if (res.ok) {
      toast.success("Subscription assigned");
      setAssignOpen(false);
      load();
    } else toast.error("Assignment failed");
  }

  async function toggle(id: string, isActive: boolean) {
    await fetch("/api/admin/memberships", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "plan", id, isActive: !isActive }),
    });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Membership Plans"
        description="Define provider subscription tiers, service limits, and assign plans manually."
        breadcrumbs={[{ label: "Membership" }, { label: "Plans" }]}
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => setAssignOpen(true)}>
              Assign to Provider
            </Button>
            <Button size="sm" onClick={() => setOpen(true)} className="gap-1.5">
              <Plus className="h-4 w-4" /> Add Plan
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {plans.map((p) => (
          <Card key={p.id} className="rounded-2xl border-border/80 shadow-xs">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <Crown className="h-4 w-4 text-primary" /> {p.name}
              </CardTitle>
              <Badge variant={p.isActive ? "default" : "secondary"}>{p.isActive ? "Active" : "Inactive"}</Badge>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-2xl font-bold">{formatCurrency(p.price)}</p>
              <p className="text-xs text-muted-foreground">
                {p.durationDays} days • Up to {p.maxServices} services • {p._count.subscriptions} subscribers
              </p>
              <Button size="sm" variant="outline" onClick={() => toggle(p.id, p.isActive)}>
                {p.isActive ? "Deactivate" : "Activate"}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create Membership Plan</DialogTitle></DialogHeader>
          <form onSubmit={createPlan} className="space-y-4">
            <div className="space-y-1.5"><Label>Plan Name</Label><Input required value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5"><Label>Price</Label><Input type="number" min={0} required value={price} onChange={(e) => setPrice(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Days</Label><Input type="number" min={1} required value={durationDays} onChange={(e) => setDurationDays(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Max Svcs</Label><Input type="number" min={1} required value={maxServices} onChange={(e) => setMaxServices(e.target.value)} /></div>
            </div>
            <Button type="submit" className="w-full">Create Plan</Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Assign Plan to Provider</DialogTitle></DialogHeader>
          <form onSubmit={assignPlan} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Provider</Label>
              <select value={assignProviderId} onChange={(e) => setAssignProviderId(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                {providers.map((pr) => <option key={pr.id} value={pr.id}>{pr.businessName || pr.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Plan</Label>
              <select value={assignPlanId} onChange={(e) => setAssignPlanId(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                {plans.map((pl) => <option key={pl.id} value={pl.id}>{pl.name} ({formatCurrency(pl.price)})</option>)}
              </select>
            </div>
            <Button type="submit" className="w-full">Assign Subscription</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

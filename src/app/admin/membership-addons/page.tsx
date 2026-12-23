"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency } from "@/lib/format";
import { toast } from "sonner";

interface AddonRow {
  id: string;
  name: string;
  description: string | null;
  price: string | number;
  durationDays: number;
  isActive: boolean;
}

export default function AdminMembershipAddonsPage() {
  const [addons, setAddons] = useState<AddonRow[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("15");
  const [durationDays, setDurationDays] = useState("30");

  async function load() {
    const res = await fetch("/api/admin/memberships?kind=addons");
    if (res.ok) setAddons((await res.json()).addons || []);
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/memberships", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "addon", name, price: Number(price), durationDays: Number(durationDays) }),
    });
    if (res.ok) {
      toast.success("Add-on created");
      setOpen(false);
      setName("");
      load();
    }
  }

  async function toggle(id: string, isActive: boolean) {
    await fetch("/api/admin/memberships", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "addon", id, isActive: !isActive }),
    });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Membership Add-ons"
        description="Optional promotional boosts and add-on packages for providers."
        breadcrumbs={[{ label: "Membership" }, { label: "Add-ons" }]}
        actions={<Button size="sm" onClick={() => setOpen(true)} className="gap-1.5"><Plus className="h-4 w-4" /> Add Add-on</Button>}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Price</TableHead><TableHead>Duration</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {addons.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium text-sm">{a.name}</TableCell>
                  <TableCell className="text-xs font-semibold">{formatCurrency(a.price)}</TableCell>
                  <TableCell className="text-xs">{a.durationDays} days</TableCell>
                  <TableCell><Badge variant={a.isActive ? "default" : "secondary"}>{a.isActive ? "Active" : "Inactive"}</Badge></TableCell>
                  <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => toggle(a.id, a.isActive)}>{a.isActive ? "Disable" : "Enable"}</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create Membership Add-on</DialogTitle></DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-1.5"><Label>Name</Label><Input required value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Price</Label><Input type="number" min={1} required value={price} onChange={(e) => setPrice(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Days</Label><Input type="number" min={1} required value={durationDays} onChange={(e) => setDurationDays(e.target.value)} /></div>
            </div>
            <Button type="submit" className="w-full">Create</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

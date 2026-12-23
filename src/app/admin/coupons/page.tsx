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

interface CouponRow {
  id: string;
  code: string;
  discountType: string;
  discountValue: string | number;
  minBookingAmount: string | number;
  usageLimit: number;
  usedCount: number;
  isActive: boolean;
}

export default function AdminCouponsPage() {
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState("PERCENT");
  const [discountValue, setDiscountValue] = useState("15");
  const [minBookingAmount, setMinBookingAmount] = useState("50");
  const [usageLimit, setUsageLimit] = useState("100");

  async function load() {
    const res = await fetch("/api/admin/marketing?kind=coupons");
    if (res.ok) setCoupons((await res.json()).coupons || []);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/marketing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "coupon", code, discountType, discountValue: Number(discountValue), minBookingAmount: Number(minBookingAmount), usageLimit: Number(usageLimit) }),
    });
    if (res.ok) { toast.success("Coupon created"); setOpen(false); setCode(""); load(); }
    else toast.error("Failed to create coupon");
  }

  async function toggle(id: string, isActive: boolean) {
    await fetch("/api/admin/marketing", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "coupon", id, isActive: !isActive }),
    });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Promo Coupons"
        description="Create percentage or fixed-amount promo codes with usage and minimum-order limits."
        breadcrumbs={[{ label: "Marketing" }, { label: "Coupons" }]}
        actions={<Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1" /> Add Coupon</Button>}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          <Table>
            <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Discount</TableHead><TableHead>Min Booking</TableHead><TableHead>Usage</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {coupons.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-mono font-bold text-xs">{c.code}</TableCell>
                  <TableCell className="text-xs">{c.discountType === "PERCENT" ? `${c.discountValue}%` : formatCurrency(c.discountValue)}</TableCell>
                  <TableCell className="text-xs">{formatCurrency(c.minBookingAmount)}</TableCell>
                  <TableCell className="text-xs">{c.usedCount} / {c.usageLimit}</TableCell>
                  <TableCell><Badge variant={c.isActive ? "default" : "secondary"}>{c.isActive ? "Active" : "Inactive"}</Badge></TableCell>
                  <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => toggle(c.id, c.isActive)}>{c.isActive ? "Disable" : "Enable"}</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create Coupon</DialogTitle></DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-1.5"><Label>Code</Label><Input required placeholder="WELCOME15" value={code} onChange={(e) => setCode(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <select value={discountType} onChange={(e) => setDiscountType(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="PERCENT">Percentage (%)</option>
                  <option value="FIXED">Fixed Amount</option>
                </select>
              </div>
              <div className="space-y-1.5"><Label>Value</Label><Input type="number" min={1} required value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Min Booking</Label><Input type="number" min={0} value={minBookingAmount} onChange={(e) => setMinBookingAmount(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Usage Limit</Label><Input type="number" min={1} value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} /></div>
            </div>
            <Button type="submit" className="w-full">Create Coupon</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

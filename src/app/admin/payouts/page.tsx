"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency, formatDate } from "@/lib/format";
import { toast } from "sonner";

interface PayoutRow {
  id: string;
  amount: string | number;
  status: string;
  method: string;
  reference: string | null;
  createdAt: string;
  provider: { name: string; email: string; businessName: string | null };
}

export default function AdminPayoutsPage() {
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [payTarget, setPayTarget] = useState<PayoutRow | null>(null);
  const [reference, setReference] = useState("");

  async function load(targetPage = page) {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/finance?view=payouts&page=${targetPage}`);
      if (res.ok) {
        const d = await res.json();
        setPayouts(d.payouts || []);
        setTotalPages(d.totalPages || 1);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function processPayout(payoutId: string, status: "PAID" | "REJECTED", ref?: string) {
    const res = await fetch("/api/admin/finance", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payoutId, status, reference: ref }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Failed to update payout");
      return;
    }
    toast.success(`Payout marked ${status}`);
    setPayTarget(null);
    setReference("");
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Payout Requests"
        description="Verify bank transfer / payout execution references before marking provider payouts PAID."
        breadcrumbs={[{ label: "Finance & Reports" }, { label: "Payout Requests" }]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading payouts...</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Provider</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payouts.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="text-xs font-medium">
                        {p.provider.businessName || p.provider.name}
                      </TableCell>
                      <TableCell className="text-xs">{p.method.replaceAll("_", " ")}</TableCell>
                      <TableCell className="text-xs font-semibold">{formatCurrency(p.amount)}</TableCell>
                      <TableCell className="font-mono text-xs">{p.reference || "—"}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{p.status}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">{formatDate(p.createdAt)}</TableCell>
                      <TableCell className="text-right space-x-1">
                        {p.status === "PENDING" && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setPayTarget(p)}
                              className="gap-1"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-success" /> Mark Paid
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive"
                              onClick={() => processPayout(p.id, "REJECTED")}
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {totalPages > 1 && (
                <div className="flex items-center justify-end gap-2 mt-4">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => {
                      const next = Math.max(1, page - 1);
                      setPage(next);
                      void load(next);
                    }}
                  >
                    Previous
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Page {page} of {totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page >= totalPages}
                    onClick={() => {
                      const next = Math.min(totalPages, page + 1);
                      setPage(next);
                      void load(next);
                    }}
                  >
                    Next
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(payTarget)} onOpenChange={(o) => !o && setPayTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Executed Payout</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (payTarget) processPayout(payTarget.id, "PAID", reference);
            }}
            className="space-y-4"
          >
            <p className="text-xs text-muted-foreground">
              Enter the bank transfer / Stripe Connect reference for{" "}
              <strong>{payTarget ? formatCurrency(payTarget.amount) : ""}</strong>.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="p-ref">Transfer Reference *</Label>
              <Input
                id="p-ref"
                required
                placeholder="e.g. BACS-2026-88412"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full">
              Confirm &amp; Mark Paid
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

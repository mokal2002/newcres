"use client";

import { useEffect, useState } from "react";
import { RotateCcw, CheckCircle2, XCircle } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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

interface RefundRow {
  id: string;
  bookingId: string;
  amount: string | number;
  reason: string;
  status: string;
  createdAt: string;
  user: { name: string; email: string };
}

export default function AdminRefundsPage() {
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionTarget, setActionTarget] = useState<{
    id: string;
    status: "PROCESSED" | "REJECTED";
  } | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/refunds");
      if (res.ok) {
        const d = await res.json();
        setRefunds(d.refunds || []);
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

  async function confirmAction() {
    if (!actionTarget) return;
    const res = await fetch("/api/admin/refunds", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: actionTarget.id,
        status: actionTarget.status,
        creditToWallet: actionTarget.status === "PROCESSED",
      }),
    });
    if (res.ok) {
      toast.success(`Refund ${actionTarget.status.toLowerCase()}`);
      setActionTarget(null);
      load();
    } else {
      toast.error("Failed to process refund");
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Refund Requests"
        description="Review, approve, reject, and credit customer refunds with full wallet ledger & audit trails."
        breadcrumbs={[{ label: "Bookings & Safety" }, { label: "Refund Requests" }]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading refunds...</p>
          ) : refunds.length === 0 ? (
            <EmptyStateCard
              icon={<RotateCcw className="h-6 w-6" />}
              title="No refund requests"
              description="Customer refund requests and dispute claims will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Customer</TableHead>
                    <TableHead>Booking ID</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {refunds.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs font-medium">{r.user.name}</TableCell>
                      <TableCell className="font-mono text-xs">{r.bookingId.slice(0, 10)}...</TableCell>
                      <TableCell className="font-semibold text-xs">{formatCurrency(r.amount)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                        {r.reason}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{r.status}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">{formatDate(r.createdAt)}</TableCell>
                      <TableCell className="text-right space-x-1">
                        {r.status === "PENDING" && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              className="gap-1"
                              onClick={() => setActionTarget({ id: r.id, status: "PROCESSED" })}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-success" /> Process Refund
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive gap-1"
                              onClick={() => setActionTarget({ id: r.id, status: "REJECTED" })}
                            >
                              <XCircle className="h-3.5 w-3.5" /> Reject
                            </Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(actionTarget)}
        onOpenChange={(o) => !o && setActionTarget(null)}
        title={actionTarget?.status === "PROCESSED" ? "Process Refund" : "Reject Refund"}
        description={
          actionTarget?.status === "PROCESSED"
            ? "This will mark the booking refunded and credit the amount to the customer's wallet ledger."
            : "Reject this refund request?"
        }
        destructive={actionTarget?.status === "REJECTED"}
        confirmLabel={actionTarget?.status === "PROCESSED" ? "Process Refund" : "Reject"}
        onConfirm={confirmAction}
      />
    </div>
  );
}

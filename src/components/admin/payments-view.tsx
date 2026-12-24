"use client";

import { useEffect, useState } from "react";
import { Download, CheckCircle2, XCircle } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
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

interface PaymentRow {
  id: string;
  amount: string | number;
  currency: string;
  status: string;
  method: string;
  externalId: string | null;
  createdAt: string;
  user: { name: string; email: string };
  booking: { bookingNumber: string; service: { title: string } };
}

export function PaymentsView({
  view,
  title,
  description,
  allowVerify = false,
}: {
  view: "transactions" | "bank-transfers" | "cod";
  title: string;
  description: string;
  allowVerify?: boolean;
}) {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  async function load(targetPage = page) {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/finance?view=${view}&page=${targetPage}`);
      if (res.ok) {
        const d = await res.json();
        setPayments(d.payments || []);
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
  }, [view]);

  async function verify(paymentId: string, status: "PAID" | "FAILED") {
    const res = await fetch("/api/admin/finance", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentId, status }),
    });
    if (res.ok) {
      toast.success(`Payment marked ${status}`);
      load();
    } else {
      toast.error("Verification failed");
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={title}
        description={description}
        breadcrumbs={[{ label: "Finance & Reports" }, { label: title }]}
        actions={
          <Button variant="outline" size="sm" asChild className="gap-1.5">
            <a href={`/api/admin/finance?view=${view}&export=csv`}>
              <Download className="h-4 w-4" /> Export CSV
            </a>
          </Button>
        }
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading records...</p>
          ) : payments.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No records found.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Booking #</TableHead>
                    <TableHead>Service</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Date</TableHead>
                    {allowVerify && <TableHead className="text-right">Action</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-mono text-xs">{p.booking.bookingNumber}</TableCell>
                      <TableCell className="text-xs max-w-[180px] truncate">
                        {p.booking.service.title}
                      </TableCell>
                      <TableCell className="text-xs">{p.user.name}</TableCell>
                      <TableCell className="text-xs">{p.method}</TableCell>
                      <TableCell className="text-xs font-semibold">{formatCurrency(p.amount)}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{p.status}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(p.createdAt)}
                      </TableCell>
                      {allowVerify && (
                        <TableCell className="text-right space-x-1">
                          {p.status === "PENDING" && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => verify(p.id, "PAID")}>
                                <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-success" /> Verify Paid
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => verify(p.id, "FAILED")}>
                                <XCircle className="h-3.5 w-3.5 text-destructive" />
                              </Button>
                            </>
                          )}
                        </TableCell>
                      )}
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
    </div>
  );
}

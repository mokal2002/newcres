"use client";

import { useEffect, useState } from "react";
import { Download, Eye, Search } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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

interface AdminBookingRow {
  id: string;
  bookingNumber: string;
  status: string;
  paymentStatus: string;
  startDate: string;
  timeSlot: string | null;
  totalPrice: string | number;
  platformFee: string | number;
  providerEarnings: string | number;
  notes: string | null;
  cancellationReason: string | null;
  createdAt: string;
  service: { id: string; title: string; slug: string };
  customer: { id: string; name: string; email: string };
  provider: {
    id: string;
    name: string;
    businessName: string | null;
    staffMembers?: { id: string; name: string; role: string }[];
  };
  staff?: { id: string; name: string; role: string } | null;
}

export default function AdminBookingsPage() {
  const [bookings, setBookings] = useState<AdminBookingRow[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<AdminBookingRow | null>(null);

  async function load() {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ page: String(page) });
      if (q.trim()) sp.set("q", q.trim());
      if (status) sp.set("status", status);
      if (paymentStatus) sp.set("paymentStatus", paymentStatus);
      const res = await fetch(`/api/admin/bookings?${sp.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setBookings(d.bookings || []);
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
  }, [page, status, paymentStatus]);

  async function updateStatus(bookingId: string, nextStatus: string) {
    const res = await fetch("/api/admin/bookings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookingId, status: nextStatus }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Failed to update booking");
      return;
    }
    toast.success(`Booking updated to ${nextStatus}`);
    setDetail(null);
    load();
  }

  async function assignStaff(bookingId: string, staffId: string) {
    const res = await fetch("/api/admin/bookings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookingId, staffId: staffId || null }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Failed to assign staff");
      return;
    }
    toast.success(staffId ? "Staff assigned to booking" : "Staff unassigned");
    setDetail(null);
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="All Marketplace Bookings"
        description="Inspect bookings, payment statuses, invoices, and enforce safe status transitions."
        breadcrumbs={[{ label: "Bookings & Safety" }, { label: "All Bookings" }]}
        actions={
          <Button variant="outline" size="sm" asChild className="gap-1.5">
            <a href="/api/admin/bookings?export=csv">
              <Download className="h-4 w-4" /> Export CSV
            </a>
          </Button>
        }
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                load();
              }}
              className="flex-1 flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search booking #, service, customer, or provider..."
                  className="pl-9"
                />
              </div>
              <Button type="submit" variant="secondary">
                Search
              </Button>
            </form>

            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">All Booking Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="PAY_TO_CONFIRM">Pay to Confirm</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>

            <select
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">All Payment Statuses</option>
              <option value="PAID">Paid</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PENDING">Pending</option>
              <option value="REFUNDED">Refunded</option>
            </select>
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading bookings...</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Booking #</TableHead>
                    <TableHead>Service</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead>Schedule</TableHead>
                    <TableHead>Total</TableHead>
                    <TableHead>Payment</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bookings.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell className="font-mono text-xs">{b.bookingNumber}</TableCell>
                      <TableCell className="text-xs font-medium max-w-[160px] truncate">
                        {b.service.title}
                      </TableCell>
                      <TableCell className="text-xs">{b.customer.name}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {b.provider.businessName || b.provider.name}
                      </TableCell>
                      <TableCell className="text-xs">
                        {formatDate(b.startDate)} {b.timeSlot || ""}
                      </TableCell>
                      <TableCell className="text-xs font-semibold">
                        {formatCurrency(b.totalPrice)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {b.paymentStatus}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-[10px]">
                          {b.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="icon" variant="ghost" onClick={() => setDetail(b)}>
                          <Eye className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(detail)} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Booking {detail?.bookingNumber}</DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="space-y-4 text-sm">
              <div className="rounded-xl bg-muted/50 p-4 space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Service</span>
                  <span className="font-medium">{detail.service.title}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Customer</span>
                  <span>
                    {detail.customer.name} ({detail.customer.email})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Provider</span>
                  <span>{detail.provider.businessName || detail.provider.name}</span>
                </div>
                {detail.staff && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Assigned Staff</span>
                    <span>{detail.staff.name} ({detail.staff.role})</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Paid</span>
                  <span className="font-semibold">{formatCurrency(detail.totalPrice)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Platform Commission</span>
                  <span>{formatCurrency(detail.platformFee)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Provider Net</span>
                  <span>{formatCurrency(detail.providerEarnings)}</span>
                </div>
              </div>

              {detail.notes && (
                <div>
                  <p className="text-xs font-semibold mb-1">Customer Notes</p>
                  <p className="text-xs text-muted-foreground">{detail.notes}</p>
                </div>
              )}

              {detail.status !== "COMPLETED" &&
                detail.status !== "CANCELLED" &&
                (detail.provider.staffMembers?.length || 0) > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-border/60">
                    <p className="text-xs font-semibold">Assign Provider Staff</p>
                    <select
                      value={detail.staff?.id || ""}
                      onChange={(e) => assignStaff(detail.id, e.target.value)}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                    >
                      <option value="">Unassigned</option>
                      {detail.provider.staffMembers!.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name} ({st.role})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

              <div className="flex flex-wrap gap-2 pt-2 border-t border-border/60">
                {detail.paymentStatus === "PAID" && detail.status !== "COMPLETED" && (
                  <Button size="sm" onClick={() => updateStatus(detail.id, "COMPLETED")}>
                    Mark Completed
                  </Button>
                )}
                {detail.status !== "CANCELLED" && (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => updateStatus(detail.id, "CANCELLED")}
                  >
                    Cancel Booking
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

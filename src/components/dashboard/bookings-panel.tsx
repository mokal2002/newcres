"use client";

import { useEffect, useState } from "react";
import { Calendar, CreditCard, Check, X, Star, Clock, RotateCcw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { formatCurrency, formatDate } from "@/lib/format";
import { openRazorpayCheckout, type RazorpayClientPayload } from "@/lib/payments/razorpay-client";
import { toast } from "sonner";

interface BookingItem {
  id: string;
  bookingNumber: string;
  status: string;
  paymentStatus: string;
  startDate: string;
  timeSlot: string | null;
  totalPrice: string | number;
  providerEarnings: string | number;
  service: { id: string; title: string; slug: string };
  customer: { id: string; name: string; email: string };
  provider: { id: string; name: string; businessName: string | null };
  staff?: { id: string; name: string; role?: string | null } | null;
  staffAssignmentStatus?: string;
  staffRejectionReason?: string | null;
  serviceAddress?: string | null;
  servicePinCode?: string | null;
  notes?: string | null;
  statusHistory?: { status?: string; staffAssignmentStatus?: string; actorRole?: string; note?: string; at?: string }[];
  review?: { id: string; rating: number } | null;
}

const RESCHEDULE_SLOTS = ["09:00 AM", "10:30 AM", "12:00 PM", "02:00 PM", "03:30 PM", "05:00 PM"];

const statusColors: Record<string, string> = {
  PENDING: "bg-warning/15 text-warning border-0",
  PAY_TO_CONFIRM: "bg-secondary text-secondary-foreground border-0",
  PAID: "bg-accent text-accent-foreground border-0",
  CONFIRMED: "bg-accent text-accent-foreground border-0",
  IN_PROGRESS: "bg-secondary text-secondary-foreground border-0",
  COMPLETED: "bg-success/15 text-success border-0",
  CANCELLED: "bg-destructive/15 text-destructive border-0",
};

export function BookingsPanel({ role }: { role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" | "SUPER_ADMIN" }) {
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewTarget, setReviewTarget] = useState<BookingItem | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [payingBookingId, setPayingBookingId] = useState<string | null>(null);
  const [staffList, setStaffList] = useState<{ id: string; name: string }[]>([]);
  const [rescheduleTarget, setRescheduleTarget] = useState<BookingItem | null>(null);
  const [resDate, setResDate] = useState("");
  const [resSlot, setResSlot] = useState(RESCHEDULE_SLOTS[0]);
  const [cancelTarget, setCancelTarget] = useState<BookingItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [refundTarget, setRefundTarget] = useState<BookingItem | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [staffFilter, setStaffFilter] = useState<"all" | "offered" | "pending" | "active" | "completed">("all");
  const [historyTarget, setHistoryTarget] = useState<BookingItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailPayload, setDetailPayload] = useState<{
    booking?: BookingItem & {
      currency?: string;
      customer?: { id: string; name: string; email?: string | null; phone?: string | null };
      provider?: { id: string; name: string; businessName?: string | null; email?: string | null; phone?: string | null };
    };
    notifications?: { id: string; title: string; body: string; createdAt: string }[];
    accessContext?: { customerContactMasked?: boolean };
  } | null>(null);

  function openBookingDetails(b: BookingItem) {
    setHistoryTarget(b);
    setDetailPayload(null);
    setDetailLoading(true);
    fetch(`/api/bookings/${b.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setDetailPayload(d);
      })
      .finally(() => setDetailLoading(false));
  }

  async function loadBookings() {
    setLoading(true);
    try {
      const scope = role === "ADMIN" || role === "SUPER_ADMIN" ? "all" : role === "PROVIDER" ? "provider" : "mine";
      const res = await fetch(`/api/bookings?scope=${scope}`);
      const data = await res.json();
      setBookings(data.bookings || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadBookings();
      if (role === "PROVIDER") {
        fetch("/api/staff")
          .then((r) => (r.ok ? r.json() : { staff: [] }))
          .then((d) => setStaffList(d.staff || []));
      }
    }, 0);
    return () => clearTimeout(t);
  }, [role]);

  async function updateStatus(id: string, status: string, cancellationReason?: string) {
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, cancellationReason }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Update failed");
      return;
    }
    toast.success(`Booking updated to ${status}`);
    loadBookings();
  }

  async function assignStaff(bookingId: string, staffId: string) {
    const res = await fetch(`/api/bookings/${bookingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ staffId }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      toast.success("Staff assigned");
      loadBookings();
    } else toast.error(data.error || "Failed to assign staff");
  }

  async function submitReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!rescheduleTarget) return;
    const res = await fetch(`/api/bookings/${rescheduleTarget.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: resDate, timeSlot: resSlot }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Reschedule failed");
      return;
    }
    toast.success("Booking rescheduled");
    setRescheduleTarget(null);
    loadBookings();
  }

  async function submitCancel(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelTarget) return;
    await updateStatus(cancelTarget.id, "CANCELLED", cancelReason || "Cancelled by user");
    setCancelTarget(null);
    setCancelReason("");
  }

  async function submitRefundRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTarget) return;
    const res = await fetch("/api/refunds/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookingId: refundTarget.id, reason: refundReason }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Refund request failed");
      return;
    }
    toast.success("Refund request submitted for admin review");
    setRefundTarget(null);
    setRefundReason("");
  }

  async function handlePay(booking: BookingItem) {
    if (payingBookingId) return;
    setPayingBookingId(booking.id);
    try {
      const res = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Payment initialization failed");
        return;
      }

      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
        return;
      }

      if (data.clientPayload && data.transactionId) {
        const result = await openRazorpayCheckout({
          transactionId: data.transactionId,
          clientPayload: data.clientPayload as RazorpayClientPayload,
          serviceTitle: booking.service.title,
          bookingNumber: booking.bookingNumber,
          customerName: booking.customer.name,
          customerEmail: booking.customer.email,
        });

        if (result.outcome === "verified") {
          toast.success(result.message || "Payment completed! Booking confirmed.");
        } else if (result.outcome === "cancelled") {
          toast.info(result.message || "Payment cancelled.");
        } else if (result.outcome === "pending") {
          toast.info(result.message || "Payment processing. Webhook will reconcile status.");
        } else {
          toast.error(result.message || "Payment failed. Please try again.");
        }
        loadBookings();
        return;
      }

      if (data.status === "PAID") {
        toast.success("Payment completed! Booking confirmed.");
        loadBookings();
        return;
      }

      toast.info("Checkout initiated. Waiting for payment confirmation.");
      loadBookings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not launch payment checkout");
    } finally {
      setPayingBookingId(null);
    }
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewTarget) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: reviewTarget.service.id,
          bookingId: reviewTarget.id,
          rating,
          comment,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        toast.error(d.error || "Failed to submit review");
        return;
      }
      toast.success("Review submitted! Thank you.");
      setReviewTarget(null);
      setComment("");
      loadBookings();
    } finally {
      setSubmitting(false);
    }
  }

  async function offerToStaff(bookingId: string, staffOfferAction: "OFFER" | "CANCEL_OFFER") {
    const res = await fetch(`/api/bookings/${bookingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ staffOfferAction }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Could not update job offer");
      return;
    }
    toast.success(
      staffOfferAction === "OFFER"
        ? "Job offered to all eligible active staff"
        : "Job offer cancelled"
    );
    loadBookings();
  }

  const displayedBookings =
    role !== "STAFF" || staffFilter === "all"
      ? bookings
      : bookings.filter((b) => {
          if (staffFilter === "offered") return b.staffAssignmentStatus === "OFFERED";
          if (staffFilter === "pending") return b.staffAssignmentStatus === "PENDING";
          if (staffFilter === "completed") return b.status === "COMPLETED";
          return !["COMPLETED", "CANCELLED", "EXPIRED"].includes(b.status) && b.staffAssignmentStatus === "ACCEPTED";
        });

  if (loading) {
    return (
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader>
          <Skeleton className="h-6 w-44" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="rounded-2xl border-border/80 shadow-xs">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Calendar className="h-5 w-5 text-primary" />
          {role === "PROVIDER"
            ? "Client Bookings"
            : role === "STAFF"
              ? "Assigned Jobs"
              : role === "ADMIN" || role === "SUPER_ADMIN"
                ? "All Platform Bookings"
                : "My Bookings"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {role === "STAFF" && bookings.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", `All (${bookings.length})`],
                ["offered", `Available Job Offers (${bookings.filter((b) => b.staffAssignmentStatus === "OFFERED").length})`],
                ["pending", `Pending Acceptance (${bookings.filter((b) => b.staffAssignmentStatus === "PENDING").length})`],
                ["active", `My Active Jobs (${bookings.filter((b) => b.staffAssignmentStatus === "ACCEPTED" && !["COMPLETED", "CANCELLED", "EXPIRED"].includes(b.status)).length})`],
                ["completed", `Completed (${bookings.filter((b) => b.status === "COMPLETED").length})`],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={staffFilter === key ? "default" : "outline"}
                onClick={() => setStaffFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
        {displayedBookings.length === 0 ? (
          <EmptyStateCard
            icon={<Calendar className="h-6 w-6" />}
            title="No bookings found yet"
            description="Your scheduled bookings and status updates will appear here."
          />
        ) : (
          <div className="space-y-4">
            {/* Mobile card layout */}
            <div className="space-y-3 md:hidden">
              {displayedBookings.map((b) => (
                <div key={b.id} className="rounded-xl border border-border/80 bg-card p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{b.service.title}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">{b.bookingNumber}</p>
                    </div>
                    <Badge variant="secondary" className={`shrink-0 whitespace-nowrap ${statusColors[b.status] || "bg-muted"}`}>
                      {b.status.replaceAll("_", " ")}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span>{role === "CUSTOMER" ? b.provider.businessName || b.provider.name : b.customer.name}</span>
                      <span className="font-semibold text-foreground">{formatCurrency(b.totalPrice)}</span>
                    </div>
                    <div>{formatDate(b.startDate)} {b.timeSlot ? `• ${b.timeSlot}` : ""}</div>
                    {(b.servicePinCode || b.serviceAddress) && (
                      <div className="truncate">
                        {b.servicePinCode ? `PIN ${b.servicePinCode}` : ""}
                        {b.servicePinCode && b.serviceAddress ? " • " : ""}
                        {b.serviceAddress || ""}
                      </div>
                    )}
                    {b.staff && (
                      <div>Staff: {b.staff.name} ({b.staffAssignmentStatus || "PENDING"})</div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/60">
                    {role === "CUSTOMER" && b.paymentStatus !== "PAID" && b.status !== "CANCELLED" && (
                      <Button size="sm" disabled={payingBookingId === b.id} onClick={() => handlePay(b)} className="gap-1">
                        <CreditCard className="h-3.5 w-3.5" />
                        {payingBookingId === b.id ? "Processing..." : "Pay"}
                      </Button>
                    )}
                    {role === "CUSTOMER" && ["PENDING", "PAY_TO_CONFIRM", "PAID", "CONFIRMED"].includes(b.status) && (
                      <Button size="sm" variant="outline" onClick={() => { setRescheduleTarget(b); setResDate(b.startDate.slice(0, 10)); setResSlot(b.timeSlot || RESCHEDULE_SLOTS[0]); }} className="gap-1">
                        <Clock className="h-3.5 w-3.5" /> Reschedule
                      </Button>
                    )}
                    {role === "CUSTOMER" && ["PENDING", "PAY_TO_CONFIRM"].includes(b.status) && (
                      <Button size="sm" variant="outline" onClick={() => setCancelTarget(b)}>Cancel</Button>
                    )}
                    {role === "CUSTOMER" && b.paymentStatus === "PAID" && (
                      <Button size="sm" variant="ghost" onClick={() => setRefundTarget(b)} className="gap-1">
                        <RotateCcw className="h-3.5 w-3.5" /> Refund
                      </Button>
                    )}
                    {role === "PROVIDER" && !["COMPLETED", "CANCELLED"].includes(b.status) && !b.staff && b.staffAssignmentStatus !== "OFFERED" && staffList.length > 0 && (
                      <Button size="sm" variant="outline" onClick={() => offerToStaff(b.id, "OFFER")}>Offer to Staff</Button>
                    )}
                    {role === "PROVIDER" && b.staffAssignmentStatus === "OFFERED" && (
                      <Button size="sm" variant="ghost" onClick={() => offerToStaff(b.id, "CANCEL_OFFER")}>Cancel Offer</Button>
                    )}
                    {role === "PROVIDER" && staffList.length > 0 && !["COMPLETED", "CANCELLED"].includes(b.status) && (
                      <select aria-label="Assign staff" value={b.staff?.id || ""} onChange={(e) => e.target.value && assignStaff(b.id, e.target.value)} className="h-8 rounded-md border border-input bg-background px-2 text-xs">
                        <option value="">Assign Staff</option>
                        {staffList.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
                      </select>
                    )}
                    {role === "CUSTOMER" && ["PAID", "COMPLETED"].includes(b.status) && !b.review && (
                      <Button size="sm" variant="outline" onClick={() => setReviewTarget(b)} className="gap-1">
                        <Star className="h-3.5 w-3.5" /> Review
                      </Button>
                    )}
                    {(role === "PROVIDER" || role === "ADMIN" || role === "SUPER_ADMIN") && b.status === "PENDING" && (
                      <>
                        <Button size="sm" onClick={() => updateStatus(b.id, "PAY_TO_CONFIRM")} className="gap-1"><Check className="h-3.5 w-3.5" /> Approve</Button>
                        <Button size="sm" variant="destructive" onClick={() => updateStatus(b.id, "CANCELLED")} className="gap-1"><X className="h-3.5 w-3.5" /> Decline</Button>
                      </>
                    )}
                    {(role === "PROVIDER" || role === "ADMIN" || role === "SUPER_ADMIN" || role === "STAFF") && ["PAID", "CONFIRMED"].includes(b.status) && (
                      <Button size="sm" variant="outline" onClick={() => updateStatus(b.id, "IN_PROGRESS")}>Start Job</Button>
                    )}
                    {(role === "PROVIDER" || role === "ADMIN" || role === "SUPER_ADMIN" || role === "STAFF") && ["PAID", "CONFIRMED", "IN_PROGRESS"].includes(b.status) && (
                      <Button size="sm" onClick={() => updateStatus(b.id, "COMPLETED")} className="gap-1"><Check className="h-3.5 w-3.5" /> Mark Completed</Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => openBookingDetails(b)}>Details</Button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop / tablet table */}
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Booking / Service</TableHead>
                    <TableHead>{role === "CUSTOMER" ? "Provider" : "Customer"}</TableHead>
                    <TableHead>Schedule</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayedBookings.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell className="max-w-[200px]">
                        <div className="font-medium truncate">{b.service.title}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{b.bookingNumber}</div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground max-w-[140px] truncate">
                        {role === "CUSTOMER"
                          ? b.provider.businessName || b.provider.name
                          : b.customer.name}
                      </TableCell>
                      <TableCell className="text-xs space-y-0.5 max-w-[190px]">
                        <div className="whitespace-nowrap">
                          {formatDate(b.startDate)} {b.timeSlot ? `• ${b.timeSlot}` : ""}
                        </div>
                        {(b.servicePinCode || b.serviceAddress) && (
                          <div className="text-[11px] text-muted-foreground truncate">
                            {b.servicePinCode ? `PIN ${b.servicePinCode}` : ""}
                            {b.servicePinCode && b.serviceAddress ? " • " : ""}
                            {b.serviceAddress || ""}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="font-semibold whitespace-nowrap">
                        {formatCurrency(b.totalPrice)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <Badge
                            variant="secondary"
                            className={`whitespace-nowrap ${statusColors[b.status] || "bg-muted"}`}
                          >
                            {b.status.replaceAll("_", " ")}
                          </Badge>
                          {b.staff && (
                            <span className="text-[10px] text-muted-foreground max-w-[150px] truncate">
                              Staff: {b.staff.name} ({b.staffAssignmentStatus || "PENDING"})
                            </span>
                          )}
                          {!b.staff && b.staffAssignmentStatus === "OFFERED" && (
                            <Badge variant="outline" className="text-[10px] border-purple-400/50 text-purple-600 dark:text-purple-400">
                              Offered to Staff
                            </Badge>
                          )}
                          {!b.staff && b.staffAssignmentStatus === "REJECTED" && (
                            <span className="text-[10px] text-destructive max-w-[150px] truncate">
                              Staff declined{b.staffRejectionReason ? `: ${b.staffRejectionReason}` : ""}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end items-center gap-1.5">
                          {role === "CUSTOMER" &&
                            b.paymentStatus !== "PAID" &&
                            b.status !== "CANCELLED" && (
                              <Button
                                size="sm"
                                disabled={payingBookingId === b.id}
                                onClick={() => handlePay(b)}
                                className="gap-1"
                              >
                                <CreditCard className="h-3.5 w-3.5" />
                                {payingBookingId === b.id ? "Processing..." : "Pay"}
                              </Button>
                            )}
                          {role === "CUSTOMER" &&
                            ["PENDING", "PAY_TO_CONFIRM", "PAID", "CONFIRMED"].includes(b.status) && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setRescheduleTarget(b);
                                  setResDate(b.startDate.slice(0, 10));
                                  setResSlot(b.timeSlot || RESCHEDULE_SLOTS[0]);
                                }}
                                className="gap-1"
                              >
                                <Clock className="h-3.5 w-3.5" /> Reschedule
                              </Button>
                            )}
                          {role === "CUSTOMER" &&
                            ["PENDING", "PAY_TO_CONFIRM"].includes(b.status) && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setCancelTarget(b)}
                              >
                                Cancel
                              </Button>
                            )}
                          {role === "CUSTOMER" && b.paymentStatus === "PAID" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setRefundTarget(b)}
                              className="gap-1"
                            >
                              <RotateCcw className="h-3.5 w-3.5" /> Refund
                            </Button>
                          )}
                          {role === "PROVIDER" &&
                            !["COMPLETED", "CANCELLED"].includes(b.status) &&
                            !b.staff &&
                            b.staffAssignmentStatus !== "OFFERED" &&
                            staffList.length > 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => offerToStaff(b.id, "OFFER")}
                              >
                                Offer to Staff
                              </Button>
                            )}
                          {role === "PROVIDER" && b.staffAssignmentStatus === "OFFERED" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => offerToStaff(b.id, "CANCEL_OFFER")}
                            >
                              Cancel Offer
                            </Button>
                          )}
                          {role === "PROVIDER" && staffList.length > 0 && !["COMPLETED", "CANCELLED"].includes(b.status) && (
                            <select
                              aria-label="Assign staff"
                              value={b.staff?.id || ""}
                              onChange={(e) => e.target.value && assignStaff(b.id, e.target.value)}
                              className="h-8 max-w-[125px] rounded-md border border-input bg-background px-2 text-xs"
                            >
                              <option value="">Assign Staff</option>
                              {staffList.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.name}
                                </option>
                              ))}
                            </select>
                          )}
                          {role === "CUSTOMER" &&
                            ["PAID", "COMPLETED"].includes(b.status) &&
                            !b.review && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setReviewTarget(b)}
                                className="gap-1"
                              >
                                <Star className="h-3.5 w-3.5" /> Review
                              </Button>
                            )}

                          {(role === "PROVIDER" || role === "ADMIN" || role === "SUPER_ADMIN") && b.status === "PENDING" && (
                            <>
                              <Button
                                size="sm"
                                onClick={() => updateStatus(b.id, "PAY_TO_CONFIRM")}
                                className="gap-1"
                              >
                                <Check className="h-3.5 w-3.5" /> Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => updateStatus(b.id, "CANCELLED")}
                                className="gap-1"
                              >
                                <X className="h-3.5 w-3.5" /> Decline
                              </Button>
                            </>
                          )}

                          {role === "STAFF" &&
                            !["COMPLETED", "CANCELLED", "EXPIRED"].includes(b.status) &&
                            b.staffAssignmentStatus !== "ACCEPTED" && (
                              <>
                                <Button
                                  size="sm"
                                  onClick={async () => {
                                    const r = await fetch(`/api/bookings/${b.id}`, {
                                      method: "PATCH",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ staffAction: "ACCEPT" }),
                                    });
                                    const d = await r.json();
                                    if (!r.ok) {
                                      toast.error(d.error || "Could not accept job");
                                      return;
                                    }
                                    toast.success("Job assignment accepted");
                                    loadBookings();
                                  }}
                                  className="gap-1"
                                >
                                  <Check className="h-3.5 w-3.5" />{" "}
                                  {b.staffAssignmentStatus === "OFFERED" ? "Accept Offer" : "Accept Job"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={async () => {
                                    const r = await fetch(`/api/bookings/${b.id}`, {
                                      method: "PATCH",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({
                                        staffAction: "REJECT",
                                        staffRejectionReason: "Unavailable for this slot",
                                      }),
                                    });
                                    const d = await r.json();
                                    if (!r.ok) {
                                      toast.error(d.error || "Could not decline job");
                                      return;
                                    }
                                    toast.success("Job assignment declined");
                                    loadBookings();
                                  }}
                                  className="gap-1 text-destructive"
                                >
                                  <X className="h-3.5 w-3.5" />{" "}
                                  {b.staffAssignmentStatus === "OFFERED" ? "Decline Offer" : "Reject Job"}
                                </Button>
                              </>
                            )}

                          {(role === "PROVIDER" || role === "ADMIN" || role === "SUPER_ADMIN" || role === "STAFF") &&
                            ["PAID", "CONFIRMED"].includes(b.status) && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => updateStatus(b.id, "IN_PROGRESS")}
                              >
                                Start Job
                              </Button>
                            )}

                          {(role === "PROVIDER" || role === "ADMIN" || role === "SUPER_ADMIN" || role === "STAFF") &&
                            ["PAID", "CONFIRMED", "IN_PROGRESS"].includes(b.status) && (
                              <Button
                                size="sm"
                                onClick={() => updateStatus(b.id, "COMPLETED")}
                                className="gap-1"
                              >
                                <Check className="h-3.5 w-3.5" /> Mark Completed
                              </Button>
                            )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openBookingDetails(b)}
                          >
                            Details
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        <Dialog open={Boolean(reviewTarget)} onOpenChange={() => setReviewTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Review {reviewTarget?.service.title}</DialogTitle>
            </DialogHeader>
            <form onSubmit={submitReview} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Rating (1 - 5)</Label>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRating(n)}
                      className={`p-2 rounded-lg border ${
                        rating >= n ? "bg-amber-400/20 border-amber-400" : ""
                      }`}
                    >
                      <Star
                        className={`h-5 w-5 ${
                          rating >= n ? "fill-amber-400 text-amber-400" : "text-muted-foreground"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="review-comment">Your Review</Label>
                <Textarea
                  id="review-comment"
                  rows={4}
                  required
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Share your experience with this provider..."
                />
              </div>
              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? "Submitting..." : "Submit Review"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={Boolean(rescheduleTarget)} onOpenChange={(o) => !o && setRescheduleTarget(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Reschedule {rescheduleTarget?.bookingNumber}</DialogTitle></DialogHeader>
            <form onSubmit={submitReschedule} className="space-y-4">
              <div className="space-y-1.5">
                <Label>New Date</Label>
                <Input type="date" required value={resDate} onChange={(e) => setResDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>New Time Slot</Label>
                <select value={resSlot} onChange={(e) => setResSlot(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                  {RESCHEDULE_SLOTS.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <Button type="submit" className="w-full">Confirm Reschedule</Button>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={Boolean(cancelTarget)} onOpenChange={(o) => !o && setCancelTarget(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Cancel Booking {cancelTarget?.bookingNumber}</DialogTitle></DialogHeader>
            <form onSubmit={submitCancel} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Reason for cancellation</Label>
                <Textarea rows={3} required minLength={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Please let us know why you need to cancel..." />
              </div>
              <Button type="submit" variant="destructive" className="w-full">Confirm Cancellation</Button>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={Boolean(refundTarget)} onOpenChange={(o) => !o && setRefundTarget(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Request Refund — {refundTarget?.bookingNumber}</DialogTitle></DialogHeader>
            <form onSubmit={submitRefundRequest} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Refund Reason</Label>
                <Textarea rows={3} required minLength={5} value={refundReason} onChange={(e) => setRefundReason(e.target.value)} placeholder="Describe the issue for admin review..." />
              </div>
              <Button type="submit" className="w-full">Submit Refund Request</Button>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={Boolean(historyTarget)} onOpenChange={(o) => !o && setHistoryTarget(null)}>
          <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Booking Details — {historyTarget?.bookingNumber}</DialogTitle>
            </DialogHeader>
            {detailLoading && <p className="text-xs text-muted-foreground">Loading booking details...</p>}
            {(() => {
              const d = detailPayload?.booking || historyTarget;
              if (!d) return null;
              const masked = Boolean(detailPayload?.accessContext?.customerContactMasked);
              const notifs = detailPayload?.notifications || [];
              return (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-2 gap-2 rounded-lg border p-3 bg-muted/20">
                    <div>
                      <span className="text-muted-foreground block">Service</span>
                      <span className="font-medium">{d.service.title}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Amount &amp; Payment</span>
                      <span className="font-semibold">{formatCurrency(d.totalPrice)}</span>{" "}
                      <Badge variant="outline" className="text-[10px] ml-1">{d.paymentStatus}</Badge>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Schedule</span>
                      <span>{formatDate(d.startDate)} {d.timeSlot ? `• ${d.timeSlot}` : ""}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Booking Status</span>
                      <Badge variant="secondary" className={statusColors[d.status] || "bg-muted"}>
                        {d.status.replaceAll("_", " ")}
                      </Badge>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Provider</span>
                      <span>{d.provider.businessName || d.provider.name}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Customer</span>
                      <span>{d.customer.name}</span>
                      {masked && (
                        <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                          Contact &amp; street masked until offer accepted
                        </span>
                      )}
                    </div>
                    <div className="col-span-2">
                      <span className="text-muted-foreground block">Service Address</span>
                      <span>
                        {d.serviceAddress || (d.servicePinCode ? `PIN ${d.servicePinCode}` : "Not provided")}
                        {d.serviceAddress && d.servicePinCode ? ` (PIN ${d.servicePinCode})` : ""}
                      </span>
                    </div>
                    {d.staff && (
                      <div className="col-span-2">
                        <span className="text-muted-foreground block">Assigned Staff</span>
                        <span>{d.staff.name} ({d.staffAssignmentStatus || "PENDING"})</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <p className="font-semibold text-xs">Status History</p>
                    {!d.statusHistory?.length ? (
                      <p className="text-muted-foreground">No status history recorded yet.</p>
                    ) : (
                      d.statusHistory.map((h, i) => (
                        <div key={i} className="rounded-lg border p-2.5 space-y-1">
                          <div className="flex items-center justify-between font-medium">
                            <span>{h.note || h.status}</span>
                            <Badge variant="outline" className="text-[10px]">
                              {h.actorRole || "SYSTEM"}
                            </Badge>
                          </div>
                          {h.at && <p className="text-muted-foreground">{formatDate(h.at, true)}</p>}
                        </div>
                      ))
                    )}
                  </div>

                  {notifs.length > 0 && (
                    <div className="space-y-2">
                      <p className="font-semibold text-xs">Related Notifications</p>
                      {notifs.map((n) => (
                        <div key={n.id} className="rounded-lg border p-2.5 space-y-0.5">
                          <p className="font-medium">{n.title}</p>
                          <p className="text-muted-foreground">{n.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

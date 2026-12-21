"use client";

import { useEffect, useState } from "react";
import { Calendar, CreditCard, Check, X, Star } from "lucide-react";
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
  review?: { id: string; rating: number } | null;
}

const statusColors: Record<string, string> = {
  PENDING: "bg-warning/15 text-warning border-0",
  PAY_TO_CONFIRM: "bg-secondary text-secondary-foreground border-0",
  PAID: "bg-accent text-accent-foreground border-0",
  CONFIRMED: "bg-accent text-accent-foreground border-0",
  IN_PROGRESS: "bg-secondary text-secondary-foreground border-0",
  COMPLETED: "bg-success/15 text-success border-0",
  CANCELLED: "bg-destructive/15 text-destructive border-0",
};

export function BookingsPanel({ role }: { role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" }) {
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewTarget, setReviewTarget] = useState<BookingItem | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [payingBookingId, setPayingBookingId] = useState<string | null>(null);

  async function loadBookings() {
    setLoading(true);
    try {
      const scope = role === "ADMIN" ? "all" : role === "PROVIDER" ? "provider" : "mine";
      const res = await fetch(`/api/bookings?scope=${scope}`);
      const data = await res.json();
      setBookings(data.bookings || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBookings();
  }, [role]);

  async function updateStatus(id: string, status: string) {
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Update failed");
      return;
    }
    toast.success(`Booking updated to ${status}`);
    loadBookings();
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
        window.location.href = data.checkoutUrl;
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
              : role === "ADMIN"
                ? "All Platform Bookings"
                : "My Bookings"}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {bookings.length === 0 ? (
          <EmptyStateCard
            icon={<Calendar className="h-6 w-6" />}
            title="No bookings found yet"
            description="Your scheduled bookings and status updates will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Booking #</TableHead>
                  <TableHead>Service</TableHead>
                  <TableHead>{role === "CUSTOMER" ? "Provider" : "Customer"}</TableHead>
                  <TableHead>Schedule</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bookings.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="font-mono text-xs">{b.bookingNumber}</TableCell>
                    <TableCell className="font-medium">{b.service.title}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {role === "CUSTOMER"
                        ? b.provider.businessName || b.provider.name
                        : b.customer.name}
                    </TableCell>
                    <TableCell className="text-xs">
                      {formatDate(b.startDate)} {b.timeSlot ? `• ${b.timeSlot}` : ""}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {formatCurrency(b.totalPrice)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="secondary"
                        className={statusColors[b.status] || "bg-muted"}
                      >
                        {b.status.replaceAll("_", " ")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right space-x-1.5 whitespace-nowrap">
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
                        ["PENDING", "PAY_TO_CONFIRM"].includes(b.status) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => updateStatus(b.id, "CANCELLED")}
                          >
                            Cancel
                          </Button>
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

                      {(role === "PROVIDER" || role === "ADMIN") && b.status === "PENDING" && (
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

                      {(role === "PROVIDER" || role === "ADMIN" || role === "STAFF") &&
                        ["PAID", "CONFIRMED"].includes(b.status) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => updateStatus(b.id, "IN_PROGRESS")}
                          >
                            Start Job
                          </Button>
                        )}

                      {(role === "PROVIDER" || role === "ADMIN" || role === "STAFF") &&
                        ["PAID", "CONFIRMED", "IN_PROGRESS"].includes(b.status) && (
                          <Button
                            size="sm"
                            onClick={() => updateStatus(b.id, "COMPLETED")}
                            className="gap-1"
                          >
                            <Check className="h-3.5 w-3.5" /> Mark Completed
                          </Button>
                        )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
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
      </CardContent>
    </Card>
  );
}

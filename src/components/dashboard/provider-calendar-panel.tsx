"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, User } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency, formatDate } from "@/lib/format";
import { toast } from "sonner";

interface CalendarBooking {
  id: string;
  bookingNumber: string;
  status: string;
  paymentStatus: string;
  startDate: string;
  endDate?: string | null;
  timeSlot: string | null;
  totalPrice: string | number;
  service: { id: string; title: string };
  customer: { id: string; name: string; email: string };
  staff?: { id: string; name: string } | null;
  staffAssignmentStatus?: string;
}

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function ProviderCalendarPanel() {
  const [bookings, setBookings] = useState<CalendarBooking[]>([]);
  const [holidays, setHolidays] = useState<string[]>([]);
  const [staffList, setStaffList] = useState<{ id: string; name: string }[]>([]);
  const [services, setServices] = useState<{ id: string; title: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const [view, setView] = useState<"week" | "day">("week");
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [staffFilter, setStaffFilter] = useState("ALL");
  const [serviceFilter, setServiceFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [selected, setSelected] = useState<CalendarBooking | null>(null);

  async function loadAll() {
    try {
      const [bRes, sRes, svcRes, aRes] = await Promise.all([
        fetch("/api/bookings?scope=provider"),
        fetch("/api/staff"),
        fetch("/api/services?scope=mine&limit=50"),
        fetch("/api/provider/availability"),
      ]);
      if (bRes.ok) setBookings((await bRes.json()).bookings || []);
      if (sRes.ok) setStaffList((await sRes.json()).staff || []);
      if (svcRes.ok) setServices((await svcRes.json()).services || []);
      if (aRes.ok) setHolidays((await aRes.json()).availability?.holidayDates || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const visibleDays = useMemo(() => {
    if (view === "day") {
      return [new Date(anchorDate)];
    }
    const start = new Date(anchorDate);
    const day = start.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    start.setDate(start.getDate() + diff);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [anchorDate, view]);

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (staffFilter !== "ALL" && b.staff?.id !== staffFilter) return false;
      if (serviceFilter !== "ALL" && b.service.id !== serviceFilter) return false;
      if (statusFilter !== "ALL" && b.status !== statusFilter) return false;
      return true;
    });
  }, [bookings, staffFilter, serviceFilter, statusFilter]);

  async function updateBooking(id: string, payload: Record<string, unknown>, msg: string) {
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(d.error || "Action failed");
      return;
    }
    toast.success(msg);
    setSelected(null);
    void loadAll();
  }

  function shiftRange(dir: number) {
    setAnchorDate((prev) => {
      const next = new Date(prev);
      next.setDate(prev.getDate() + dir * (view === "week" ? 7 : 1));
      return next;
    });
  }

  return (
    <div className="space-y-4">
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-primary" /> Scheduling Calendar
            </CardTitle>
            <CardDescription>
              Inspect upcoming appointments, assigned staff, and holidays across day or week views.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={view === "day" ? "default" : "outline"} size="sm" onClick={() => setView("day")}>
              Day
            </Button>
            <Button variant={view === "week" ? "default" : "outline"} size="sm" onClick={() => setView("week")}>
              Week
            </Button>
            <Button variant="outline" size="icon" onClick={() => shiftRange(-1)} aria-label="Previous">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAnchorDate(new Date())}>
              Today
            </Button>
            <Button variant="outline" size="icon" onClick={() => shiftRange(1)} aria-label="Next">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              aria-label="Filter by staff"
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ALL">All Staff Members</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <select
              aria-label="Filter by service"
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ALL">All Services</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>{s.title}</option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ALL">All Statuses</option>
              {["PENDING", "PAY_TO_CONFIRM", "PAID", "IN_PROGRESS", "COMPLETED", "CANCELLED"].map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading calendar...</p>
          ) : (
            <div className={`grid gap-3 ${view === "week" ? "grid-cols-1 md:grid-cols-7" : "grid-cols-1"}`}>
              {visibleDays.map((day) => {
                const key = toDateKey(day);
                const isHoliday = holidays.includes(key);
                const dayBookings = filteredBookings.filter((b) => {
                  const bKey = toDateKey(new Date(b.startDate));
                  return bKey === key;
                });

                return (
                  <div
                    key={key}
                    className={`rounded-xl border p-3 min-h-[180px] flex flex-col gap-2 ${
                      isHoliday ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-500/40" : "bg-card"
                    }`}
                  >
                    <div className="flex items-center justify-between border-b pb-1.5">
                      <div>
                        <p className="text-xs font-semibold uppercase text-muted-foreground">
                          {day.toLocaleDateString("en-IN", { weekday: "short" })}
                        </p>
                        <p className="text-sm font-bold">{day.getDate()} {day.toLocaleDateString("en-IN", { month: "short" })}</p>
                      </div>
                      {isHoliday && (
                        <Badge variant="outline" className="text-[10px] border-amber-500 text-amber-600">
                          Holiday
                        </Badge>
                      )}
                    </div>

                    {dayBookings.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground py-4 text-center">No bookings</p>
                    ) : (
                      <div className="space-y-2">
                        {dayBookings.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setSelected(b)}
                            className="w-full text-left rounded-lg border border-border/80 bg-muted/40 hover:bg-muted p-2 transition-colors space-y-1"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-semibold inline-flex items-center gap-1">
                                <Clock className="h-3 w-3 text-primary" /> {b.timeSlot || "TBD"}
                              </span>
                              <Badge variant="secondary" className="text-[9px] px-1.5 py-0">
                                {b.status}
                              </Badge>
                            </div>
                            <p className="text-xs font-medium truncate">{b.service.title}</p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {b.customer.name}
                            </p>
                            <p className="text-[10px] text-muted-foreground inline-flex items-center gap-1 truncate">
                              <User className="h-2.5 w-2.5" /> {b.staff?.name || "Unassigned"}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(selected)} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {selected?.service.title} ({selected?.bookingNumber})
            </DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-3">
                <div>
                  <span className="text-xs text-muted-foreground block">Customer</span>
                  <span className="font-medium">{selected.customer.name}</span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground block">Amount</span>
                  <span className="font-medium">{formatCurrency(selected.totalPrice)}</span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground block">Schedule</span>
                  <span className="font-medium">
                    {formatDate(selected.startDate)} • {selected.timeSlot || "TBD"}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground block">Assigned Staff</span>
                  <span className="font-medium">{selected.staff?.name || "Unassigned"}</span>
                </div>
              </div>

              {!["COMPLETED", "CANCELLED"].includes(selected.status) && (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Assign Staff Member</label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={selected.staff?.id || ""}
                      onChange={(e) => {
                        if (e.target.value) {
                          void updateBooking(selected.id, { staffId: e.target.value }, "Staff assigned");
                        }
                      }}
                    >
                      <option value="">Select active staff...</option>
                      {staffList.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {selected.status === "PENDING" && (
                      <Button
                        size="sm"
                        onClick={() => updateBooking(selected.id, { status: "APPROVED" }, "Booking approved")}
                      >
                        Approve Booking
                      </Button>
                    )}
                    {selected.paymentStatus === "PAID" && selected.status !== "IN_PROGRESS" && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => updateBooking(selected.id, { status: "IN_PROGRESS" }, "Marked in progress")}
                      >
                        Start Job
                      </Button>
                    )}
                    {selected.paymentStatus === "PAID" && (
                      <Button
                        size="sm"
                        onClick={() => updateBooking(selected.id, { status: "COMPLETED" }, "Booking completed")}
                      >
                        Complete
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() =>
                        updateBooking(
                          selected.id,
                          { status: "CANCELLED", cancellationReason: "Cancelled by provider from calendar" },
                          "Booking cancelled"
                        )
                      }
                    >
                      Cancel Booking
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

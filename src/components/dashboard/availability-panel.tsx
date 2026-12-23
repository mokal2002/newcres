"use client";

import { useEffect, useState } from "react";
import { CalendarOff, Clock, Copy, Plus, Save, Trash2, AlertTriangle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

interface IntervalItem {
  start: string;
  end: string;
}

interface DayConfig {
  enabled: boolean;
  intervals: IntervalItem[];
}

interface HolidayEntry {
  id: string;
  startDate: string;
  endDate?: string;
  description?: string;
}

interface ConflictItem {
  bookingId: string;
  bookingNumber: string;
  serviceTitle: string;
  customerName: string;
  startDate: string;
  timeSlot: string | null;
  reason: string;
}

const DAYS: { key: string; label: string }[] = [
  { key: "mon", label: "Monday" },
  { key: "tue", label: "Tuesday" },
  { key: "wed", label: "Wednesday" },
  { key: "thu", label: "Thursday" },
  { key: "fri", label: "Friday" },
  { key: "sat", label: "Saturday" },
  { key: "sun", label: "Sunday" },
];

const TIME_OPTIONS = [
  "07:00 AM", "08:00 AM", "09:00 AM", "10:00 AM", "10:30 AM", "11:00 AM",
  "12:00 PM", "01:00 PM", "02:00 PM", "03:00 PM", "03:30 PM", "04:00 PM",
  "05:00 PM", "06:00 PM", "07:00 PM", "08:00 PM", "09:00 PM",
];

function defaultWeek(): Record<string, DayConfig> {
  const week: Record<string, DayConfig> = {};
  for (const d of DAYS) {
    week[d.key] = {
      enabled: d.key !== "sun",
      intervals: [{ start: "09:00 AM", end: "06:00 PM" }],
    };
  }
  return week;
}

function normalizeWeek(raw: Record<string, { enabled?: boolean; start?: string; end?: string; intervals?: IntervalItem[] }> | null): Record<string, DayConfig> {
  const base = defaultWeek();
  if (!raw) return base;
  for (const d of DAYS) {
    const item = raw[d.key];
    if (!item) continue;
    const intervals =
      Array.isArray(item.intervals) && item.intervals.length > 0
        ? item.intervals
        : item.start && item.end
          ? [{ start: item.start, end: item.end }]
          : [{ start: "09:00 AM", end: "06:00 PM" }];
    base[d.key] = {
      enabled: item.enabled !== false,
      intervals,
    };
  }
  return base;
}

export function AvailabilityPanel() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [week, setWeek] = useState<Record<string, DayConfig>>(() => defaultWeek());
  const [holidays, setHolidays] = useState<HolidayEntry[]>([]);
  const [bufferMinutes, setBufferMinutes] = useState(0);
  const [minNoticeMinutes, setMinNoticeMinutes] = useState(60);
  const [maxAdvanceDays, setMaxAdvanceDays] = useState(90);
  const [timezone, setTimezone] = useState("Asia/Kolkata");

  const [holStart, setHolStart] = useState("");
  const [holEnd, setHolEnd] = useState("");
  const [holDesc, setHolDesc] = useState("");
  const [editingHolId, setEditingHolId] = useState<string | null>(null);

  const [conflicts, setConflicts] = useState<ConflictItem[]>([]);
  const [conflictOpen, setConflictOpen] = useState(false);

  async function loadAvailability() {
    try {
      const res = await fetch("/api/provider/availability");
      if (!res.ok) return;
      const data = await res.json();
      const a = data.availability;
      if (a) {
        setWeek(normalizeWeek(a.workingHours));
        setHolidays(a.holidayEntries || []);
        setBufferMinutes(a.bookingBufferMinutes ?? 0);
        setMinNoticeMinutes(a.minBookingNoticeMinutes ?? 60);
        setMaxAdvanceDays(a.maxAdvanceBookingDays ?? 90);
        setTimezone(a.timezone || "Asia/Kolkata");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAvailability();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  function updateDay(key: string, updater: (prev: DayConfig) => DayConfig) {
    setWeek((prev) => ({ ...prev, [key]: updater(prev[key]) }));
  }

  function copyMondayToWeekdays() {
    const mon = week.mon;
    setWeek((prev) => ({
      ...prev,
      tue: { enabled: mon.enabled, intervals: mon.intervals.map((i) => ({ ...i })) },
      wed: { enabled: mon.enabled, intervals: mon.intervals.map((i) => ({ ...i })) },
      thu: { enabled: mon.enabled, intervals: mon.intervals.map((i) => ({ ...i })) },
      fri: { enabled: mon.enabled, intervals: mon.intervals.map((i) => ({ ...i })) },
    }));
    toast.success("Copied Monday hours to Tuesday–Friday");
  }

  function addOrUpdateHoliday(e: React.FormEvent) {
    e.preventDefault();
    if (!holStart) return;
    if (holEnd && holEnd < holStart) {
      toast.error("End date cannot be earlier than start date.");
      return;
    }
    if (editingHolId) {
      setHolidays((prev) =>
        prev.map((h) =>
          h.id === editingHolId
            ? { ...h, startDate: holStart, endDate: holEnd || holStart, description: holDesc.trim() }
            : h
        )
      );
      setEditingHolId(null);
      toast.success("Holiday updated (save changes to persist)");
    } else {
      setHolidays((prev) => [
        ...prev,
        {
          id: `${holStart}-${Date.now()}`,
          startDate: holStart,
          endDate: holEnd || holStart,
          description: holDesc.trim(),
        },
      ]);
      toast.success("Holiday added (save changes to persist)");
    }
    setHolStart("");
    setHolEnd("");
    setHolDesc("");
  }

  async function saveAvailability(confirmConflicts = false) {
    setSaving(true);
    try {
      const res = await fetch("/api/provider/availability", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workingHours: week,
          holidayEntries: holidays,
          bookingBufferMinutes: bufferMinutes,
          minBookingNoticeMinutes: minNoticeMinutes,
          maxAdvanceBookingDays: maxAdvanceDays,
          timezone,
          confirmConflicts,
        }),
      });
      const data = await res.json();
      if (res.status === 409 && data.requiresConfirmation) {
        setConflicts(data.conflicts || []);
        setConflictOpen(true);
        return;
      }
      if (!res.ok) {
        toast.error(data.error || "Failed to save availability");
        return;
      }
      setConflictOpen(false);
      setConflicts([]);
      toast.success("Business availability & booking rules saved");
    } catch {
      toast.error("Network error while saving availability");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-muted-foreground p-4">Loading availability settings...</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Availability &amp; Working Hours</h2>
          <p className="text-sm text-muted-foreground">
            Configure weekly operating intervals, business holidays, and booking rules.
          </p>
        </div>
        <Button onClick={() => saveAvailability(false)} disabled={saving} className="gap-2">
          <Save className="h-4 w-4" />
          {saving ? "Saving..." : "Save Availability"}
        </Button>
      </div>

      {/* Weekly Working Hours */}
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Clock className="h-4 w-4 text-primary" /> Weekly Working Hours
            </CardTitle>
            <CardDescription>
              Enable days, set multiple shifts/breaks per day, or copy Monday across weekdays.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={copyMondayToWeekdays} className="gap-1.5">
            <Copy className="h-3.5 w-3.5" /> Copy Mon to Tue–Fri
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {DAYS.map(({ key, label }) => {
            const cfg = week[key];
            return (
              <div
                key={key}
                className="flex flex-col md:flex-row md:items-start justify-between gap-3 rounded-xl border border-border/70 p-3.5"
              >
                <div className="flex items-center gap-3 min-w-[150px] pt-1">
                  <Switch
                    checked={cfg.enabled}
                    onCheckedChange={(checked) => updateDay(key, (prev) => ({ ...prev, enabled: checked }))}
                    aria-label={`Enable ${label}`}
                  />
                  <span className="font-medium text-sm">{label}</span>
                  {!cfg.enabled && (
                    <Badge variant="secondary" className="text-[10px]">Closed</Badge>
                  )}
                </div>

                {cfg.enabled ? (
                  <div className="flex-1 space-y-2">
                    {cfg.intervals.map((iv, idx) => (
                      <div key={idx} className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`${label} interval ${idx + 1} start`}
                          value={iv.start}
                          onChange={(e) =>
                            updateDay(key, (prev) => ({
                              ...prev,
                              intervals: prev.intervals.map((item, i) =>
                                i === idx ? { ...item, start: e.target.value } : item
                              ),
                            }))
                          }
                          className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                        >
                          {TIME_OPTIONS.map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </select>
                        <span className="text-xs text-muted-foreground">to</span>
                        <select
                          aria-label={`${label} interval ${idx + 1} end`}
                          value={iv.end}
                          onChange={(e) =>
                            updateDay(key, (prev) => ({
                              ...prev,
                              intervals: prev.intervals.map((item, i) =>
                                i === idx ? { ...item, end: e.target.value } : item
                              ),
                            }))
                          }
                          className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                        >
                          {TIME_OPTIONS.map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </select>
                        {cfg.intervals.length > 1 && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-destructive"
                            onClick={() =>
                              updateDay(key, (prev) => ({
                                ...prev,
                                intervals: prev.intervals.filter((_, i) => i !== idx),
                              }))
                            }
                            aria-label={`Remove interval ${idx + 1}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    ))}
                    {cfg.intervals.length < 3 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs gap-1"
                        onClick={() =>
                          updateDay(key, (prev) => ({
                            ...prev,
                            intervals: [...prev.intervals, { start: "02:00 PM", end: "06:00 PM" }],
                          }))
                        }
                      >
                        <Plus className="h-3 w-3" /> Add Interval / Break Split
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground pt-1.5">Unavailable for bookings</p>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Holidays & Booking Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <CalendarOff className="h-4 w-4 text-primary" /> Business Holidays
            </CardTitle>
            <CardDescription>
              Add single dates or date ranges when your business is closed.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={addOrUpdateHoliday} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="hol-start">Start Date</Label>
                  <Input
                    id="hol-start"
                    type="date"
                    required
                    value={holStart}
                    onChange={(e) => setHolStart(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="hol-end">End Date (Optional)</Label>
                  <Input
                    id="hol-end"
                    type="date"
                    value={holEnd}
                    min={holStart || undefined}
                    onChange={(e) => setHolEnd(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Input
                  placeholder="Optional description (e.g. Diwali Break)"
                  value={holDesc}
                  onChange={(e) => setHolDesc(e.target.value)}
                />
                <Button type="submit" variant="secondary" className="shrink-0">
                  {editingHolId ? "Update" : "Add Holiday"}
                </Button>
              </div>
            </form>

            {holidays.length === 0 ? (
              <p className="text-xs text-muted-foreground py-3">No holidays configured.</p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {holidays.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-medium">
                        {h.startDate}
                        {h.endDate && h.endDate !== h.startDate ? ` → ${h.endDate}` : ""}
                      </p>
                      {h.description && (
                        <p className="text-xs text-muted-foreground">{h.description}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingHolId(h.id);
                          setHolStart(h.startDate);
                          setHolEnd(h.endDate || h.startDate);
                          setHolDesc(h.description || "");
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive"
                        onClick={() => setHolidays((prev) => prev.filter((item) => item.id !== h.id))}
                        aria-label="Remove holiday"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base">Booking Rules &amp; Lead Time</CardTitle>
            <CardDescription>
              Control buffer gaps between appointments, advance notice, and booking horizon.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="buf-mins">Buffer Time Between Appointments (minutes)</Label>
              <Input
                id="buf-mins"
                type="number"
                min={0}
                max={240}
                value={bufferMinutes}
                onChange={(e) => setBufferMinutes(Number(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="notice-mins">Minimum Advance Notice (minutes)</Label>
              <Input
                id="notice-mins"
                type="number"
                min={0}
                max={10080}
                value={minNoticeMinutes}
                onChange={(e) => setMinNoticeMinutes(Number(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="max-days">Maximum Advance-Booking Window (days)</Label>
              <Input
                id="max-days"
                type="number"
                min={1}
                max={365}
                value={maxAdvanceDays}
                onChange={(e) => setMaxAdvanceDays(Number(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tz-input">Business Timezone</Label>
              <Input
                id="tz-input"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Conflict Warning Confirmation Dialog */}
      <Dialog open={conflictOpen} onOpenChange={setConflictOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="h-5 w-5" /> Upcoming Booking Conflicts Detected
            </DialogTitle>
            <DialogDescription>
              The following confirmed/active bookings fall outside your updated schedule. Saving will{" "}
              <strong>preserve</strong> these existing appointments so you can reschedule or reassign them manually.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {conflicts.map((c) => (
              <div key={c.bookingId} className="rounded-lg border p-2.5 text-xs space-y-0.5">
                <p className="font-semibold">
                  {c.bookingNumber} — {c.serviceTitle} ({c.customerName})
                </p>
                <p className="text-muted-foreground">
                  {c.startDate.slice(0, 10)} {c.timeSlot || ""} • {c.reason}
                </p>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConflictOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => saveAvailability(true)} disabled={saving}>
              {saving ? "Saving..." : "Save & Preserve Existing Bookings"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

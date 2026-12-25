"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar, Clock, Zap, Loader2, AlertCircle, MapPin, Plus, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/format";
import { formatCustomerAddress } from "@/lib/address";
import {
  AddressFormDialog,
  type SavedAddressItem,
} from "@/components/dashboard/saved-addresses-panel";
import { toast } from "sonner";

const TIME_SLOTS = [
  "09:00 AM",
  "10:30 AM",
  "12:00 PM",
  "02:00 PM",
  "03:30 PM",
  "05:00 PM",
];

export function BookingWidget({
  serviceId,
  price,
  priceType,
  instantBooking,
  durationMinutes,
  staffMembers,
  effectivePinCodes = [],
  isLoggedIn,
}: {
  serviceId: string;
  price: number;
  priceType: string;
  instantBooking: boolean;
  durationMinutes: number;
  staffMembers: { id: string; name: string; role: string | null }[];
  effectivePinCodes?: string[];
  isLoggedIn: boolean;
}) {
  const router = useRouter();
  const [date, setDate] = useState(() => {
    const tomorrow = new Date(Date.now() + 86_400_000);
    return tomorrow.toISOString().split("T")[0];
  });
  const [timeSlot, setTimeSlot] = useState(TIME_SLOTS[0]);
  const [staffId, setStaffId] = useState("");
  const [serviceAddress, setServiceAddress] = useState("");
  const [servicePinCode, setServicePinCode] = useState("");
  const [savedAddresses, setSavedAddresses] = useState<SavedAddressItem[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [useManualAddress, setUseManualAddress] = useState(false);
  const [addAddressOpen, setAddAddressOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [bookedHours, setBookedHours] = useState(() => Math.max(1, Math.round(durationMinutes / 60)));
  const [loading, setLoading] = useState(false);
  const [availLoading, setAvailLoading] = useState(false);
  const [isHoliday, setIsHoliday] = useState(false);
  const [slotStates, setSlotStates] = useState<{ timeSlot: string; available: boolean; reason?: string }[]>(
    () => TIME_SLOTS.map((s) => ({ timeSlot: s, available: true }))
  );
  const [eligibleStaff, setEligibleStaff] = useState<{ id: string; name: string; role: string | null; onLeave: boolean }[]>(
    () => staffMembers.map((s) => ({ ...s, onLeave: false }))
  );

  const effectiveDuration = priceType === "HOURLY" ? bookedHours * 60 : durationMinutes;
  const displayTotal = priceType === "HOURLY" ? price * bookedHours : price;

  useEffect(() => {
    if (!isLoggedIn) return;
    let active = true;
    fetch("/api/addresses")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d || !Array.isArray(d.addresses)) return;
        const list = d.addresses as SavedAddressItem[];
        setSavedAddresses(list);
        if (list.length > 0) {
          const def = list.find((a) => a.isDefault) || list[0];
          setSelectedAddressId(def.id);
          setServicePinCode(def.pinCode);
          setServiceAddress(formatCustomerAddress(def));
          setUseManualAddress(false);
        } else {
          setUseManualAddress(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isLoggedIn]);

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      setAvailLoading(true);
      const sp = new URLSearchParams({
        date,
        durationMinutes: String(effectiveDuration),
      });
      if (staffId) sp.set("staffId", staffId);
      fetch(`/api/services/${serviceId}/availability?${sp.toString()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active || !d) return;
          setIsHoliday(Boolean(d.isHoliday));
          if (Array.isArray(d.slots)) {
            setSlotStates(d.slots);
            const firstAvailable = d.slots.find((s: { available: boolean }) => s.available);
            const currentStillValid = d.slots.some(
              (s: { timeSlot: string; available: boolean }) => s.timeSlot === timeSlot && s.available
            );
            if (!currentStillValid && firstAvailable) {
              setTimeSlot(firstAvailable.timeSlot);
            }
          }
          if (Array.isArray(d.eligibleStaff)) {
            setEligibleStaff(d.eligibleStaff);
          }
        })
        .finally(() => {
          if (active) setAvailLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [serviceId, date, effectiveDuration, staffId]);

  const trimmedPin = servicePinCode.trim();
  const pinOutOfArea =
    effectivePinCodes.length > 0 &&
    trimmedPin.length === 6 &&
    !effectivePinCodes.includes(trimmedPin);

  async function handleBook(e: React.FormEvent) {
    e.preventDefault();
    if (!isLoggedIn) {
      toast.error("Please sign in to book this service.");
      router.push("/login");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId,
          startDate: date,
          timeSlot,
          ...(priceType === "HOURLY" ? { bookedHours } : {}),
          staffId: staffId || undefined,
          ...(!useManualAddress && selectedAddressId
            ? { savedAddressId: selectedAddressId }
            : {}),
          serviceAddress: serviceAddress.trim() || undefined,
          servicePinCode: servicePinCode.trim() || undefined,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not complete booking");
        return;
      }

      toast.success(
        instantBooking
          ? `Booking ${data.booking.bookingNumber} created! Proceed to payment in your dashboard.`
          : `Booking request ${data.booking.bookingNumber} sent to provider.`
      );
      router.push("/dashboard?tab=bookings");
      router.refresh();
    } catch {
      toast.error("Network error while creating booking");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="sticky top-24 shadow-lg border-primary/15">
      <CardHeader className="pb-4 border-b">
        <div className="flex items-baseline justify-between">
          <div>
            {priceType === "STARTING_FROM" && (
              <span className="text-xs font-medium text-muted-foreground block">Starting from</span>
            )}
            <span className="text-3xl font-bold">{formatCurrency(displayTotal)}</span>
            {priceType === "HOURLY" && (
              <span className="text-sm text-muted-foreground">
                {" "}
                ({formatCurrency(price)}/hr × {bookedHours}h)
              </span>
            )}
          </div>
          {instantBooking && priceType !== "STARTING_FROM" && (
            <Badge className="bg-emerald-500 text-white gap-1">
              <Zap className="h-3 w-3" /> Instant Book
            </Badge>
          )}
        </div>
        {priceType === "STARTING_FROM" && (
          <p className="text-xs text-amber-600 dark:text-amber-400 pt-1">
            Estimate only — final quote is confirmed by the provider before payment.
          </p>
        )}
        <CardTitle className="text-sm font-normal text-muted-foreground flex items-center gap-1.5 pt-1">
          <Clock className="h-4 w-4" /> Estimated duration:{" "}
          {priceType === "HOURLY" ? bookedHours * 60 : durationMinutes} mins
        </CardTitle>
      </CardHeader>

      <CardContent className="pt-5">
        <form onSubmit={handleBook} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="booking-date" className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" /> Select Date
            </Label>
            <Input
              id="booking-date"
              type="date"
              value={date}
              min={new Date().toISOString().split("T")[0]}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>Select Time Slot</Label>
              {availLoading && <span className="text-[11px] text-muted-foreground">Checking availability...</span>}
            </div>
            {isHoliday && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Provider is on holiday on {date}. Please select another date.</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {slotStates.map((s) => (
                <button
                  key={s.timeSlot}
                  type="button"
                  disabled={!s.available}
                  title={s.reason || ""}
                  onClick={() => setTimeSlot(s.timeSlot)}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors text-left ${
                    !s.available
                      ? "opacity-45 cursor-not-allowed bg-muted/50 line-through"
                      : timeSlot === s.timeSlot
                        ? "border-primary bg-primary/10 text-primary"
                        : "hover:bg-muted"
                  }`}
                >
                  <div>{s.timeSlot}</div>
                  {!s.available && s.reason && (
                    <div className="text-[10px] no-underline truncate text-muted-foreground">{s.reason}</div>
                  )}
                </button>
              ))}
            </div>
          </div>

          {priceType === "HOURLY" && (
            <div className="space-y-1.5">
              <Label htmlFor="booked-hours">Billable Hours</Label>
              <select
                id="booked-hours"
                value={bookedHours}
                onChange={(e) => setBookedHours(Number(e.target.value))}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                {[1, 2, 3, 4, 5, 6, 8].map((h) => (
                  <option key={h} value={h}>
                    {h} {h === 1 ? "hour" : "hours"} ({formatCurrency(price * h)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {eligibleStaff.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="staff-select">Preferred Staff (Optional)</Label>
              <select
                id="staff-select"
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                <option value="">Any available professional</option>
                {eligibleStaff.map((s) => (
                  <option key={s.id} value={s.id} disabled={s.onLeave}>
                    {s.name} {s.role ? `(${s.role})` : ""} {s.onLeave ? "— On Leave" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isLoggedIn && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" /> Saved Service Address
                </Label>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setAddAddressOpen(true)}
                  className="h-7 px-2 text-xs gap-1"
                >
                  <Plus className="h-3.5 w-3.5" /> Add New
                </Button>
              </div>
              {savedAddresses.length > 0 && (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                  {savedAddresses.map((addr) => {
                    const selected = !useManualAddress && selectedAddressId === addr.id;
                    return (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => {
                          setUseManualAddress(false);
                          setSelectedAddressId(addr.id);
                          setServicePinCode(addr.pinCode);
                          setServiceAddress(formatCustomerAddress(addr));
                        }}
                        className={`w-full rounded-lg border p-2.5 text-left text-xs transition-colors ${
                          selected
                            ? "border-primary bg-primary/10"
                            : "border-border/70 hover:bg-muted/50"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-medium">
                            <span>{addr.label}</span>
                            {addr.isDefault && (
                              <Badge variant="secondary" className="text-[10px] px-1.5 py-0 gap-0.5">
                                <CheckCircle2 className="h-2.5 w-2.5 text-primary" /> Default
                              </Badge>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            PIN {addr.pinCode}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2">
                          {formatCustomerAddress(addr)}
                        </p>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setUseManualAddress(true);
                      setSelectedAddressId("");
                      setServicePinCode("");
                      setServiceAddress("");
                    }}
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      useManualAddress
                        ? "border-primary bg-primary/10 font-medium"
                        : "border-border/70 text-muted-foreground hover:bg-muted/50"
                    }`}
                  >
                    + Enter a one-time address instead
                  </button>
                </div>
              )}
            </div>
          )}

          {(!isLoggedIn || useManualAddress || savedAddresses.length === 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="booking-pin">
                  Service PIN Code {effectivePinCodes.length > 0 ? "*" : "(Optional)"}
                </Label>
                <Input
                  id="booking-pin"
                  placeholder="6-digit Indian PIN"
                  maxLength={6}
                  required={effectivePinCodes.length > 0}
                  value={servicePinCode}
                  onChange={(e) => setServicePinCode(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="booking-addr">Service Address</Label>
                <Input
                  id="booking-addr"
                  placeholder="Flat / Street / Landmark"
                  value={serviceAddress}
                  onChange={(e) => setServiceAddress(e.target.value)}
                />
              </div>
            </div>
          )}

          {effectivePinCodes.length > 0 && (
            <div className="rounded-lg border border-border/70 bg-muted/40 p-2.5 text-xs space-y-1">
              <p className="text-muted-foreground">
                Supported PIN codes:{" "}
                <span className="font-medium text-foreground">{effectivePinCodes.join(", ")}</span>
              </p>
              {pinOutOfArea && (
                <p className="font-medium text-destructive">
                  Unavailable in PIN {trimmedPin}. Please choose a supported PIN code.
                </p>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="booking-notes">Notes for Provider</Label>
            <Textarea
              id="booking-notes"
              rows={3}
              placeholder="Describe any special requirements or access instructions..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <Button type="submit" disabled={loading || pinOutOfArea} className="w-full h-11">
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Processing...
              </>
            ) : instantBooking ? (
              "Book Instantly"
            ) : (
              "Request Booking"
            )}
          </Button>
        </form>
      </CardContent>
      <AddressFormDialog
        open={addAddressOpen}
        onOpenChange={setAddAddressOpen}
        onSaved={(addr) => {
          setSavedAddresses((prev) => {
            const cleared = addr.isDefault
              ? prev.map((a) => ({ ...a, isDefault: false }))
              : prev;
            return [addr, ...cleared.filter((a) => a.id !== addr.id)];
          });
          setUseManualAddress(false);
          setSelectedAddressId(addr.id);
          setServicePinCode(addr.pinCode);
          setServiceAddress(formatCustomerAddress(addr));
        }}
      />
    </Card>
  );
}

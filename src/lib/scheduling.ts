export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Parses common 12-hour ("10:30 AM", "02:00 PM") and 24-hour ("14:00", "09:30")
 * time slot strings into minutes since midnight (0..1439).
 */
export function parseTimeSlotMinutes(slot: string | null | undefined): number | null {
  if (!slot) return null;
  const trimmed = slot.trim().toUpperCase();
  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (match12) {
    let hours = Number(match12[1]);
    const minutes = Number(match12[2]);
    const meridiem = match12[3];
    if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59) return null;
    if (meridiem === "AM" && hours === 12) hours = 0;
    else if (meridiem === "PM" && hours !== 12) hours += 12;
    return hours * 60 + minutes;
  }

  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const hours = Number(match24[1]);
    const minutes = Number(match24[2]);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
    return hours * 60 + minutes;
  }

  return null;
}

export function computeBookingWindow(
  startDateInput: string | Date,
  timeSlot: string | null | undefined,
  durationMinutes = 60
): { startAt: Date; endAt: Date; dayStart: Date; dayEnd: Date; dateKey: string } {
  const base = startDateInput instanceof Date ? new Date(startDateInput) : new Date(startDateInput);
  const year = base.getFullYear();
  const month = base.getMonth();
  const day = base.getDate();

  const dayStart = new Date(year, month, day, 0, 0, 0, 0);
  const dayEnd = new Date(year, month, day, 23, 59, 59, 999);

  const slotMinutes = parseTimeSlotMinutes(timeSlot);
  const startMinutes = slotMinutes !== null ? slotMinutes : base.getHours() * 60 + base.getMinutes();

  const startAt = new Date(year, month, day, Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);
  const safeDuration = Math.max(15, durationMinutes || 60);
  const endAt = new Date(startAt.getTime() + safeDuration * 60_000);

  const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { startAt, endAt, dayStart, dayEnd, dateKey };
}

export function getExistingBookingWindow(
  booking: { startDate: Date; endDate: Date | null; timeSlot: string | null },
  fallbackDurationMinutes = 60
): { startAt: Date; endAt: Date } {
  const parsed = computeBookingWindow(booking.startDate, booking.timeSlot, fallbackDurationMinutes);
  if (booking.endDate && booking.endDate.getTime() > parsed.startAt.getTime()) {
    // If endDate matches the same day window, trust stored duration
    const durationMs = booking.endDate.getTime() - booking.startDate.getTime();
    if (durationMs >= 15 * 60_000 && durationMs <= 24 * 60 * 60_000) {
      return { startAt: parsed.startAt, endAt: new Date(parsed.startAt.getTime() + durationMs) };
    }
  }
  return { startAt: parsed.startAt, endAt: parsed.endAt };
}

export function intervalsOverlap(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
  bufferMinutes = 0
): boolean {
  const bufMs = Math.max(0, bufferMinutes) * 60_000;
  return aStart.getTime() < bEnd.getTime() + bufMs && aEnd.getTime() + bufMs > bStart.getTime();
}

export interface WorkingInterval {
  start: string;
  end: string;
}

export interface WorkingHoursDay {
  enabled?: boolean;
  start?: string;
  end?: string;
  intervals?: WorkingInterval[];
}

export const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export const STANDARD_TIME_SLOTS = [
  "09:00 AM",
  "10:30 AM",
  "12:00 PM",
  "02:00 PM",
  "03:30 PM",
  "05:00 PM",
] as const;

export function getIntervalsForDay(dayCfg: WorkingHoursDay | undefined): WorkingInterval[] {
  if (!dayCfg || dayCfg.enabled === false) return [];
  if (Array.isArray(dayCfg.intervals) && dayCfg.intervals.length > 0) {
    return dayCfg.intervals.filter((iv) => iv && iv.start && iv.end);
  }
  if (dayCfg.start && dayCfg.end) {
    return [{ start: dayCfg.start, end: dayCfg.end }];
  }
  return [];
}

function checkWorkingHoursForWindow(
  hoursMap: unknown,
  startAt: Date,
  endAt: Date,
  label: string
): string | null {
  if (!hoursMap || typeof hoursMap !== "object" || Array.isArray(hoursMap)) {
    return null;
  }
  const record = hoursMap as Record<string, WorkingHoursDay | undefined>;
  const dayKey = WEEKDAY_KEYS[startAt.getDay()];
  const dayCfg = record[dayKey] ?? record[String(startAt.getDay())];
  if (!dayCfg) return null;
  if (dayCfg.enabled === false) {
    return `${label} is closed on ${dayKey.toUpperCase()}.`;
  }
  const intervals = getIntervalsForDay(dayCfg);
  if (intervals.length === 0) return null;

  const startMin = startAt.getHours() * 60 + startAt.getMinutes();
  const endMin = endAt.getHours() * 60 + endAt.getMinutes();

  const fitsInterval = intervals.some((iv) => {
    const openMin = parseTimeSlotMinutes(iv.start);
    const closeMin = parseTimeSlotMinutes(iv.end);
    if (openMin === null || closeMin === null) return false;
    return startMin >= openMin && endMin <= closeMin;
  });

  if (!fitsInterval) {
    const formatted = intervals.map((iv) => `${iv.start} - ${iv.end}`).join(", ");
    return `${label} working hours on ${dayKey.toUpperCase()} are ${formatted}.`;
  }
  return null;
}

export function validateSchedulingRules(params: {
  startAt: Date;
  endAt: Date;
  dateKey: string;
  service: { id: string; openingHours?: unknown };
  provider: {
    workingHours?: unknown;
    holidayDates?: string[] | null;
    minBookingNoticeMinutes?: number | null;
    maxAdvanceBookingDays?: number | null;
  };
  staff?: {
    workingHours?: unknown;
    leaveDates?: string[] | null;
    serviceIds?: string[] | null;
  } | null;
}): { ok: true } | { ok: false; error: string; status: number } {
  const nowMs = Date.now();
  const minNotice = Math.max(0, params.provider.minBookingNoticeMinutes ?? 60);
  if (params.startAt.getTime() < nowMs + minNotice * 60_000) {
    return {
      ok: false,
      error:
        minNotice > 0
          ? `Bookings require at least ${minNotice} minutes advance notice.`
          : "Cannot book a date or time in the past.",
      status: 400,
    };
  }

  const maxDays = Math.max(1, params.provider.maxAdvanceBookingDays ?? 90);
  const maxAdvanceMs = nowMs + maxDays * 86_400_000;
  if (params.startAt.getTime() > maxAdvanceMs) {
    return {
      ok: false,
      error: `Bookings cannot be scheduled more than ${maxDays} days in advance.`,
      status: 400,
    };
  }

  if ((params.provider.holidayDates ?? []).includes(params.dateKey)) {
    return {
      ok: false,
      error: "Provider is unavailable on the selected holiday date.",
      status: 400,
    };
  }

  const serviceHoursErr = checkWorkingHoursForWindow(
    params.service.openingHours ?? params.provider.workingHours,
    params.startAt,
    params.endAt,
    "Provider"
  );
  if (serviceHoursErr) {
    return { ok: false, error: serviceHoursErr, status: 400 };
  }

  if (params.staff) {
    if ((params.staff.leaveDates ?? []).includes(params.dateKey)) {
      return {
        ok: false,
        error: "Selected staff member is on leave on this date.",
        status: 409,
      };
    }
    const allowedServices = params.staff.serviceIds ?? [];
    if (allowedServices.length > 0 && !allowedServices.includes(params.service.id)) {
      return {
        ok: false,
        error: "Selected staff member is not assigned to perform this service.",
        status: 400,
      };
    }
    const staffHoursErr = checkWorkingHoursForWindow(
      params.staff.workingHours,
      params.startAt,
      params.endAt,
      "Staff member"
    );
    if (staffHoursErr) {
      return { ok: false, error: staffHoursErr, status: 400 };
    }
  }

  return { ok: true };
}

export function expandHolidayDates(
  entries: { startDate: string; endDate?: string; description?: string }[]
): string[] {
  const set = new Set<string>();
  for (const entry of entries) {
    if (!entry.startDate) continue;
    const start = new Date(`${entry.startDate}T00:00:00`);
    const end = entry.endDate ? new Date(`${entry.endDate}T00:00:00`) : start;
    if (Number.isNaN(start.getTime())) continue;
    const limit = Number.isNaN(end.getTime()) || end < start ? start : end;
    const cur = new Date(start);
    for (let i = 0; i < 366 && cur <= limit; i++) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, "0");
      const d = String(cur.getDate()).padStart(2, "0");
      set.add(`${y}-${m}-${d}`);
      cur.setDate(cur.getDate() + 1);
    }
  }
  return Array.from(set).sort();
}

export function calculateBookingPricing(params: {
  unitPrice: number;
  priceType: string;
  durationMinutes: number;
  bookedHours?: number;
  commissionRate: number;
}): {
  totalPrice: number;
  platformFee: number;
  providerEarnings: number;
  effectiveDurationMinutes: number;
  billableHours: number | null;
} {
  const safeUnit = Math.max(0, params.unitPrice);
  const safeDuration = Math.max(15, params.durationMinutes || 60);

  let totalPrice = roundMoney(safeUnit);
  let effectiveDurationMinutes = safeDuration;
  let billableHours: number | null = null;

  if (params.priceType === "HOURLY") {
    billableHours =
      params.bookedHours && params.bookedHours > 0
        ? roundMoney(params.bookedHours)
        : Math.max(1, roundMoney(safeDuration / 60));
    totalPrice = roundMoney(safeUnit * billableHours);
    effectiveDurationMinutes = Math.max(15, Math.round(billableHours * 60));
  }

  const platformFee = roundMoney((totalPrice * params.commissionRate) / 100);
  const providerEarnings = roundMoney(totalPrice - platformFee);

  return {
    totalPrice,
    platformFee,
    providerEarnings,
    effectiveDurationMinutes,
    billableHours,
  };
}

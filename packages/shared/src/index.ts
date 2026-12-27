import { z } from "zod";

export const UserRoleValues = [
  "CUSTOMER",
  "PROVIDER",
  "STAFF",
  "ADMIN",
  "SUPER_ADMIN",
] as const;

export const UserRoleSchema = z.enum(UserRoleValues);
export type SharedUserRole = z.infer<typeof UserRoleSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "error"]),
  service: z.string(),
  database: z.enum(["connected", "disconnected"]),
  timestamp: z.string(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const INDIAN_PINCODE_REGEX = /^[1-9][0-9]{5}$/;

export function isValidIndianPinCode(pin: string): boolean {
  return INDIAN_PINCODE_REGEX.test(pin.trim());
}

export function normalizePinCodes(input: unknown): {
  valid: string[];
  invalid: string[];
} {
  const rawList = Array.isArray(input)
    ? input.map((v) => String(v))
    : typeof input === "string"
      ? input.split(/[\s,;]+/)
      : [];

  const validSet = new Set<string>();
  const invalid: string[] = [];

  for (const item of rawList) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (isValidIndianPinCode(trimmed)) {
      validSet.add(trimmed);
    } else {
      invalid.push(trimmed);
    }
  }

  return { valid: Array.from(validSet), invalid };
}

export const RegisterSchema = z.object({
  email: z.string().email("Valid email is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  firstName: z.string().min(1, "First name is required").max(80),
  lastName: z.string().min(1, "Last name is required").max(80),
  phone: z.string().max(30).optional(),
  role: z.enum(["CUSTOMER", "PROVIDER"]).default("CUSTOMER"),
  businessName: z.string().max(120).optional(),
});

export const LoginSchema = z.object({
  email: z.string().email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
});

export const ProfileUpdateSchema = z.object({
  firstName: z.string().min(1).max(80).optional(),
  lastName: z.string().min(1).max(80).optional(),
  phone: z.string().max(30).optional(),
  bio: z.string().max(2000).optional(),
  address: z.string().max(250).optional(),
  city: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  businessName: z.string().max(120).optional(),
  avatarUrl: z.string().max(500).optional(),
  payoutMethod: z.string().max(50).optional(),
  servicePinCodes: z.array(z.string()).optional(),
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().email(),
});

export const ResetPasswordSchema = z.object({
  token: z.string().min(10).max(256),
  password: z.string().min(8).max(128),
});

export const CustomerAddressSchema = z.object({
  label: z.string().trim().min(1, "Address label is required").max(40).default("Home"),
  recipientName: z.string().trim().max(100).optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  houseNumber: z.string().trim().min(1, "House/Flat number is required").max(100),
  building: z.string().trim().max(120).optional().or(z.literal("")),
  street: z.string().trim().min(2, "Street or locality is required").max(160),
  landmark: z.string().trim().max(120).optional().or(z.literal("")),
  city: z.string().trim().min(2, "City is required").max(80),
  state: z.string().trim().min(2, "State is required").max(80),
  country: z.string().trim().min(2).max(80).default("India"),
  pinCode: z
    .string()
    .trim()
    .regex(INDIAN_PINCODE_REGEX, "Enter a valid 6-digit Indian PIN code"),
  instructions: z.string().trim().max(500).optional().or(z.literal("")),
  isDefault: z.boolean().optional().default(false),
});

export const CustomerAddressPatchSchema = CustomerAddressSchema.partial();

export const DeletionRequestCreateSchema = z.object({
  reason: z.string().min(5, "Please provide a brief reason").max(1000),
});

export const FavoriteToggleSchema = z
  .object({
    serviceId: z.string().min(1).optional(),
    providerId: z.string().min(1).optional(),
  })
  .refine(
    (v) => Boolean(v.serviceId) !== Boolean(v.providerId),
    { message: "Provide exactly one of serviceId or providerId" }
  );

export const ContactCreateSchema = z.object({
  name: z.string().min(2, "Name is required").max(100),
  email: z.string().email("Valid email is required"),
  message: z.string().min(10, "Message must be at least 10 characters").max(2000),
});

export const NewsletterSubscribeSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
});

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const CategoryCreateSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(400).optional(),
  icon: z.string().max(50).optional(),
  imageUrl: z.string().max(500).optional(),
});

export const CategoryUpdateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).max(80).optional(),
  isActive: z.boolean().optional(),
});

export const ServiceCreateSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters").max(160),
  description: z.string().min(20, "Description must be at least 20 characters"),
  shortDescription: z.string().max(300).optional(),
  price: z.coerce.number().positive("Price must be greater than 0"),
  priceType: z.enum(["FIXED", "HOURLY", "STARTING_FROM"]).default("FIXED"),
  durationMinutes: z.coerce.number().int().min(15).max(1440).default(60),
  categoryId: z.string().min(1, "Category is required"),
  address: z.string().max(250).optional(),
  city: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  phone: z.string().max(30).optional(),
  email: z.string().email().optional().or(z.literal("")),
  instantBooking: z.boolean().default(false),
  gallery: z.array(z.string()).default([]),
  includes: z.array(z.string()).default([]),
  servicePinCodes: z
    .array(
      z.string().regex(INDIAN_PINCODE_REGEX, "Invalid 6-digit Indian PIN code")
    )
    .default([]),
  inheritProviderPinCodes: z.boolean().default(true),
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
});

export const ServiceUpdateSchema = z.object({
  title: z
    .string()
    .min(3, "Title must be at least 3 characters")
    .max(160)
    .optional(),
  description: z
    .string()
    .min(20, "Description must be at least 20 characters")
    .optional(),
  shortDescription: z.string().max(300).optional(),
  price: z.coerce.number().positive("Price must be greater than 0").optional(),
  priceType: z.enum(["FIXED", "HOURLY", "STARTING_FROM"]).optional(),
  durationMinutes: z.coerce.number().int().min(15).max(1440).optional(),
  categoryId: z.string().min(1, "Category is required").optional(),
  address: z.string().max(250).optional(),
  city: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  phone: z.string().max(30).optional(),
  email: z.string().email().optional().or(z.literal("")),
  instantBooking: z.boolean().optional(),
  gallery: z.array(z.string()).optional(),
  includes: z.array(z.string()).optional(),
  servicePinCodes: z
    .array(
      z.string().regex(INDIAN_PINCODE_REGEX, "Invalid 6-digit Indian PIN code")
    )
    .optional(),
  inheritProviderPinCodes: z.boolean().optional(),
});

export const OfferCreateSchema = z.object({
  title: z.string().min(5).max(160),
  description: z.string().min(15).max(2000),
  budget: z.coerce.number().positive().optional(),
  location: z.string().max(120).optional(),
  categoryId: z.string().optional(),
});

export const QuoteCreateSchema = z.object({
  offerId: z.string().min(1),
  quotedPrice: z.coerce.number().positive(),
  message: z.string().min(5).max(1500),
});

export function getEffectiveServicePinCodes(
  service: {
    servicePinCodes?: string[] | null;
    inheritProviderPinCodes?: boolean | null;
  },
  provider?: { servicePinCodes?: string[] | null } | null
): string[] {
  const svcPins = (service.servicePinCodes ?? []).filter(isValidIndianPinCode);
  const inherit = service.inheritProviderPinCodes !== false;
  if (!inherit) {
    return Array.from(new Set(svcPins));
  }
  const provPins = (provider?.servicePinCodes ?? []).filter(
    isValidIndianPinCode
  );
  return Array.from(new Set([...provPins, ...svcPins]));
}

export function isServiceAvailableInPinCode(
  pinCode: string | null | undefined,
  service: {
    servicePinCodes?: string[] | null;
    inheritProviderPinCodes?: boolean | null;
  },
  provider?: { servicePinCodes?: string[] | null } | null
): { available: boolean; effectivePinCodes: string[] } {
  const effectivePinCodes = getEffectiveServicePinCodes(service, provider);
  if (effectivePinCodes.length === 0) {
    return { available: true, effectivePinCodes };
  }
  const normalized = (pinCode ?? "").trim();
  if (!isValidIndianPinCode(normalized)) {
    return { available: false, effectivePinCodes };
  }
  return {
    available: effectivePinCodes.includes(normalized),
    effectivePinCodes,
  };
}

export interface AddressFields {
  label?: string | null;
  recipientName?: string | null;
  phone?: string | null;
  houseNumber: string;
  building?: string | null;
  street: string;
  landmark?: string | null;
  city: string;
  state: string;
  country?: string | null;
  pinCode: string;
  instructions?: string | null;
}

export function formatCustomerAddress(addr: AddressFields): string {
  const line1 = [addr.houseNumber, addr.building].filter(Boolean).join(", ");
  const line2 = [addr.street, addr.landmark ? `Near ${addr.landmark}` : null]
    .filter(Boolean)
    .join(", ");
  const line3 = [addr.city, addr.state, addr.country || "India"]
    .filter(Boolean)
    .join(", ");
  return [line1, line2, `${line3} - ${addr.pinCode}`].filter(Boolean).join(", ");
}

export function buildAddressSnapshot(addr: AddressFields & { id?: string }) {
  return {
    id: addr.id ?? null,
    label: addr.label ?? "Home",
    recipientName: addr.recipientName ?? null,
    phone: addr.phone ?? null,
    houseNumber: addr.houseNumber,
    building: addr.building ?? null,
    street: addr.street,
    landmark: addr.landmark ?? null,
    city: addr.city,
    state: addr.state,
    country: addr.country ?? "India",
    pinCode: addr.pinCode,
    instructions: addr.instructions ?? null,
    formatted: formatCustomerAddress(addr),
  };
}

export const bookingCreateSchema = z.object({
  serviceId: z.string().min(1, "Service is required"),
  startDate: z.string().min(1, "Date is required"),
  timeSlot: z.string().min(1, "Time slot is required"),
  bookedHours: z.coerce.number().min(1).max(24).optional(),
  staffId: z.string().optional(),
  savedAddressId: z.string().min(1).optional(),
  serviceAddress: z.string().max(300).optional(),
  servicePinCode: z
    .string()
    .regex(INDIAN_PINCODE_REGEX, "Enter a valid 6-digit Indian PIN code")
    .optional()
    .or(z.literal("")),
  notes: z.string().max(1000).optional(),
});

export const bookingStatusSchema = z.object({
  status: z
    .enum([
      "PENDING",
      "APPROVED",
      "PAY_TO_CONFIRM",
      "PAID",
      "CONFIRMED",
      "IN_PROGRESS",
      "COMPLETED",
      "CANCELLED",
      "EXPIRED",
    ])
    .optional(),
  cancellationReason: z.string().max(500).optional(),
  staffId: z.string().nullable().optional(),
  staffAction: z.enum(["ACCEPT", "REJECT"]).optional(),
  staffOfferAction: z.enum(["OFFER", "CANCEL_OFFER"]).optional(),
  staffRejectionReason: z.string().max(500).optional(),
  serviceAddress: z.string().max(300).optional(),
  servicePinCode: z
    .string()
    .regex(INDIAN_PINCODE_REGEX, "Enter a valid 6-digit Indian PIN code")
    .optional()
    .or(z.literal("")),
  startDate: z.string().optional(),
  timeSlot: z.string().max(40).optional(),
});

export const notificationPatchSchema = z
  .object({
    id: z.string().min(1, "Invalid notification ID").optional(),
  })
  .optional();

export const messageCreateSchema = z.object({
  conversationId: z.string().min(1).optional(),
  recipientId: z.string().min(1).optional(),
  serviceId: z.string().min(1).optional(),
  content: z.string().min(1, "Message cannot be empty").max(4000),
});

export const reviewCreateSchema = z.object({
  serviceId: z.string().min(1),
  bookingId: z.string().optional(),
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().max(120).optional(),
  comment: z.string().min(5, "Review must be at least 5 characters").max(2000),
});

export const reviewUpdateSchema = z.object({
  reply: z.string().min(2).max(2000).optional(),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
});

export const payoutRequestSchema = z.object({
  method: z.enum(["BANK_TRANSFER", "PAYPAL", "STRIPE_CONNECT"]).default("BANK_TRANSFER"),
  accountDetails: z.record(z.string(), z.string()).optional(),
});

export const payoutPatchSchema = z.object({
  payoutId: z.string().min(1),
  status: z.enum(["PAID", "REJECTED"]),
  reference: z.string().optional(),
});

export const refundRequestSchema = z.object({
  bookingId: z.string().min(1),
  reason: z.string().trim().min(5, "Please explain the refund reason").max(1000),
});

export const adminCategorySchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(1000).optional().nullable(),
  icon: z.string().max(100).optional().nullable(),
  imageUrl: z.string().max(500).optional().nullable(),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.boolean().default(true),
  featured: z.boolean().default(false),
  seoTitle: z.string().max(160).optional().nullable(),
  seoDescription: z.string().max(320).optional().nullable(),
  parentId: z.string().optional().nullable(),
});

export const adminCreateServiceSchema = z.object({
  title: z.string().min(3).max(160),
  description: z.string().min(10).max(5000),
  price: z.coerce.number().min(1).max(100000),
  priceType: z.enum(["FIXED", "HOURLY", "STARTING_FROM"]).default("FIXED"),
  durationMinutes: z.coerce.number().int().min(15).max(1440).default(60),
  categoryId: z.string().min(1),
  providerId: z.string().min(1),
  city: z.string().optional(),
  address: z.string().optional(),
  status: z.enum(["DRAFT", "PENDING", "PUBLISHED", "ARCHIVED"]).default("PUBLISHED"),
  instantBooking: z.boolean().default(true),
  featured: z.boolean().default(false),
  gallery: z.array(z.string()).default([]),
  includes: z.array(z.string()).default([]),
});

export const adminUpdateServiceSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  description: z.string().min(10).max(5000).optional(),
  price: z.coerce.number().min(1).max(100000).optional(),
  priceType: z.enum(["FIXED", "HOURLY", "STARTING_FROM"]).optional(),
  durationMinutes: z.coerce.number().int().min(15).max(1440).optional(),
  categoryId: z.string().optional(),
  city: z.string().optional(),
  address: z.string().optional(),
  status: z.enum(["DRAFT", "PENDING", "PUBLISHED", "ARCHIVED"]).optional(),
  instantBooking: z.boolean().optional(),
  featured: z.boolean().optional(),
  includes: z.array(z.string()).optional(),
  gallery: z.array(z.string()).optional(),
  reason: z.string().optional(),
});

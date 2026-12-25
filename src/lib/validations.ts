import { z } from "zod";

export const registerSchema = z.object({
  email: z.string().email("Valid email is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  firstName: z.string().min(1, "First name is required").max(80),
  lastName: z.string().min(1, "Last name is required").max(80),
  phone: z.string().max(30).optional(),
  role: z.enum(["CUSTOMER", "PROVIDER"]).default("CUSTOMER"),
  businessName: z.string().max(120).optional(),
});

export const loginSchema = z.object({
  email: z.string().email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
});

export const serviceCreateSchema = z.object({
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
  servicePinCodes: z.array(z.string().regex(/^[1-9][0-9]{5}$/, "Invalid 6-digit Indian PIN code")).default([]),
  inheritProviderPinCodes: z.boolean().default(true),
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
});

export const serviceUpdateSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters").max(160).optional(),
  description: z.string().min(20, "Description must be at least 20 characters").optional(),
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
  servicePinCodes: z.array(z.string().regex(/^[1-9][0-9]{5}$/, "Invalid 6-digit Indian PIN code")).optional(),
  inheritProviderPinCodes: z.boolean().optional(),
});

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
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code")
    .optional()
    .or(z.literal("")),
  notes: z.string().max(1000).optional(),
});

export const customerAddressSchema = z.object({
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
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code"),
  instructions: z.string().trim().max(500).optional().or(z.literal("")),
  isDefault: z.boolean().optional().default(false),
});

export const customerAddressPatchSchema = customerAddressSchema.partial();

export const bookingStatusSchema = z.object({
  status: z.enum([
    "PENDING",
    "APPROVED",
    "PAY_TO_CONFIRM",
    "PAID",
    "CONFIRMED",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELLED",
    "EXPIRED",
  ]).optional(),
  cancellationReason: z.string().max(500).optional(),
  staffId: z.string().nullable().optional(),
  staffAction: z.enum(["ACCEPT", "REJECT"]).optional(),
  staffOfferAction: z.enum(["OFFER", "CANCEL_OFFER"]).optional(),
  staffRejectionReason: z.string().max(500).optional(),
  serviceAddress: z.string().max(300).optional(),
  servicePinCode: z
    .string()
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code")
    .optional()
    .or(z.literal("")),
  startDate: z.string().optional(),
  timeSlot: z.string().max(40).optional(),
});

export const reviewCreateSchema = z.object({
  serviceId: z.string().min(1),
  bookingId: z.string().optional(),
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().max(120).optional(),
  comment: z.string().min(5, "Review must be at least 5 characters").max(2000),
});

export const messageCreateSchema = z.object({
  conversationId: z.string().optional(),
  recipientId: z.string().optional(),
  serviceId: z.string().optional(),
  content: z.string().min(1, "Message cannot be empty").max(4000),
});

export const payoutRequestSchema = z.object({
  method: z.enum(["BANK_TRANSFER", "PAYPAL", "STRIPE_CONNECT"]).default("BANK_TRANSFER"),
  accountDetails: z.record(z.string(), z.string()).optional(),
});

export const offerCreateSchema = z.object({
  title: z.string().min(5).max(160),
  description: z.string().min(15).max(2000),
  budget: z.coerce.number().positive().optional(),
  location: z.string().max(120).optional(),
  categoryId: z.string().optional(),
});

export const quoteCreateSchema = z.object({
  offerId: z.string().min(1),
  quotedPrice: z.coerce.number().positive(),
  message: z.string().min(5).max(1500),
});

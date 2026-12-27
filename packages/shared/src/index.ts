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

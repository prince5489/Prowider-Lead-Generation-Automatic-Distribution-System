import { z } from "zod";
import { normalizeMobileNumber } from "@/lib/phone";

export const createLeadSchema = z.object({
  customerName: z
    .string({ required_error: "Customer name is required." })
    .trim()
    .min(2, "Customer name must be at least 2 characters.")
    .max(120, "Customer name must be at most 120 characters."),
  mobileNumber: z
    .string({ required_error: "Mobile number is required." })
    .trim()
    .min(10, "Please enter a valid mobile number.")
    .max(20, "Mobile number is too long.")
    .transform((val, ctx) => {
      try {
        return normalizeMobileNumber(val);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : "Invalid mobile number.",
        });
        return z.NEVER;
      }
    }),
  city: z
    .string({ required_error: "City is required." })
    .trim()
    .min(2, "City must be at least 2 characters.")
    .max(80, "City must be at most 80 characters."),
  serviceId: z
    .string({ required_error: "Please select a service." })
    .trim()
    .min(1, "Please select a service.")
    .max(64, "Invalid service identifier."),
  description: z
    .string({ required_error: "Description is required." })
    .trim()
    .min(5, "Description must be at least 5 characters.")
    .max(1500, "Description must be at most 1500 characters."),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const subscribeSchema = z.object({
  providerId: z.string().trim().min(1, "Provider ID is required.").max(64),
});

export const paymentWebhookSchema = z.object({
  eventId: z.string().trim().min(3, "eventId is required.").max(128),
  eventType: z.enum(["payment.success", "payment.failed"]),
  paymentId: z.string().trim().min(3, "paymentId is required.").max(128),
  providerId: z.string().trim().min(1, "providerId is required.").max(64),
  amount: z.number().int().positive("Amount must be a positive integer."),
  currency: z
    .string()
    .trim()
    .min(3)
    .max(10)
    .transform((v) => v.toUpperCase()),
});

export type PaymentWebhookInput = z.infer<typeof paymentWebhookSchema>;

export const retryAllocationSchema = z.object({
  leadId: z.string().trim().min(1).max(64).optional(),
  all: z.boolean().optional(),
});

export const retryNotificationSchema = z.object({
  notificationId: z.string().trim().min(1).max(64).optional(),
  allFailed: z.boolean().optional(),
  simulateFailure: z.boolean().optional(),
});

export const loginSchema = z.object({
  password: z.string().min(1, "Password is required.").max(200),
});

export const generateLeadsSchema = z.object({
  mode: z.enum(["single", "concurrent_10", "concurrent_20", "duplicate_race", "cross_service"]),
  serviceSelection: z.enum(["service-1", "service-2", "service-3", "mixed"]).default("mixed"),
});

export const simulatePaymentSchema = z.object({
  action: z.enum([
    "create_subscription",
    "simulate_success",
    "simulate_failed",
    "duplicate_event",
    "new_event_same_payment",
    "invalid_signature",
  ]),
  providerId: z.string().trim().min(1).max(64),
  paymentExternalId: z.string().trim().min(1).max(128).optional(),
  eventId: z.string().trim().min(1).max(128).optional(),
});

export const updateProviderStatusSchema = z.object({
  providerId: z.string().trim().min(1).max(64),
  isActive: z.boolean(),
});

export const dashboardQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  serviceId: z.string().trim().max(64).optional(),
  providerId: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});

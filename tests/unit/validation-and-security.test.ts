import { describe, it, expect, beforeEach } from "vitest";
import { normalizeMobileNumber } from "@/lib/phone";
import { computeWebhookSignature, verifyWebhookSignature } from "@/lib/webhook";
import {
  createSessionToken,
  verifyEvaluatorPassword,
  verifySessionToken,
} from "@/lib/auth";
import { createLeadSchema, paymentWebhookSchema } from "@/validators";
import { redactMobile } from "@/lib/logger";

describe("Phone normalization & validation", () => {
  it("normalizes Indian formatting variants to the same 10-digit string", () => {
    expect(normalizeMobileNumber("9999999999")).toBe("9999999999");
    expect(normalizeMobileNumber("+91 99999-99999")).toBe("9999999999");
    expect(normalizeMobileNumber("09999999999")).toBe("9999999999");
    expect(normalizeMobileNumber("919999999999")).toBe("9999999999");
  });

  it("rejects malformed or short phone numbers", () => {
    expect(() => normalizeMobileNumber("12345")).toThrow();
    expect(() => normalizeMobileNumber("99abc99999")).toThrow();
    expect(() => normalizeMobileNumber("   ")).toThrow();
  });

  it("validates and trims lead creation input", () => {
    const parsed = createLeadSchema.parse({
      customerName: "  Priya Nair  ",
      mobileNumber: "+91 98765-43210",
      city: "  Bengaluru  ",
      serviceId: "svc_1",
      description: "  Need home shifting next week.  ",
    });
    expect(parsed.customerName).toBe("Priya Nair");
    expect(parsed.mobileNumber).toBe("9876543210");
    expect(parsed.city).toBe("Bengaluru");
    expect(parsed.description).toBe("Need home shifting next week.");
  });

  it("rejects missing required fields", () => {
    const res = createLeadSchema.safeParse({
      customerName: "",
      mobileNumber: "9876543210",
      city: "Pune",
      serviceId: "",
      description: "hi",
    });
    expect(res.success).toBe(false);
  });

  it("redacts mobile numbers safely", () => {
    expect(redactMobile("9876543210")).toBe("98******10");
  });
});

describe("Webhook HMAC-SHA256 verification", () => {
  const secret = "test_webhook_secret_at_least_16_chars";
  const rawBody = JSON.stringify({
    eventId: "evt_123",
    eventType: "payment.success",
    paymentId: "pay_456",
    providerId: "prov_1",
    amount: 99900,
    currency: "INR",
  });

  it("accepts valid raw hex and sha256= prefixed signatures", () => {
    const sig = computeWebhookSignature(rawBody, secret);
    expect(verifyWebhookSignature(rawBody, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(rawBody, `sha256=${sig}`, secret)).toBe(true);
  });

  it("rejects tampered body, wrong secret, missing or malformed signatures", () => {
    const sig = computeWebhookSignature(rawBody, secret);
    expect(verifyWebhookSignature(rawBody + " ", sig, secret)).toBe(false);
    expect(verifyWebhookSignature(rawBody, sig, "wrong_secret_value_123")).toBe(false);
    expect(verifyWebhookSignature(rawBody, null, secret)).toBe(false);
    expect(verifyWebhookSignature(rawBody, "not-a-hex-digest", secret)).toBe(false);
  });

  it("rejects unsupported webhook event types", () => {
    const parsed = paymentWebhookSchema.safeParse({
      eventId: "evt_123",
      eventType: "payment.refunded",
      paymentId: "pay_456",
      providerId: "prov_1",
      amount: 99900,
      currency: "INR",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("Evaluator auth tokens", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "unit_test_session_secret_0123456789abcdef";
    process.env.EVALUATOR_PASSWORD = "eval-password-123";
  });

  it("verifies evaluator password using timing-safe comparison", () => {
    expect(verifyEvaluatorPassword("eval-password-123")).toBe(true);
    expect(verifyEvaluatorPassword("wrong-password")).toBe(false);
  });

  it("signs and verifies session tokens and rejects tampered tokens", () => {
    const { token } = createSessionToken();
    const payload = verifySessionToken(token);
    expect(payload?.role).toBe("evaluator");
    expect(verifySessionToken(`${token}tampered`)).toBeNull();
    expect(verifySessionToken("invalid")).toBeNull();
  });
});

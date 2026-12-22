import crypto from "crypto";
import { AppError } from "@/lib/errors";

export const WEBHOOK_SIGNATURE_HEADER = "x-webhook-signature";

export function getWebhookSecret(): string {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || secret.length < 16) {
    throw new AppError(
      "WEBHOOK_NOT_CONFIGURED",
      "Webhook secret is not configured on the server (WEBHOOK_SECRET).",
      503
    );
  }
  return secret;
}

/**
 * Generates an HMAC-SHA256 hex signature over the exact raw request body.
 */
export function computeWebhookSignature(rawBody: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

/**
 * Verifies an incoming HMAC-SHA256 signature using a timing-safe comparison.
 * Accepts either raw hex digest or "sha256=<hex>" format.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;
  const trimmed = signatureHeader.trim();
  const candidateHex = trimmed.startsWith("sha256=") ? trimmed.slice(7) : trimmed;

  if (!/^[a-fA-F0-9]{64}$/.test(candidateHex)) {
    return false;
  }

  const expectedHex = computeWebhookSignature(rawBody, secret);
  const candidateBuf = Buffer.from(candidateHex.toLowerCase(), "hex");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");

  if (candidateBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(candidateBuf, expectedBuf);
}

export function getExpectedSubscriptionAmount(): number {
  const raw = process.env.SUBSCRIPTION_AMOUNT ?? "99900";
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return 99900;
  }
  return parsed;
}

export function getExpectedSubscriptionCurrency(): string {
  return (process.env.SUBSCRIPTION_CURRENCY ?? "INR").trim().toUpperCase();
}

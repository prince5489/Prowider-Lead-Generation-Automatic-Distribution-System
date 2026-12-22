import {
  jsonSuccess,
  handleApiError,
  assertContentLength,
  AppError,
} from "@/lib/errors";
import { WEBHOOK_SIGNATURE_HEADER } from "@/lib/webhook";
import { paymentWebhookSchema } from "@/validators";
import {
  assertValidWebhookSignature,
  processPaymentWebhookEvent,
} from "@/services/payment.service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertContentLength(request, 64 * 1024);

    // 1. Read EXACT raw body before any JSON parsing
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 64 * 1024) {
      throw new AppError("PAYLOAD_TOO_LARGE", "Webhook payload exceeds limit.", 413);
    }

    // 2. Verify HMAC-SHA256 signature with timing-safe comparison BEFORE DB writes
    const signatureHeader = request.headers.get(WEBHOOK_SIGNATURE_HEADER);
    assertValidWebhookSignature(rawBody, signatureHeader);

    // 3. Parse JSON & validate schema strictly
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawBody);
    } catch {
      throw new AppError("INVALID_JSON", "Malformed JSON webhook payload.", 400);
    }
    const parsed = paymentWebhookSchema.parse(rawJson);

    // 4. Process atomically with advisory lock and idempotency checks
    const result = await processPaymentWebhookEvent(parsed);

    const message = result.duplicate
      ? `Duplicate webhook event acknowledged idempotently (${result.processingStatus}).`
      : result.paymentStatus === "SUCCESS"
        ? "Payment verified. Subscription activated and new quota cycle created."
        : "Failed payment recorded. Subscription and quota unchanged.";

    return jsonSuccess(
      message,
      {
        signatureValid: true,
        ...result,
      },
      200
    );
  } catch (error) {
    return handleApiError(error, "POST /api/webhook/payment-success");
  }
}

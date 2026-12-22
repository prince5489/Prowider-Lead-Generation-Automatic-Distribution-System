import crypto from "crypto";
import { jsonSuccess, handleApiError, readJsonBodyWithLimit, AppError } from "@/lib/errors";
import { requireEvaluatorMutation } from "@/lib/auth";
import {
  computeWebhookSignature,
  getExpectedSubscriptionAmount,
  getExpectedSubscriptionCurrency,
  getWebhookSecret,
  WEBHOOK_SIGNATURE_HEADER,
} from "@/lib/webhook";
import { simulatePaymentSchema } from "@/validators";
import { prisma } from "@/lib/prisma";
import { createPendingSubscription } from "@/services/payment.service";
import { POST as webhookPostHandler } from "@/app/api/webhook/payment-success/route";

export const dynamic = "force-dynamic";

async function invokeVerifiedWebhook(rawBody: string, signature: string) {
  const webhookRequest = new Request("http://internal.prowider/api/webhook/payment-success", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [WEBHOOK_SIGNATURE_HEADER]: signature,
    },
    body: rawBody,
  });

  const response = await webhookPostHandler(webhookRequest);
  const status = response.status;
  const json = await response.json();
  return { status, body: json };
}

export async function POST(request: Request) {
  try {
    requireEvaluatorMutation(request);
    const body = await readJsonBodyWithLimit(request, 8 * 1024);
    const parsed = simulatePaymentSchema.parse(body);

    const quotaBeforeRow = await prisma.providerQuota.findFirst({
      where: { providerId: parsed.providerId, isCurrent: true },
    });
    const quotaBefore = quotaBeforeRow
      ? {
          periodKey: quotaBeforeRow.periodKey,
          quotaLimit: quotaBeforeRow.quotaLimit,
          usedCount: quotaBeforeRow.usedCount,
          remaining: quotaBeforeRow.quotaLimit - quotaBeforeRow.usedCount,
        }
      : null;

    if (parsed.action === "create_subscription") {
      const created = await createPendingSubscription(parsed.providerId, "test-tools");
      return jsonSuccess("Pending subscription created.", {
        action: parsed.action,
        paymentId: created.externalPaymentId,
        eventId: null,
        paymentStatus: created.paymentStatus,
        subscriptionStatus: created.subscriptionStatus,
        quotaBefore,
        quotaAfter: quotaBefore,
        duplicate: false,
        signatureValid: null,
        webhookStatusCode: 201,
        webhookResponse: created,
      });
    }

    // Resolve target payment (specified or latest for this provider)
    const targetPayment = parsed.paymentExternalId
      ? await prisma.payment.findUnique({
          where: { externalPaymentId: parsed.paymentExternalId },
          include: { events: { orderBy: { createdAt: "desc" }, take: 1 } },
        })
      : await prisma.payment.findFirst({
          where: { providerId: parsed.providerId },
          orderBy: { createdAt: "desc" },
          include: { events: { orderBy: { createdAt: "desc" }, take: 1 } },
        });

    if (!targetPayment) {
      throw new AppError(
        "NO_PAYMENT_FOUND",
        "No payment found for this provider. Create a pending subscription first.",
        404
      );
    }

    const secret = getWebhookSecret();
    const amount = targetPayment.amount ?? getExpectedSubscriptionAmount();
    const currency = targetPayment.currency ?? getExpectedSubscriptionCurrency();

    let eventId = parsed.eventId ?? `evt_${crypto.randomBytes(8).toString("hex")}`;
    let eventType: "payment.success" | "payment.failed" = "payment.success";

    if (parsed.action === "simulate_failed") {
      eventType = "payment.failed";
    } else if (parsed.action === "duplicate_event") {
      const lastEvent = targetPayment.events[0];
      if (!lastEvent) {
        throw new AppError(
          "NO_PREVIOUS_EVENT",
          "No prior webhook event exists for this payment. Simulate success or failure first.",
          400
        );
      }
      eventId = lastEvent.externalEventId;
      eventType =
        lastEvent.eventType === "payment.failed" ? "payment.failed" : "payment.success";
    } else if (parsed.action === "new_event_same_payment") {
      eventId = `evt_replay_${crypto.randomBytes(6).toString("hex")}`;
      eventType = "payment.success";
    } else if (parsed.action === "invalid_signature") {
      eventType = "payment.success";
    }

    const payload = {
      eventId,
      eventType,
      paymentId: targetPayment.externalPaymentId,
      providerId: targetPayment.providerId,
      amount,
      currency,
    };

    const rawBody = JSON.stringify(payload);
    // For invalid_signature, deliberately send a wrong HMAC digest
    const signature =
      parsed.action === "invalid_signature"
        ? "0".repeat(64)
        : computeWebhookSignature(rawBody, secret);

    const webhookResult = await invokeVerifiedWebhook(rawBody, signature);

    const quotaAfterRow = await prisma.providerQuota.findFirst({
      where: { providerId: parsed.providerId, isCurrent: true },
    });
    const quotaAfter = quotaAfterRow
      ? {
          periodKey: quotaAfterRow.periodKey,
          quotaLimit: quotaAfterRow.quotaLimit,
          usedCount: quotaAfterRow.usedCount,
          remaining: quotaAfterRow.quotaLimit - quotaAfterRow.usedCount,
        }
      : null;

    const refreshedPayment = await prisma.payment.findUnique({
      where: { id: targetPayment.id },
      include: { subscription: true },
    });

    return jsonSuccess("Webhook simulation executed through verified webhook handler.", {
      action: parsed.action,
      paymentId: targetPayment.externalPaymentId,
      eventId,
      paymentStatus: refreshedPayment?.status ?? targetPayment.status,
      subscriptionStatus: refreshedPayment?.subscription.status ?? null,
      quotaBefore,
      quotaAfter,
      duplicate: Boolean(webhookResult.body?.data?.duplicate),
      signatureValid: webhookResult.status !== 401,
      webhookStatusCode: webhookResult.status,
      webhookResponse: webhookResult.body,
    });
  } catch (error) {
    return handleApiError(error, "POST /api/test-tools/simulate-payment");
  }
}

import crypto from "crypto";
import { PaymentStatus, Prisma, SubscriptionStatus } from "@prisma/client";
import { prisma, acquireAllocationLock, withTransactionRetry } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import {
  getExpectedSubscriptionAmount,
  getExpectedSubscriptionCurrency,
  getWebhookSecret,
  verifyWebhookSignature,
} from "@/lib/webhook";
import { type PaymentWebhookInput } from "@/validators";
import { logger } from "@/lib/logger";

const SUBSCRIPTION_CYCLE_DAYS = 30;

export function buildSubscriptionPeriodKey(subscriptionId: string, now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}-sub-${subscriptionId.slice(-8)}`;
}

/**
 * Creates a PENDING subscription and PENDING payment record.
 * NEVER activates subscription or resets quota.
 */
export async function createPendingSubscription(providerId: string, actor = "evaluator") {
  const provider = await prisma.provider.findUnique({
    where: { id: providerId },
    select: { id: true, name: true, monthlyQuota: true },
  });

  if (!provider) {
    throw new AppError("PROVIDER_NOT_FOUND", "Selected provider does not exist.", 404);
  }

  const amount = getExpectedSubscriptionAmount();
  const currency = getExpectedSubscriptionCurrency();
  const externalPaymentId = `pay_${crypto.randomBytes(10).toString("hex")}`;

  const result = await prisma.$transaction(async (tx) => {
    const subscription = await tx.subscription.create({
      data: {
        providerId: provider.id,
        status: SubscriptionStatus.PENDING,
      },
    });

    const payment = await tx.payment.create({
      data: {
        providerId: provider.id,
        subscriptionId: subscription.id,
        externalPaymentId,
        amount,
        currency,
        status: PaymentStatus.PENDING,
      },
    });

    await tx.auditLog.create({
      data: {
        action: "SUBSCRIPTION_CREATED_PENDING",
        entityType: "Payment",
        entityId: payment.id,
        actor,
        details: {
          providerId: provider.id,
          providerName: provider.name,
          subscriptionId: subscription.id,
          externalPaymentId,
          amount,
          currency,
        },
      },
    });

    return { subscription, payment };
  });

  return {
    subscriptionId: result.subscription.id,
    subscriptionStatus: result.subscription.status,
    paymentId: result.payment.id,
    externalPaymentId: result.payment.externalPaymentId,
    providerId: provider.id,
    providerName: provider.name,
    amount: result.payment.amount,
    currency: result.payment.currency,
    paymentStatus: result.payment.status,
    createdAt: result.payment.createdAt.toISOString(),
  };
}

export interface WebhookProcessResult {
  duplicate: boolean;
  processingStatus: string;
  eventId: string;
  eventType: string;
  paymentId: string;
  paymentStatus: PaymentStatus;
  subscriptionStatus: SubscriptionStatus;
  quotaBefore: { quotaLimit: number; usedCount: number; remaining: number } | null;
  quotaAfter: { quotaLimit: number; usedCount: number; remaining: number; periodKey: string } | null;
}

/**
 * Verifies the HMAC-SHA256 signature against the exact raw request body.
 */
export function assertValidWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined
): void {
  const secret = getWebhookSecret();
  const valid = verifyWebhookSignature(rawBody, signatureHeader, secret);
  if (!valid) {
    logger.warn("Rejected webhook with invalid or missing signature");
    throw new AppError(
      "INVALID_WEBHOOK_SIGNATURE",
      "Invalid or missing X-Webhook-Signature header.",
      401
    );
  }
}

/**
 * Processes a verified payment webhook event (payment.success or payment.failed)
 * atomically with advisory-lock concurrency protection and full idempotency.
 */
export async function processPaymentWebhookEvent(
  payload: PaymentWebhookInput
): Promise<WebhookProcessResult> {
  return withTransactionRetry(async () =>
    prisma.$transaction(
      async (tx) => {
        // Share the exact same advisory lock as lead allocation so quota resets
        // never race with active lead assignments.
        await acquireAllocationLock(tx);

        // 1. Check duplicate externalEventId
        const existingEvent = await tx.paymentEvent.findUnique({
          where: { externalEventId: payload.eventId },
          include: {
            payment: {
              include: { subscription: true },
            },
          },
        });

        if (existingEvent) {
          const currentQuota = existingEvent.payment
            ? await tx.providerQuota.findFirst({
                where: { providerId: existingEvent.payment.providerId, isCurrent: true },
              })
            : null;
          const quotaSnapshot = currentQuota
            ? {
                quotaLimit: currentQuota.quotaLimit,
                usedCount: currentQuota.usedCount,
                remaining: currentQuota.quotaLimit - currentQuota.usedCount,
                periodKey: currentQuota.periodKey,
              }
            : null;

          return {
            duplicate: true,
            processingStatus: "IGNORED_DUPLICATE_EVENT",
            eventId: payload.eventId,
            eventType: payload.eventType,
            paymentId: payload.paymentId,
            paymentStatus: existingEvent.payment?.status ?? PaymentStatus.PENDING,
            subscriptionStatus:
              existingEvent.payment?.subscription.status ?? SubscriptionStatus.PENDING,
            quotaBefore: quotaSnapshot,
            quotaAfter: quotaSnapshot,
          };
        }

        // 2. Load corresponding payment by externalPaymentId
        const payment = await tx.payment.findUnique({
          where: { externalPaymentId: payload.paymentId },
          include: {
            provider: true,
            subscription: true,
          },
        });

        if (!payment) {
          throw new AppError(
            "PAYMENT_NOT_FOUND",
            `Payment reference ${payload.paymentId} does not exist.`,
            404
          );
        }

        // 3. Verify ownership, amount, and currency
        if (payment.providerId !== payload.providerId) {
          throw new AppError(
            "PAYMENT_PROVIDER_MISMATCH",
            "Webhook providerId does not match payment record.",
            400
          );
        }
        if (payment.amount !== payload.amount) {
          throw new AppError(
            "PAYMENT_AMOUNT_MISMATCH",
            `Webhook amount (${payload.amount}) does not match expected payment amount (${payment.amount}).`,
            400
          );
        }
        if (payment.currency.toUpperCase() !== payload.currency.toUpperCase()) {
          throw new AppError(
            "PAYMENT_CURRENCY_MISMATCH",
            `Webhook currency (${payload.currency}) does not match expected currency (${payment.currency}).`,
            400
          );
        }

        const currentQuotaBefore = await tx.providerQuota.findFirst({
          where: { providerId: payment.providerId, isCurrent: true },
        });
        const quotaBefore = currentQuotaBefore
          ? {
              quotaLimit: currentQuotaBefore.quotaLimit,
              usedCount: currentQuotaBefore.usedCount,
              remaining: currentQuotaBefore.quotaLimit - currentQuotaBefore.usedCount,
            }
          : null;

        // 4. Handle duplicate/late event for an already SUCCESS payment
        if (payment.status === PaymentStatus.SUCCESS) {
          await tx.paymentEvent.create({
            data: {
              externalEventId: payload.eventId,
              paymentId: payment.id,
              eventType: payload.eventType,
              payload: payload as unknown as Prisma.InputJsonValue,
              processingStatus: "IGNORED_PAYMENT_ALREADY_SUCCESS",
            },
          });

          await tx.auditLog.create({
            data: {
              action: "WEBHOOK_IGNORED_ALREADY_PROCESSED",
              entityType: "Payment",
              entityId: payment.id,
              actor: "webhook",
              details: {
                eventId: payload.eventId,
                eventType: payload.eventType,
                externalPaymentId: payment.externalPaymentId,
              },
            },
          });

          return {
            duplicate: true,
            processingStatus: "IGNORED_PAYMENT_ALREADY_SUCCESS",
            eventId: payload.eventId,
            eventType: payload.eventType,
            paymentId: payment.externalPaymentId,
            paymentStatus: payment.status,
            subscriptionStatus: payment.subscription.status,
            quotaBefore,
            quotaAfter: currentQuotaBefore
              ? {
                  quotaLimit: currentQuotaBefore.quotaLimit,
                  usedCount: currentQuotaBefore.usedCount,
                  remaining: currentQuotaBefore.quotaLimit - currentQuotaBefore.usedCount,
                  periodKey: currentQuotaBefore.periodKey,
                }
              : null,
          };
        }

        // 5. Handle FAILED event (never overwrites SUCCESS; never resets quota)
        if (payload.eventType === "payment.failed") {
          const updatedPayment = await tx.payment.update({
            where: { id: payment.id },
            data: {
              status: PaymentStatus.FAILED,
              processedAt: new Date(),
            },
          });

          await tx.paymentEvent.create({
            data: {
              externalEventId: payload.eventId,
              paymentId: payment.id,
              eventType: payload.eventType,
              payload: payload as unknown as Prisma.InputJsonValue,
              processingStatus: "PROCESSED_FAILED",
            },
          });

          await tx.auditLog.create({
            data: {
              action: "PAYMENT_FAILED",
              entityType: "Payment",
              entityId: payment.id,
              actor: "webhook",
              details: {
                eventId: payload.eventId,
                providerId: payment.providerId,
                externalPaymentId: payment.externalPaymentId,
              },
            },
          });

          return {
            duplicate: false,
            processingStatus: "PROCESSED_FAILED",
            eventId: payload.eventId,
            eventType: payload.eventType,
            paymentId: updatedPayment.externalPaymentId,
            paymentStatus: updatedPayment.status,
            subscriptionStatus: payment.subscription.status,
            quotaBefore,
            quotaAfter: currentQuotaBefore
              ? {
                  quotaLimit: currentQuotaBefore.quotaLimit,
                  usedCount: currentQuotaBefore.usedCount,
                  remaining: currentQuotaBefore.quotaLimit - currentQuotaBefore.usedCount,
                  periodKey: currentQuotaBefore.periodKey,
                }
              : null,
          };
        }

        // 6. Handle SUCCESS event atomically:
        //    - record event
        //    - mark payment SUCCESS
        //    - expire prior active subscriptions (preserve history)
        //    - activate this subscription for 30 days
        //    - retire previous current quota cycle (preserve history)
        //    - create new quota cycle with limit=10, usedCount=0 linked uniquely to subscriptionId
        const now = new Date();
        const expiresAt = new Date(now.getTime() + SUBSCRIPTION_CYCLE_DAYS * 24 * 60 * 60 * 1000);

        await tx.paymentEvent.create({
          data: {
            externalEventId: payload.eventId,
            paymentId: payment.id,
            eventType: payload.eventType,
            payload: payload as unknown as Prisma.InputJsonValue,
            processingStatus: "PROCESSED_SUCCESS",
            processedAt: now,
          },
        });

        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: PaymentStatus.SUCCESS,
            processedAt: now,
          },
        });

        await tx.subscription.updateMany({
          where: {
            providerId: payment.providerId,
            status: SubscriptionStatus.ACTIVE,
            id: { not: payment.subscriptionId },
          },
          data: {
            status: SubscriptionStatus.EXPIRED,
          },
        });

        const activatedSub = await tx.subscription.update({
          where: { id: payment.subscriptionId },
          data: {
            status: SubscriptionStatus.ACTIVE,
            startedAt: now,
            expiresAt,
          },
        });

        // Retire previous current quota cycle(s) WITHOUT deleting historical records or lead assignments
        await tx.providerQuota.updateMany({
          where: { providerId: payment.providerId, isCurrent: true },
          data: { isCurrent: false },
        });

        const quotaLimit = payment.provider.monthlyQuota || 10;
        const periodKey = buildSubscriptionPeriodKey(activatedSub.id, now);
        const newQuota = await tx.providerQuota.create({
          data: {
            providerId: payment.providerId,
            periodKey,
            quotaLimit,
            usedCount: 0,
            isCurrent: true,
            subscriptionCycleId: activatedSub.id,
          },
        });

        await tx.auditLog.create({
          data: {
            action: "QUOTA_CYCLE_RESET_BY_PAYMENT",
            entityType: "ProviderQuota",
            entityId: newQuota.id,
            actor: "webhook",
            details: {
              providerId: payment.providerId,
              providerName: payment.provider.name,
              paymentId: payment.id,
              externalPaymentId: payment.externalPaymentId,
              eventId: payload.eventId,
              newPeriodKey: periodKey,
              quotaLimit,
              previousQuotaUsed: quotaBefore?.usedCount ?? null,
            },
          },
        });

        return {
          duplicate: false,
          processingStatus: "PROCESSED_SUCCESS",
          eventId: payload.eventId,
          eventType: payload.eventType,
          paymentId: payment.externalPaymentId,
          paymentStatus: PaymentStatus.SUCCESS,
          subscriptionStatus: activatedSub.status,
          quotaBefore,
          quotaAfter: {
            quotaLimit: newQuota.quotaLimit,
            usedCount: newQuota.usedCount,
            remaining: newQuota.quotaLimit - newQuota.usedCount,
            periodKey: newQuota.periodKey,
          },
        };
      },
      { maxWait: 10000, timeout: 15000 }
    )
  );
}

export async function listPayments(limit = 30) {
  const payments = await prisma.payment.findMany({
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      provider: { select: { id: true, name: true } },
      subscription: { select: { id: true, status: true, startedAt: true, expiresAt: true } },
      events: {
        orderBy: { createdAt: "desc" },
        select: {
          externalEventId: true,
          eventType: true,
          processingStatus: true,
          processedAt: true,
        },
      },
    },
  });

  return payments.map((p) => ({
    id: p.id,
    externalPaymentId: p.externalPaymentId,
    providerId: p.providerId,
    providerName: p.provider.name,
    amount: p.amount,
    currency: p.currency,
    status: p.status,
    subscriptionId: p.subscriptionId,
    subscriptionStatus: p.subscription.status,
    subscriptionExpiresAt: p.subscription.expiresAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    processedAt: p.processedAt?.toISOString() ?? null,
    events: p.events.map((e) => ({
      externalEventId: e.externalEventId,
      eventType: e.eventType,
      processingStatus: e.processingStatus,
      processedAt: e.processedAt.toISOString(),
    })),
  }));
}

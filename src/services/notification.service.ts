import nodemailer from "nodemailer";
import { NotificationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

const STALE_PROCESSING_MINUTES = 2;

export interface NotificationDispatchResult {
  id: string;
  status: NotificationStatus;
  deliveryMode: "smtp" | "simulation";
  attemptCount: number;
  lastError: string | null;
}

function getEffectiveNotificationMode(): "smtp" | "simulation" {
  const configured = (process.env.NOTIFICATION_MODE ?? "simulation").trim().toLowerCase();
  const hasSmtpCreds = Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  );
  if (configured === "smtp" && hasSmtpCreds) {
    return "smtp";
  }
  return "simulation";
}

function createTransporter() {
  const port = Number(process.env.SMTP_PORT ?? "587");
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

/**
 * Atomically claims a notification job so two concurrent retry workers cannot
 * process the same job simultaneously. Also recovers abandoned PROCESSING jobs.
 */
async function claimNotificationJob(notificationId: string): Promise<{
  id: string;
  attemptCount: number;
  providerEmail: string;
  providerName: string;
  customerName: string;
  city: string;
  serviceName: string;
  leadId: string;
} | null> {
  const staleCutoff = new Date(Date.now() - STALE_PROCESSING_MINUTES * 60 * 1000);

  const claimed = await prisma.$queryRaw<Array<{ id: string; attemptCount: number }>>`
    UPDATE "Notification"
    SET "status" = 'PROCESSING'::"NotificationStatus",
        "lockedAt" = NOW(),
        "attemptCount" = "attemptCount" + 1,
        "updatedAt" = NOW()
    WHERE "id" = ${notificationId}
      AND (
        "status" IN ('PENDING'::"NotificationStatus", 'FAILED'::"NotificationStatus")
        OR ("status" = 'PROCESSING'::"NotificationStatus" AND "lockedAt" IS NOT NULL AND "lockedAt" < ${staleCutoff})
      )
    RETURNING "id", "attemptCount"
  `;

  const row = claimed[0];
  if (!row) return null;

  const details = await prisma.notification.findUnique({
    where: { id: notificationId },
    include: {
      provider: { select: { name: true, email: true } },
      lead: {
        select: {
          id: true,
          customerName: true,
          city: true,
          service: { select: { name: true } },
        },
      },
    },
  });

  if (!details) return null;

  return {
    id: row.id,
    attemptCount: row.attemptCount,
    providerEmail: details.provider.email,
    providerName: details.provider.name,
    customerName: details.lead.customerName,
    city: details.lead.city,
    serviceName: details.lead.service.name,
    leadId: details.lead.id,
  };
}

/**
 * Sends or simulates delivery for a list of notification job IDs.
 * Never modifies lead assignments or provider quotas.
 */
export async function dispatchNotifications(
  notificationIds: string[],
  options?: { simulateFailure?: boolean }
): Promise<NotificationDispatchResult[]> {
  const mode = getEffectiveNotificationMode();
  const simulateFailure = Boolean(options?.simulateFailure);
  const results: NotificationDispatchResult[] = [];

  for (const id of notificationIds) {
    const job = await claimNotificationJob(id);
    if (!job) continue;

    try {
      if (simulateFailure) {
        throw new Error(
          "SIMULATED_DELIVERY_FAILURE: Simulated SMTP transport failure for recovery testing."
        );
      }

      if (mode === "smtp") {
        const transporter = createTransporter();
        await transporter.sendMail({
          from: process.env.SMTP_FROM ?? "no-reply@prowider.example",
          to: job.providerEmail,
          subject: `New Prowider Lead Assigned: ${job.serviceName} (${job.city})`,
          text: [
            `Hello ${job.providerName},`,
            "",
            `A new lead has been assigned to you on Prowider.`,
            `Service: ${job.serviceName}`,
            `Customer: ${job.customerName}`,
            `City: ${job.city}`,
            `Lead ID: ${job.leadId}`,
            "",
            `Please sign in to the Prowider dashboard to view full enquiry details.`,
          ].join("\n"),
        });
      }

      const updated = await prisma.notification.update({
        where: { id: job.id },
        data: {
          status: NotificationStatus.SENT,
          deliveryMode: mode,
          lastError: null,
          nextRetryAt: null,
          lockedAt: null,
          sentAt: new Date(),
        },
      });

      results.push({
        id: updated.id,
        status: updated.status,
        deliveryMode: mode,
        attemptCount: updated.attemptCount,
        lastError: null,
      });
    } catch (error) {
      const errMessage =
        error instanceof Error ? error.message.slice(0, 500) : "Unknown notification error";
      const backoffMs = Math.min(60 * 60 * 1000, 30 * 1000 * Math.pow(2, Math.max(0, job.attemptCount - 1)));
      const nextRetryAt = new Date(Date.now() + backoffMs);

      const updated = await prisma.notification.update({
        where: { id: job.id },
        data: {
          status: NotificationStatus.FAILED,
          deliveryMode: mode,
          lastError: errMessage,
          nextRetryAt,
          lockedAt: null,
        },
      });

      logger.warn("Notification delivery failed", {
        notificationId: job.id,
        attemptCount: job.attemptCount,
        deliveryMode: mode,
      });

      results.push({
        id: updated.id,
        status: updated.status,
        deliveryMode: mode,
        attemptCount: updated.attemptCount,
        lastError: errMessage,
      });
    }
  }

  return results;
}

/**
 * Retries one notification or all failed/abandoned notifications.
 */
export async function retryNotifications(options: {
  notificationId?: string;
  allFailed?: boolean;
  simulateFailure?: boolean;
}): Promise<{
  attempted: number;
  sent: number;
  failed: number;
  mode: "smtp" | "simulation";
  results: NotificationDispatchResult[];
}> {
  const mode = getEffectiveNotificationMode();
  const staleCutoff = new Date(Date.now() - STALE_PROCESSING_MINUTES * 60 * 1000);

  let targetIds: string[];
  if (options.notificationId) {
    targetIds = [options.notificationId];
  } else {
    const jobs = await prisma.notification.findMany({
      where: {
        OR: [
          { status: NotificationStatus.FAILED },
          { status: NotificationStatus.PENDING },
          {
            status: NotificationStatus.PROCESSING,
            lockedAt: { lt: staleCutoff },
          },
        ],
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    targetIds = jobs.map((j) => j.id);
  }

  const results = await dispatchNotifications(targetIds, {
    simulateFailure: options.simulateFailure,
  });

  return {
    attempted: targetIds.length,
    sent: results.filter((r) => r.status === NotificationStatus.SENT).length,
    failed: results.filter((r) => r.status === NotificationStatus.FAILED).length,
    mode,
    results,
  };
}

export async function listNotifications(limit = 50) {
  const mode = getEffectiveNotificationMode();
  const rows = await prisma.notification.findMany({
    take: limit,
    orderBy: { updatedAt: "desc" },
    include: {
      provider: { select: { id: true, name: true, email: true } },
      lead: {
        select: {
          id: true,
          customerName: true,
          city: true,
          service: { select: { name: true } },
        },
      },
    },
  });

  return {
    mode,
    items: rows.map((r) => ({
      id: r.id,
      assignmentId: r.assignmentId,
      leadId: r.leadId,
      customerName: r.lead.customerName,
      serviceName: r.lead.service.name,
      providerId: r.providerId,
      providerName: r.provider.name,
      status: r.status,
      deliveryMode: r.deliveryMode ?? mode,
      attemptCount: r.attemptCount,
      lastError: r.lastError,
      nextRetryAt: r.nextRetryAt?.toISOString() ?? null,
      sentAt: r.sentAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
  };
}

/**
 * Forces a recent notification into FAILED state for evaluator testing without
 * altering any lead assignment or provider quota.
 */
export async function simulateLatestNotificationFailure(notificationId?: string) {
  const target = notificationId
    ? await prisma.notification.findUnique({ where: { id: notificationId } })
    : await prisma.notification.findFirst({
        orderBy: { createdAt: "desc" },
      });

  if (!target) {
    return null;
  }

  return prisma.notification.update({
    where: { id: target.id },
    data: {
      status: NotificationStatus.FAILED,
      lastError: "SIMULATED_SMTP_FAILURE: Marked failed by evaluator for recovery testing.",
      attemptCount: { increment: 1 },
      lockedAt: null,
      nextRetryAt: new Date(Date.now() + 60 * 1000),
      deliveryMode: getEffectiveNotificationMode(),
    },
  });
}

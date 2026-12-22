import "dotenv/config";
import crypto from "crypto";
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { PrismaClient } from "@prisma/client";
import { seedDatabase } from "../../prisma/seed";
import { submitCustomerEnquiry } from "@/services/lead.service";
import { retryPendingAllocations } from "@/services/allocation.service";
import {
  createPendingSubscription,
  processPaymentWebhookEvent,
} from "@/services/payment.service";
import {
  retryNotifications,
  simulateLatestNotificationFailure,
} from "@/services/notification.service";
import { runDatabaseConsistencyChecks } from "@/services/consistency.service";
import { updateProviderActiveStatus } from "@/services/provider.service";

const testDbUrl = process.env.TEST_DATABASE_URL;
const hasTestDb = Boolean(testDbUrl && testDbUrl.startsWith("postgres"));

describe.skipIf(!hasTestDb)("Prowider PostgreSQL Integration & Concurrency Suite", () => {
  let db: PrismaClient;

  beforeAll(async () => {
    process.env.DATABASE_URL = testDbUrl;
    process.env.WEBHOOK_SECRET = "integration_webhook_secret_0123456789";
    process.env.NOTIFICATION_MODE = "simulation";
    db = new PrismaClient({ datasources: { db: { url: testDbUrl } } });
    await db.$connect();
  });

  beforeEach(async () => {
    await db.$executeRawUnsafe(`
      TRUNCATE TABLE
        "Notification",
        "LeadAssignment",
        "Lead",
        "PaymentEvent",
        "Payment",
        "ProviderQuota",
        "Subscription",
        "AllocationRotation",
        "AllocationRule",
        "ProviderService",
        "Provider",
        "Service",
        "AuditLog",
        "RateLimitEntry"
      CASCADE
    `);
    await seedDatabase(db);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("idempotent seed creates exactly 3 services, 8 providers, and keeps quotas intact", async () => {
    await seedDatabase(db);
    expect(await db.service.count()).toBe(3);
    expect(await db.provider.count()).toBe(8);
    expect(await db.providerQuota.count({ where: { isCurrent: true } })).toBe(8);
  });

  it("enforces duplicate mobile+service while permitting same mobile across different services", async () => {
    const s1 = await db.service.findUniqueOrThrow({ where: { slug: "service-1" } });
    const s2 = await db.service.findUniqueOrThrow({ where: { slug: "service-2" } });

    const r1 = await submitCustomerEnquiry({
      customerName: "Test User",
      mobileNumber: "9999999999",
      city: "Mumbai",
      serviceId: s1.id,
      description: "First request for Service 1",
    });
    expect(r1.allocation.status).toBe("ALLOCATED");

    const r2 = await submitCustomerEnquiry({
      customerName: "Test User",
      mobileNumber: "9999999999",
      city: "Mumbai",
      serviceId: s2.id,
      description: "Allowed request for Service 2",
    });
    expect(r2.allocation.status).toBe("ALLOCATED");

    await expect(
      submitCustomerEnquiry({
        customerName: "Duplicate User",
        mobileNumber: "9999999999",
        city: "Mumbai",
        serviceId: s1.id,
        description: "Should fail duplicate constraint",
      })
    ).rejects.toThrow();
  });

  it("handles 20 concurrent identical enquiries creating exactly 1 lead", async () => {
    const s1 = await db.service.findUniqueOrThrow({ where: { slug: "service-1" } });
    const settled = await Promise.allSettled(
      Array.from({ length: 20 }).map((_, idx) =>
        submitCustomerEnquiry({
          customerName: `Race ${idx}`,
          mobileNumber: "9888877777",
          city: "Pune",
          serviceId: s1.id,
          description: "Concurrent duplicate race test",
        })
      )
    );
    const okCount = settled.filter((s) => s.status === "fulfilled").length;
    expect(okCount).toBe(1);
    expect(await db.lead.count()).toBe(1);
  });

  it("handles 20 concurrent unique enquiries with zero consistency violations", async () => {
    const services = await db.service.findMany({ orderBy: { slug: "asc" } });
    await Promise.allSettled(
      Array.from({ length: 20 }).map((_, idx) => {
        const svc = services[idx % services.length]!;
        return submitCustomerEnquiry({
          customerName: `Load User ${idx}`,
          mobileNumber: `97000000${String(idx).padStart(2, "0")}`,
          city: "Bengaluru",
          serviceId: svc.id,
          description: `Parallel load test ${idx}`,
        });
      })
    );

    const report = await runDatabaseConsistencyChecks();
    expect(report.overallPassed).toBe(true);
  });

  it("creates pending allocation when mandatory provider is inactive and retries successfully", async () => {
    const s1 = await db.service.findUniqueOrThrow({ where: { slug: "service-1" } });
    const p1 = await db.provider.findUniqueOrThrow({ where: { name: "Provider 1" } });
    await updateProviderActiveStatus(p1.id, false, "test");

    const pending = await submitCustomerEnquiry({
      customerName: "Pending Customer",
      mobileNumber: "9666655555",
      city: "Delhi",
      serviceId: s1.id,
      description: "Should become pending because P1 is inactive",
    });
    expect(pending.allocation.status).toBe("PENDING_ALLOCATION");
    expect(pending.allocation.pendingReason).toContain("MANDATORY_PROVIDER_INACTIVE");
    expect(await db.leadAssignment.count({ where: { leadId: pending.lead.id } })).toBe(0);

    await updateProviderActiveStatus(p1.id, true, "test");
    const retry = await retryPendingAllocations({ leadId: pending.lead.id });
    expect(retry.allocated).toBe(1);
    expect(await db.leadAssignment.count({ where: { leadId: pending.lead.id } })).toBe(3);
  });

  it("payment webhook activates subscription, resets quota to 10, and is idempotent under replay", async () => {
    const s1 = await db.service.findUniqueOrThrow({ where: { slug: "service-1" } });
    const p1 = await db.provider.findUniqueOrThrow({ where: { name: "Provider 1" } });

    await submitCustomerEnquiry({
      customerName: "Buyer 1",
      mobileNumber: "9555544444",
      city: "Chennai",
      serviceId: s1.id,
      description: "Consume 1 quota from Provider 1",
    });

    const pending = await createPendingSubscription(p1.id, "test");
    expect(pending.paymentStatus).toBe("PENDING");
    expect(pending.subscriptionStatus).toBe("PENDING");

    const eventId = `evt_${crypto.randomBytes(6).toString("hex")}`;
    const res1 = await processPaymentWebhookEvent({
      eventId,
      eventType: "payment.success",
      paymentId: pending.externalPaymentId,
      providerId: p1.id,
      amount: pending.amount,
      currency: pending.currency,
    });
    expect(res1.duplicate).toBe(false);
    expect(res1.quotaAfter?.remaining).toBe(10);

    // Same event ID replay
    const res2 = await processPaymentWebhookEvent({
      eventId,
      eventType: "payment.success",
      paymentId: pending.externalPaymentId,
      providerId: p1.id,
      amount: pending.amount,
      currency: pending.currency,
    });
    expect(res2.duplicate).toBe(true);

    // Different event ID referencing same successful payment
    const res3 = await processPaymentWebhookEvent({
      eventId: `evt_other_${crypto.randomBytes(6).toString("hex")}`,
      eventType: "payment.success",
      paymentId: pending.externalPaymentId,
      providerId: p1.id,
      amount: pending.amount,
      currency: pending.currency,
    });
    expect(res3.duplicate).toBe(true);
    expect(await db.providerQuota.count({ where: { providerId: p1.id, isCurrent: true } })).toBe(1);
    expect(await db.leadAssignment.count({ where: { providerId: p1.id } })).toBe(1);
  });

  it("notification failure and retry never modify assignments or quota", async () => {
    const s1 = await db.service.findUniqueOrThrow({ where: { slug: "service-1" } });
    await submitCustomerEnquiry({
      customerName: "Notify Customer",
      mobileNumber: "9444433333",
      city: "Jaipur",
      serviceId: s1.id,
      description: "Test notification retry isolation",
    });

    const failed = await simulateLatestNotificationFailure();
    expect(failed?.status).toBe("FAILED");
    const assignmentsBefore = await db.leadAssignment.count();
    const quotaUsedBefore = (
      await db.providerQuota.findMany({ where: { isCurrent: true } })
    ).reduce((sum, q) => sum + q.usedCount, 0);

    const retry = await retryNotifications({ allFailed: true });
    expect(retry.sent).toBe(1);
    expect(await db.leadAssignment.count()).toBe(assignmentsBefore);
    const quotaUsedAfter = (
      await db.providerQuota.findMany({ where: { isCurrent: true } })
    ).reduce((sum, q) => sum + q.usedCount, 0);
    expect(quotaUsedAfter).toBe(quotaUsedBefore);
  });
});

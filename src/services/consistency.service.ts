import { prisma } from "@/lib/prisma";
import type { ConsistencyCheckItem, ConsistencyReportDTO } from "@/types";

/**
 * Runs real SQL & invariant checks against PostgreSQL.
 * Never fabricates PASS results.
 */
export async function runDatabaseConsistencyChecks(): Promise<ConsistencyReportDTO> {
  const [
    dupMobileService,
    dupLeadProvider,
    exceededQuotas,
    badAllocatedCounts,
    pendingWithAssignments,
    missingMandatory,
    quotaMismatches,
    dupQuotaCyclesPerSub,
    dupPaymentEvents,
  ] = await Promise.all([
    // 1. Duplicate (mobileNumber, serviceId)
    prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt FROM (
        SELECT "mobileNumber", "serviceId"
        FROM "Lead"
        GROUP BY "mobileNumber", "serviceId"
        HAVING COUNT(*) > 1
      ) t
    `,
    // 2. Duplicate (leadId, providerId)
    prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt FROM (
        SELECT "leadId", "providerId"
        FROM "LeadAssignment"
        GROUP BY "leadId", "providerId"
        HAVING COUNT(*) > 1
      ) t
    `,
    // 3. Providers exceeding quota (or negative)
    prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt
      FROM "ProviderQuota"
      WHERE "usedCount" > "quotaLimit" OR "usedCount" < 0
    `,
    // 4. Allocated leads without exactly 3 assignments
    prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt
      FROM "Lead" l
      WHERE l."status" = 'ALLOCATED'::"LeadStatus"
        AND (
          SELECT COUNT(*) FROM "LeadAssignment" la WHERE la."leadId" = l."id"
        ) <> 3
    `,
    // 5. Pending leads with any assignments
    prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt
      FROM "Lead" l
      WHERE l."status" = 'PENDING_ALLOCATION'::"LeadStatus"
        AND EXISTS (
          SELECT 1 FROM "LeadAssignment" la WHERE la."leadId" = l."id"
        )
    `,
    // 6. Allocated leads missing any mandatory provider
    prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt
      FROM "Lead" l
      JOIN "AllocationRule" ar
        ON ar."serviceId" = l."serviceId" AND ar."isMandatory" = true
      WHERE l."status" = 'ALLOCATED'::"LeadStatus"
        AND NOT EXISTS (
          SELECT 1 FROM "LeadAssignment" la
          WHERE la."leadId" = l."id" AND la."providerId" = ar."providerId"
        )
    `,
    // 7. Quota usage inconsistent with assignments in that cycle
    prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt
      FROM "ProviderQuota" pq
      WHERE pq."usedCount" <> (
        SELECT COUNT(*) FROM "LeadAssignment" la WHERE la."quotaCycleId" = pq."id"
      )
    `,
    // 8. Duplicate quota cycles for a single subscription/payment
    prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt FROM (
        SELECT "subscriptionCycleId"
        FROM "ProviderQuota"
        WHERE "subscriptionCycleId" IS NOT NULL
        GROUP BY "subscriptionCycleId"
        HAVING COUNT(*) > 1
      ) t
    `,
    // 9. Duplicate externalPaymentEvent IDs
    prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt FROM (
        SELECT "externalEventId"
        FROM "PaymentEvent"
        GROUP BY "externalEventId"
        HAVING COUNT(*) > 1
      ) t
    `,
  ]);

  const toNum = (rows: Array<{ cnt: bigint }>) => Number(rows[0]?.cnt ?? BigInt(0));

  const checks: ConsistencyCheckItem[] = [
    {
      key: "duplicate_mobile_service",
      label: "No duplicate mobile number + service enquiries",
      passed: toNum(dupMobileService) === 0,
      count: toNum(dupMobileService),
      details:
        toNum(dupMobileService) === 0
          ? "All leads have unique (mobileNumber, serviceId) pairs."
          : `${toNum(dupMobileService)} duplicate enquiry group(s) detected.`,
    },
    {
      key: "duplicate_lead_provider",
      label: "No duplicate lead-provider assignments",
      passed: toNum(dupLeadProvider) === 0,
      count: toNum(dupLeadProvider),
      details:
        toNum(dupLeadProvider) === 0
          ? "Every (leadId, providerId) assignment is unique."
          : `${toNum(dupLeadProvider)} duplicate assignment(s) detected.`,
    },
    {
      key: "quota_bounds",
      label: "No provider exceeds quota or has negative usage",
      passed: toNum(exceededQuotas) === 0,
      count: toNum(exceededQuotas),
      details:
        toNum(exceededQuotas) === 0
          ? "All ProviderQuota cycles satisfy 0 <= usedCount <= quotaLimit."
          : `${toNum(exceededQuotas)} quota cycle(s) out of bounds.`,
    },
    {
      key: "allocated_exactly_three",
      label: "Every allocated lead has exactly 3 assignments",
      passed: toNum(badAllocatedCounts) === 0,
      count: toNum(badAllocatedCounts),
      details:
        toNum(badAllocatedCounts) === 0
          ? "Zero partial or over-allocated leads."
          : `${toNum(badAllocatedCounts)} allocated lead(s) do not have exactly 3 assignments.`,
    },
    {
      key: "pending_zero_assignments",
      label: "Pending leads have zero assignments",
      passed: toNum(pendingWithAssignments) === 0,
      count: toNum(pendingWithAssignments),
      details:
        toNum(pendingWithAssignments) === 0
          ? "All PENDING_ALLOCATION leads have 0 provider assignments."
          : `${toNum(pendingWithAssignments)} pending lead(s) have stray assignments.`,
    },
    {
      key: "mandatory_providers_present",
      label: "All allocated leads include mandatory providers",
      passed: toNum(missingMandatory) === 0,
      count: toNum(missingMandatory),
      details:
        toNum(missingMandatory) === 0
          ? "Mandatory rules satisfied on every allocated lead."
          : `${toNum(missingMandatory)} missing mandatory provider link(s).`,
    },
    {
      key: "quota_matches_assignments",
      label: "Quota usedCount matches actual cycle assignments",
      passed: toNum(quotaMismatches) === 0,
      count: toNum(quotaMismatches),
      details:
        toNum(quotaMismatches) === 0
          ? "Every ProviderQuota.usedCount equals its LeadAssignment count."
          : `${toNum(quotaMismatches)} quota cycle mismatch(es) found.`,
    },
    {
      key: "unique_quota_per_subscription",
      label: "No duplicate quota cycles per payment/subscription",
      passed: toNum(dupQuotaCyclesPerSub) === 0,
      count: toNum(dupQuotaCyclesPerSub),
      details:
        toNum(dupQuotaCyclesPerSub) === 0
          ? "Each paid subscription maps to at most one quota cycle."
          : `${toNum(dupQuotaCyclesPerSub)} duplicate cycle link(s) found.`,
    },
    {
      key: "unique_payment_events",
      label: "No duplicate external payment events",
      passed: toNum(dupPaymentEvents) === 0,
      count: toNum(dupPaymentEvents),
      details:
        toNum(dupPaymentEvents) === 0
          ? "All PaymentEvent.externalEventId values are unique."
          : `${toNum(dupPaymentEvents)} duplicate payment event(s) detected.`,
    },
  ];

  return {
    overallPassed: checks.every((c) => c.passed),
    checkedAt: new Date().toISOString(),
    checks,
  };
}

import { Prisma, LeadStatus } from "@prisma/client";
import { prisma, acquireAllocationLock, withTransactionRetry } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import {
  selectProvidersForAllocation,
  REQUIRED_PROVIDERS_PER_LEAD,
  type AllocationCandidate,
} from "@/services/allocation-core";

export type TxClient = Prisma.TransactionClient;

export interface AllocationOutcome {
  leadId: string;
  status: LeadStatus;
  alreadyAllocated?: boolean;
  assignedProviders: Array<{
    providerId: string;
    providerName: string;
    assignmentId: string;
    quotaCycleId: string;
  }>;
  notificationIds: string[];
  pendingReason: string | null;
}

/**
 * Executes allocation for a lead inside an existing PostgreSQL transaction
 * that ALREADY holds `pg_advisory_xact_lock`.
 */
export async function allocateLeadInTransaction(
  tx: TxClient,
  leadId: string,
  actor = "system"
): Promise<AllocationOutcome> {
  const lead = await tx.lead.findUnique({
    where: { id: leadId },
    include: {
      assignments: {
        include: { provider: { select: { id: true, name: true } } },
      },
    },
  });

  if (!lead) {
    throw new AppError("LEAD_NOT_FOUND", `Lead ${leadId} not found.`, 404);
  }

  // Idempotency: if already allocated with assignments, return current state
  if (lead.status === LeadStatus.ALLOCATED && lead.assignments.length > 0) {
    return {
      leadId: lead.id,
      status: LeadStatus.ALLOCATED,
      alreadyAllocated: true,
      assignedProviders: lead.assignments.map((a) => ({
        providerId: a.providerId,
        providerName: a.provider.name,
        assignmentId: a.id,
        quotaCycleId: a.quotaCycleId,
      })),
      notificationIds: [],
      pendingReason: null,
    };
  }

  // Load persistent allocation rules & provider current quotas & service offerings
  const [rules, rotationRow] = await Promise.all([
    tx.allocationRule.findMany({
      where: { serviceId: lead.serviceId },
      include: {
        provider: {
          include: {
            providerServices: { where: { serviceId: lead.serviceId } },
            quotas: { where: { isCurrent: true }, take: 1 },
          },
        },
      },
    }),
    tx.allocationRotation.findUnique({
      where: { serviceId: lead.serviceId },
    }),
  ]);

  const candidates: AllocationCandidate[] = rules.map((rule) => {
    const quota = rule.provider.quotas[0] ?? null;
    return {
      providerId: rule.providerId,
      providerName: rule.provider.name,
      isMandatory: rule.isMandatory,
      rotationOrder: rule.rotationOrder,
      offersService: rule.provider.providerServices.length > 0,
      isActive: rule.provider.isActive,
      quotaCycleId: quota?.id ?? null,
      quotaLimit: quota?.quotaLimit ?? rule.provider.monthlyQuota,
      usedCount: quota?.usedCount ?? 0,
    };
  });

  const currentNextIndex = rotationRow?.nextIndex ?? 0;
  const selection = selectProvidersForAllocation(candidates, currentNextIndex);

  if (!selection.ok) {
    // Save pending allocation without consuming quota or advancing rotation cursor
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        status: LeadStatus.PENDING_ALLOCATION,
        pendingReason: selection.reasonMessage,
        allocatedAt: null,
      },
    });

    await tx.auditLog.create({
      data: {
        action: "ALLOCATION_PENDING",
        entityType: "Lead",
        entityId: lead.id,
        actor,
        details: {
          serviceId: lead.serviceId,
          reasonCode: selection.reasonCode,
          reasonMessage: selection.reasonMessage,
          affectedProviders: selection.affectedProviders,
        },
      },
    });

    logger.warn("Lead marked PENDING_ALLOCATION", {
      leadId: lead.id,
      serviceId: lead.serviceId,
      reasonCode: selection.reasonCode,
    });

    return {
      leadId: lead.id,
      status: LeadStatus.PENDING_ALLOCATION,
      assignedProviders: [],
      notificationIds: [],
      pendingReason: selection.reasonMessage,
    };
  }

  // Safety invariant: exactly 3 distinct providers
  if (
    selection.selected.length !== REQUIRED_PROVIDERS_PER_LEAD ||
    new Set(selection.selected.map((s) => s.providerId)).size !== REQUIRED_PROVIDERS_PER_LEAD
  ) {
    throw new AppError(
      "ALLOCATION_INVARIANT_VIOLATION",
      "Allocation did not resolve to exactly 3 distinct providers.",
      500
    );
  }

  const assignedProviders: AllocationOutcome["assignedProviders"] = [];
  const notificationIds: string[] = [];

  for (const chosen of selection.selected) {
    // Conditional atomic quota increment with affected row check
    const updatedCount = await tx.$executeRaw`
      UPDATE "ProviderQuota"
      SET "usedCount" = "usedCount" + 1,
          "updatedAt" = NOW()
      WHERE "id" = ${chosen.quotaCycleId}
        AND "providerId" = ${chosen.providerId}
        AND "isCurrent" = true
        AND "usedCount" < "quotaLimit"
    `;

    if (updatedCount !== 1) {
      throw new AppError(
        "QUOTA_UPDATE_CONFLICT",
        `Failed to atomically reserve quota for ${chosen.providerName}. Rolling back allocation.`,
        409
      );
    }

    const assignment = await tx.leadAssignment.create({
      data: {
        leadId: lead.id,
        providerId: chosen.providerId,
        quotaCycleId: chosen.quotaCycleId,
      },
    });

    // Outbox notification job created atomically inside the same transaction
    const notification = await tx.notification.create({
      data: {
        assignmentId: assignment.id,
        providerId: chosen.providerId,
        leadId: lead.id,
        status: "PENDING",
      },
    });

    assignedProviders.push({
      providerId: chosen.providerId,
      providerName: chosen.providerName,
      assignmentId: assignment.id,
      quotaCycleId: chosen.quotaCycleId,
    });
    notificationIds.push(notification.id);
  }

  // Persist advanced rotation cursor
  await tx.allocationRotation.upsert({
    where: { serviceId: lead.serviceId },
    update: { nextIndex: selection.nextRotationIndex },
    create: { serviceId: lead.serviceId, nextIndex: selection.nextRotationIndex },
  });

  // Mark lead as ALLOCATED
  await tx.lead.update({
    where: { id: lead.id },
    data: {
      status: LeadStatus.ALLOCATED,
      pendingReason: null,
      allocatedAt: new Date(),
    },
  });

  await tx.auditLog.create({
    data: {
      action: "LEAD_ALLOCATED",
      entityType: "Lead",
      entityId: lead.id,
      actor,
      details: {
        serviceId: lead.serviceId,
        providerIds: assignedProviders.map((p) => p.providerId),
        providerNames: assignedProviders.map((p) => p.providerName),
        previousRotationIndex: currentNextIndex,
        nextRotationIndex: selection.nextRotationIndex,
      },
    },
  });

  return {
    leadId: lead.id,
    status: LeadStatus.ALLOCATED,
    assignedProviders,
    notificationIds,
    pendingReason: null,
  };
}

/**
 * Retries allocation for a single pending lead or all pending leads (oldest first).
 * Uses the exact same advisory lock and transaction rules as initial creation.
 */
export async function retryPendingAllocations(options: {
  leadId?: string;
  all?: boolean;
  actor?: string;
}): Promise<{
  attempted: number;
  allocated: number;
  stillPending: number;
  results: Array<{
    leadId: string;
    status: LeadStatus;
    pendingReason: string | null;
    assignedProviders: string[];
    notificationIds: string[];
  }>;
}> {
  const actor = options.actor ?? "evaluator";

  const targetLeadIds = options.leadId
    ? [options.leadId]
    : (
        await prisma.lead.findMany({
          where: { status: LeadStatus.PENDING_ALLOCATION },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        })
      ).map((l) => l.id);

  const results: Array<{
    leadId: string;
    status: LeadStatus;
    pendingReason: string | null;
    assignedProviders: string[];
    notificationIds: string[];
  }> = [];

  let allocated = 0;
  let stillPending = 0;

  for (const leadId of targetLeadIds) {
    const outcome = await withTransactionRetry(async () =>
      prisma.$transaction(
        async (tx) => {
          await acquireAllocationLock(tx);
          return allocateLeadInTransaction(tx, leadId, actor);
        },
        { maxWait: 10000, timeout: 15000 }
      )
    );

    if (outcome.status === LeadStatus.ALLOCATED) {
      allocated += 1;
    } else {
      stillPending += 1;
    }

    results.push({
      leadId: outcome.leadId,
      status: outcome.status,
      pendingReason: outcome.pendingReason,
      assignedProviders: outcome.assignedProviders.map((p) => p.providerName),
      notificationIds: outcome.notificationIds,
    });
  }

  return {
    attempted: targetLeadIds.length,
    allocated,
    stillPending,
    results,
  };
}

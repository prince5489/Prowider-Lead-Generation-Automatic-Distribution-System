import { Prisma } from "@prisma/client";
import { prisma, acquireAllocationLock, withTransactionRetry } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import { type CreateLeadInput } from "@/validators";
import { allocateLeadInTransaction, type AllocationOutcome } from "@/services/allocation.service";
import { dispatchNotifications } from "@/services/notification.service";

export interface SubmitLeadResult {
  lead: {
    id: string;
    customerName: string;
    mobileNumber: string;
    city: string;
    serviceId: string;
    serviceName: string;
    description: string;
    status: "PENDING_ALLOCATION" | "ALLOCATED";
    pendingReason: string | null;
    createdAt: string;
    allocatedAt: string | null;
  };
  allocation: {
    status: "PENDING_ALLOCATION" | "ALLOCATED";
    assignedProviders: Array<{ providerId: string; providerName: string }>;
    pendingReason: string | null;
  };
  notifications: Array<{
    id: string;
    status: string;
    deliveryMode: string | null;
  }>;
}

/**
 * Validates service existence, enforces DB-level unique (mobileNumber, serviceId),
 * saves the lead and executes automatic allocation in a single PostgreSQL transaction
 * protected by `pg_advisory_xact_lock`, then dispatches outbox notifications AFTER commit.
 */
export async function submitCustomerEnquiry(
  input: CreateLeadInput,
  actor = "public"
): Promise<SubmitLeadResult> {
  // Confirm service exists before entering allocation lock
  const service = await prisma.service.findFirst({
    where: {
      OR: [{ id: input.serviceId }, { slug: input.serviceId }],
    },
    select: { id: true, name: true, slug: true },
  });

  if (!service) {
    throw new AppError(
      "SERVICE_NOT_FOUND",
      "The selected service does not exist. Please choose a valid service.",
      400
    );
  }

  let txResult: {
    lead: {
      id: string;
      customerName: string;
      mobileNumber: string;
      city: string;
      serviceId: string;
      description: string;
      status: "PENDING_ALLOCATION" | "ALLOCATED";
      pendingReason: string | null;
      createdAt: Date;
      allocatedAt: Date | null;
    };
    allocation: AllocationOutcome;
  };

  try {
    txResult = await withTransactionRetry(async () =>
      prisma.$transaction(
        async (tx) => {
          // Acquire transaction-scoped advisory lock BEFORE creating lead & allocating
          await acquireAllocationLock(tx);

          const createdLead = await tx.lead.create({
            data: {
              customerName: input.customerName,
              mobileNumber: input.mobileNumber,
              city: input.city,
              serviceId: service.id,
              description: input.description,
              status: "PENDING_ALLOCATION",
            },
          });

          const allocation = await allocateLeadInTransaction(tx, createdLead.id, actor);

          const freshLead = await tx.lead.findUniqueOrThrow({
            where: { id: createdLead.id },
          });

          return { lead: freshLead, allocation };
        },
        { maxWait: 10000, timeout: 15000 }
      )
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(
        "DUPLICATE_ENQUIRY",
        `An enquiry already exists for this mobile number and ${service.name}.`,
        409
      );
    }
    throw error;
  }

  // Dispatch outbox notifications strictly AFTER the DB transaction has committed
  let notifications: Array<{ id: string; status: string; deliveryMode: string | null }> = [];
  if (txResult.allocation.notificationIds.length > 0) {
    const dispatched = await dispatchNotifications(txResult.allocation.notificationIds);
    notifications = dispatched.map((n) => ({
      id: n.id,
      status: n.status,
      deliveryMode: n.deliveryMode,
    }));
  }

  return {
    lead: {
      id: txResult.lead.id,
      customerName: txResult.lead.customerName,
      mobileNumber: txResult.lead.mobileNumber,
      city: txResult.lead.city,
      serviceId: service.id,
      serviceName: service.name,
      description: txResult.lead.description,
      status: txResult.lead.status,
      pendingReason: txResult.lead.pendingReason,
      createdAt: txResult.lead.createdAt.toISOString(),
      allocatedAt: txResult.lead.allocatedAt?.toISOString() ?? null,
    },
    allocation: {
      status: txResult.allocation.status,
      assignedProviders: txResult.allocation.assignedProviders.map((p) => ({
        providerId: p.providerId,
        providerName: p.providerName,
      })),
      pendingReason: txResult.allocation.pendingReason,
    },
    notifications,
  };
}

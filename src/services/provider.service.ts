import { Prisma, LeadStatus } from "@prisma/client";
import { prisma, acquireAllocationLock } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import type { DashboardResponseDTO, ProviderLeadItemDTO } from "@/types";

export async function listServices() {
  return prisma.service.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, slug: true },
  });
}

export async function listProvidersSummary() {
  const providers = await prisma.provider.findMany({
    orderBy: { name: "asc" },
    include: {
      providerServices: {
        include: { service: { select: { id: true, name: true, slug: true } } },
        orderBy: { service: { name: "asc" } },
      },
      quotas: {
        where: { isCurrent: true },
        take: 1,
      },
      subscriptions: {
        where: { status: "ACTIVE" },
        orderBy: { startedAt: "desc" },
        take: 1,
      },
      _count: {
        select: { assignments: true },
      },
    },
  });

  return providers.map((p) => {
    const quota = p.quotas[0] ?? null;
    const activeSub = p.subscriptions[0] ?? null;
    return {
      id: p.id,
      name: p.name,
      email: p.email,
      isActive: p.isActive,
      monthlyQuota: p.monthlyQuota,
      services: p.providerServices.map((ps) => ps.service),
      currentQuotaCycle: quota
        ? {
            id: quota.id,
            periodKey: quota.periodKey,
            quotaLimit: quota.quotaLimit,
            usedCount: quota.usedCount,
            remainingQuota: Math.max(0, quota.quotaLimit - quota.usedCount),
            updatedAt: quota.updatedAt.toISOString(),
          }
        : null,
      lifetimeLeadsReceived: p._count.assignments,
      activeSubscription: activeSub
        ? {
            id: activeSub.id,
            status: activeSub.status,
            startedAt: activeSub.startedAt?.toISOString() ?? null,
            expiresAt: activeSub.expiresAt?.toISOString() ?? null,
          }
        : null,
    };
  });
}

export async function updateProviderActiveStatus(
  providerId: string,
  isActive: boolean,
  actor = "evaluator"
) {
  return prisma.$transaction(async (tx) => {
    await acquireAllocationLock(tx);

    const existing = await tx.provider.findUnique({ where: { id: providerId } });
    if (!existing) {
      throw new AppError("PROVIDER_NOT_FOUND", "Provider not found.", 404);
    }

    const updated = await tx.provider.update({
      where: { id: providerId },
      data: { isActive },
    });

    await tx.auditLog.create({
      data: {
        action: isActive ? "PROVIDER_ACTIVATED" : "PROVIDER_DEACTIVATED",
        entityType: "Provider",
        entityId: providerId,
        actor,
        details: {
          providerName: updated.name,
          previousStatus: existing.isActive,
          newStatus: isActive,
        },
      },
    });

    return updated;
  });
}

export async function getDashboardData(params: {
  search?: string;
  serviceId?: string;
  providerId?: string;
  page: number;
  pageSize: number;
}): Promise<DashboardResponseDTO> {
  const { search, serviceId, providerId, page, pageSize } = params;

  const [
    services,
    providers,
    totalEnquiries,
    allocatedEnquiries,
    pendingAllocations,
    totalAssignments,
    pendingLeads,
  ] = await Promise.all([
    listServices(),
    listProvidersSummary(),
    prisma.lead.count(),
    prisma.lead.count({ where: { status: LeadStatus.ALLOCATED } }),
    prisma.lead.count({ where: { status: LeadStatus.PENDING_ALLOCATION } }),
    prisma.leadAssignment.count(),
    prisma.lead.findMany({
      where: { status: LeadStatus.PENDING_ALLOCATION },
      orderBy: { createdAt: "asc" },
      take: 25,
      include: { service: { select: { name: true } } },
    }),
  ]);

  const assignmentWhere: Prisma.LeadAssignmentWhereInput = {};
  if (providerId) {
    assignmentWhere.providerId = providerId;
  }
  const leadWhere: Prisma.LeadWhereInput = {};
  if (serviceId) {
    leadWhere.serviceId = serviceId;
  }
  if (search) {
    leadWhere.OR = [
      { customerName: { contains: search, mode: "insensitive" } },
      { mobileNumber: { contains: search, mode: "insensitive" } },
      { city: { contains: search, mode: "insensitive" } },
    ];
  }
  if (Object.keys(leadWhere).length > 0) {
    assignmentWhere.lead = leadWhere;
  }

  const [filteredTotal, pageRows] = await Promise.all([
    prisma.leadAssignment.count({ where: assignmentWhere }),
    prisma.leadAssignment.findMany({
      where: assignmentWhere,
      orderBy: { assignedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        lead: {
          include: {
            service: { select: { id: true, name: true, slug: true } },
          },
        },
        provider: { select: { id: true, name: true } },
      },
    }),
  ]);

  // Fetch recent leads per provider (respecting service/search filters)
  const providerLeadsList = await Promise.all(
    providers.map(async (provider) => {
      const pWhere: Prisma.LeadAssignmentWhereInput = {
        providerId: provider.id,
        ...(Object.keys(leadWhere).length > 0 ? { lead: leadWhere } : {}),
      };
      const [count, items] = await Promise.all([
        prisma.leadAssignment.count({ where: pWhere }),
        prisma.leadAssignment.findMany({
          where: pWhere,
          orderBy: { assignedAt: "desc" },
          take: 5,
          include: {
            lead: {
              include: {
                service: { select: { id: true, name: true, slug: true } },
              },
            },
          },
        }),
      ]);
      return {
        providerId: provider.id,
        filteredLeadCount: count,
        recentLeads: items.map(
          (a): ProviderLeadItemDTO => ({
            assignmentId: a.id,
            leadId: a.leadId,
            customerName: a.lead.customerName,
            mobileNumber: a.lead.mobileNumber,
            city: a.lead.city,
            serviceId: a.lead.service.id,
            serviceName: a.lead.service.name,
            serviceSlug: a.lead.service.slug,
            description: a.lead.description,
            assignedAt: a.assignedAt.toISOString(),
            quotaCycleId: a.quotaCycleId,
          })
        ),
      };
    })
  );

  const leadsByProvider = new Map(providerLeadsList.map((entry) => [entry.providerId, entry]));

  const availableQuota = providers.reduce(
    (sum, p) => sum + (p.isActive ? (p.currentQuotaCycle?.remainingQuota ?? 0) : 0),
    0
  );

  return {
    overview: {
      totalProviders: providers.length,
      activeProviders: providers.filter((p) => p.isActive).length,
      totalEnquiries,
      allocatedEnquiries,
      pendingAllocations,
      totalAssignments,
      availableQuota,
    },
    services,
    providers: providers.map((p) => {
      const extra = leadsByProvider.get(p.id);
      return {
        ...p,
        filteredLeadCount: extra?.filteredLeadCount ?? 0,
        recentLeads: extra?.recentLeads ?? [],
      };
    }),
    leadsPage: {
      items: pageRows.map((a) => ({
        assignmentId: a.id,
        leadId: a.leadId,
        customerName: a.lead.customerName,
        mobileNumber: a.lead.mobileNumber,
        city: a.lead.city,
        serviceId: a.lead.service.id,
        serviceName: a.lead.service.name,
        serviceSlug: a.lead.service.slug,
        description: a.lead.description,
        assignedAt: a.assignedAt.toISOString(),
        quotaCycleId: a.quotaCycleId,
      })),
      page,
      pageSize,
      total: filteredTotal,
      totalPages: Math.max(1, Math.ceil(filteredTotal / pageSize)),
    },
    pendingLeads: pendingLeads.map((l) => ({
      id: l.id,
      customerName: l.customerName,
      mobileNumber: l.mobileNumber,
      city: l.city,
      serviceName: l.service.name,
      pendingReason: l.pendingReason,
      createdAt: l.createdAt.toISOString(),
    })),
    updatedAt: new Date().toISOString(),
  };
}

export async function getProviderLeads(
  providerId: string,
  params: { search?: string; serviceId?: string; page: number; pageSize: number }
) {
  const provider = await prisma.provider.findUnique({
    where: { id: providerId },
    select: { id: true, name: true, email: true, isActive: true, monthlyQuota: true },
  });
  if (!provider) {
    throw new AppError("PROVIDER_NOT_FOUND", "Provider not found.", 404);
  }

  const leadWhere: Prisma.LeadWhereInput = {};
  if (params.serviceId) leadWhere.serviceId = params.serviceId;
  if (params.search) {
    leadWhere.OR = [
      { customerName: { contains: params.search, mode: "insensitive" } },
      { mobileNumber: { contains: params.search, mode: "insensitive" } },
      { city: { contains: params.search, mode: "insensitive" } },
    ];
  }

  const where: Prisma.LeadAssignmentWhereInput = {
    providerId,
    ...(Object.keys(leadWhere).length > 0 ? { lead: leadWhere } : {}),
  };

  const [total, items] = await Promise.all([
    prisma.leadAssignment.count({ where }),
    prisma.leadAssignment.findMany({
      where,
      orderBy: { assignedAt: "desc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
      include: {
        lead: {
          include: { service: { select: { id: true, name: true, slug: true } } },
        },
      },
    }),
  ]);

  return {
    provider,
    page: params.page,
    pageSize: params.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    items: items.map((a) => ({
      assignmentId: a.id,
      leadId: a.leadId,
      customerName: a.lead.customerName,
      mobileNumber: a.lead.mobileNumber,
      city: a.lead.city,
      serviceId: a.lead.service.id,
      serviceName: a.lead.service.name,
      serviceSlug: a.lead.service.slug,
      description: a.lead.description,
      assignedAt: a.assignedAt.toISOString(),
      quotaCycleId: a.quotaCycleId,
    })),
  };
}

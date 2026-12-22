import { requireEvaluatorAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { jsonSuccess, handleApiError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEvaluatorAuth(request);
    const pendingLeads = await prisma.lead.findMany({
      where: { status: "PENDING_ALLOCATION" },
      orderBy: { createdAt: "asc" },
      include: { service: { select: { id: true, name: true, slug: true } } },
    });

    return jsonSuccess("Pending allocations fetched successfully", {
      items: pendingLeads.map((l) => ({
        id: l.id,
        customerName: l.customerName,
        mobileNumber: l.mobileNumber,
        city: l.city,
        serviceId: l.serviceId,
        serviceName: l.service.name,
        pendingReason: l.pendingReason,
        createdAt: l.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleApiError(error, "GET /api/allocations/pending");
  }
}

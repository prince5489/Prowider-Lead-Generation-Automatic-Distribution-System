import { requireEvaluatorAuth } from "@/lib/auth";
import { jsonSuccess, handleApiError } from "@/lib/errors";
import { dashboardQuerySchema } from "@/validators";
import { getProviderLeads } from "@/services/provider.service";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    requireEvaluatorAuth(request);
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const parsed = dashboardQuerySchema.parse({
      search: searchParams.get("search") ?? undefined,
      serviceId: searchParams.get("serviceId") ?? undefined,
      page: searchParams.get("page") ?? 1,
      pageSize: searchParams.get("pageSize") ?? 10,
    });

    const data = await getProviderLeads(id, parsed);
    return jsonSuccess("Provider leads fetched successfully", data);
  } catch (error) {
    return handleApiError(error, "GET /api/providers/[id]/leads");
  }
}

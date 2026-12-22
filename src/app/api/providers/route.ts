import { requireEvaluatorAuth } from "@/lib/auth";
import { jsonSuccess, handleApiError } from "@/lib/errors";
import { listProvidersSummary } from "@/services/provider.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEvaluatorAuth(request);
    const providers = await listProvidersSummary();
    return jsonSuccess("Providers fetched successfully", { providers });
  } catch (error) {
    return handleApiError(error, "GET /api/providers");
  }
}

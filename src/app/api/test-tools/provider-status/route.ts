import { jsonSuccess, handleApiError, readJsonBodyWithLimit } from "@/lib/errors";
import { requireEvaluatorMutation } from "@/lib/auth";
import { updateProviderStatusSchema } from "@/validators";
import { updateProviderActiveStatus } from "@/services/provider.service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireEvaluatorMutation(request);
    const body = await readJsonBodyWithLimit(request, 4 * 1024);
    const parsed = updateProviderStatusSchema.parse(body);

    const updated = await updateProviderActiveStatus(
      parsed.providerId,
      parsed.isActive,
      "test-tools"
    );

    return jsonSuccess(
      `${updated.name} is now ${updated.isActive ? "ACTIVE" : "INACTIVE"}.`,
      {
        id: updated.id,
        name: updated.name,
        isActive: updated.isActive,
      }
    );
  } catch (error) {
    return handleApiError(error, "POST /api/test-tools/provider-status");
  }
}

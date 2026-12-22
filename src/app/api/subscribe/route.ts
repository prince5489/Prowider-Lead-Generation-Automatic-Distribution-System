import { jsonSuccess, handleApiError, readJsonBodyWithLimit } from "@/lib/errors";
import { requireEvaluatorMutation } from "@/lib/auth";
import { subscribeSchema } from "@/validators";
import { createPendingSubscription } from "@/services/payment.service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireEvaluatorMutation(request);
    const body = await readJsonBodyWithLimit(request, 8 * 1024);
    const parsed = subscribeSchema.parse(body);

    const pending = await createPendingSubscription(parsed.providerId, "evaluator");
    return jsonSuccess(
      "Pending subscription and payment created. Quota will only reset after a verified payment.success webhook.",
      pending,
      201
    );
  } catch (error) {
    return handleApiError(error, "POST /api/subscribe");
  }
}

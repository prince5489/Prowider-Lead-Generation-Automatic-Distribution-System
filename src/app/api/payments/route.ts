import { requireEvaluatorAuth } from "@/lib/auth";
import { jsonSuccess, handleApiError } from "@/lib/errors";
import { listPayments } from "@/services/payment.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEvaluatorAuth(request);
    const items = await listPayments(50);
    return jsonSuccess("Payments fetched successfully", { items });
  } catch (error) {
    return handleApiError(error, "GET /api/payments");
  }
}

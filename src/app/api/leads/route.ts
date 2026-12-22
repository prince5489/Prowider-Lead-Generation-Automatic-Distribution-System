import { jsonSuccess, handleApiError, readJsonBodyWithLimit } from "@/lib/errors";
import { enforcePublicLeadRateLimit } from "@/lib/rate-limit";
import { createLeadSchema } from "@/validators";
import { submitCustomerEnquiry } from "@/services/lead.service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await enforcePublicLeadRateLimit(request);
    const body = await readJsonBodyWithLimit(request, 16 * 1024);
    const parsed = createLeadSchema.parse(body);

    const result = await submitCustomerEnquiry(parsed, "public");
    const message =
      result.allocation.status === "ALLOCATED"
        ? "Enquiry submitted and allocated to 3 providers."
        : "Enquiry saved with status PENDING_ALLOCATION.";

    return jsonSuccess(message, result, 201);
  } catch (error) {
    return handleApiError(error, "POST /api/leads");
  }
}

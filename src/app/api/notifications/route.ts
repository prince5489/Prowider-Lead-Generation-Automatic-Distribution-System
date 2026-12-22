import { requireEvaluatorAuth } from "@/lib/auth";
import { jsonSuccess, handleApiError } from "@/lib/errors";
import { listNotifications } from "@/services/notification.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEvaluatorAuth(request);
    const data = await listNotifications(50);
    return jsonSuccess("Notifications fetched successfully", data);
  } catch (error) {
    return handleApiError(error, "GET /api/notifications");
  }
}

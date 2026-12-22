import { jsonSuccess, handleApiError, readJsonBodyWithLimit } from "@/lib/errors";
import { requireEvaluatorMutation } from "@/lib/auth";
import { retryNotificationSchema } from "@/validators";
import {
  retryNotifications,
  simulateLatestNotificationFailure,
} from "@/services/notification.service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireEvaluatorMutation(request);
    const body = await readJsonBodyWithLimit(request, 8 * 1024);
    const parsed = retryNotificationSchema.parse(body);

    if (parsed.simulateFailure && !parsed.allFailed) {
      const failed = await simulateLatestNotificationFailure(parsed.notificationId);
      if (!failed) {
        return jsonSuccess("No notification record found to simulate failure.", {
          simulated: false,
        });
      }
      return jsonSuccess(
        "Simulated notification failure recorded. Lead assignments and quotas remain unchanged.",
        {
          simulated: true,
          notificationId: failed.id,
          status: failed.status,
          attemptCount: failed.attemptCount,
          lastError: failed.lastError,
        }
      );
    }

    const result = await retryNotifications({
      notificationId: parsed.notificationId,
      allFailed: parsed.allFailed ?? !parsed.notificationId,
      simulateFailure: false,
    });

    return jsonSuccess(
      `Retried ${result.attempted} notification(s) in ${result.mode} mode: ${result.sent} sent, ${result.failed} failed.`,
      result
    );
  } catch (error) {
    return handleApiError(error, "POST /api/notifications/retry");
  }
}

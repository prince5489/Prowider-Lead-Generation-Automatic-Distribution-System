import { jsonSuccess, handleApiError, readJsonBodyWithLimit } from "@/lib/errors";
import { requireEvaluatorMutation } from "@/lib/auth";
import { retryAllocationSchema } from "@/validators";
import { retryPendingAllocations } from "@/services/allocation.service";
import { dispatchNotifications } from "@/services/notification.service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireEvaluatorMutation(request);
    const body = await readJsonBodyWithLimit(request, 8 * 1024);
    const parsed = retryAllocationSchema.parse(body);

    const outcome = await retryPendingAllocations({
      leadId: parsed.leadId,
      all: parsed.all ?? !parsed.leadId,
      actor: "evaluator",
    });

    // Dispatch outbox notifications for newly allocated leads AFTER commits
    const notificationIds = outcome.results.flatMap((r) => r.notificationIds);
    if (notificationIds.length > 0) {
      await dispatchNotifications(notificationIds);
    }

    return jsonSuccess(
      `Retried ${outcome.attempted} pending allocation(s): ${outcome.allocated} allocated, ${outcome.stillPending} still pending.`,
      {
        attempted: outcome.attempted,
        allocated: outcome.allocated,
        stillPending: outcome.stillPending,
        results: outcome.results.map((r) => ({
          leadId: r.leadId,
          status: r.status,
          pendingReason: r.pendingReason,
          assignedProviders: r.assignedProviders,
        })),
      }
    );
  } catch (error) {
    return handleApiError(error, "POST /api/allocations/retry");
  }
}

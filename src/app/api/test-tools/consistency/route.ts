import { requireEvaluatorAuth } from "@/lib/auth";
import { jsonSuccess, handleApiError } from "@/lib/errors";
import { runDatabaseConsistencyChecks } from "@/services/consistency.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEvaluatorAuth(request);
    const report = await runDatabaseConsistencyChecks();
    return jsonSuccess(
      report.overallPassed
        ? "All database consistency checks passed."
        : "One or more consistency checks failed.",
      report
    );
  } catch (error) {
    return handleApiError(error, "GET /api/test-tools/consistency");
  }
}

import { isServerEvaluatorAuthenticated } from "@/lib/auth";
import { EvaluatorAccess } from "@/components/evaluator-access";
import { DashboardClient } from "@/components/dashboard/dashboard-client";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  if (!(await isServerEvaluatorAuthenticated())) return <EvaluatorAccess />;
  return <><EvaluatorAccess signedIn /><DashboardClient /></>;
}

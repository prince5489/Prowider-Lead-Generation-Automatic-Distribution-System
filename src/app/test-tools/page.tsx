import { isServerEvaluatorAuthenticated } from "@/lib/auth";
import { EvaluatorAccess } from "@/components/evaluator-access";
import { TestToolsClient } from "@/components/test-tools/test-tools-client";

export const dynamic = "force-dynamic";

export default async function TestToolsPage() {
  if (!(await isServerEvaluatorAuthenticated())) return <EvaluatorAccess />;
  return <><EvaluatorAccess signedIn /><TestToolsClient /></>;
}

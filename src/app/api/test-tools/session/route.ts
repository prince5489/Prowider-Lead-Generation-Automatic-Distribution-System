import { isServerEvaluatorAuthenticated } from "@/lib/auth";
import { jsonSuccess } from "@/lib/errors";

export async function GET() {
  return jsonSuccess("Session status", { authenticated: await isServerEvaluatorAuthenticated() });
}

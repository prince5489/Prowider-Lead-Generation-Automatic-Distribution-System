import { createSessionToken, getSessionCookieOptions, SESSION_COOKIE_NAME, verifyEvaluatorPassword, verifyRequestOrigin } from "@/lib/auth";
import { handleApiError, jsonError, jsonSuccess, readJsonBodyWithLimit } from "@/lib/errors";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { loginSchema } from "@/validators";

export async function POST(request: Request) {
  try {
    verifyRequestOrigin(request);
    const limit = await checkRateLimit(`login:${getClientIp(request)}`, 10, 60000);
    if (!limit.allowed) return jsonError("RATE_LIMIT_EXCEEDED", "Try again in a minute.", 429);
    const { password } = loginSchema.parse(await readJsonBodyWithLimit(request, 4096));
    if (!verifyEvaluatorPassword(password)) return jsonError("UNAUTHORIZED", "Incorrect password.", 401);
    const { token, maxAge } = createSessionToken();
    const response = jsonSuccess("Signed in", { authenticated: true });
    response.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions(maxAge));
    return response;
  } catch (error) {
    return handleApiError(error, "POST /api/test-tools/login");
  }
}

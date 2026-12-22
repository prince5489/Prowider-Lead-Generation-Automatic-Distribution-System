import { getSessionCookieOptions, SESSION_COOKIE_NAME, verifyRequestOrigin } from "@/lib/auth";
import { handleApiError, jsonSuccess } from "@/lib/errors";

export async function POST(request: Request) {
  try {
    verifyRequestOrigin(request);
    const response = jsonSuccess("Signed out", { authenticated: false });
    response.cookies.set(SESSION_COOKIE_NAME, "", getSessionCookieOptions(0));
    return response;
  } catch (error) {
    return handleApiError(error, "POST /api/test-tools/logout");
  }
}

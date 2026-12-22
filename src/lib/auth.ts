import crypto from "crypto";
import { cookies } from "next/headers";
import { AppError } from "@/lib/errors";

export const SESSION_COOKIE_NAME = "prowider_eval_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

interface SessionPayload {
  role: "evaluator";
  iat: number;
  exp: number;
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new AppError(
      "AUTH_NOT_CONFIGURED",
      "Server authentication is not properly configured (SESSION_SECRET missing or too short).",
      503
    );
  }
  return secret;
}

function getEvaluatorPassword(): string {
  const password = process.env.EVALUATOR_PASSWORD;
  if (!password || password.length < 6) {
    throw new AppError(
      "AUTH_NOT_CONFIGURED",
      "Evaluator password is not configured on the server (EVALUATOR_PASSWORD).",
      503
    );
  }
  return password;
}

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

export function verifyEvaluatorPassword(candidate: string): boolean {
  const expected = getEvaluatorPassword();
  return crypto.timingSafeEqual(sha256(candidate), sha256(expected));
}

function signData(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data, "utf8").digest("base64url");
}

export function createSessionToken(): { token: string; maxAge: number } {
  const secret = getSessionSecret();
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    role: "evaluator",
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signData(encoded, secret);
  return { token: `${encoded}.${signature}`, maxAge: SESSION_TTL_SECONDS };
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  let secret: string;
  try {
    secret = getSessionSecret();
  } catch {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;

  const expectedSig = signData(encoded, secret);
  const sigBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (payload.role !== "evaluator" || typeof payload.exp !== "number" || payload.exp <= now) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function extractCookieFromRequest(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

export function getSessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

/**
 * Checks Origin / Host header for CSRF protection on state-changing authenticated mutations.
 * Allows requests with no Origin header only when invoked server-to-server or via tests.
 */
export function verifyRequestOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;

  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const configuredAppUrl = process.env.APP_URL;

  try {
    const originUrl = new URL(origin);
    if (host && originUrl.host === host) {
      return;
    }
    if (configuredAppUrl) {
      const appUrl = new URL(configuredAppUrl);
      if (originUrl.host === appUrl.host) {
        return;
      }
    }
  } catch {
    throw new AppError("INVALID_ORIGIN", "Invalid request Origin header.", 403);
  }

  throw new AppError("CSRF_ORIGIN_MISMATCH", "Cross-origin request rejected.", 403);
}

export function requireEvaluatorAuth(request: Request): SessionPayload {
  const token = extractCookieFromRequest(request, SESSION_COOKIE_NAME);
  const session = verifySessionToken(token);
  if (!session) {
    throw new AppError(
      "UNAUTHORIZED",
      "Evaluator authentication required. Please sign in via /test-tools or /dashboard.",
      401
    );
  }
  return session;
}

export function requireEvaluatorMutation(request: Request): SessionPayload {
  verifyRequestOrigin(request);
  return requireEvaluatorAuth(request);
}

export async function isServerEvaluatorAuthenticated(): Promise<boolean> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token) !== null;
}

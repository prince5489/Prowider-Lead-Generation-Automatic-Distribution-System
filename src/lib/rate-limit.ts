import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
}

/**
 * Extracts a client IP key from forwarded headers (Vercel / reverse proxy safe).
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim().slice(0, 64);
  return "local";
}

/**
 * PostgreSQL-backed fixed-window rate limiter so limits stay consistent across
 * serverless instances. Never stores state in process memory.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  const now = new Date();
  const newResetAt = new Date(now.getTime() + windowMs);

  const rows = await prisma.$queryRaw<Array<{ count: number; resetAt: Date }>>`
    INSERT INTO "RateLimitEntry" ("key", "count", "resetAt")
    VALUES (${key}, 1, ${newResetAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimitEntry"."resetAt" <= ${now} THEN 1
        ELSE "RateLimitEntry"."count" + 1
      END,
      "resetAt" = CASE
        WHEN "RateLimitEntry"."resetAt" <= ${now} THEN ${newResetAt}
        ELSE "RateLimitEntry"."resetAt"
      END
    RETURNING "count", "resetAt"
  `;

  const row = rows[0];
  const count = row?.count ?? 1;
  const resetAt = row?.resetAt ?? newResetAt;
  const allowed = count <= limit;

  return {
    allowed,
    limit,
    remaining: Math.max(0, limit - count),
    resetAt,
  };
}

export async function enforcePublicLeadRateLimit(request: Request): Promise<void> {
  const ip = getClientIp(request);
  const windowMs = 60 * 1000;
  const limit = 20;
  const result = await checkRateLimit(`lead_submit:${ip}`, limit, windowMs);
  if (!result.allowed) {
    throw new AppError(
      "RATE_LIMIT_EXCEEDED",
      "Too many enquiry submissions. Please wait a minute and try again.",
      429,
      { resetAt: result.resetAt.toISOString() }
    );
  }
}

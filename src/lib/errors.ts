import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { logger } from "@/lib/logger";

export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(code: string, message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function jsonSuccess<T>(
  message: string,
  data: T,
  status = 200,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(
    {
      success: true,
      message,
      data,
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        ...extraHeaders,
      },
    }
  );
}

export function jsonError(
  code: string,
  message: string,
  status = 400,
  details?: unknown
): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}

export function handleApiError(error: unknown, context = "api"): NextResponse {
  if (error instanceof AppError) {
    return jsonError(error.code, error.message, error.statusCode, error.details);
  }

  if (error instanceof ZodError) {
    const fieldErrors = error.flatten().fieldErrors;
    const firstIssue = error.issues[0];
    return jsonError(
      "VALIDATION_ERROR",
      firstIssue?.message ?? "Invalid request data.",
      400,
      { fieldErrors }
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return jsonError(
        "DUPLICATE_RECORD",
        "A record with the same unique key already exists.",
        409
      );
    }
    if (error.code === "P2025") {
      return jsonError("NOT_FOUND", "The requested resource was not found.", 404);
    }
    if (error.code === "P2034") {
      return jsonError(
        "TRANSACTION_CONFLICT",
        "The request conflicted with a concurrent update. Please retry.",
        409
      );
    }
    logger.error("Prisma known error", { context, code: error.code });
    return jsonError("DATABASE_ERROR", "A database error occurred.", 500);
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    logger.error("Prisma initialization error", { context, errorCode: error.errorCode });
    return jsonError(
      "DATABASE_NOT_CONFIGURED",
      "Database connection is not configured or unreachable. Set DATABASE_URL and DIRECT_URL in .env and run migrations.",
      503
    );
  }

  if (error instanceof SyntaxError) {
    return jsonError("INVALID_JSON", "Malformed JSON request body.", 400);
  }

  logger.error("Unhandled API error", {
    context,
    errorName: error instanceof Error ? error.name : "UnknownError",
    errorMessage: error instanceof Error ? error.message : String(error),
  });
  return jsonError("INTERNAL_ERROR", "An unexpected server error occurred.", 500);
}

export function assertContentLength(request: Request, maxBytes = 64 * 1024): void {
  const lenHeader = request.headers.get("content-length");
  if (!lenHeader) return;
  const len = Number(lenHeader);
  if (!Number.isFinite(len) || len > maxBytes) {
    throw new AppError("PAYLOAD_TOO_LARGE", "Request body exceeds maximum allowed size.", 413);
  }
}

export async function readJsonBodyWithLimit<T = unknown>(
  request: Request,
  maxBytes = 64 * 1024
): Promise<T> {
  assertContentLength(request, maxBytes);
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new AppError("PAYLOAD_TOO_LARGE", "Request body exceeds maximum allowed size.", 413);
  }
  if (!text.trim()) {
    throw new AppError("EMPTY_BODY", "Request body cannot be empty.", 400);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AppError("INVALID_JSON", "Malformed JSON request body.", 400);
  }
}

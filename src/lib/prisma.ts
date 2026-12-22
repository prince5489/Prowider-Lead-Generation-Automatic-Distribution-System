import { PrismaClient } from "@prisma/client";

/**
 * Constant PostgreSQL transaction-level advisory lock key shared by:
 * - lead allocation (initial and retry)
 * - payment webhook quota-cycle resets
 * - provider status/quota mutations
 *
 * Ensures strict serialization of quota reads/updates and rotation cursor
 * advances across all concurrent serverless invocations without in-memory locks.
 */
export const ALLOCATION_ADVISORY_LOCK_KEY = BigInt("7391826450192837");

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

/**
 * Acquires a PostgreSQL transaction-scoped advisory lock.
 * Automatically released on COMMIT or ROLLBACK.
 */
export async function acquireAllocationLock(
  tx: Omit<
    PrismaClient,
    "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
  >
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALLOCATION_ADVISORY_LOCK_KEY})`;
}

/**
 * Retries a PostgreSQL transaction on transient serialization/deadlock errors.
 */
export async function withTransactionRetry<T>(
  operation: () => Promise<T>,
  maxRetries = 3
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      attempt += 1;
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? String((error as { code?: unknown }).code)
          : "";
      const isRetryable = code === "P2034" || code === "40001" || code === "40P01";
      if (!isRetryable || attempt > maxRetries) {
        throw error;
      }
      const backoffMs = 25 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 25);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
}

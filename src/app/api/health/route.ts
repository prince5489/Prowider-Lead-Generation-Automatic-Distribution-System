import { prisma } from "@/lib/prisma";
import { jsonSuccess, jsonError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return jsonSuccess("Service is healthy", {
      status: "ok",
      database: "connected",
      notificationMode:
        process.env.NOTIFICATION_MODE === "smtp" &&
        Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
          ? "smtp"
          : "simulation",
      timestamp: new Date().toISOString(),
    });
  } catch {
    return jsonError(
      "DATABASE_UNAVAILABLE",
      "Database health check failed.",
      503
    );
  }
}

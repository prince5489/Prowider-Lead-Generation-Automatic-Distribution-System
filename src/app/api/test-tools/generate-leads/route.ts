import crypto from "crypto";
import { jsonSuccess, handleApiError, readJsonBodyWithLimit, AppError } from "@/lib/errors";
import { requireEvaluatorMutation } from "@/lib/auth";
import { generateLeadsSchema, createLeadSchema } from "@/validators";
import { prisma } from "@/lib/prisma";
import { submitCustomerEnquiry } from "@/services/lead.service";
import { runDatabaseConsistencyChecks } from "@/services/consistency.service";

export const dynamic = "force-dynamic";

const SAMPLE_NAMES = [
  "Aarav Sharma",
  "Priya Nair",
  "Rohan Kulkarni",
  "Ananya Verma",
  "Vikram Deshmukh",
  "Sneha Iyer",
  "Karthik Menon",
  "Meera Joshi",
  "Siddharth Rao",
  "Neha Kapoor",
  "Arjun Malhotra",
  "Divya Pillai",
];

const SAMPLE_CITIES = [
  "Mumbai",
  "Bengaluru",
  "Pune",
  "Hyderabad",
  "Delhi",
  "Chennai",
  "Ahmedabad",
  "Jaipur",
];

function generateUniqueMobile(seed: number): string {
  // Deterministic-free 10-digit Indian synthetic mobile starting with 9
  const rand = crypto.randomInt(10000, 99999);
  const tail = String((seed + rand) % 100000).padStart(5, "0");
  const prefix = String(crypto.randomInt(7000, 9999));
  return `9${prefix}${tail}`;
}

export async function POST(request: Request) {
  try {
    requireEvaluatorMutation(request);
    const body = await readJsonBodyWithLimit(request, 8 * 1024);
    const parsed = generateLeadsSchema.parse(body);

    const services = await prisma.service.findMany({ orderBy: { slug: "asc" } });
    if (services.length < 3) {
      throw new AppError("SERVICES_NOT_SEEDED", "Expected 3 seeded services in database.", 500);
    }

    const pickService = (idx: number) => {
      if (parsed.serviceSelection === "mixed") {
        return services[idx % services.length]!;
      }
      return services.find((s) => s.slug === parsed.serviceSelection) ?? services[0]!;
    };

    const requests: Array<{
      customerName: string;
      mobileNumber: string;
      city: string;
      serviceId: string;
      description: string;
    }> = [];

    if (parsed.mode === "single") {
      const svc = pickService(0);
      requests.push({
        customerName: SAMPLE_NAMES[crypto.randomInt(SAMPLE_NAMES.length)]!,
        mobileNumber: generateUniqueMobile(1),
        city: SAMPLE_CITIES[crypto.randomInt(SAMPLE_CITIES.length)]!,
        serviceId: svc.id,
        description: `Synthetic evaluation enquiry for ${svc.name}.`,
      });
    } else if (parsed.mode === "concurrent_10" || parsed.mode === "concurrent_20") {
      const count = parsed.mode === "concurrent_10" ? 10 : 20;
      const usedMobiles = new Set<string>();
      for (let i = 0; i < count; i++) {
        let mobile = generateUniqueMobile(i * 17 + 3);
        while (usedMobiles.has(mobile)) {
          mobile = generateUniqueMobile(i * 31 + crypto.randomInt(1000));
        }
        usedMobiles.add(mobile);
        const svc = pickService(i);
        requests.push({
          customerName: `${SAMPLE_NAMES[i % SAMPLE_NAMES.length]} #${i + 1}`,
          mobileNumber: mobile,
          city: SAMPLE_CITIES[i % SAMPLE_CITIES.length]!,
          serviceId: svc.id,
          description: `Concurrent load test enquiry (${i + 1}/${count}) for ${svc.name}.`,
        });
      }
    } else if (parsed.mode === "duplicate_race") {
      const svc = pickService(0);
      const sharedMobile = generateUniqueMobile(777);
      for (let i = 0; i < 10; i++) {
        requests.push({
          customerName: `Duplicate Race User ${i + 1}`,
          mobileNumber: sharedMobile,
          city: "Mumbai",
          serviceId: svc.id,
          description: `Parallel duplicate race test #${i + 1} for ${svc.name}.`,
        });
      }
    } else if (parsed.mode === "cross_service") {
      const sharedMobile = generateUniqueMobile(888);
      for (let i = 0; i < services.length; i++) {
        const svc = services[i]!;
        requests.push({
          customerName: "Cross-Service Tester",
          mobileNumber: sharedMobile,
          city: "Pune",
          serviceId: svc.id,
          description: `Cross-service test allowing same mobile on ${svc.name}.`,
        });
      }
    }

    const startedAt = performance.now();

    // Execute all enquiries genuinely in parallel using Promise.allSettled
    const settled = await Promise.allSettled(
      requests.map(async (payload) => {
        const validated = createLeadSchema.parse(payload);
        return submitCustomerEnquiry(validated, "test-tools");
      })
    );

    const durationMs = Math.round(performance.now() - startedAt);

    let successful = 0;
    let allocated = 0;
    let pending = 0;
    let duplicateRejections = 0;
    let failed = 0;
    const sampleErrors: string[] = [];

    for (const outcome of settled) {
      if (outcome.status === "fulfilled") {
        successful += 1;
        if (outcome.value.allocation.status === "ALLOCATED") {
          allocated += 1;
        } else {
          pending += 1;
        }
      } else {
        const err = outcome.reason;
        if (err instanceof AppError && err.code === "DUPLICATE_ENQUIRY") {
          duplicateRejections += 1;
        } else {
          failed += 1;
          if (sampleErrors.length < 3) {
            sampleErrors.push(err instanceof Error ? err.message : "Unknown error");
          }
        }
      }
    }

    // Verify actual database consistency after every test run
    const consistency = await runDatabaseConsistencyChecks();

    return jsonSuccess("Lead generation test completed.", {
      mode: parsed.mode,
      totalRequests: requests.length,
      successfulEnquiries: successful,
      allocatedEnquiries: allocated,
      pendingEnquiries: pending,
      duplicateRejections,
      failedRequests: failed,
      durationMs,
      sampleErrors,
      consistency,
    });
  } catch (error) {
    return handleApiError(error, "POST /api/test-tools/generate-leads");
  }
}

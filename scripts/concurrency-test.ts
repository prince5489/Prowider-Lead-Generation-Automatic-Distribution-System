import "dotenv/config";
import crypto from "crypto";
import { prisma } from "../src/lib/prisma";
import { runDatabaseConsistencyChecks } from "../src/services/consistency.service";

const BASE_URL = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

async function main() {
  console.log(`Running parallel HTTP concurrency test against ${BASE_URL}/api/leads ...`);

  const servicesRes = await fetch(`${BASE_URL}/api/services`);
  if (!servicesRes.ok) {
    throw new Error(`Failed to fetch services: HTTP ${servicesRes.status}`);
  }
  const servicesJson = (await servicesRes.json()) as {
    data: { services: Array<{ id: string; name: string; slug: string }> };
  };
  const services = servicesJson.data.services;
  if (services.length < 3) {
    throw new Error(`Expected 3 services, got ${services.length}`);
  }

  // 1. 20 genuinely parallel unique enquiries
  const start = performance.now();
  const uniqueBatch = await Promise.allSettled(
    Array.from({ length: 20 }).map(async (_, idx) => {
      const svc = services[idx % services.length]!;
      const rand = crypto.randomInt(1000, 9999);
      const mobile = `9${rand}${String(10000 + idx).slice(-5)}`;
      const res = await fetch(`${BASE_URL}/api/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: `HTTP Load User ${idx + 1}`,
          mobileNumber: mobile,
          city: "Mumbai",
          serviceId: svc.id,
          description: `Parallel HTTP concurrency enquiry #${idx + 1}`,
        }),
      });
      return { status: res.status, body: await res.json() };
    })
  );
  const elapsed = Math.round(performance.now() - start);
  const created = uniqueBatch.filter(
    (r) => r.status === "fulfilled" && r.value.status === 201
  ).length;
  console.log(`20 unique parallel requests -> ${created} created in ${elapsed}ms`);

  // The public endpoint permits 20 requests per IP per minute.
  console.log("Waiting for the public rate limit window to reset...");
  await new Promise((resolve) => setTimeout(resolve, 61000));

  // 2. 20 genuinely parallel IDENTICAL duplicate-race enquiries
  const sharedMobile = `99${crypto.randomInt(10000000, 99999999)}`;
  const targetSvc = services[0]!;
  const dupBatch = await Promise.allSettled(
    Array.from({ length: 20 }).map(async (_, idx) => {
      const res = await fetch(`${BASE_URL}/api/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: `Dup Race User ${idx + 1}`,
          mobileNumber: sharedMobile,
          city: "Pune",
          serviceId: targetSvc.id,
          description: `Duplicate race request #${idx + 1}`,
        }),
      });
      return { status: res.status };
    })
  );
  const dupCreated = dupBatch.filter(
    (r) => r.status === "fulfilled" && r.value.status === 201
  ).length;
  const dupRejected = dupBatch.filter(
    (r) => r.status === "fulfilled" && r.value.status === 409
  ).length;
  console.log(`20 duplicate parallel requests -> ${dupCreated} created, ${dupRejected} rejected (409)`);

  // 3. Verify database invariants directly in PostgreSQL
  const report = await runDatabaseConsistencyChecks();
  for (const check of report.checks) {
    console.log(`[${check.passed ? "PASS" : "FAIL"}] ${check.label} — ${check.details}`);
  }

  if (created !== 20 || dupCreated !== 1 || dupRejected !== 19 || !report.overallPassed) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("Concurrency test failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

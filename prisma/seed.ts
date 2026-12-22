import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export const INITIAL_SERVICES = [
  { name: "Service 1", slug: "service-1" },
  { name: "Service 2", slug: "service-2" },
  { name: "Service 3", slug: "service-3" },
] as const;

export const INITIAL_PROVIDERS = [
  { name: "Provider 1", email: "provider1@prowider.example", services: ["service-1", "service-3"], monthlyQuota: 10 },
  { name: "Provider 2", email: "provider2@prowider.example", services: ["service-1", "service-3"], monthlyQuota: 10 },
  { name: "Provider 3", email: "provider3@prowider.example", services: ["service-1", "service-3"], monthlyQuota: 10 },
  { name: "Provider 4", email: "provider4@prowider.example", services: ["service-1", "service-3"], monthlyQuota: 10 },
  { name: "Provider 5", email: "provider5@prowider.example", services: ["service-2", "service-3"], monthlyQuota: 10 },
  { name: "Provider 6", email: "provider6@prowider.example", services: ["service-2", "service-3"], monthlyQuota: 10 },
  { name: "Provider 7", email: "provider7@prowider.example", services: ["service-2", "service-3"], monthlyQuota: 10 },
  { name: "Provider 8", email: "provider8@prowider.example", services: ["service-2", "service-3"], monthlyQuota: 10 },
] as const;

export const ALLOCATION_RULES: ReadonlyArray<{
  serviceSlug: string;
  providerName: string;
  isMandatory: boolean;
  rotationOrder: number | null;
}> = [
  // Service 1: Mandatory P1; Rotating P2, P3, P4 (select 2)
  { serviceSlug: "service-1", providerName: "Provider 1", isMandatory: true, rotationOrder: null },
  { serviceSlug: "service-1", providerName: "Provider 2", isMandatory: false, rotationOrder: 0 },
  { serviceSlug: "service-1", providerName: "Provider 3", isMandatory: false, rotationOrder: 1 },
  { serviceSlug: "service-1", providerName: "Provider 4", isMandatory: false, rotationOrder: 2 },

  // Service 2: Mandatory P5; Rotating P6, P7, P8 (select 2)
  { serviceSlug: "service-2", providerName: "Provider 5", isMandatory: true, rotationOrder: null },
  { serviceSlug: "service-2", providerName: "Provider 6", isMandatory: false, rotationOrder: 0 },
  { serviceSlug: "service-2", providerName: "Provider 7", isMandatory: false, rotationOrder: 1 },
  { serviceSlug: "service-2", providerName: "Provider 8", isMandatory: false, rotationOrder: 2 },

  // Service 3: Mandatory P1, P4; Rotating P2, P3, P5, P6, P7, P8 (select 1)
  { serviceSlug: "service-3", providerName: "Provider 1", isMandatory: true, rotationOrder: null },
  { serviceSlug: "service-3", providerName: "Provider 4", isMandatory: true, rotationOrder: null },
  { serviceSlug: "service-3", providerName: "Provider 2", isMandatory: false, rotationOrder: 0 },
  { serviceSlug: "service-3", providerName: "Provider 3", isMandatory: false, rotationOrder: 1 },
  { serviceSlug: "service-3", providerName: "Provider 5", isMandatory: false, rotationOrder: 2 },
  { serviceSlug: "service-3", providerName: "Provider 6", isMandatory: false, rotationOrder: 3 },
  { serviceSlug: "service-3", providerName: "Provider 7", isMandatory: false, rotationOrder: 4 },
  { serviceSlug: "service-3", providerName: "Provider 8", isMandatory: false, rotationOrder: 5 },
];

export function getInitialPeriodKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}-cycle-1`;
}

export async function seedDatabase(client: PrismaClient = prisma): Promise<void> {
  const serviceMap = new Map<string, string>();
  for (const s of INITIAL_SERVICES) {
    const record = await client.service.upsert({
      where: { slug: s.slug },
      update: { name: s.name },
      create: { name: s.name, slug: s.slug },
    });
    serviceMap.set(s.slug, record.id);
  }

  const providerMap = new Map<string, string>();
  const initialPeriodKey = getInitialPeriodKey();

  for (const p of INITIAL_PROVIDERS) {
    // Do NOT overwrite isActive or monthlyQuota if provider already exists
    const existing = await client.provider.findUnique({ where: { name: p.name } });
    const provider = existing
      ? existing
      : await client.provider.create({
          data: {
            name: p.name,
            email: p.email,
            isActive: true,
            monthlyQuota: p.monthlyQuota,
          },
        });
    providerMap.set(p.name, provider.id);

    // Ensure provider-service mappings exist idempotently
    for (const serviceSlug of p.services) {
      const serviceId = serviceMap.get(serviceSlug);
      if (!serviceId) {
        throw new Error(`Missing service for slug: ${serviceSlug}`);
      }
      await client.providerService.upsert({
        where: {
          providerId_serviceId: { providerId: provider.id, serviceId },
        },
        update: {},
        create: { providerId: provider.id, serviceId },
      });
    }

    // Ensure provider has a current quota cycle WITHOUT resetting existing quotas
    const currentQuota = await client.providerQuota.findFirst({
      where: { providerId: provider.id, isCurrent: true },
    });
    if (!currentQuota) {
      await client.providerQuota.create({
        data: {
          providerId: provider.id,
          periodKey: initialPeriodKey,
          quotaLimit: provider.monthlyQuota,
          usedCount: 0,
          isCurrent: true,
        },
      });
    }
  }

  // Upsert allocation rules idempotently
  for (const rule of ALLOCATION_RULES) {
    const serviceId = serviceMap.get(rule.serviceSlug);
    const providerId = providerMap.get(rule.providerName);
    if (!serviceId || !providerId) {
      throw new Error(`Invalid allocation rule: ${JSON.stringify(rule)}`);
    }
    await client.allocationRule.upsert({
      where: {
        serviceId_providerId: { serviceId, providerId },
      },
      update: {
        isMandatory: rule.isMandatory,
        rotationOrder: rule.rotationOrder,
      },
      create: {
        serviceId,
        providerId,
        isMandatory: rule.isMandatory,
        rotationOrder: rule.rotationOrder,
      },
    });
  }

  // Ensure persistent rotation cursor exists WITHOUT resetting nextIndex on re-seed
  for (const s of INITIAL_SERVICES) {
    const serviceId = serviceMap.get(s.slug);
    if (!serviceId) continue;
    await client.allocationRotation.upsert({
      where: { serviceId },
      update: {},
      create: { serviceId, nextIndex: 0 },
    });
  }
}

async function main() {
  console.log("Seeding Prowider database (idempotent)...");
  await seedDatabase(prisma);
  const [services, providers, rules, quotas] = await Promise.all([
    prisma.service.count(),
    prisma.provider.count(),
    prisma.allocationRule.count(),
    prisma.providerQuota.count({ where: { isCurrent: true } }),
  ]);
  console.log(
    `Seed complete: ${services} services, ${providers} providers, ${rules} allocation rules, ${quotas} active quota cycles.`
  );
}

const isDirectExecution =
  typeof process !== "undefined" &&
  process.argv[1] &&
  (process.argv[1].endsWith("seed.ts") || process.argv[1].endsWith("seed.js"));

if (isDirectExecution) {
  main()
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

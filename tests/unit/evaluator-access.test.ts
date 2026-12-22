import { describe, expect, it } from "vitest";
import { GET as dashboard } from "@/app/api/dashboard/route";
import { GET as providers } from "@/app/api/providers/route";
import { GET as payments } from "@/app/api/payments/route";
import { GET as notifications } from "@/app/api/notifications/route";
import { GET as pending } from "@/app/api/allocations/pending/route";
import { GET as consistency } from "@/app/api/test-tools/consistency/route";
import { POST as generate } from "@/app/api/test-tools/generate-leads/route";
import { POST as changeStatus } from "@/app/api/test-tools/provider-status/route";
import { POST as simulate } from "@/app/api/test-tools/simulate-payment/route";
import { POST as subscribe } from "@/app/api/subscribe/route";
import { POST as retryAllocation } from "@/app/api/allocations/retry/route";
import { POST as retryNotification } from "@/app/api/notifications/retry/route";

describe("Evaluator routes", () => {
  for (const [name, handler] of Object.entries({
    dashboard, providers, payments, notifications, pending, consistency,
    generate, changeStatus, simulate, subscribe, retryAllocation, retryNotification,
  })) {
    it(`rejects anonymous access to ${name} before database or body processing`, async () => {
      const response = await handler(new Request("http://localhost/"));
      expect(response.status).toBe(401);
    });
  }
});

import { describe, it, expect } from "vitest";
import {
  selectProvidersForAllocation,
  type AllocationCandidate,
} from "@/services/allocation-core";

function makeCandidates(
  mandatoryNames: string[],
  rotatingNames: string[],
  overrides: Record<string, Partial<AllocationCandidate>> = {}
): AllocationCandidate[] {
  const mandatory: AllocationCandidate[] = mandatoryNames.map((name) => ({
    providerId: `id-${name}`,
    providerName: name,
    isMandatory: true,
    rotationOrder: null,
    offersService: true,
    isActive: true,
    quotaCycleId: `quota-${name}`,
    quotaLimit: 10,
    usedCount: 0,
    ...overrides[name],
  }));

  const rotating: AllocationCandidate[] = rotatingNames.map((name, idx) => ({
    providerId: `id-${name}`,
    providerName: name,
    isMandatory: false,
    rotationOrder: idx,
    offersService: true,
    isActive: true,
    quotaCycleId: `quota-${name}`,
    quotaLimit: 10,
    usedCount: 0,
    ...overrides[name],
  }));

  return [...mandatory, ...rotating];
}

describe("Allocation Engine – Service 1, 2, 3 Business Rules", () => {
  it("Service 1 rotates exactly P1+P2+P3 -> P1+P4+P2 -> P1+P3+P4", () => {
    const candidates = makeCandidates(["Provider 1"], ["Provider 2", "Provider 3", "Provider 4"]);
    const r1 = selectProvidersForAllocation(candidates, 0);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.selected.map((s) => s.providerName)).toEqual([
      "Provider 1",
      "Provider 2",
      "Provider 3",
    ]);
    expect(r1.nextRotationIndex).toBe(2);

    const r2 = selectProvidersForAllocation(candidates, r1.nextRotationIndex);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.selected.map((s) => s.providerName)).toEqual([
      "Provider 1",
      "Provider 4",
      "Provider 2",
    ]);
    expect(r2.nextRotationIndex).toBe(1);

    const r3 = selectProvidersForAllocation(candidates, r2.nextRotationIndex);
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    expect(r3.selected.map((s) => s.providerName)).toEqual([
      "Provider 1",
      "Provider 3",
      "Provider 4",
    ]);
    expect(r3.nextRotationIndex).toBe(0);
  });

  it("Service 2 rotates exactly P5+P6+P7 -> P5+P8+P6 -> P5+P7+P8", () => {
    const candidates = makeCandidates(["Provider 5"], ["Provider 6", "Provider 7", "Provider 8"]);
    const r1 = selectProvidersForAllocation(candidates, 0);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.selected.map((s) => s.providerName)).toEqual([
      "Provider 5",
      "Provider 6",
      "Provider 7",
    ]);

    const r2 = selectProvidersForAllocation(candidates, r1.nextRotationIndex);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.selected.map((s) => s.providerName)).toEqual([
      "Provider 5",
      "Provider 8",
      "Provider 6",
    ]);

    const r3 = selectProvidersForAllocation(candidates, r2.nextRotationIndex);
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    expect(r3.selected.map((s) => s.providerName)).toEqual([
      "Provider 5",
      "Provider 7",
      "Provider 8",
    ]);
    expect(r3.nextRotationIndex).toBe(0);
  });

  it("Service 3 always includes P1 & P4 and rotates P2, P3, P5, P6, P7, P8", () => {
    const pool = ["Provider 2", "Provider 3", "Provider 5", "Provider 6", "Provider 7", "Provider 8"];
    const candidates = makeCandidates(["Provider 1", "Provider 4"], pool);
    let cursor = 0;

    for (let i = 0; i < pool.length; i++) {
      const res = selectProvidersForAllocation(candidates, cursor);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.selected.map((s) => s.providerName)).toEqual([
        "Provider 1",
        "Provider 4",
        pool[i],
      ]);
      expect(new Set(res.selected.map((s) => s.providerId)).size).toBe(3);
      cursor = res.nextRotationIndex;
    }
    expect(cursor).toBe(0);
  });

  it("skips inactive optional providers and picks remaining eligible ones", () => {
    const candidates = makeCandidates(
      ["Provider 1"],
      ["Provider 2", "Provider 3", "Provider 4"],
      { "Provider 2": { isActive: false } }
    );
    const res = selectProvidersForAllocation(candidates, 0);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.selected.map((s) => s.providerName)).toEqual([
      "Provider 1",
      "Provider 3",
      "Provider 4",
    ]);
  });

  it("skips quota-exhausted optional providers", () => {
    const candidates = makeCandidates(
      ["Provider 5"],
      ["Provider 6", "Provider 7", "Provider 8"],
      { "Provider 7": { usedCount: 10, quotaLimit: 10 } }
    );
    const res = selectProvidersForAllocation(candidates, 0);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.selected.map((s) => s.providerName)).toEqual([
      "Provider 5",
      "Provider 6",
      "Provider 8",
    ]);
  });

  it("returns MANDATORY_PROVIDER_INACTIVE when mandatory provider is inactive", () => {
    const candidates = makeCandidates(
      ["Provider 1", "Provider 4"],
      ["Provider 2", "Provider 3", "Provider 5"],
      { "Provider 4": { isActive: false } }
    );
    const res = selectProvidersForAllocation(candidates, 0);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reasonCode).toBe("MANDATORY_PROVIDER_INACTIVE");
    expect(res.reasonMessage).toContain("Provider 4");
  });

  it("returns MANDATORY_PROVIDER_QUOTA_EXHAUSTED when mandatory provider hits quota", () => {
    const candidates = makeCandidates(
      ["Provider 1"],
      ["Provider 2", "Provider 3", "Provider 4"],
      { "Provider 1": { usedCount: 10, quotaLimit: 10 } }
    );
    const res = selectProvidersForAllocation(candidates, 0);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reasonCode).toBe("MANDATORY_PROVIDER_QUOTA_EXHAUSTED");
    expect(res.reasonMessage).toContain("Provider 1");
  });

  it("returns INSUFFICIENT_ELIGIBLE_PROVIDERS when fewer than 3 distinct eligible providers exist", () => {
    const candidates = makeCandidates(
      ["Provider 1"],
      ["Provider 2", "Provider 3", "Provider 4"],
      {
        "Provider 2": { isActive: false },
        "Provider 3": { usedCount: 10, quotaLimit: 10 },
      }
    );
    const res = selectProvidersForAllocation(candidates, 0);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reasonCode).toBe("INSUFFICIENT_ELIGIBLE_PROVIDERS");
    expect(res.reasonMessage).toContain("Found 2 of 3");
  });

  it("never assigns a provider that does not offer the service", () => {
    const candidates = makeCandidates(
      ["Provider 1"],
      ["Provider 2", "Provider 3", "Provider 4"],
      {
        "Provider 2": { offersService: false },
        "Provider 3": { offersService: false },
      }
    );
    const res = selectProvidersForAllocation(candidates, 0);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reasonCode).toBe("INSUFFICIENT_ELIGIBLE_PROVIDERS");
  });
});

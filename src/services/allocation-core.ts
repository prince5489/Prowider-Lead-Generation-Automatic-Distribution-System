export interface AllocationCandidate {
  providerId: string;
  providerName: string;
  isMandatory: boolean;
  rotationOrder: number | null;
  offersService: boolean;
  isActive: boolean;
  quotaCycleId: string | null;
  quotaLimit: number;
  usedCount: number;
}

export interface AllocationSelectionResult {
  ok: true;
  selected: Array<{
    providerId: string;
    providerName: string;
    quotaCycleId: string;
    isMandatory: boolean;
  }>;
  nextRotationIndex: number;
}

export interface AllocationFailureResult {
  ok: false;
  reasonCode:
    | "MANDATORY_PROVIDER_INACTIVE"
    | "MANDATORY_PROVIDER_QUOTA_EXHAUSTED"
    | "INSUFFICIENT_ELIGIBLE_PROVIDERS";
  reasonMessage: string;
  affectedProviders: Array<{ id: string; name: string; issue: string }>;
}

export const REQUIRED_PROVIDERS_PER_LEAD = 3;

/**
 * Pure, deterministic provider selection algorithm shared by the database
 * transaction and automated unit tests.
 */
export function selectProvidersForAllocation(
  rules: AllocationCandidate[],
  currentNextIndex: number
): AllocationSelectionResult | AllocationFailureResult {
  const mandatory = rules
    .filter((r) => r.isMandatory)
    .sort((a, b) => a.providerName.localeCompare(b.providerName));

  const rotating = rules
    .filter((r) => !r.isMandatory)
    .sort((a, b) => (a.rotationOrder ?? 0) - (b.rotationOrder ?? 0));

  // 1. Validate mandatory providers first
  const inactiveMandatory: Array<{ id: string; name: string; issue: string }> = [];
  const exhaustedMandatory: Array<{ id: string; name: string; issue: string }> = [];

  for (const m of mandatory) {
    if (!m.offersService) {
      inactiveMandatory.push({
        id: m.providerId,
        name: m.providerName,
        issue: "does not offer requested service",
      });
    } else if (!m.isActive) {
      inactiveMandatory.push({
        id: m.providerId,
        name: m.providerName,
        issue: "inactive",
      });
    } else if (!m.quotaCycleId || m.usedCount >= m.quotaLimit) {
      exhaustedMandatory.push({
        id: m.providerId,
        name: m.providerName,
        issue: `quota exhausted (${m.usedCount}/${m.quotaLimit})`,
      });
    }
  }

  if (inactiveMandatory.length > 0) {
    const names = inactiveMandatory.map((p) => `${p.name} (${p.id})`).join(", ");
    return {
      ok: false,
      reasonCode: "MANDATORY_PROVIDER_INACTIVE",
      reasonMessage: `MANDATORY_PROVIDER_INACTIVE: Mandatory provider unavailable or inactive: ${names}`,
      affectedProviders: inactiveMandatory,
    };
  }

  if (exhaustedMandatory.length > 0) {
    const names = exhaustedMandatory.map((p) => `${p.name} (${p.id})`).join(", ");
    return {
      ok: false,
      reasonCode: "MANDATORY_PROVIDER_QUOTA_EXHAUSTED",
      reasonMessage: `MANDATORY_PROVIDER_QUOTA_EXHAUSTED: Mandatory provider quota exhausted: ${names}`,
      affectedProviders: exhaustedMandatory,
    };
  }

  if (mandatory.length > REQUIRED_PROVIDERS_PER_LEAD) {
    return {
      ok: false,
      reasonCode: "INSUFFICIENT_ELIGIBLE_PROVIDERS",
      reasonMessage: `INSUFFICIENT_ELIGIBLE_PROVIDERS: Invalid rule configuration (${mandatory.length} mandatory providers).`,
      affectedProviders: [],
    };
  }

  const selectedIds = new Set<string>(mandatory.map((m) => m.providerId));
  const selected: Array<{
    providerId: string;
    providerName: string;
    quotaCycleId: string;
    isMandatory: boolean;
  }> = mandatory.map((m) => ({
    providerId: m.providerId,
    providerName: m.providerName,
    quotaCycleId: m.quotaCycleId!,
    isMandatory: true,
  }));

  const neededOptional = REQUIRED_PROVIDERS_PER_LEAD - selected.length;
  let nextRotationIndex = rotating.length > 0 ? currentNextIndex % rotating.length : 0;

  if (neededOptional > 0 && rotating.length > 0) {
    const startIndex = ((currentNextIndex % rotating.length) + rotating.length) % rotating.length;
    let lastPickedIdx = -1;

    for (let step = 0; step < rotating.length && selected.length < REQUIRED_PROVIDERS_PER_LEAD; step++) {
      const idx = (startIndex + step) % rotating.length;
      const candidate = rotating[idx];
      if (!candidate) continue;
      if (selectedIds.has(candidate.providerId)) continue;
      if (!candidate.offersService) continue;
      if (!candidate.isActive) continue;
      if (!candidate.quotaCycleId || candidate.usedCount >= candidate.quotaLimit) continue;

      selectedIds.add(candidate.providerId);
      selected.push({
        providerId: candidate.providerId,
        providerName: candidate.providerName,
        quotaCycleId: candidate.quotaCycleId,
        isMandatory: false,
      });
      lastPickedIdx = idx;
    }

    if (lastPickedIdx >= 0) {
      nextRotationIndex = (lastPickedIdx + 1) % rotating.length;
    }
  }

  // Confirm exactly 3 distinct providers were selected
  if (selected.length !== REQUIRED_PROVIDERS_PER_LEAD || selectedIds.size !== REQUIRED_PROVIDERS_PER_LEAD) {
    const unavailable = rotating
      .filter((r) => !selectedIds.has(r.providerId))
      .map((r) => ({
        id: r.providerId,
        name: r.providerName,
        issue: !r.isActive
          ? "inactive"
          : !r.offersService
            ? "service mismatch"
            : `quota exhausted (${r.usedCount}/${r.quotaLimit})`,
      }));
    const detailText =
      unavailable.length > 0
        ? unavailable.map((p) => `${p.name} [${p.issue}]`).join(", ")
        : "no rotating providers configured";
    return {
      ok: false,
      reasonCode: "INSUFFICIENT_ELIGIBLE_PROVIDERS",
      reasonMessage: `INSUFFICIENT_ELIGIBLE_PROVIDERS: Found ${selected.length} of ${REQUIRED_PROVIDERS_PER_LEAD} required eligible providers. Unavailable optional pool: ${detailText}`,
      affectedProviders: unavailable,
    };
  }

  return {
    ok: true,
    selected,
    nextRotationIndex,
  };
}

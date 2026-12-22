"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Zap,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ShieldCheck,
  CreditCard,
  Bell,
  Clock,
  Power,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import type { ConsistencyReportDTO, ProviderSummaryDTO } from "@/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label, Select } from "@/components/ui/form-controls";
import { Progress } from "@/components/ui/progress";
import { formatDateTime } from "@/lib/utils";

interface LeadGenResult {
  mode: string;
  totalRequests: number;
  successfulEnquiries: number;
  allocatedEnquiries: number;
  pendingEnquiries: number;
  duplicateRejections: number;
  failedRequests: number;
  durationMs: number;
  sampleErrors: string[];
  consistency: ConsistencyReportDTO;
}

interface PaymentSimResult {
  action: string;
  paymentId: string;
  eventId: string | null;
  paymentStatus: string;
  subscriptionStatus: string | null;
  quotaBefore: { periodKey: string; quotaLimit: number; usedCount: number; remaining: number } | null;
  quotaAfter: { periodKey: string; quotaLimit: number; usedCount: number; remaining: number } | null;
  duplicate: boolean;
  signatureValid: boolean | null;
  webhookStatusCode: number;
  webhookResponse: unknown;
}

interface PendingLeadItem {
  id: string;
  customerName: string;
  serviceName: string;
  pendingReason: string | null;
  createdAt: string;
}

interface NotificationItem {
  id: string;
  leadId: string;
  customerName: string;
  serviceName: string;
  providerName: string;
  status: string;
  deliveryMode: string;
  attemptCount: number;
  lastError: string | null;
}

export function TestToolsClient() {
  const queryClient = useQueryClient();

  const [serviceSelection, setServiceSelection] = useState<
    "service-1" | "service-2" | "service-3" | "mixed"
  >("mixed");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [leadGenResult, setLeadGenResult] = useState<LeadGenResult | null>(null);

  const [selectedProviderId, setSelectedProviderId] = useState("");
  const [lastPaymentExternalId, setLastPaymentExternalId] = useState<string | null>(null);
  const [paymentResult, setPaymentResult] = useState<PaymentSimResult | null>(null);
  const [consistencyReport, setConsistencyReport] = useState<ConsistencyReportDTO | null>(null);

  const providersQuery = useQuery<{ providers: Omit<ProviderSummaryDTO, "recentLeads" | "filteredLeadCount">[] }>({
    queryKey: ["test-providers"],
    refetchInterval: 4000,
    queryFn: async () => {
      const res = await fetch("/api/providers", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Failed");
      return json.data;
    },
  });

  const pendingQuery = useQuery<{ items: PendingLeadItem[] }>({
    queryKey: ["test-pending"],
    refetchInterval: 4000,
    queryFn: async () => {
      const res = await fetch("/api/allocations/pending", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Failed");
      return json.data;
    },
  });

  const notificationsQuery = useQuery<{ mode: string; items: NotificationItem[] }>({
    queryKey: ["test-notifications"],
    refetchInterval: 4000,
    queryFn: async () => {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Failed");
      return json.data;
    },
  });

  function refreshAll() {
    queryClient.invalidateQueries({ queryKey: ["test-providers"] });
    queryClient.invalidateQueries({ queryKey: ["test-pending"] });
    queryClient.invalidateQueries({ queryKey: ["test-notifications"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  }

  async function runLeadTest(
    mode: "single" | "concurrent_10" | "concurrent_20" | "duplicate_race" | "cross_service"
  ) {
    setBusyAction(`lead:${mode}`);
    try {
      const res = await fetch("/api/test-tools/generate-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, serviceSelection }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message ?? "Lead test failed.");
        return;
      }
      setLeadGenResult(json.data as LeadGenResult);
      setConsistencyReport((json.data as LeadGenResult).consistency);
      refreshAll();
      toast.success(
        `Completed ${json.data.totalRequests} request(s) in ${json.data.durationMs}ms.`
      );
    } catch {
      toast.error("Network error executing lead test.");
    } finally {
      setBusyAction(null);
    }
  }

  async function toggleProvider(providerId: string, nextActive: boolean) {
    setBusyAction(`provider:${providerId}`);
    try {
      const res = await fetch("/api/test-tools/provider-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId, isActive: nextActive }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message ?? "Status update failed.");
        return;
      }
      refreshAll();
      toast.success(json.message);
    } catch {
      toast.error("Network error updating provider status.");
    } finally {
      setBusyAction(null);
    }
  }

  async function runPaymentAction(
    action:
      | "create_subscription"
      | "simulate_success"
      | "simulate_failed"
      | "duplicate_event"
      | "new_event_same_payment"
      | "invalid_signature"
  ) {
    const providerId = selectedProviderId || providersQuery.data?.providers[0]?.id;
    if (!providerId) {
      toast.error("Select a provider first.");
      return;
    }
    setBusyAction(`pay:${action}`);
    try {
      const res = await fetch("/api/test-tools/simulate-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          providerId,
          paymentExternalId:
            action === "create_subscription" ? undefined : (lastPaymentExternalId ?? undefined),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message ?? "Webhook simulation failed.");
        return;
      }
      const data = json.data as PaymentSimResult;
      setPaymentResult(data);
      if (data.paymentId) {
        setLastPaymentExternalId(data.paymentId);
      }
      refreshAll();
      toast.success(
        action === "invalid_signature"
          ? `Invalid signature rejected (HTTP ${data.webhookStatusCode}).`
          : json.message
      );
    } catch {
      toast.error("Network error simulating payment webhook.");
    } finally {
      setBusyAction(null);
    }
  }

  async function retryAllocations(leadId?: string) {
    setBusyAction(leadId ? `alloc:${leadId}` : "alloc:all");
    try {
      const res = await fetch("/api/allocations/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(leadId ? { leadId } : { all: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message ?? "Retry failed.");
        return;
      }
      refreshAll();
      toast.success(json.message);
    } catch {
      toast.error("Network error retrying allocations.");
    } finally {
      setBusyAction(null);
    }
  }

  async function notificationAction(payload: {
    notificationId?: string;
    allFailed?: boolean;
    simulateFailure?: boolean;
  }) {
    setBusyAction(
      payload.simulateFailure
        ? "notif:fail"
        : payload.notificationId
          ? `notif:${payload.notificationId}`
          : "notif:all"
    );
    try {
      const res = await fetch("/api/notifications/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message ?? "Notification operation failed.");
        return;
      }
      refreshAll();
      toast.success(json.message);
    } catch {
      toast.error("Network error running notification action.");
    } finally {
      setBusyAction(null);
    }
  }

  async function runConsistency() {
    setBusyAction("consistency");
    try {
      const res = await fetch("/api/test-tools/consistency", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message ?? "Consistency check failed.");
        return;
      }
      setConsistencyReport(json.data as ConsistencyReportDTO);
      toast[json.data.overallPassed ? "success" : "error"](json.message);
    } catch {
      toast.error("Network error running consistency check.");
    } finally {
      setBusyAction(null);
    }
  }

  const providers = providersQuery.data?.providers ?? [];
  const activeProviderId = selectedProviderId || providers[0]?.id || "";

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Evaluator Testing Panel
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            All operations run against the real PostgreSQL database and verified backend API
            handlers without bypassing validation or HMAC signatures.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={refreshAll}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Section A – Lead Generation */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            Section A – Lead Generation &amp; Concurrency Tests
          </CardTitle>
          <CardDescription>
            Dispatches genuinely parallel requests using <code className="font-mono">Promise.allSettled</code> and runs database consistency checks immediately after.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-xs space-y-1.5">
            <Label htmlFor="test-service-select">Target Service</Label>
            <Select
              id="test-service-select"
              value={serviceSelection}
              onChange={(e) =>
                setServiceSelection(e.target.value as typeof serviceSelection)
              }
            >
              <option value="mixed">Mixed Services (1, 2, 3)</option>
              <option value="service-1">Service 1</option>
              <option value="service-2">Service 2</option>
              <option value="service-3">Service 3</option>
            </Select>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busyAction !== null}
              onClick={() => runLeadTest("single")}
            >
              {busyAction === "lead:single" && <Loader2 className="h-4 w-4 animate-spin" />}
              Generate 1 Test Lead
            </Button>
            <Button
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => runLeadTest("concurrent_10")}
            >
              {busyAction === "lead:concurrent_10" && <Loader2 className="h-4 w-4 animate-spin" />}
              Generate 10 Simultaneous
            </Button>
            <Button
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => runLeadTest("concurrent_20")}
            >
              {busyAction === "lead:concurrent_20" && <Loader2 className="h-4 w-4 animate-spin" />}
              Generate 20 Simultaneous
            </Button>
            <Button
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => runLeadTest("duplicate_race")}
            >
              {busyAction === "lead:duplicate_race" && <Loader2 className="h-4 w-4 animate-spin" />}
              Test Duplicate Race (10x same)
            </Button>
            <Button
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => runLeadTest("cross_service")}
            >
              {busyAction === "lead:cross_service" && <Loader2 className="h-4 w-4 animate-spin" />}
              Same Mobile Across Services
            </Button>
          </div>

          {leadGenResult && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900">
                  Test Result: <span className="font-mono">{leadGenResult.mode}</span>
                </p>
                <Badge variant={leadGenResult.consistency.overallPassed ? "success" : "danger"}>
                  DB Consistency: {leadGenResult.consistency.overallPassed ? "PASS" : "FAIL"}
                </Badge>
              </div>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
                <StatBox label="Total" value={leadGenResult.totalRequests} />
                <StatBox label="Succeeded" value={leadGenResult.successfulEnquiries} />
                <StatBox label="Allocated" value={leadGenResult.allocatedEnquiries} />
                <StatBox label="Pending" value={leadGenResult.pendingEnquiries} />
                <StatBox label="Dup Rejected" value={leadGenResult.duplicateRejections} />
                <StatBox label="Failed" value={leadGenResult.failedRequests} />
                <StatBox label="Duration" value={`${leadGenResult.durationMs}ms`} />
              </div>
              {leadGenResult.sampleErrors.length > 0 && (
                <p className="text-xs text-red-700">
                  Errors: {leadGenResult.sampleErrors.join(" | ")}
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section B – Provider Quotas */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Power className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            Section B – Provider Quotas &amp; Availability Controls
          </CardTitle>
          <CardDescription>
            Activate or deactivate providers to test mandatory-provider failure and optional
            round-robin skipping scenarios.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="data-table-wrapper rounded-md border border-slate-200" role="region" aria-label="Provider quotas table" tabIndex={0}>
            <table className="responsive-stack-table text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <th scope="col" className="px-4 py-3">Provider</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">Services</th>
                  <th scope="col" className="px-4 py-3">Cycle</th>
                  <th scope="col" className="px-4 py-3">Quota Usage</th>
                  <th scope="col" className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {providers.map((p) => {
                  const limit = p.currentQuotaCycle?.quotaLimit ?? p.monthlyQuota;
                  const used = p.currentQuotaCycle?.usedCount ?? 0;
                  const rem = p.currentQuotaCycle?.remainingQuota ?? 0;
                  return (
                    <tr key={p.id}>
                      <td data-label="Provider" className="px-4 py-3 font-medium text-slate-900">
                        {p.name}
                      </td>
                      <td data-label="Status" className="px-4 py-3">
                        <Badge variant={p.isActive ? "success" : "danger"}>
                          {p.isActive ? "ACTIVE" : "INACTIVE"}
                        </Badge>
                      </td>
                      <td data-label="Services" className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {p.services.map((s) => (
                            <Badge key={s.id} variant="neutral">{s.name}</Badge>
                          ))}
                        </div>
                      </td>
                      <td data-label="Cycle" className="px-4 py-3 font-mono text-xs text-slate-600">
                        {p.currentQuotaCycle?.periodKey ?? "—"}
                      </td>
                      <td data-label="Quota" className="min-w-[160px] px-4 py-3">
                        <div className="space-y-1">
                          <div className="text-xs text-slate-700">
                            {used}/{limit} used · <strong>{rem} left</strong>
                          </div>
                          <Progress value={used} max={limit} />
                        </div>
                      </td>
                      <td data-label="Action" className="px-4 py-3 text-right">
                        <Button
                          size="sm"
                          variant={p.isActive ? "outline" : "success"}
                          disabled={busyAction !== null}
                          onClick={() => toggleProvider(p.id, !p.isActive)}
                        >
                          {p.isActive ? "Deactivate" : "Activate"}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Section C – Payment Webhook Testing */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            Section C – Subscription &amp; Payment Webhook Testing
          </CardTitle>
          <CardDescription>
            Signatures are generated server-side using <code className="font-mono">WEBHOOK_SECRET</code> (never exposed to the browser) and dispatched through the verified webhook handler.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="w-full max-w-xs space-y-1.5">
              <Label htmlFor="webhook-provider">Provider</Label>
              <Select
                id="webhook-provider"
                value={activeProviderId}
                onChange={(e) => {
                  setSelectedProviderId(e.target.value);
                  setLastPaymentExternalId(null);
                }}
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.currentQuotaCycle?.remainingQuota ?? 0} left)
                  </option>
                ))}
              </Select>
            </div>
            {lastPaymentExternalId && (
              <p className="pb-2 text-xs text-slate-600">
                Active Payment Ref:{" "}
                <span className="font-mono font-medium text-slate-900">
                  {lastPaymentExternalId}
                </span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busyAction !== null}
              onClick={() => runPaymentAction("create_subscription")}
            >
              1. Create Pending Subscription
            </Button>
            <Button
              variant="success"
              disabled={busyAction !== null}
              onClick={() => runPaymentAction("simulate_success")}
            >
              2. Simulate Payment Success
            </Button>
            <Button
              variant="destructive"
              disabled={busyAction !== null}
              onClick={() => runPaymentAction("simulate_failed")}
            >
              Simulate Payment Failed
            </Button>
            <Button
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => runPaymentAction("duplicate_event")}
            >
              Trigger Duplicate Event ID
            </Button>
            <Button
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => runPaymentAction("new_event_same_payment")}
            >
              New Event (Same Payment)
            </Button>
            <Button
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => runPaymentAction("invalid_signature")}
            >
              Test Invalid Signature
            </Button>
          </div>

          {paymentResult && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="flex flex-wrap gap-2">
                <Badge variant={paymentResult.signatureValid === false ? "danger" : "success"}>
                  Signature:{" "}
                  {paymentResult.signatureValid === null
                    ? "N/A"
                    : paymentResult.signatureValid
                      ? "VALID"
                      : "REJECTED (401)"}
                </Badge>
                <Badge variant={paymentResult.duplicate ? "warning" : "default"}>
                  Duplicate: {paymentResult.duplicate ? "YES (IDEMPOTENT)" : "NO"}
                </Badge>
                <Badge variant="neutral">HTTP {paymentResult.webhookStatusCode}</Badge>
                <Badge variant="neutral">Payment: {paymentResult.paymentStatus}</Badge>
                {paymentResult.subscriptionStatus && (
                  <Badge variant="neutral">Sub: {paymentResult.subscriptionStatus}</Badge>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded border border-slate-200 bg-white p-3">
                  <p className="font-semibold text-slate-800">Quota Before</p>
                  <p className="mt-1 font-mono text-slate-600">
                    {paymentResult.quotaBefore
                      ? `${paymentResult.quotaBefore.usedCount}/${paymentResult.quotaBefore.quotaLimit} used (${paymentResult.quotaBefore.remaining} remaining) · ${paymentResult.quotaBefore.periodKey}`
                      : "—"}
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-white p-3">
                  <p className="font-semibold text-slate-800">Quota After</p>
                  <p className="mt-1 font-mono text-slate-600">
                    {paymentResult.quotaAfter
                      ? `${paymentResult.quotaAfter.usedCount}/${paymentResult.quotaAfter.quotaLimit} used (${paymentResult.quotaAfter.remaining} remaining) · ${paymentResult.quotaAfter.periodKey}`
                      : "—"}
                  </p>
                </div>
              </div>

              <pre className="max-h-48 overflow-auto rounded border border-slate-200 bg-white p-3 font-mono text-[11px] text-slate-700">
                {JSON.stringify(paymentResult.webhookResponse, null, 2)}
              </pre>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section D – Pending Allocations */}
      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              Section D – Pending Allocations ({pendingQuery.data?.items.length ?? 0})
            </CardTitle>
            <CardDescription>
              Processes pending leads oldest-first using the exact same advisory-locked allocation
              service.
            </CardDescription>
          </div>
          <Button
            size="sm"
            disabled={busyAction !== null || (pendingQuery.data?.items.length ?? 0) === 0}
            onClick={() => retryAllocations()}
          >
            Retry All Pending
          </Button>
        </CardHeader>
        <CardContent>
          {(pendingQuery.data?.items.length ?? 0) === 0 ? (
            <p className="py-4 text-center text-sm text-slate-500">
              No pending allocations right now.
            </p>
          ) : (
            <div className="data-table-wrapper rounded-md border border-slate-200" role="region" aria-label="Pending allocations table" tabIndex={0}>
              <table className="responsive-stack-table text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <th scope="col" className="px-4 py-3">Customer</th>
                    <th scope="col" className="px-4 py-3">Service</th>
                    <th scope="col" className="px-4 py-3">Pending Reason</th>
                    <th scope="col" className="px-4 py-3">Created</th>
                    <th scope="col" className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {pendingQuery.data?.items.map((item) => (
                    <tr key={item.id}>
                      <td data-label="Customer" className="px-4 py-3 font-medium text-slate-900">
                        {item.customerName}
                      </td>
                      <td data-label="Service" className="px-4 py-3">{item.serviceName}</td>
                      <td data-label="Reason" className="px-4 py-3 font-mono text-xs text-amber-800">
                        {item.pendingReason ?? "—"}
                      </td>
                      <td data-label="Created" className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                        {formatDateTime(item.createdAt)}
                      </td>
                      <td data-label="Action" className="px-4 py-3 text-right">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyAction !== null}
                          onClick={() => retryAllocations(item.id)}
                        >
                          Retry
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section E – Notification Recovery */}
      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              Section E – Notification Recovery
              <Badge variant="neutral">
                Mode: {notificationsQuery.data?.mode ?? "simulation"}
              </Badge>
            </CardTitle>
            <CardDescription>
              Retrying notifications uses atomic job claiming and never alters lead assignments or
              consumes quota.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => notificationAction({ simulateFailure: true })}
            >
              Simulate Notification Failure
            </Button>
            <Button
              size="sm"
              disabled={busyAction !== null}
              onClick={() => notificationAction({ allFailed: true })}
            >
              Retry Failed Notifications
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {(notificationsQuery.data?.items.length ?? 0) === 0 ? (
            <p className="py-4 text-center text-sm text-slate-500">No notification jobs yet.</p>
          ) : (
            <div className="data-table-wrapper rounded-md border border-slate-200" role="region" aria-label="Notifications table" tabIndex={0}>
              <table className="responsive-stack-table text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <th scope="col" className="px-4 py-3">Lead</th>
                    <th scope="col" className="px-4 py-3">Provider</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="px-4 py-3">Attempts</th>
                    <th scope="col" className="px-4 py-3">Last Error</th>
                    <th scope="col" className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {notificationsQuery.data?.items.slice(0, 15).map((n) => (
                    <tr key={n.id}>
                      <td data-label="Lead" className="px-4 py-3">
                        <div className="font-medium text-slate-900">{n.customerName}</div>
                        <div className="text-xs text-slate-500">{n.serviceName}</div>
                      </td>
                      <td data-label="Provider" className="px-4 py-3">{n.providerName}</td>
                      <td data-label="Status" className="px-4 py-3">
                        <Badge
                          variant={
                            n.status === "SENT"
                              ? "success"
                              : n.status === "FAILED"
                                ? "danger"
                                : "warning"
                          }
                        >
                          {n.status} ({n.deliveryMode})
                        </Badge>
                      </td>
                      <td data-label="Attempts" className="px-4 py-3">{n.attemptCount}</td>
                      <td
                        data-label="Last Error"
                        className="max-w-xs truncate px-4 py-3 text-xs text-slate-500"
                        title={n.lastError ?? undefined}
                      >
                        {n.lastError ?? "—"}
                      </td>
                      <td data-label="Action" className="px-4 py-3 text-right">
                        {n.status !== "SENT" && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busyAction !== null}
                            onClick={() => notificationAction({ notificationId: n.id })}
                          >
                            Retry
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section F – Database Consistency Report */}
      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              Section F – Database Consistency Report
            </CardTitle>
            <CardDescription>
              Executes 9 real PostgreSQL invariant checks against live tables.
            </CardDescription>
          </div>
          <Button disabled={busyAction !== null} onClick={runConsistency}>
            {busyAction === "consistency" && <Loader2 className="h-4 w-4 animate-spin" />}
            Run Consistency Check
          </Button>
        </CardHeader>
        <CardContent>
          {!consistencyReport ? (
            <p className="py-4 text-center text-sm text-slate-500">
              Click <strong>Run Consistency Check</strong> to audit live PostgreSQL invariants.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <Badge variant={consistencyReport.overallPassed ? "success" : "danger"}>
                  {consistencyReport.overallPassed
                    ? "ALL 9 CHECKS PASSED"
                    : "CONSISTENCY FAILURE DETECTED"}
                </Badge>
                <span className="text-xs text-slate-500">
                  Checked: {formatDateTime(consistencyReport.checkedAt)}
                </span>
              </div>
              <div className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
                {consistencyReport.checks.map((c) => (
                  <div
                    key={c.key}
                    className="flex flex-col justify-between gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-2.5">
                      {c.passed ? (
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                      ) : (
                        <XCircle
                          className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                          aria-hidden="true"
                        />
                      )}
                      <div>
                        <p className="font-medium text-slate-900">{c.label}</p>
                        <p className="text-xs text-slate-500">{c.details}</p>
                      </div>
                    </div>
                    <Badge variant={c.passed ? "success" : "danger"}>
                      {c.passed ? "PASS" : `FAIL (${c.count})`}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatBox({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-md border border-slate-200 bg-white px-3 py-2">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="text-base font-bold text-slate-900">{value}</p>
    </div>
  );
}

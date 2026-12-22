"use client";

import { useState } from "react";
import {
  Users,
  CheckCircle2,
  Clock,
  Inbox,
  Layers,
  Gauge,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
} from "lucide-react";
import { useDashboardPolling } from "@/hooks/use-prowider";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { Progress, Skeleton } from "@/components/ui/progress";
import { formatDateTime } from "@/lib/utils";

export function DashboardClient() {
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [providerId, setProviderId] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const query = useDashboardPolling(
    {
      search: appliedSearch,
      serviceId,
      providerId,
      page,
      pageSize,
    },
    true
  );

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
    setPage(1);
  }

  function handleResetFilters() {
    setSearchInput("");
    setAppliedSearch("");
    setServiceId("");
    setProviderId("");
    setPage(1);
  }

  const data = query.data;
  const overview = data?.overview;

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Provider Dashboard
            </h1>
            <Badge variant="success" className="gap-1.5">
              <span
                className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600"
                aria-hidden="true"
              />
              Live · 2s polling
            </Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Real-time PostgreSQL overview across all 8 providers. Updates automatically without
            manual refresh.
            {data?.updatedAt && (
              <span className="ml-2 text-xs text-slate-400">
                Last sync: {formatDateTime(data.updatedAt)}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${query.isFetching ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Sync Now
          </Button>
        </div>
      </div>

      {/* Overview KPIs */}
      <section aria-label="Dashboard overview statistics">
        {query.isLoading && !data ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            {Array.from({ length: 7 }).map((_, idx) => (
              <Skeleton key={idx} className="h-24 w-full" />
            ))}
          </div>
        ) : overview ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            <KpiCard label="Total Providers" value={overview.totalProviders} icon={Users} />
            <KpiCard
              label="Active Providers"
              value={overview.activeProviders}
              icon={CheckCircle2}
              tone="emerald"
            />
            <KpiCard label="Total Enquiries" value={overview.totalEnquiries} icon={Inbox} />
            <KpiCard
              label="Allocated"
              value={overview.allocatedEnquiries}
              icon={Layers}
              tone="indigo"
            />
            <KpiCard
              label="Pending"
              value={overview.pendingAllocations}
              icon={Clock}
              tone={overview.pendingAllocations > 0 ? "amber" : "slate"}
            />
            <KpiCard label="Assignments" value={overview.totalAssignments} icon={Layers} />
            <KpiCard
              label="Available Quota"
              value={overview.availableQuota}
              icon={Gauge}
              tone="indigo"
            />
          </div>
        ) : null}
      </section>

      {query.isError && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="flex items-center gap-3 p-4 text-sm text-red-800">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <span>Failed to load dashboard data: {query.error?.message}</span>
          </CardContent>
        </Card>
      )}

      {/* Pending Allocations Banner */}
      {data && data.pendingLeads.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/70">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-amber-950">
              <Clock className="h-4 w-4 text-amber-700" aria-hidden="true" />
              Pending Allocations ({data.overview.pendingAllocations})
            </CardTitle>
            <CardDescription className="text-amber-900">
              These leads have zero provider assignments and consumed no quota. Retry them from
              Test Tools once affected providers become eligible.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {data.pendingLeads.slice(0, 5).map((lead) => (
                <div
                  key={lead.id}
                  className="flex flex-col justify-between gap-1 rounded-md border border-amber-200 bg-white px-3 py-2 text-xs sm:flex-row sm:items-center"
                >
                  <div>
                    <span className="font-semibold text-slate-900">{lead.customerName}</span>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span className="text-slate-700">{lead.serviceName}</span>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span className="text-slate-500">{lead.city}</span>
                  </div>
                  <span className="font-mono text-[11px] text-amber-900">
                    {lead.pendingReason ?? "PENDING"}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Filters wrapped in semantic <search> */}
      <search aria-label="Filter dashboard leads">
        <Card>
          <CardContent className="p-4">
            <form
              onSubmit={handleSearchSubmit}
              className="grid gap-3 md:grid-cols-12 md:items-end"
            >
              <div className="space-y-1 md:col-span-5">
                <Label htmlFor="dashboard-search">Search customer, mobile, or city</Label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <Input
                    id="dashboard-search"
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="e.g. Aarav, 98765, Mumbai"
                    className="h-10 pl-9"
                  />
                </div>
              </div>

              <div className="space-y-1 md:col-span-3">
                <Label htmlFor="dashboard-service">Service Filter</Label>
                <Select
                  id="dashboard-service"
                  value={serviceId}
                  onChange={(e) => {
                    setServiceId(e.target.value);
                    setPage(1);
                  }}
                  className="h-10"
                >
                  <option value="">All services</option>
                  {(data?.services ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1 md:col-span-2">
                <Label htmlFor="dashboard-provider">Provider Filter</Label>
                <Select
                  id="dashboard-provider"
                  value={providerId}
                  onChange={(e) => {
                    setProviderId(e.target.value);
                    setPage(1);
                  }}
                  className="h-10"
                >
                  <option value="">All providers</option>
                  {(data?.providers ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="flex gap-2 md:col-span-2">
                <Button type="submit" size="default" className="h-10 flex-1">
                  Filter
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-10"
                  onClick={handleResetFilters}
                >
                  Reset
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </search>

      {/* Provider Cards Grid */}
      <section aria-label="Providers overview" className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">All Providers (8)</h2>
        {query.isLoading && !data ? (
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <Skeleton key={idx} className="h-56 w-full" />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {(data?.providers ?? [])
              .filter((p) => !providerId || p.id === providerId)
              .map((provider) => {
                const quotaLimit = provider.currentQuotaCycle?.quotaLimit ?? provider.monthlyQuota;
                const usedCount = provider.currentQuotaCycle?.usedCount ?? 0;
                const remaining = provider.currentQuotaCycle?.remainingQuota ?? 0;
                return (
                  <Card key={provider.id} className="flex flex-col">
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="flex items-center gap-2">
                            {provider.name}
                            <Badge variant={provider.isActive ? "success" : "danger"}>
                              {provider.isActive ? "Active" : "Inactive"}
                            </Badge>
                          </CardTitle>
                          <CardDescription className="mt-1 flex flex-wrap gap-1.5">
                            {provider.services.map((s) => (
                              <Badge key={s.id} variant="neutral">
                                {s.name}
                              </Badge>
                            ))}
                          </CardDescription>
                        </div>
                        <div className="text-right">
                          <span className="block text-xs text-slate-500">Lifetime leads</span>
                          <span className="text-lg font-semibold text-slate-900">
                            {provider.lifetimeLeadsReceived}
                          </span>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="flex-1 space-y-4 pt-0">
                      <div className="space-y-1.5 rounded-md border border-slate-100 bg-slate-50 p-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700">
                            Current Cycle Quota ({provider.currentQuotaCycle?.periodKey ?? "—"})
                          </span>
                          <span className="font-semibold text-slate-900">
                            {usedCount} / {quotaLimit} used ·{" "}
                            <span className="text-indigo-700">{remaining} left</span>
                          </span>
                        </div>
                        <Progress
                          value={usedCount}
                          max={quotaLimit}
                          label={`${provider.name} quota usage`}
                        />
                      </div>

                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Recent Received Leads ({provider.filteredLeadCount})
                        </p>
                        {provider.recentLeads.length === 0 ? (
                          <p className="rounded-md border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
                            No leads received matching current filters.
                          </p>
                        ) : (
                          <ul className="space-y-2">
                            {provider.recentLeads.map((lead) => (
                              <li
                                key={lead.assignmentId}
                                className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-slate-900">
                                    {lead.customerName}
                                  </span>
                                  <Badge variant="default">{lead.serviceName}</Badge>
                                </div>
                                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-slate-600">
                                  <span className="font-mono">{lead.mobileNumber}</span>
                                  <span>{lead.city}</span>
                                  <span className="text-slate-400">
                                    {formatDateTime(lead.assignedAt)}
                                  </span>
                                </div>
                                <p className="mt-1 line-clamp-1 text-slate-500">
                                  {lead.description}
                                </p>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
          </div>
        )}
      </section>

      {/* Server-side Paginated Assignment Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle id="assignments-table-heading">All Lead Assignments</CardTitle>
            <CardDescription>
              Server-side filtered and paginated history ({data?.leadsPage.total ?? 0} total
              assignment records).
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div
            className="data-table-wrapper rounded-md border border-slate-200"
            role="region"
            aria-labelledby="assignments-table-heading"
            tabIndex={0}
          >
            <table className="responsive-stack-table text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <th scope="col" className="px-4 py-3">
                    Customer
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Mobile
                  </th>
                  <th scope="col" className="px-4 py-3">
                    City
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Service
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Description
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Date Received
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {data && data.leadsPage.items.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-sm text-slate-500"
                    >
                      No assignments found. Submit an enquiry at{" "}
                      <span className="font-medium text-indigo-600">/request-service</span> or
                      generate leads in Test Tools.
                    </td>
                  </tr>
                ) : (
                  (data?.leadsPage.items ?? []).map((row) => (
                    <tr key={row.assignmentId} className="hover:bg-slate-50/70">
                      <td data-label="Customer" className="px-4 py-3 font-medium text-slate-900">
                        {row.customerName}
                      </td>
                      <td
                        data-label="Mobile"
                        className="px-4 py-3 font-mono text-xs text-slate-700"
                      >
                        {row.mobileNumber}
                      </td>
                      <td data-label="City" className="px-4 py-3 text-slate-700">
                        {row.city}
                      </td>
                      <td data-label="Service" className="px-4 py-3">
                        <Badge variant="default">{row.serviceName}</Badge>
                      </td>
                      <td
                        data-label="Description"
                        className="max-w-xs truncate px-4 py-3 text-slate-600"
                        title={row.description}
                      >
                        {row.description}
                      </td>
                      <td
                        data-label="Date Received"
                        className="whitespace-nowrap px-4 py-3 text-xs text-slate-500"
                      >
                        {formatDateTime(row.assignedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {data && data.leadsPage.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
              <span>
                Page {data.leadsPage.page} of {data.leadsPage.totalPages} ({data.leadsPage.total}{" "}
                records)
              </span>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= data.leadsPage.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function KpiCard({
  label,
  value,
  icon: Icon,
  tone = "slate",
}: {
  label: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  tone?: "slate" | "indigo" | "emerald" | "amber";
}) {
  const toneStyles = {
    slate: "bg-slate-100 text-slate-700",
    indigo: "bg-indigo-50 text-indigo-600",
    emerald: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-700",
  }[tone];

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500">{label}</span>
          <span className={`flex h-7 w-7 items-center justify-center rounded-md ${toneStyles}`}>
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
      </CardContent>
    </Card>
  );
}

import Link from "next/link";
import {
  FileText,
  LayoutDashboard,
  FlaskConical,
  ArrowRight,
  ShieldCheck,
  Database,
  RefreshCw,
  Webhook,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const NAV_CARDS = [
  {
    href: "/request-service",
    title: "Customer Enquiry Form",
    description:
      "Public intake page that validates, normalizes mobile numbers, enforces duplicate rules, and allocates each lead to 3 providers.",
    cta: "Submit an enquiry",
    icon: FileText,
    badge: "Public",
  },
  {
    href: "/dashboard",
    title: "Provider Dashboard",
    description:
      "Live 2-second polling dashboard showing all 8 providers, quotas, lifetime leads, filtering, search, pagination, and pending allocations.",
    cta: "Open dashboard",
    icon: LayoutDashboard,
    badge: "Evaluator",
  },
  {
    href: "/test-tools",
    title: "Testing & Verification Panel",
    description:
      "Run 10/20 parallel requests, duplicate race checks, HMAC webhook simulations, notification retries, and SQL consistency audits.",
    cta: "Launch test tools",
    icon: FlaskConical,
    badge: "Evaluator",
  },
];

const RULES = [
  {
    service: "Service 1",
    mandatory: "Provider 1",
    rotating: "Provider 2, 3, 4 (pick 2)",
    example: "P1+P2+P3 → P1+P4+P2 → P1+P3+P4",
  },
  {
    service: "Service 2",
    mandatory: "Provider 5",
    rotating: "Provider 6, 7, 8 (pick 2)",
    example: "P5+P6+P7 → P5+P8+P6 → P5+P7+P8",
  },
  {
    service: "Service 3",
    mandatory: "Provider 1, Provider 4",
    rotating: "Provider 2, 3, 5, 6, 7, 8 (pick 1)",
    example: "P1+P4+P2 → P1+P4+P3 → ... → P1+P4+P8",
  },
];

export default function HomePage() {
  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-10">
        <Badge variant="default" className="mb-3">
          PostgreSQL · Advisory Locks · Idempotent Webhooks
        </Badge>
        <h1 className="max-w-3xl text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Prowider – Lead Generation &amp; Automatic Distribution System
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-600">
          A concurrency-safe full-stack platform that captures customer enquiries, enforces
          database-level uniqueness, distributes every lead to exactly three eligible providers
          using persistent round-robin rotation, manages monthly quotas, and processes
          HMAC-verified subscription webhooks.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link href="/request-service">
              Request Service
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
          <Button asChild variant="secondary" size="lg">
            <Link href="/dashboard">View Dashboard</Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link href="/test-tools">Open Test Tools</Link>
          </Button>
        </div>
      </section>

      <section aria-label="Main workspaces" className="grid gap-5 md:grid-cols-3">
        {NAV_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.href} className="flex flex-col justify-between">
              <CardHeader>
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <Badge variant={card.badge === "Public" ? "success" : "neutral"}>
                    {card.badge}
                  </Badge>
                </div>
                <CardTitle>{card.title}</CardTitle>
                <CardDescription>{card.description}</CardDescription>
              </CardHeader>
              <CardContent className="pt-0">
                <Button asChild variant="secondary" className="w-full">
                  <Link href={card.href}>
                    {card.cta}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </section>

      <section className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Allocation Rules Matrix</CardTitle>
            <CardDescription>
              Every allocated lead receives exactly 3 distinct eligible providers sharing a
              monthly quota of 10 leads per provider.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div
              className="data-table-wrapper rounded-md border border-slate-200"
              role="region"
              aria-labelledby="rules-table-caption"
              tabIndex={0}
            >
              <table className="responsive-stack-table text-sm">
                <caption id="rules-table-caption" className="sr-only">
                  Service allocation rules showing mandatory and rotating providers
                </caption>
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <th scope="col" className="px-4 py-3">
                      Service
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Mandatory
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Rotating Pool
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Rotation Sequence
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {RULES.map((r) => (
                    <tr key={r.service}>
                      <td data-label="Service" className="px-4 py-3 font-medium text-slate-900">
                        {r.service}
                      </td>
                      <td data-label="Mandatory" className="px-4 py-3 text-slate-700">
                        {r.mandatory}
                      </td>
                      <td data-label="Rotating Pool" className="px-4 py-3 text-slate-700">
                        {r.rotating}
                      </td>
                      <td
                        data-label="Sequence"
                        className="px-4 py-3 font-mono text-xs text-slate-600"
                      >
                        {r.example}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Reliability Highlights</CardTitle>
            <CardDescription>Built for concurrent production workloads.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-600">
            <div className="flex gap-3">
              <Database className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
              <p>
                <strong className="text-slate-900">Advisory Locks &amp; Checks:</strong>{" "}
                Transaction-scoped PostgreSQL lock + DB CHECK constraints prevent over-allocation.
              </p>
            </div>
            <div className="flex gap-3">
              <Webhook className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
              <p>
                <strong className="text-slate-900">HMAC-SHA256 Webhooks:</strong> Timing-safe raw
                body verification with dual event/payment idempotency.
              </p>
            </div>
            <div className="flex gap-3">
              <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
              <p>
                <strong className="text-slate-900">Live 2s Polling:</strong> Dashboard auto-updates
                via TanStack Query while preserving filters and page state.
              </p>
            </div>
            <div className="flex gap-3">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600"
                aria-hidden="true"
              />
              <p>
                <strong className="text-slate-900">Outbox Notifications:</strong> Atomic job
                claiming prevents duplicate retries and recovers stale jobs.
              </p>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

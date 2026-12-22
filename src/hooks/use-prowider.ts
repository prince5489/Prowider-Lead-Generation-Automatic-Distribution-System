"use client";

import { useQuery } from "@tanstack/react-query";
import type { DashboardResponseDTO, ServiceDTO } from "@/types";

export function useServices() {
  return useQuery<{ services: ServiceDTO[] }>({
    queryKey: ["services"],
    queryFn: async () => {
      const res = await fetch("/api/services", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Failed to load services.");
      }
      return json.data;
    },
    staleTime: 30_000,
  });
}

export interface DashboardFilterParams {
  search: string;
  serviceId: string;
  providerId: string;
  page: number;
  pageSize: number;
}

export function useDashboardPolling(params: DashboardFilterParams, enabled: boolean) {
  return useQuery<DashboardResponseDTO>({
    queryKey: [
      "dashboard",
      params.search,
      params.serviceId,
      params.providerId,
      params.page,
      params.pageSize,
    ],
    enabled,
    refetchInterval: 2000,
    refetchIntervalInBackground: false,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (params.search.trim()) qs.set("search", params.search.trim());
      if (params.serviceId) qs.set("serviceId", params.serviceId);
      if (params.providerId) qs.set("providerId", params.providerId);
      qs.set("page", String(params.page));
      qs.set("pageSize", String(params.pageSize));

      const res = await fetch(`/api/dashboard?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (res.status === 401) {
        const err = new Error("UNAUTHORIZED");
        throw err;
      }
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Failed to fetch dashboard data.");
      }
      return json.data as DashboardResponseDTO;
    },
  });
}

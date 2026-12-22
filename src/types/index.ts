export type LeadStatusType = "PENDING_ALLOCATION" | "ALLOCATED";
export type PaymentStatusType = "PENDING" | "SUCCESS" | "FAILED";
export type SubscriptionStatusType = "PENDING" | "ACTIVE" | "EXPIRED" | "CANCELLED";
export type NotificationStatusType = "PENDING" | "PROCESSING" | "SENT" | "FAILED";

export interface ApiSuccessResponse<T> {
  success: true;
  message: string;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface ServiceDTO {
  id: string;
  name: string;
  slug: string;
}

export interface DashboardOverviewDTO {
  totalProviders: number;
  activeProviders: number;
  totalEnquiries: number;
  allocatedEnquiries: number;
  pendingAllocations: number;
  totalAssignments: number;
  availableQuota: number;
}

export interface ProviderSummaryDTO {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  monthlyQuota: number;
  services: ServiceDTO[];
  currentQuotaCycle: {
    id: string;
    periodKey: string;
    quotaLimit: number;
    usedCount: number;
    remainingQuota: number;
    updatedAt: string;
  } | null;
  lifetimeLeadsReceived: number;
  activeSubscription: {
    id: string;
    status: SubscriptionStatusType;
    startedAt: string | null;
    expiresAt: string | null;
  } | null;
  recentLeads: ProviderLeadItemDTO[];
  filteredLeadCount: number;
}

export interface ProviderLeadItemDTO {
  assignmentId: string;
  leadId: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceId: string;
  serviceName: string;
  serviceSlug: string;
  description: string;
  assignedAt: string;
  quotaCycleId: string;
}

export interface DashboardResponseDTO {
  overview: DashboardOverviewDTO;
  services: ServiceDTO[];
  providers: ProviderSummaryDTO[];
  leadsPage: {
    items: ProviderLeadItemDTO[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  pendingLeads: Array<{
    id: string;
    customerName: string;
    mobileNumber: string;
    city: string;
    serviceName: string;
    pendingReason: string | null;
    createdAt: string;
  }>;
  updatedAt: string;
}

export interface ConsistencyCheckItem {
  key: string;
  label: string;
  passed: boolean;
  count: number;
  details: string;
}

export interface ConsistencyReportDTO {
  overallPassed: boolean;
  checkedAt: string;
  checks: ConsistencyCheckItem[];
}

// Types shared by the browser app and the Worker API.
// All money values are integer fils (AED × 100). The confidential tolerance never appears here.

export type BAValidationStatus = 'EMPTY' | 'BELOW' | 'READY' | 'OVER_REVIEW' | 'OVER_BLOCK' | 'UNAVAILABLE';

export interface CatalogueProduct {
  sku: string;
  name: string;
  brand: string;
  rrp: number;
  barcode: string;
}

export interface BasketLineInput {
  sku: string;
  qty: number;
}

export interface PricedLine {
  sku: string;
  name: string;
  brand: string;
  barcode: string;
  unitRrp: number;
  qty: number;
  lineTotal: number;
}

export interface ValidationResponse {
  status: BAValidationStatus;
  canSubmit: boolean;
  message: string;
  totalQty: number;
  totalRrp: number;
  allowance: number;
  remaining: number;
  lines: PricedLine[];
  lineErrors: { sku: string; message: string }[];
}

export interface PeriodInfo {
  periodId: string;
  month: number;
  year: number;
  label: string;
  openingDate: string;
  closingDate: string;
  isOpen: boolean;
}

export interface RequestSummary {
  requestId: string;
  month: number;
  year: number;
  periodLabel: string;
  submittedAt: string;
  totalQty: number;
  totalRrp: number;
  lineCount: number;
  status: string;
}

export interface RequestDetail extends RequestSummary {
  baName: string;
  retailer: string;
  store: string;
  allowance: number;
  remarks: string;
  lines: PricedLine[];
}

export interface MeResponse {
  ba: { baId: string; name: string; retailer: string; store: string; mobileMasked: string };
  currency: string;
  allowance: number;
  period: PeriodInfo | null;
  current: RequestSummary | null;
  canStart: boolean;
  startBlockedReason: string | null;
  multipleUnits: boolean;
  maxUnitsPerSku: number;
}

export interface SubmitResponse {
  ok: boolean;
  request?: RequestSummary;
  validation?: ValidationResponse;
  priceChanged?: boolean;
  error?: string;
}

// ---------------- Admin ----------------

export type AdminRole = 'MIS Admin' | 'MIS Viewer';

export interface AdminMe {
  loginId: string;
  name: string;
  role: AdminRole;
}

export type MonitorStatus = 'Accepted' | 'Requires Verification' | 'Below Allowance' | 'Not Submitted' | 'Rejected' | 'Awaiting Resubmission';

export interface DashboardFilters {
  month: number;
  year: number;
  retailer?: string;
  store?: string;
  ba?: string;
  brand?: string;
  status?: string;
  verification?: string;
}

export interface DashboardRow {
  baId: string;
  name: string;
  retailer: string;
  store: string;
  monitor: MonitorStatus;
  requestId: string | null;
  requestStatus: string | null;
  totalRrp: number;
  totalQty: number;
  excess: number;
  submittedAt: string | null;
}

export interface DashboardResponse {
  kpis: {
    activeBAs: number;
    eligibleBAs: number;
    submitted: number;
    pending: number;
    completionPct: number;
    accepted: number;
    requiresVerification: number;
    belowAllowance: number;
    totalRrp: number;
    totalQty: number;
  };
  rows: DashboardRow[];
  options: { retailers: string[]; stores: string[]; brands: string[] };
  issues: IntegrityIssue[];
  loadedAt: string;
}

export interface AdminRequestRow {
  requestId: string;
  month: number;
  year: number;
  submittedAt: string;
  baId: string;
  baName: string;
  retailer: string;
  store: string;
  allowance: number;
  totalQty: number;
  totalRrp: number;
  excess: number;
  unused: number;
  verification: string;
  status: string;
  baRemarks: string;
  misRemarks: string;
  verifiedBy: string;
  verifiedDate: string | null;
}

export interface AdminRequestDetail extends AdminRequestRow {
  lines: PricedLine[];
}

export interface AdminBA {
  baId: string;
  mobile: string;
  name: string;
  retailer: string;
  store: string;
  active: boolean;
  allowance: number | null;
  hasPin: boolean;
  lastLogin: string | null;
}

export interface AdminProduct extends CatalogueProduct {
  active: boolean;
}

export interface AdminPeriod {
  periodId: string;
  month: number;
  year: number;
  openingDate: string;
  closingDate: string;
  status: 'Open' | 'Closed';
  createdBy: string;
  isCurrent: boolean;
}

export interface SettingRow {
  setting: string;
  value: string;
  description: string;
}

export interface AdminUserRow {
  loginId: string;
  name: string;
  role: AdminRole;
  active: boolean;
  lastLogin: string | null;
}

export interface AuditRow {
  eventId: string;
  timestamp: string;
  userId: string;
  userRole: string;
  action: string;
  requestId: string;
  result: string;
  description: string;
}

export interface IntegrityIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  requestId?: string;
}

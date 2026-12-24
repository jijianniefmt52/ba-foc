// Excel table names and column headers. Columns are matched BY HEADER NAME, so column order in
// the workbook does not matter — but renaming a header breaks the mapping.

import { toFils } from '../lib/money';
import { normalizeMobile } from '../lib/mobile';
import { dateCellToIso, parseCellDate } from '../lib/time';

export const T = {
  products: 'ProductMaster',
  bas: 'BA_Master',
  headers: 'FOC_Requests',
  lines: 'tblRequests',
  settings: 'FOC_Settings',
  periods: 'Submission_Periods',
  audit: 'Audit_Log',
  admins: 'Admin_Users',
} as const;

export const SNAPSHOT_TABLES = [T.products, T.bas, T.headers, T.lines, T.settings, T.periods, T.admins] as const;

export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
export type RawTables = Record<string, Row[]>;

// ---------- records ----------

export interface ProductRec { sku: string; name: string; brand: string; rrp: number; active: boolean; barcode: string }
export interface BARec {
  baId: string; mobile: string; mobileRaw: string; pinHash: string; name: string; store: string; retailer: string;
  active: boolean; allowance: number | null; lastLogin: number | null;
}
export interface AdminRec { loginId: string; passwordHash: string; name: string; role: 'MIS Admin' | 'MIS Viewer'; active: boolean; lastLogin: number | null }
export interface PeriodRec { periodId: string; month: number; year: number; opening: string; closing: string; status: 'Open' | 'Closed'; createdBy: string; createdDate: string }
export interface HeaderRec {
  requestId: string; month: number; year: number; submittedAt: number; baId: string; baName: string; mobile: string;
  retailer: string; store: string; allowance: number; totalQty: number; totalRrp: number; unused: number; excess: number;
  verification: string; status: string; commit: string; lineCount: number; baRemarks: string; misRemarks: string;
  verifiedBy: string; verifiedDate: number | null; lastUpdated: number | null; idemKey: string;
}
export interface LineRec {
  requestId: string; lineId: string; month: number; year: number; baId: string; baName: string; mobile: string;
  retailer: string; store: string; sku: string; barcode: string; name: string; brand: string; unitRrp: number;
  qty: number; lineTotal: number; submittedAt: number;
}

// ---------- cell helpers ----------

export const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
export const yes = (v: unknown): boolean => v === true || /^(yes|y|true|1|active)$/i.test(str(v));
export const int = (v: unknown, d = 0): number => {
  const n = Number(str(v));
  return Number.isFinite(n) ? Math.trunc(n) : d;
};
const textNum = (v: unknown): string => (typeof v === 'number' ? v.toFixed(0) : str(v)); // barcodes / mobiles typed as numbers

// ---------- row → record ----------

export function toProduct(r: Row): ProductRec {
  return {
    sku: str(r['SKU Code']), name: str(r['Product Name']), brand: str(r['Brand']),
    rrp: toFils(r['RRP']), active: yes(r['Active']), barcode: textNum(r['Barcode']),
  };
}

export function toBA(r: Row): BARec {
  const raw = textNum(r['Mobile Number']);
  const allowance = str(r['Monthly Allowance']);
  return {
    baId: str(r['BA ID']), mobile: normalizeMobile(raw) ?? '', mobileRaw: raw, pinHash: str(r['PIN Hash']),
    name: str(r['BA Name']), store: str(r['Store']), retailer: str(r['Retailer']), active: yes(r['Active']),
    allowance: allowance === '' ? null : toFils(allowance), lastLogin: parseCellDate(r['Last Login']),
  };
}

export function toAdmin(r: Row): AdminRec {
  return {
    loginId: str(r['Login ID']).toLowerCase(), passwordHash: str(r['Password Hash']), name: str(r['Name']),
    role: str(r['Role']) === 'MIS Viewer' ? 'MIS Viewer' : 'MIS Admin', active: yes(r['Active']),
    lastLogin: parseCellDate(r['Last Login']),
  };
}

export function toPeriod(r: Row): PeriodRec {
  return {
    periodId: str(r['Period ID']), month: int(r['Month']), year: int(r['Year']),
    opening: dateCellToIso(r['Opening Date']), closing: dateCellToIso(r['Closing Date']),
    status: /^open$/i.test(str(r['Period Status'])) ? 'Open' : 'Closed',
    createdBy: str(r['Created By']), createdDate: dateCellToIso(r['Created Date']),
  };
}

export function toHeader(r: Row): HeaderRec {
  const date = parseCellDate(r['Submission Date']);
  const time = r['Submission Time'];
  let submittedAt = date ?? 0;
  if (typeof time === 'number' && time < 1 && date !== null) submittedAt = date + Math.round(time * 86_400_000);
  return {
    requestId: str(r['Request ID']), month: int(r['Reporting Month']), year: int(r['Reporting Year']), submittedAt,
    baId: str(r['BA ID']), baName: str(r['BA Name']), mobile: textNum(r['Mobile Number']), retailer: str(r['Retailer']),
    store: str(r['Store']), allowance: toFils(r['Official FOC Allowance']), totalQty: int(r['Total Selected Quantity']),
    totalRrp: toFils(r['Total RRP']), unused: toFils(r['Unused Allowance']), excess: toFils(r['Excess Amount']),
    verification: str(r['Verification Status']), status: str(r['Request Status']), commit: str(r['Commit State']) || 'Committed',
    lineCount: int(r['Line Count']), baRemarks: str(r['BA Remarks']), misRemarks: str(r['MIS Remarks']),
    verifiedBy: str(r['Verified By']), verifiedDate: parseCellDate(r['Verified Date']),
    lastUpdated: parseCellDate(r['Last Updated']), idemKey: str(r['Idempotency Key']),
  };
}

export function toLine(r: Row): LineRec {
  const unit = toFils(r['RRP']);
  const qty = int(r['Quantity'], 1) || 1;
  const total = str(r['Line Total RRP']) === '' ? unit * qty : toFils(r['Line Total RRP']);
  return {
    requestId: str(r['Request ID']), lineId: str(r['Line ID']), month: int(r['Request Month']), year: int(r['Reporting Year']),
    baId: str(r['BA ID']), baName: str(r['BA Name']), mobile: textNum(r['Mobile Number']), retailer: str(r['Retailer']),
    store: str(r['Store']), sku: str(r['SKU Code']), barcode: textNum(r['Barcode']), name: str(r['Product Name']),
    brand: str(r['Brand']), unitRrp: unit, qty, lineTotal: total, submittedAt: parseCellDate(r['Submitted At']) ?? 0,
  };
}

// ---------- settings ----------

export interface Settings {
  allowance: number;
  tolerance: number; // CONFIDENTIAL – server only
  currency: string;
  belowAllowed: boolean;
  overVerification: boolean;
  allowDuplicates: boolean;
  multipleUnits: boolean;
  maxUnits: number;
  carryForward: boolean;
  verificationMode: 'Manual' | 'ReportingOnly';
}

export function parseSettings(rows: Row[]): Settings {
  const map = new Map<string, string>();
  for (const r of rows) map.set(str(r['Setting']).toLowerCase(), str(r['Value']));
  const get = (k: string) => map.get(k.toLowerCase()) ?? '';
  const allowance = toFils(get('Official Monthly Allowance') || '150');
  const multipleUnits = get('Allow Multiple Units Per SKU') === '' ? true : yes(get('Allow Multiple Units Per SKU'));
  return {
    allowance,
    // Missing tolerance defaults to 0 (strictest) rather than guessing.
    tolerance: Math.max(0, toFils(get('Internal Tolerance') || '0')),
    currency: get('Currency') || 'AED',
    belowAllowed: !/^blocked$/i.test(get('Below Allowance Submission')),
    overVerification: !/^disabled$/i.test(get('Above Allowance Verification')),
    allowDuplicates: yes(get('Allow Duplicate Monthly Requests')),
    multipleUnits,
    maxUnits: multipleUnits ? Math.min(50, Math.max(1, int(get('Max Units Per SKU'), 3) || 3)) : 1,
    carryForward: yes(get('Carry Forward Unused Allowance')),
    verificationMode: /reporting/i.test(get('Verification Mode')) ? 'ReportingOnly' : 'Manual',
  };
}

export const DEFAULT_SETTING_ROWS: [string, string, string][] = [
  ['Official Monthly Allowance', '150', 'Shown to BAs (AED)'],
  ['Internal Tolerance', '0', 'CONFIDENTIAL - never shown to BAs'],
  ['Currency', 'AED', ''],
  ['Submission Frequency', 'Monthly', ''],
  ['Below Allowance Submission', 'Allowed', 'Allowed / Blocked'],
  ['Above Allowance Verification', 'Enabled', 'Enabled / Disabled'],
  ['Above Internal Limit Submission', 'Blocked', 'Fixed - always blocked'],
  ['Display Internal Tolerance', 'No', 'Fixed - always No'],
  ['Allow Duplicate Monthly Requests', 'No', 'Yes / No'],
  ['Allow Multiple Units Per SKU', 'Yes', 'Yes / No'],
  ['Max Units Per SKU', '3', 'Used when multiple units allowed'],
  ['Allow BA Editing After Submission', 'No', 'Yes / No'],
  ['Carry Forward Unused Allowance', 'No', 'Yes / No'],
  ['Verification Mode', 'Manual', 'Manual / ReportingOnly'],
];

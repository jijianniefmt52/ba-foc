// MyFOC business logic - runs INSIDE the Office Script (server side, in your Excel workbook).
// This file is also unit-tested in Node. `npm run build:script` combines it with excel.ts into
// powerautomate/MyFOC-OfficeScript.ts, which is pasted into Excel (Automate -> New Script).
//
// Office Scripts rules: no `any`, no imports/exports at runtime, no browser APIs (crypto, btoa ...).
// Money is handled as integer fils (AED x 100).

export type Cell = string | number | boolean;
export interface RowObj { [column: string]: Cell }

/** Access to the workbook tables. Row indexes are positions in the table body. */
export interface Tables {
  read(table: string): RowObj[];
  append(table: string, rows: RowObj[]): void;
  updateRow(table: string, index: number, patch: RowObj): void;
  removeRows(table: string, indexes: number[]): void;
}

export interface Config {
  pepper: string;
  sessionSecret: string;
  now: number; // epoch ms
  random: () => number;
}

export interface Req {
  action: string;
  mobile?: string;
  pin?: string;
  token?: string;
  lines?: { sku: string; qty: number }[];
  remarks?: string;
  idempotencyKey?: string;
  expectedTotal?: number;
  requestId?: string;
  includeProducts?: boolean;
}

export const T = {
  products: 'ProductMaster',
  bas: 'BA_Master',
  headers: 'FOC_Requests',
  lines: 'tblRequests',
  settings: 'FOC_Settings',
  periods: 'Submission_Periods',
  audit: 'Audit_Log',
};

// =====================================================================
// Crypto (pure TypeScript: SHA-256, HMAC, PBKDF2, base64url)
// =====================================================================

const K256 = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

export function sha256(msg: number[]): number[] {
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bytes = msg.slice();
  const bitLen = msg.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
  const w: number[] = new Array(64);
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) | 0;
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (k + S1 + ch + K256[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
  }
  const out: number[] = [];
  for (const v of h) out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  return out;
}

export function hmacSha256(key: number[], msg: number[]): number[] {
  let k = key.length > 64 ? sha256(key) : key.slice();
  while (k.length < 64) k.push(0);
  const ipad = k.map((b) => b ^ 0x36);
  const opad = k.map((b) => b ^ 0x5c);
  return sha256(opad.concat(sha256(ipad.concat(msg))));
}

/** PBKDF2-HMAC-SHA256 with a 32-byte output (one block). */
export function pbkdf2(password: number[], salt: number[], iterations: number): number[] {
  let u = hmacSha256(password, salt.concat([0, 0, 0, 1]));
  const out = u.slice();
  for (let i = 1; i < iterations; i++) {
    u = hmacSha256(password, u);
    for (let j = 0; j < 32; j++) out[j] ^= u[j];
  }
  return out;
}

export function utf8(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00);
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function b64url(bytes: number[]): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) s += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) s += B64[n & 63];
  }
  return s;
}

export function fromB64url(s: string): number[] {
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch);
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 255);
    }
  }
  return out;
}

function equalBytes(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export const HASH_ITERATIONS = 5000;

/** Format: pbkdf2$<iterations>$<salt>$<hash>. The secret is first HMAC'd with the server-side pepper. */
export function hashSecret(secret: string, cfg: Config, iterations = HASH_ITERATIONS): string {
  const salt: number[] = [];
  for (let i = 0; i < 16; i++) salt.push(Math.floor(cfg.random() * 256) & 255);
  const peppered = hmacSha256(utf8(cfg.pepper), utf8(secret));
  return `pbkdf2$${iterations}$${b64url(salt)}$${b64url(pbkdf2(peppered, salt, iterations))}`;
}

export function verifySecret(secret: string, stored: string, cfg: Config): boolean {
  const p = String(stored || '').split('$');
  if (p.length !== 4 || p[0] !== 'pbkdf2') return false;
  const it = Number(p[1]);
  if (!(it >= 1000 && it <= 200000)) return false;
  const peppered = hmacSha256(utf8(cfg.pepper), utf8(secret));
  return equalBytes(pbkdf2(peppered, fromB64url(p[2]), it), fromB64url(p[3]));
}

// ---------- session tokens (stateless, signed) ----------

const SESSION_MS = 8 * 60 * 60 * 1000;

export function makeToken(baId: string, cfg: Config): string {
  const body = b64url(utf8(`${baId}|${cfg.now + SESSION_MS}`));
  return `${body}.${b64url(hmacSha256(utf8(cfg.sessionSecret), utf8(body)))}`;
}

export function readToken(token: string, cfg: Config): string | null {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  if (!equalBytes(fromB64url(sig), hmacSha256(utf8(cfg.sessionSecret), utf8(body)))) return null;
  const raw = fromB64url(body).map((c) => String.fromCharCode(c)).join('');
  const [baId, exp] = raw.split('|');
  if (!baId || !(Number(exp) > cfg.now)) return null;
  return baId;
}

// =====================================================================
// Helpers
// =====================================================================

const DUBAI_MS = 4 * 60 * 60 * 1000;
const DAY_MS = 86400000;
export const toSerial = (ms: number) => (ms + DUBAI_MS) / DAY_MS + 25569;
export const fromSerial = (s: number) => (s - 25569) * DAY_MS - DUBAI_MS;

export const str = (v: Cell | undefined | null): string => (v === null || v === undefined ? '' : String(v).trim());
const yes = (v: Cell | undefined): boolean => v === true || /^(yes|y|true|1|active)$/i.test(str(v));
const int = (v: Cell | undefined, d = 0): number => {
  const n = Number(str(v));
  return isFinite(n) ? Math.trunc(n) : d;
};
const textNum = (v: Cell | undefined): string => (typeof v === 'number' ? v.toFixed(0) : str(v));

export function toFils(v: Cell | undefined): number {
  if (v === undefined || v === null || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? Math.round(n * 100) : 0;
}
const toAed = (fils: number) => Math.round(fils) / 100;
const fmt = (fils: number) => (fils / 100).toFixed(2);

function cellDate(v: Cell | undefined): number | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return fromSerial(v);
  const s = str(v);
  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (ymd) return Date.UTC(+ymd[1], +ymd[2] - 1, +ymd[3]) - DUBAI_MS;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (dmy) return Date.UTC(+dmy[3], +dmy[2] - 1, +dmy[1]) - DUBAI_MS;
  const t = Date.parse(s);
  return isNaN(t) ? null : t;
}
const dubaiDay = (ms: number) => new Date(ms + DUBAI_MS).toISOString().slice(0, 10);

export function normalizeMobile(input: string | undefined): string | null {
  let d = String(input ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('9710')) d = '971' + d.slice(4);
  if (d.length === 10 && d.startsWith('05')) d = '971' + d.slice(1);
  if (d.length === 9 && d.startsWith('5')) d = '971' + d;
  return /^9715[024568]\d{7}$/.test(d) ? d : null;
}
const maskMobile = (m: string) => (m.length > 4 ? `+${m.slice(0, 3)} \u2022\u2022 \u2022\u2022\u2022 ${m.slice(-4)}` : '****');

export function cleanText(v: string | undefined, max = 300): string {
  return String(v ?? '').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
/** Neutralise spreadsheet formula injection. */
export const excelSafe = (v: Cell): Cell => (typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const periodLabel = (m: number, y: number) => `${MONTHS[m - 1] ?? m} ${y}`;
const pad2 = (n: number) => (n < 10 ? '0' : '') + n;
const isBlank = (r: RowObj) => Object.keys(r).every((k) => str(r[k]) === '');

// =====================================================================
// Business rule (confidential tolerance stays here)
// =====================================================================

export type BAStatus = 'EMPTY' | 'BELOW' | 'READY' | 'OVER_REVIEW' | 'OVER_BLOCK' | 'UNAVAILABLE';
export type Internal = 'Empty Request' | 'Below Allowance' | 'Accepted' | 'Requires Verification' | 'Exceeds Limit';

export const MSG = {
  EMPTY: 'Please select at least one product to continue.',
  READY: 'Your FOC request is ready to submit.',
  OVER_REVIEW: 'Your selected products exceed your monthly FOC allowance. Please review your selection before submitting.',
  OVER_BLOCK: 'Your FOC allowance has been exceeded. Please remove one or more products to continue.',
};
export const belowMsg = (remaining: number) => `You have AED ${fmt(remaining)} of unused FOC allowance. You may continue or submit your request.`;

export function evaluateBasket(total: number, allowance: number, tolerance: number) {
  const remaining = Math.max(0, allowance - total);
  const excess = Math.max(0, total - allowance);
  const r = (status: BAStatus, internal: Internal, canSubmit: boolean, message: string) => ({ status, internal, canSubmit, message, remaining, excess });
  if (total <= 0) return r('EMPTY', 'Empty Request', false, MSG.EMPTY);
  if (total < allowance) return r('BELOW', 'Below Allowance', true, belowMsg(remaining));
  if (total === allowance) return r('READY', 'Accepted', true, MSG.READY);
  if (total <= allowance + Math.max(0, tolerance)) return r('OVER_REVIEW', 'Requires Verification', true, MSG.OVER_REVIEW);
  return r('OVER_BLOCK', 'Exceeds Limit', false, MSG.OVER_BLOCK);
}

// =====================================================================
// Data access
// =====================================================================

interface Product { sku: string; name: string; brand: string; rrp: number; active: boolean; barcode: string }
interface BA { idx: number; baId: string; mobile: string; pinHash: string; setPin: string; name: string; store: string; retailer: string; active: boolean; allowance: number | null; fails: number; lockedUntil: number | null }
interface Period { month: number; year: number; opening: string; closing: string; open: boolean; periodId: string }
interface Header {
  idx: number; requestId: string; month: number; year: number; submittedAt: number; baId: string; baName: string; retailer: string; store: string;
  allowance: number; totalQty: number; totalRrp: number; unused: number; verification: string; status: string; commit: string; lineCount: number;
  baRemarks: string; idemKey: string;
}
interface Settings { allowance: number; tolerance: number; currency: string; belowAllowed: boolean; overVerification: boolean; allowDuplicates: boolean; multipleUnits: boolean; maxUnits: number; carryForward: boolean; manual: boolean }

function readProducts(t: Tables): Product[] {
  return t.read(T.products).filter((r) => str(r['SKU Code'])).map((r) => ({
    sku: str(r['SKU Code']), name: str(r['Product Name']), brand: str(r['Brand']), rrp: toFils(r['RRP']), active: yes(r['Active']), barcode: textNum(r['Barcode']),
  }));
}

function readBAs(t: Tables): BA[] {
  const out: BA[] = [];
  t.read(T.bas).forEach((r, idx) => {
    if (isBlank(r)) return;
    const al = str(r['Monthly Allowance']);
    out.push({
      idx, baId: str(r['BA ID']), mobile: normalizeMobile(textNum(r['Mobile Number'])) ?? '', pinHash: str(r['PIN Hash']), setPin: textNum(r['Set PIN']),
      name: str(r['BA Name']), store: str(r['Store']), retailer: str(r['Retailer']), active: yes(r['Active']),
      allowance: al === '' ? null : toFils(al), fails: int(r['Failed Logins']), lockedUntil: cellDate(r['Locked Until']),
    });
  });
  return out;
}

function readSettings(t: Tables): Settings {
  const m: { [k: string]: string } = {};
  for (const r of t.read(T.settings)) m[str(r['Setting']).toLowerCase()] = str(r['Value']);
  const g = (k: string) => m[k.toLowerCase()] ?? '';
  const multi = g('Allow Multiple Units Per SKU') === '' ? true : yes(g('Allow Multiple Units Per SKU'));
  return {
    allowance: toFils(g('Official Monthly Allowance') || '150'),
    tolerance: Math.max(0, toFils(g('Internal Tolerance') || '0')),
    currency: g('Currency') || 'AED',
    belowAllowed: !/^blocked$/i.test(g('Below Allowance Submission')),
    overVerification: !/^disabled$/i.test(g('Above Allowance Verification')),
    allowDuplicates: yes(g('Allow Duplicate Monthly Requests')),
    multipleUnits: multi,
    maxUnits: multi ? Math.min(50, Math.max(1, int(g('Max Units Per SKU'), 3) || 3)) : 1,
    carryForward: yes(g('Carry Forward Unused Allowance')),
    manual: !/reporting/i.test(g('Verification Mode')),
  };
}

function readPeriods(t: Tables, now: number): Period[] {
  const today = dubaiDay(now);
  return t.read(T.periods).filter((r) => int(r['Month']) && int(r['Year'])).map((r) => {
    const o = cellDate(r['Opening Date']);
    const c = cellDate(r['Closing Date']);
    const opening = o === null ? '' : dubaiDay(o);
    const closing = c === null ? '' : dubaiDay(c);
    return {
      periodId: str(r['Period ID']), month: int(r['Month']), year: int(r['Year']), opening, closing,
      open: /^open$/i.test(str(r['Period Status'])) && !!opening && !!closing && opening <= today && today <= closing,
    };
  });
}

function readHeaders(t: Tables): Header[] {
  const out: Header[] = [];
  t.read(T.headers).forEach((r, idx) => {
    if (!str(r['Request ID'])) return;
    const d = cellDate(r['Submission Date']) ?? 0;
    const tm = r['Submission Time'];
    out.push({
      idx, requestId: str(r['Request ID']), month: int(r['Reporting Month']), year: int(r['Reporting Year']),
      submittedAt: typeof tm === 'number' && tm < 1 ? d + Math.round(tm * DAY_MS) : d,
      baId: str(r['BA ID']), baName: str(r['BA Name']), retailer: str(r['Retailer']), store: str(r['Store']),
      allowance: toFils(r['Official FOC Allowance']), totalQty: int(r['Total Selected Quantity']), totalRrp: toFils(r['Total RRP']),
      unused: toFils(r['Unused Allowance']), verification: str(r['Verification Status']), status: str(r['Request Status']),
      commit: str(r['Commit State']) || 'Committed', lineCount: int(r['Line Count']), baRemarks: str(r['BA Remarks']), idemKey: str(r['Idempotency Key']),
    });
  });
  return out;
}

const VOID = ['Returned for Correction', 'Reopened', 'Cancelled'];

function effective(headers: Header[], baId: string, month: number, year: number): Header | null {
  const list = headers
    .filter((h) => h.baId === baId && h.month === month && h.year === year && h.commit === 'Committed' && VOID.indexOf(h.status) < 0)
    .sort((a, b) => b.submittedAt - a.submittedAt);
  return list[0] ?? null;
}

function baStatus(h: Header): string {
  if (['Approved', 'Rejected', 'Returned for Correction', 'Cancelled', 'Reopened'].indexOf(h.status) >= 0) return h.status;
  if (h.status === 'Under Review' || h.verification === 'Requires Verification') return 'Submitted \u2013 Under Review';
  return 'Submitted';
}

function summary(h: Header) {
  return {
    requestId: h.requestId, month: h.month, year: h.year, periodLabel: periodLabel(h.month, h.year),
    submittedAt: new Date(h.submittedAt).toISOString(), totalQty: h.totalQty, totalRrp: h.totalRrp, lineCount: h.lineCount, status: baStatus(h),
  };
}

function audit(t: Tables, cfg: Config, userId: string, action: string, result: string, description = '', requestId = '') {
  t.append(T.audit, [{
    'Event ID': `EV-${cfg.now.toString(36).toUpperCase()}-${Math.floor(cfg.random() * 1e6)}`,
    Timestamp: toSerial(cfg.now), 'User ID': userId, 'User Role': 'BA', Action: action, 'Request ID': requestId,
    Result: result, Description: excelSafe(cleanText(description, 250)), 'IP Address': '',
  }]);
}

/** MIS types a PIN into "Set PIN" -> it is hashed into "PIN Hash" and cleared. Also assigns missing BA IDs. */
export function migratePins(t: Tables, cfg: Config): number {
  const bas = readBAs(t);
  let maxId = 0;
  for (const b of bas) maxId = Math.max(maxId, int(b.baId.replace(/\D/g, '')));
  let changed = 0;
  for (const b of bas) {
    const patch: RowObj = {};
    if (!b.baId && (b.mobile || b.name)) {
      maxId++;
      patch['BA ID'] = `BA${String(maxId).padStart(4, '0')}`;
    }
    if (b.setPin) {
      if (/^\d{4,8}$/.test(b.setPin)) {
        patch['PIN Hash'] = hashSecret(b.setPin, cfg);
        patch['Failed Logins'] = 0;
        patch['Locked Until'] = '';
      }
      patch['Set PIN'] = '';
    }
    if (Object.keys(patch).length) {
      t.updateRow(T.bas, b.idx, patch);
      changed++;
    }
  }
  return changed;
}

// =====================================================================
// Actions
// =====================================================================

const GENERIC = 'Mobile number or PIN is incorrect.';

function currentPeriod(periods: Period[]): Period | null {
  return periods.filter((p) => p.open).sort((a, b) => a.year - b.year || a.month - b.month)[0] ?? null;
}

function shownPeriod(periods: Period[], now: number): Period | null {
  const cur = currentPeriod(periods);
  if (cur) return cur;
  const today = dubaiDay(now);
  const next = periods.filter((p) => p.opening > today).sort((a, b) => (a.opening < b.opening ? -1 : 1))[0];
  return next ?? periods.slice().sort((a, b) => b.year - a.year || b.month - a.month)[0] ?? null;
}

function allowanceFor(ba: BA, s: Settings, period: Period | null, headers: Header[]): number {
  const base = ba.allowance ?? s.allowance;
  if (!s.carryForward || !period) return base;
  const pm = period.month === 1 ? 12 : period.month - 1;
  const py = period.month === 1 ? period.year - 1 : period.year;
  return base + (effective(headers, ba.baId, pm, py)?.unused ?? 0);
}

function profile(t: Tables, cfg: Config, ba: BA, includeProducts: boolean) {
  const s = readSettings(t);
  const periods = readPeriods(t, cfg.now);
  const headers = readHeaders(t);
  const cur = currentPeriod(periods);
  const shown = shownPeriod(periods, cfg.now);
  const existing = shown ? effective(headers, ba.baId, shown.month, shown.year) : null;
  let reason: string | null = null;
  if (!cur) reason = 'The FOC submission period is currently closed.';
  else if (existing && !s.allowDuplicates) reason = 'You have already submitted your FOC request for this month.';
  return {
    ok: true,
    me: {
      ba: { baId: ba.baId, name: ba.name, retailer: ba.retailer, store: ba.store, mobileMasked: maskMobile(ba.mobile) },
      currency: s.currency,
      allowance: allowanceFor(ba, s, shown, headers),
      period: shown ? { periodId: shown.periodId, month: shown.month, year: shown.year, label: periodLabel(shown.month, shown.year), openingDate: shown.opening, closingDate: shown.closing, isOpen: !!cur && cur === shown } : null,
      current: existing ? summary(existing) : null,
      canStart: reason === null,
      startBlockedReason: reason,
      multipleUnits: s.multipleUnits,
      maxUnitsPerSku: s.maxUnits,
    },
    products: includeProducts
      ? readProducts(t).filter((p) => p.active && p.rrp > 0).map((p) => ({ sku: p.sku, name: p.name, brand: p.brand, rrp: p.rrp, barcode: p.barcode }))
      : undefined,
  };
}

function assess(t: Tables, cfg: Config, ba: BA, input: { sku: string; qty: number }[]) {
  const s = readSettings(t);
  const periods = readPeriods(t, cfg.now);
  const headers = readHeaders(t);
  const period = currentPeriod(periods);
  const allowance = allowanceFor(ba, s, period, headers);
  const bySku: { [k: string]: Product } = {};
  for (const p of readProducts(t)) if (!bySku[p.sku.toUpperCase()]) bySku[p.sku.toUpperCase()] = p;

  const merged: { [k: string]: number } = {};
  const order: string[] = [];
  for (const l of (input ?? []).slice(0, 100)) {
    const k = str(l && l.sku).toUpperCase();
    if (!k) continue;
    if (merged[k] === undefined) { merged[k] = 0; order.push(k); }
    merged[k] += Number(l.qty);
  }
  const lines: { sku: string; name: string; brand: string; barcode: string; unitRrp: number; qty: number; lineTotal: number }[] = [];
  const lineErrors: { sku: string; message: string }[] = [];
  for (const k of order) {
    const qty = merged[k];
    const p = bySku[k];
    if (!p || p.rrp <= 0) { lineErrors.push({ sku: k, message: 'This product is not available.' }); continue; }
    if (!p.active) { lineErrors.push({ sku: p.sku, message: 'This product is no longer available. Please remove it.' }); continue; }
    if (!(qty >= 1) || Math.floor(qty) !== qty) { lineErrors.push({ sku: p.sku, message: 'Invalid quantity.' }); continue; }
    if (qty > s.maxUnits) lineErrors.push({ sku: p.sku, message: s.multipleUnits ? `Maximum ${s.maxUnits} units per product.` : 'Only one unit per product is allowed.' });
    lines.push({ sku: p.sku, name: p.name, brand: p.brand, barcode: p.barcode, unitRrp: p.rrp, qty, lineTotal: p.rrp * qty });
  }
  const total = lines.reduce((a, l) => a + l.lineTotal, 0);
  const totalQty = lines.reduce((a, l) => a + l.qty, 0);
  const rule = evaluateBasket(total, allowance, s.overVerification ? s.tolerance : 0);
  const existing = period ? effective(headers, ba.baId, period.month, period.year) : null;
  let blocker: string | null = null;
  if (!ba.active) blocker = 'Your account is inactive. Please contact the MIS administrator.';
  else if (!period) blocker = 'The FOC submission period is currently closed.';
  else if (existing && !s.allowDuplicates) blocker = 'You have already submitted your FOC request for this month.';
  else if (lineErrors.length) blocker = 'Some selected products are unavailable or exceed the allowed quantity. Please update your basket.';
  else if (rule.status === 'BELOW' && !s.belowAllowed) blocker = 'Please select products up to your monthly allowance before submitting.';
  return {
    client: {
      status: (blocker ? 'UNAVAILABLE' : rule.status) as BAStatus,
      canSubmit: !blocker && rule.canSubmit,
      message: blocker ?? rule.message,
      totalQty, totalRrp: total, allowance, remaining: rule.remaining, lines, lineErrors,
    },
    rule, s, period, headers, total, totalQty, lines, allowance,
  };
}

function sessionBA(t: Tables, cfg: Config, token: string | undefined): BA {
  const baId = readToken(token ?? '', cfg);
  const ba = baId ? readBAs(t).find((b) => b.baId === baId) : undefined;
  if (!ba || !ba.active) throw new Error(SESSION_ERROR);
  return ba;
}

const SESSION_ERROR = '__MYFOC_SESSION__';

export function handle(req: Req, t: Tables, cfg: Config): object {
  try {
    switch (req.action) {
      case 'ping':
        return { ok: true };
      case 'login':
        return login(req, t, cfg);
      case 'me':
        return profile(t, cfg, sessionBA(t, cfg, req.token), !!req.includeProducts);
      case 'validate':
        return { ok: true, validation: assess(t, cfg, sessionBA(t, cfg, req.token), req.lines ?? []).client };
      case 'submit':
        return submit(req, t, cfg);
      case 'history': {
        const ba = sessionBA(t, cfg, req.token);
        return { ok: true, requests: readHeaders(t).filter((h) => h.baId === ba.baId && h.commit === 'Committed').sort((a, b) => b.submittedAt - a.submittedAt).map((h) => summary(h)) };
      }
      case 'request':
        return requestDetail(req, t, cfg);
      default:
        return { ok: false, error: 'Unknown action.' };
    }
  } catch (e) {
    if (String(e).indexOf(SESSION_ERROR) >= 0) return { ok: false, auth: true, error: 'Your session has expired. Please log in again.' };
    return { ok: false, error: 'Something went wrong. Please try again.', detail: String(e) };
  }
}

function login(req: Req, t: Tables, cfg: Config): object {
  migratePins(t, cfg);
  const mobile = normalizeMobile(req.mobile);
  const pin = String(req.pin ?? '');
  if (!mobile || !/^\d{4,8}$/.test(pin)) return { ok: false, error: GENERIC };
  const matches = readBAs(t).filter((b) => b.mobile === mobile);
  if (matches.length !== 1) {
    audit(t, cfg, maskMobile(mobile), 'LOGIN_FAILED', 'Failed', matches.length ? 'duplicate mobile in BA_Master' : 'unknown mobile');
    return { ok: false, error: GENERIC };
  }
  const ba = matches[0];
  if (ba.lockedUntil && ba.lockedUntil > cfg.now) {
    const mins = Math.ceil((ba.lockedUntil - cfg.now) / 60000);
    return { ok: false, error: `Too many unsuccessful attempts. Please try again in ${mins} minute${mins === 1 ? '' : 's'}.` };
  }
  const valid = ba.active && !!ba.pinHash && verifySecret(pin, ba.pinHash, cfg);
  if (!valid) {
    const fails = (ba.lockedUntil && ba.lockedUntil <= cfg.now && ba.fails >= 5 ? 0 : ba.fails) + 1;
    const lock = fails >= 5;
    t.updateRow(T.bas, ba.idx, { 'Failed Logins': fails, 'Locked Until': lock ? toSerial(cfg.now + 15 * 60000) : '' });
    audit(t, cfg, ba.baId || maskMobile(mobile), 'LOGIN_FAILED', 'Failed', (!ba.active ? 'inactive BA' : !ba.pinHash ? 'no PIN set' : 'wrong PIN') + (lock ? ' - locked 15 min' : ''));
    return { ok: false, error: lock ? 'Too many unsuccessful attempts. Please try again in 15 minutes.' : GENERIC };
  }
  t.updateRow(T.bas, ba.idx, { 'Failed Logins': 0, 'Locked Until': '', 'Last Login': toSerial(cfg.now) });
  audit(t, cfg, ba.baId, 'LOGIN', 'Success');
  return { ...profile(t, cfg, ba, true), token: makeToken(ba.baId, cfg) };
}

function submit(req: Req, t: Tables, cfg: Config): object {
  const ba = sessionBA(t, cfg, req.token);
  const key = str(req.idempotencyKey);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(key)) return { ok: false, error: 'Invalid request.' };

  // Same key already saved (double click / retry after a lost response) -> return the saved request.
  const before = readHeaders(t);
  const done = before.find((h) => h.baId === ba.baId && h.idemKey === key && h.commit === 'Committed');
  if (done) return { ok: true, request: summary(done) };

  const a = assess(t, cfg, ba, req.lines ?? []);
  if (!a.client.canSubmit || !a.period) {
    audit(t, cfg, ba.baId, 'SUBMIT_BLOCKED', 'Blocked', `${a.rule.internal}; ${a.client.message}`);
    return { ok: false, validation: a.client };
  }
  if (typeof req.expectedTotal === 'number' && req.expectedTotal !== a.total) return { ok: false, priceChanged: true, validation: a.client };

  // Remove a partial (Pending) attempt with the same key, then write Pending -> lines -> Committed.
  const partial = before.filter((h) => h.idemKey === key && h.commit !== 'Committed');
  let requestId = partial[0]?.requestId ?? '';
  if (partial.length) {
    const ids = partial.map((h) => h.requestId);
    const lineIdx: number[] = [];
    t.read(T.lines).forEach((r, i) => { if (ids.indexOf(str(r['Request ID'])) >= 0) lineIdx.push(i); });
    t.removeRows(T.lines, lineIdx);
    t.removeRows(T.headers, partial.map((h) => h.idx));
  }
  const p = a.period;
  if (!requestId) {
    const prefix = `FOC-${p.year}${pad2(p.month)}-`;
    let max = 0;
    for (const h of before) if (h.requestId.indexOf(prefix) === 0) max = Math.max(max, int(h.requestId.slice(prefix.length)));
    requestId = prefix + String(max + 1).padStart(6, '0');
  }

  const serial = toSerial(cfg.now);
  const dateSerial = Math.floor(serial);
  const verification = a.rule.internal;
  const status = verification === 'Requires Verification' && a.s.manual ? 'Under Review' : 'Submitted';
  const header: RowObj = {
    'Request ID': requestId, 'Reporting Month': p.month, 'Reporting Year': p.year, 'Submission Date': dateSerial,
    'Submission Time': serial - dateSerial, 'BA ID': ba.baId, 'BA Name': excelSafe(ba.name), 'Mobile Number': ba.mobile,
    Retailer: excelSafe(ba.retailer), Store: excelSafe(ba.store), 'Official FOC Allowance': toAed(a.allowance),
    'Total Selected Quantity': a.totalQty, 'Total RRP': toAed(a.total), 'Unused Allowance': toAed(a.rule.remaining),
    'Excess Amount': toAed(a.rule.excess), 'Verification Status': verification, 'Request Status': status,
    'Commit State': 'Pending', 'Line Count': a.lines.length, 'BA Remarks': excelSafe(cleanText(req.remarks, 300)),
    'MIS Remarks': '', 'Verified By': '', 'Verified Date': '', 'Last Updated': serial, 'Idempotency Key': key,
  };
  t.append(T.headers, [header]);
  t.append(T.lines, a.lines.map((l, i) => ({
    'Request ID': requestId, 'Submitted At': serial, 'Request Month': p.month, 'Mobile Number': ba.mobile,
    'BA Name': excelSafe(ba.name), Store: excelSafe(ba.store), Type: 'FOC', 'SKU Code': excelSafe(l.sku), 'Product Name': excelSafe(l.name),
    Brand: excelSafe(l.brand), Retailer: excelSafe(ba.retailer), RRP: toAed(l.unitRrp), 'Line ID': `${requestId}-${pad2(i + 1)}`,
    'BA ID': ba.baId, Barcode: l.barcode, Quantity: l.qty, 'Line Total RRP': toAed(l.lineTotal), 'Reporting Year': p.year,
  })));
  const saved = readHeaders(t).find((h) => h.requestId === requestId && h.idemKey === key);
  if (!saved) return { ok: false, error: 'Your request could not be saved and has NOT been submitted. Please try again.' };
  t.updateRow(T.headers, saved.idx, { 'Commit State': 'Committed' });
  audit(t, cfg, ba.baId, 'SUBMIT', 'Success', `${verification}; AED ${fmt(a.total)}; ${a.totalQty} item(s)`, requestId);
  return { ok: true, request: summary({ ...saved, commit: 'Committed' }) };
}

function requestDetail(req: Req, t: Tables, cfg: Config): object {
  const ba = sessionBA(t, cfg, req.token);
  const h = readHeaders(t).find((x) => x.requestId === str(req.requestId) && x.commit === 'Committed');
  if (!h || h.baId !== ba.baId) return { ok: false, error: 'Request not found.' };
  const lines = t.read(T.lines)
    .filter((r) => str(r['Request ID']) === h.requestId)
    .map((r) => {
      const unit = toFils(r['RRP']);
      const qty = int(r['Quantity'], 1) || 1;
      return { lineId: str(r['Line ID']), sku: str(r['SKU Code']), name: str(r['Product Name']), brand: str(r['Brand']), barcode: textNum(r['Barcode']), unitRrp: unit, qty, lineTotal: str(r['Line Total RRP']) === '' ? unit * qty : toFils(r['Line Total RRP']) };
    })
    .sort((a, b) => (a.lineId < b.lineId ? -1 : 1))
    .map((l) => ({ sku: l.sku, name: l.name, brand: l.brand, barcode: l.barcode, unitRrp: l.unitRrp, qty: l.qty, lineTotal: l.lineTotal }));
  return { ok: true, request: { ...summary(h), baName: h.baName, retailer: h.retailer, store: h.store, allowance: h.allowance, remarks: h.baRemarks, lines } };
}


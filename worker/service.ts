// MyFOC core service. Runs inside the single "Hub" Durable Object so that every Excel write is
// serialised, and in unit tests with an in-memory repository.
import type {
  AdminBA, AdminMe, AdminPeriod, AdminProduct, AdminRequestDetail, AdminRequestRow, AdminUserRow, AuditRow,
  BasketLineInput, DashboardFilters, DashboardResponse, DashboardRow, IntegrityIssue, MeResponse, MonitorStatus,
  PeriodInfo, PricedLine, RequestDetail, RequestSummary, SettingRow, SubmitResponse, ValidationResponse,
} from '../shared/types';
import { hashSecret, randomPin, randomToken, verifySecret } from './lib/crypto';
import { fmtAed, toAed, toFils } from './lib/money';
import { maskMobile, normalizeMobile } from './lib/mobile';
import { evaluateBasket, type RuleResult } from './lib/rules';
import { cleanText, excelSafeRow } from './lib/sanitize';
import { dubaiDate, dubaiTime, periodLabel, toExcelSerial } from './lib/time';
import type { Repository } from './data/repo';
import {
  SNAPSHOT_TABLES, T, int, parseSettings, str, toAdmin, toBA, toHeader, toLine, toPeriod, toProduct,
  type AdminRec, type BARec, type HeaderRec, type LineRec, type PeriodRec, type ProductRec, type RawTables, type Row, type Settings,
} from './data/tables';

// ---------- infrastructure ----------

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface Store {
  get<V>(key: string): Promise<V | undefined>;
  put<V>(key: string, value: V): Promise<void>;
  delete(key: string): Promise<boolean>;
  list<V>(options: { prefix: string }): Promise<Map<string, V>>;
}

export interface Session {
  role: 'ba' | 'admin';
  sub: string;
  created: number;
  lastSeen: number;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
export const SESSION_LIMITS = {
  ba: { absolute: 8 * HOUR, idle: 2 * HOUR },
  admin: { absolute: 2 * HOUR, idle: 30 * MIN },
} as const;
const CACHE_TTL = 5 * MIN;
const LOCK_AFTER = 5;
const LOCK_FOR = 15 * MIN;
const IP_FAIL_LIMIT = 30;
const VALIDATE_LIMIT = 120; // per BA per 10 minutes
const VOID_STATUSES = new Set(['Returned for Correction', 'Reopened', 'Cancelled']);
const GENERIC_LOGIN_ERROR = 'Mobile number or PIN is incorrect.';
const SERVICE_DOWN = 'The FOC service is temporarily unavailable. Your request has NOT been submitted. Please try again shortly.';

interface Snapshot {
  products: ProductRec[];
  productBySku: Map<string, ProductRec>;
  bas: BARec[];
  admins: AdminRec[];
  settings: Settings;
  settingRows: SettingRow[];
  periods: PeriodRec[];
  headers: HeaderRec[];
  lines: LineRec[];
  loadedAt: number;
}

interface Assessment {
  client: ValidationResponse;
  rule: RuleResult;
  allowance: number;
  total: number;
  totalQty: number;
  priced: PricedLine[];
  period: PeriodRec | null;
}

function buildSnapshot(raw: RawTables, now: number): Snapshot {
  const products = (raw[T.products] ?? []).map(toProduct).filter((p) => p.sku);
  const productBySku = new Map<string, ProductRec>();
  for (const p of products) if (!productBySku.has(p.sku.toUpperCase())) productBySku.set(p.sku.toUpperCase(), p);
  const settingRaw = raw[T.settings] ?? [];
  return {
    products,
    productBySku,
    bas: (raw[T.bas] ?? []).map(toBA).filter((b) => b.baId || b.mobileRaw),
    admins: (raw[T.admins] ?? []).map(toAdmin).filter((a) => a.loginId),
    settings: parseSettings(settingRaw),
    settingRows: settingRaw.filter((r) => str(r['Setting'])).map((r) => ({ setting: str(r['Setting']), value: str(r['Value']), description: str(r['Description']) })),
    periods: (raw[T.periods] ?? []).map(toPeriod).filter((p) => p.month && p.year),
    headers: (raw[T.headers] ?? []).map(toHeader).filter((h) => h.requestId),
    lines: (raw[T.lines] ?? []).map(toLine).filter((l) => l.requestId),
    loadedAt: now,
  };
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : null);

export function baFacingStatus(h: Pick<HeaderRec, 'status' | 'verification'>): string {
  switch (h.status) {
    case 'Approved': return 'Approved';
    case 'Rejected': return 'Rejected';
    case 'Returned for Correction': return 'Returned for Correction';
    case 'Cancelled': return 'Cancelled';
    case 'Reopened': return 'Reopened';
    case 'Under Review': return 'Submitted – Under Review';
    default: return h.verification === 'Requires Verification' ? 'Submitted – Under Review' : 'Submitted';
  }
}

// ---------- service ----------

export class FocService {
  private snap: Snapshot | null = null;
  private loading: Promise<Snapshot> | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly repo: Repository,
    private readonly store: Store,
    private readonly pepper: string,
    private readonly now: () => number = Date.now,
  ) {}

  // ----- data & helpers -----

  private async data(force = false): Promise<Snapshot> {
    if (!force && this.snap && this.now() - this.snap.loadedAt < CACHE_TTL) return this.snap;
    if (!this.loading) {
      this.loading = this.repo
        .readAll(SNAPSHOT_TABLES)
        .then((raw) => (this.snap = buildSnapshot(raw, this.now())))
        .finally(() => (this.loading = null));
    }
    try {
      return await this.loading;
    } catch (e) {
      if (!force && this.snap) return this.snap; // serve stale data for reads
      throw new ApiError(503, SERVICE_DOWN);
    }
  }

  /** Run fn after all previously queued exclusive work (single writer). */
  private exclusive<R>(fn: () => Promise<R>): Promise<R> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private today() {
    return dubaiDate(this.now());
  }

  private currentPeriod(d: Snapshot): PeriodRec | null {
    const today = this.today();
    const open = d.periods
      .filter((p) => p.status === 'Open' && p.opening && p.closing && p.opening <= today && today <= p.closing)
      .sort((a, b) => a.year - b.year || a.month - b.month);
    return open[0] ?? null;
  }

  private displayPeriod(d: Snapshot): PeriodRec | null {
    const cur = this.currentPeriod(d);
    if (cur) return cur;
    const today = this.today();
    const upcoming = d.periods.filter((p) => p.opening > today).sort((a, b) => a.opening.localeCompare(b.opening));
    if (upcoming[0]) return upcoming[0];
    return [...d.periods].sort((a, b) => b.year - a.year || b.month - a.month)[0] ?? null;
  }

  private periodInfo(p: PeriodRec | null, isOpen: boolean): PeriodInfo | null {
    if (!p) return null;
    return { periodId: p.periodId, month: p.month, year: p.year, label: periodLabel(p.month, p.year), openingDate: p.opening, closingDate: p.closing, isOpen };
  }

  private effectiveRequest(d: Snapshot, baId: string, month: number, year: number): HeaderRec | null {
    const list = d.headers
      .filter((h) => h.baId === baId && h.month === month && h.year === year && h.commit === 'Committed' && !VOID_STATUSES.has(h.status))
      .sort((a, b) => b.submittedAt - a.submittedAt);
    return list[0] ?? null;
  }

  private allowanceFor(d: Snapshot, ba: BARec, period: PeriodRec | null): number {
    const base = ba.allowance ?? d.settings.allowance;
    if (!d.settings.carryForward || !period) return base;
    const pm = period.month === 1 ? 12 : period.month - 1;
    const py = period.month === 1 ? period.year - 1 : period.year;
    const prev = this.effectiveRequest(d, ba.baId, pm, py);
    return base + (prev?.unused ?? 0);
  }

  private summary(h: HeaderRec): RequestSummary {
    return {
      requestId: h.requestId, month: h.month, year: h.year, periodLabel: periodLabel(h.month, h.year),
      submittedAt: new Date(h.submittedAt).toISOString(), totalQty: h.totalQty, totalRrp: h.totalRrp,
      lineCount: h.lineCount, status: baFacingStatus(h),
    };
  }

  private linesOf(d: Snapshot, requestId: string): PricedLine[] {
    return d.lines
      .filter((l) => l.requestId === requestId)
      .sort((a, b) => a.lineId.localeCompare(b.lineId, undefined, { numeric: true }))
      .map((l) => ({ sku: l.sku, name: l.name, brand: l.brand, barcode: l.barcode, unitRrp: l.unitRrp, qty: l.qty, lineTotal: l.lineTotal }));
  }

  private async hit(key: string, limit: number, windowMs: number): Promise<boolean> {
    const now = this.now();
    const r = await this.store.get<{ c: number; t: number }>(key);
    if (!r || now - r.t > windowMs) {
      await this.store.put(key, { c: 1, t: now });
      return true;
    }
    if (r.c >= limit) return false;
    await this.store.put(key, { c: r.c + 1, t: r.t });
    return true;
  }

  // ----- audit -----

  async audit(e: { userId: string; role: string; action: string; result: string; description?: string; requestId?: string; ip?: string }) {
    const now = this.now();
    const row: Row = {
      'Event ID': `EV-${now.toString(36).toUpperCase()}-${randomToken(3)}`,
      Timestamp: toExcelSerial(now),
      'User ID': e.userId,
      'User Role': e.role,
      Action: e.action,
      'Request ID': e.requestId ?? '',
      Result: e.result,
      Description: cleanText(e.description ?? '', 250),
      'IP Address': e.ip ?? '',
    };
    const buf = (await this.store.get<Row[]>('auditbuf')) ?? [];
    buf.push(row);
    await this.store.put('auditbuf', buf.slice(-2000));
  }

  async flushAudit(): Promise<number> {
    const buf = (await this.store.get<Row[]>('auditbuf')) ?? [];
    if (!buf.length) return 0;
    await this.store.put('auditbuf', []);
    try {
      await this.exclusive(() => this.repo.append(T.audit, buf.map((r) => excelSafeRow(r) as Row)));
      return buf.length;
    } catch {
      const cur = (await this.store.get<Row[]>('auditbuf')) ?? [];
      await this.store.put('auditbuf', [...buf, ...cur].slice(-2000));
      return 0;
    }
  }

  async hasPendingAudit(): Promise<boolean> {
    return ((await this.store.get<Row[]>('auditbuf')) ?? []).length > 0;
  }

  // ----- sessions -----

  private async createSession(role: Session['role'], sub: string): Promise<{ sid: string; maxAge: number }> {
    const sid = randomToken(32);
    const now = this.now();
    await this.store.put<Session>(`s:${sid}`, { role, sub, created: now, lastSeen: now });
    return { sid, maxAge: Math.floor(SESSION_LIMITS[role].absolute / 1000) };
  }

  async getSession(sid: string, role: Session['role']): Promise<Session | null> {
    if (!sid || sid.length < 20 || sid.length > 100) return null;
    const s = await this.store.get<Session>(`s:${sid}`);
    if (!s || s.role !== role) return null;
    const now = this.now();
    const lim = SESSION_LIMITS[role];
    if (now - s.created > lim.absolute || now - s.lastSeen > lim.idle) {
      await this.store.delete(`s:${sid}`);
      return null;
    }
    const d = await this.data();
    const stillActive = role === 'ba'
      ? d.bas.some((b) => b.baId === s.sub && b.active)
      : d.admins.some((a) => a.loginId === s.sub && a.active);
    if (!stillActive) {
      await this.store.delete(`s:${sid}`);
      return null;
    }
    if (now - s.lastSeen > MIN) await this.store.put(`s:${sid}`, { ...s, lastSeen: now });
    return s;
  }

  async logout(sid: string): Promise<void> {
    const s = sid ? await this.store.get<Session>(`s:${sid}`) : undefined;
    if (s) {
      await this.store.delete(`s:${sid}`);
      await this.audit({ userId: s.sub, role: s.role === 'ba' ? 'BA' : 'Admin', action: 'LOGOUT', result: 'Success' });
    }
  }

  async sweepSessions(): Promise<void> {
    const now = this.now();
    const all = await this.store.list<Session>({ prefix: 's:' });
    for (const [k, s] of all) if (now - s.created > SESSION_LIMITS[s.role].absolute) await this.store.delete(k);
  }

  // ----- BA authentication -----

  async login(mobileInput: string, pin: string, ip: string): Promise<{ ok: true; sid: string; maxAge: number } | { ok: false; error: string }> {
    const now = this.now();
    if (!(await this.hit(`rl:ip:${ip}`, IP_FAIL_LIMIT * 2, HOUR))) {
      return { ok: false, error: 'Too many login attempts. Please try again later.' };
    }
    const mobile = normalizeMobile(mobileInput);
    const pinOk = /^\d{4,8}$/.test(String(pin ?? ''));
    if (!mobile || !pinOk) return { ok: false, error: GENERIC_LOGIN_ERROR };

    const lockKey = `lock:ba:${mobile}`;
    const lock = await this.store.get<{ fails: number; until: number }>(lockKey);
    if (lock && lock.until > now) {
      const mins = Math.ceil((lock.until - now) / MIN);
      return { ok: false, error: `Too many unsuccessful attempts. Please try again in ${mins} minute${mins === 1 ? '' : 's'}.` };
    }

    const d = await this.data();
    const matches = d.bas.filter((b) => b.mobile === mobile);
    const ba = matches.length === 1 ? matches[0] : undefined;
    const valid = ba && ba.active && ba.pinHash ? await verifySecret(pin, ba.pinHash, this.pepper) : false;

    if (!valid || !ba) {
      if (!ba || !ba.pinHash) await verifySecret(pin, 'pbkdf2$10000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', this.pepper); // equalise timing
      const fails = (lock && lock.until <= now && lock.fails >= LOCK_AFTER ? 0 : lock?.fails ?? 0) + 1;
      await this.store.put(lockKey, { fails, until: fails >= LOCK_AFTER ? now + LOCK_FOR : 0 });
      const reason = matches.length > 1 ? 'duplicate mobile in BA_Master' : !ba ? 'unknown mobile' : !ba.active ? 'inactive BA' : 'wrong PIN';
      await this.audit({ userId: maskMobile(mobile), role: 'BA', action: 'LOGIN_FAILED', result: 'Failed', description: reason + (fails >= LOCK_AFTER ? ' – locked 15 min' : ''), ip });
      return { ok: false, error: fails >= LOCK_AFTER ? 'Too many unsuccessful attempts. Please try again in 15 minutes.' : GENERIC_LOGIN_ERROR };
    }

    await this.store.delete(lockKey);
    await this.audit({ userId: ba.baId, role: 'BA', action: 'LOGIN', result: 'Success', ip });
    return { ok: true, ...(await this.createSession('ba', ba.baId)) };
  }

  // ----- BA features -----

  private requireBA(d: Snapshot, baId: string): BARec {
    const ba = d.bas.find((b) => b.baId === baId);
    if (!ba || !ba.active) throw new ApiError(401, 'Your session has expired. Please log in again.');
    return ba;
  }

  async me(baId: string): Promise<MeResponse> {
    const d = await this.data();
    const ba = this.requireBA(d, baId);
    const current = this.currentPeriod(d);
    const shown = this.displayPeriod(d);
    const existing = shown ? this.effectiveRequest(d, baId, shown.month, shown.year) : null;
    let reason: string | null = null;
    if (!current) reason = 'The FOC submission period is currently closed.';
    else if (existing && !d.settings.allowDuplicates) reason = 'You have already submitted your FOC request for this month.';
    return {
      ba: { baId: ba.baId, name: ba.name, retailer: ba.retailer, store: ba.store, mobileMasked: maskMobile(ba.mobile) },
      currency: d.settings.currency,
      allowance: this.allowanceFor(d, ba, shown),
      period: this.periodInfo(shown, !!current && current === shown),
      current: existing ? this.summary(existing) : null,
      canStart: reason === null,
      startBlockedReason: reason,
      multipleUnits: d.settings.multipleUnits,
      maxUnitsPerSku: d.settings.maxUnits,
    };
  }

  async catalogue(baId: string) {
    const d = await this.data();
    this.requireBA(d, baId);
    return {
      version: d.loadedAt,
      products: d.products
        .filter((p) => p.active && p.rrp > 0)
        .map((p) => ({ sku: p.sku, name: p.name, brand: p.brand, rrp: p.rrp, barcode: p.barcode })),
    };
  }

  private assess(d: Snapshot, ba: BARec, input: BasketLineInput[]): Assessment {
    const s = d.settings;
    const period = this.currentPeriod(d);
    const allowance = this.allowanceFor(d, ba, period);

    const merged = new Map<string, number>();
    for (const l of Array.isArray(input) ? input.slice(0, 100) : []) {
      const sku = str(l?.sku).toUpperCase();
      if (!sku) continue;
      merged.set(sku, (merged.get(sku) ?? 0) + Number(l?.qty));
    }

    const priced: PricedLine[] = [];
    const lineErrors: { sku: string; message: string }[] = [];
    for (const [key, qty] of merged) {
      const p = d.productBySku.get(key);
      if (!p || p.rrp <= 0) { lineErrors.push({ sku: key, message: 'This product is not available.' }); continue; }
      if (!p.active) { lineErrors.push({ sku: p.sku, message: 'This product is no longer available. Please remove it.' }); continue; }
      if (!Number.isInteger(qty) || qty < 1) { lineErrors.push({ sku: p.sku, message: 'Invalid quantity.' }); continue; }
      if (qty > s.maxUnits) {
        lineErrors.push({ sku: p.sku, message: s.multipleUnits ? `Maximum ${s.maxUnits} units per product.` : 'Only one unit per product is allowed.' });
      }
      priced.push({ sku: p.sku, name: p.name, brand: p.brand, barcode: p.barcode, unitRrp: p.rrp, qty, lineTotal: p.rrp * qty });
    }

    const total = priced.reduce((a, l) => a + l.lineTotal, 0);
    const totalQty = priced.reduce((a, l) => a + l.qty, 0);
    const rule = evaluateBasket(total, allowance, s.overVerification ? s.tolerance : 0);

    let blocker: string | null = null;
    const existing = period ? this.effectiveRequest(d, ba.baId, period.month, period.year) : null;
    if (!ba.active) blocker = 'Your account is inactive. Please contact the MIS administrator.';
    else if (!period) blocker = 'The FOC submission period is currently closed.';
    else if (existing && !s.allowDuplicates) blocker = 'You have already submitted your FOC request for this month.';
    else if (lineErrors.length) blocker = 'Some selected products are unavailable or exceed the allowed quantity. Please update your basket.';
    else if (rule.status === 'BELOW' && !s.belowAllowed) blocker = 'Please select products up to your monthly allowance before submitting.';

    const status = blocker ? 'UNAVAILABLE' : rule.status;
    return {
      client: {
        status,
        canSubmit: !blocker && rule.canSubmit,
        message: blocker ?? rule.message,
        totalQty,
        totalRrp: total,
        allowance,
        remaining: rule.remaining,
        lines: priced,
        lineErrors,
      },
      rule, allowance, total, totalQty, priced, period,
    };
  }

  async validate(baId: string, lines: BasketLineInput[]): Promise<ValidationResponse> {
    if (!(await this.hit(`rl:val:${baId}`, VALIDATE_LIMIT, 10 * MIN))) {
      throw new ApiError(429, 'Too many requests. Please wait a moment and try again.');
    }
    const d = await this.data();
    const ba = this.requireBA(d, baId);
    return this.assess(d, ba, lines).client;
  }

  private async nextRequestId(d: Snapshot, month: number, year: number): Promise<string> {
    const prefix = `FOC-${year}${pad2(month)}-`;
    let max = (await this.store.get<number>(`seq:${prefix}`)) ?? 0;
    for (const h of d.headers) if (h.requestId.startsWith(prefix)) max = Math.max(max, int(h.requestId.slice(prefix.length)));
    const next = max + 1;
    await this.store.put(`seq:${prefix}`, next);
    return prefix + String(next).padStart(6, '0');
  }

  async submit(
    baId: string,
    body: { lines: BasketLineInput[]; remarks?: string; idempotencyKey: string; expectedTotal?: number },
    ip: string,
  ): Promise<SubmitResponse> {
    const key = str(body?.idempotencyKey);
    if (!/^[A-Za-z0-9-]{8,64}$/.test(key)) throw new ApiError(400, 'Invalid request.');
    const ik = `idem:${baId}:${key}`;
    type IdemRecord = SubmitResponse & { pendingRequestId?: string };
    const done = await this.store.get<IdemRecord>(ik);
    if (done?.ok) return { ok: true, request: done.request };

    return this.exclusive(async () => {
      const again = await this.store.get<IdemRecord>(ik);
      if (again?.ok) return { ok: true, request: again.request };

      let d: Snapshot;
      try {
        d = await this.data(true); // always validate against fresh, authoritative Excel data
      } catch {
        return { ok: false, error: SERVICE_DOWN };
      }
      const ba = this.requireBA(d, baId);

      // A previous attempt with this key may have been saved even though the response was lost.
      if (again?.pendingRequestId) {
        const saved = d.headers.find((h) => h.requestId === again.pendingRequestId && h.commit === 'Committed');
        if (saved) {
          const res: SubmitResponse = { ok: true, request: this.summary(saved) };
          await this.store.put(ik, res);
          return res;
        }
      }

      const a = this.assess(d, ba, body.lines);
      if (!a.client.canSubmit || !a.period) {
        await this.audit({ userId: baId, role: 'BA', action: 'SUBMIT_BLOCKED', result: 'Blocked', description: `${a.rule.internal}; ${a.client.message}`, ip });
        return { ok: false, validation: a.client };
      }
      if (typeof body.expectedTotal === 'number' && body.expectedTotal !== a.total) {
        return { ok: false, priceChanged: true, validation: a.client };
      }

      const s = d.settings;
      const period = a.period;
      const requestId = again?.pendingRequestId ?? (await this.nextRequestId(d, period.month, period.year));
      await this.store.put<IdemRecord>(ik, { ok: false, pendingRequestId: requestId });

      const now = this.now();
      const serial = toExcelSerial(now);
      const dateSerial = Math.floor(serial);
      const verification = a.rule.internal; // Below Allowance | Accepted | Requires Verification
      const status = verification === 'Requires Verification' && s.verificationMode === 'Manual' ? 'Under Review' : 'Submitted';
      const header: Row = {
        'Request ID': requestId,
        'Reporting Month': period.month,
        'Reporting Year': period.year,
        'Submission Date': dateSerial,
        'Submission Time': serial - dateSerial,
        'BA ID': ba.baId,
        'BA Name': ba.name,
        'Mobile Number': ba.mobile,
        Retailer: ba.retailer,
        Store: ba.store,
        'Official FOC Allowance': toAed(a.allowance),
        'Total Selected Quantity': a.totalQty,
        'Total RRP': toAed(a.total),
        'Unused Allowance': toAed(a.rule.remaining),
        'Excess Amount': toAed(a.rule.excess),
        'Verification Status': verification,
        'Request Status': status,
        'Commit State': 'Committed',
        'Line Count': a.priced.length,
        'BA Remarks': cleanText(body.remarks, 300),
        'MIS Remarks': '',
        'Verified By': '',
        'Verified Date': '',
        'Last Updated': serial,
        'Idempotency Key': key,
      };
      const lines: Row[] = a.priced.map((l, i) => ({
        'Request ID': requestId,
        'Submitted At': serial,
        'Request Month': period.month,
        'Mobile Number': ba.mobile,
        'BA Name': ba.name,
        Store: ba.store,
        Type: 'FOC',
        'SKU Code': l.sku,
        'Product Name': l.name,
        Brand: l.brand,
        Retailer: ba.retailer,
        RRP: toAed(l.unitRrp),
        'Line ID': `${requestId}-${pad2(i + 1)}`,
        'BA ID': ba.baId,
        Barcode: l.barcode,
        Quantity: l.qty,
        'Line Total RRP': toAed(l.lineTotal),
        'Reporting Year': period.year,
      }));

      try {
        await this.repo.submit(excelSafeRow(header) as Row, lines.map((l) => excelSafeRow(l) as Row));
      } catch (e) {
        await this.audit({ userId: baId, role: 'BA', action: 'SUBMIT_ERROR', requestId, result: 'Failed', description: String((e as Error)?.message ?? e), ip });
        return { ok: false, error: 'Your request could not be saved and has NOT been submitted. Please check your connection and try again.' };
      }

      const rec = toHeader(header);
      d.headers.push(rec);
      d.lines.push(...lines.map(toLine));
      const res: SubmitResponse = { ok: true, request: this.summary(rec) };
      await this.store.put(ik, res);
      await this.audit({ userId: baId, role: 'BA', action: 'SUBMIT', requestId, result: 'Success', description: `${verification}; AED ${fmtAed(a.total)}; ${a.totalQty} item(s)`, ip });
      return res;
    });
  }

  async history(baId: string): Promise<RequestSummary[]> {
    const d = await this.data();
    this.requireBA(d, baId);
    return d.headers
      .filter((h) => h.baId === baId && h.commit === 'Committed')
      .sort((a, b) => b.submittedAt - a.submittedAt)
      .map((h) => this.summary(h));
  }

  async requestDetail(baId: string, requestId: string): Promise<RequestDetail> {
    const d = await this.data();
    this.requireBA(d, baId);
    const h = d.headers.find((x) => x.requestId === requestId && x.commit === 'Committed');
    // Same response for "missing" and "not yours" so IDs cannot be probed.
    if (!h || h.baId !== baId) throw new ApiError(404, 'Request not found.');
    return { ...this.summary(h), baName: h.baName, retailer: h.retailer, store: h.store, allowance: h.allowance, remarks: h.baRemarks, lines: this.linesOf(d, h.requestId) };
  }

  // ----- Admin authentication -----

  async adminLogin(loginIdInput: string, password: string, ip: string): Promise<{ ok: true; sid: string; maxAge: number } | { ok: false; error: string }> {
    const now = this.now();
    if (!(await this.hit(`rl:ip:${ip}`, IP_FAIL_LIMIT * 2, HOUR))) return { ok: false, error: 'Too many login attempts. Please try again later.' };
    const loginId = cleanText(loginIdInput, 80).toLowerCase();
    if (!loginId || !password || String(password).length > 200) return { ok: false, error: 'Login ID or password is incorrect.' };
    const lockKey = `lock:admin:${loginId}`;
    const lock = await this.store.get<{ fails: number; until: number }>(lockKey);
    if (lock && lock.until > now) return { ok: false, error: 'Account temporarily locked. Please try again in 15 minutes.' };

    const d = await this.data();
    const admin = d.admins.find((a) => a.loginId === loginId);
    const valid = admin && admin.active && admin.passwordHash ? await verifySecret(String(password), admin.passwordHash, this.pepper) : false;
    if (!valid || !admin) {
      const fails = (lock && lock.until <= now && lock.fails >= LOCK_AFTER ? 0 : lock?.fails ?? 0) + 1;
      await this.store.put(lockKey, { fails, until: fails >= LOCK_AFTER ? now + LOCK_FOR : 0 });
      await this.audit({ userId: loginId, role: 'Admin', action: 'ADMIN_LOGIN_FAILED', result: 'Failed', ip });
      return { ok: false, error: fails >= LOCK_AFTER ? 'Account temporarily locked. Please try again in 15 minutes.' : 'Login ID or password is incorrect.' };
    }
    await this.store.delete(lockKey);
    await this.audit({ userId: admin.loginId, role: admin.role, action: 'ADMIN_LOGIN', result: 'Success', ip });
    return { ok: true, ...(await this.createSession('admin', admin.loginId)) };
  }

  private requireAdmin(d: Snapshot, loginId: string, write = false): AdminRec {
    const a = d.admins.find((x) => x.loginId === loginId && x.active);
    if (!a) throw new ApiError(401, 'Your session has expired. Please log in again.');
    if (write && a.role !== 'MIS Admin') throw new ApiError(403, 'Your role does not allow changes.');
    return a;
  }

  async adminMe(loginId: string): Promise<AdminMe> {
    const a = this.requireAdmin(await this.data(), loginId);
    return { loginId: a.loginId, name: a.name, role: a.role };
  }

  async reload(loginId: string): Promise<{ loadedAt: string }> {
    const d = await this.data(true);
    this.requireAdmin(d, loginId);
    return { loadedAt: new Date(d.loadedAt).toISOString() };
  }

  // ----- Admin: monitoring -----

  private monitorOf(h: HeaderRec | null): MonitorStatus {
    if (!h) return 'Not Submitted';
    if (h.status === 'Rejected' || h.status === 'Cancelled') return 'Rejected';
    if (h.verification === 'Requires Verification') return h.status === 'Approved' ? 'Accepted' : 'Requires Verification';
    if (h.verification === 'Below Allowance') return 'Below Allowance';
    return 'Accepted';
  }

  async dashboard(loginId: string, f: DashboardFilters): Promise<DashboardResponse> {
    const d = await this.data();
    this.requireAdmin(d, loginId);
    const month = int(f.month) || (this.displayPeriod(d)?.month ?? 1);
    const year = int(f.year) || (this.displayPeriod(d)?.year ?? new Date().getFullYear());
    const q = (s?: string) => (s ?? '').trim().toLowerCase();

    const activeBAs = d.bas.filter((b) => b.active);
    const bas = activeBAs.filter((b) =>
      (!f.retailer || b.retailer === f.retailer) && (!f.store || b.store === f.store) &&
      (!f.ba || b.name.toLowerCase().includes(q(f.ba)) || b.baId.toLowerCase() === q(f.ba)));

    const rows: DashboardRow[] = [];
    for (const b of bas) {
      const all = d.headers
        .filter((h) => h.baId === b.baId && h.month === month && h.year === year && h.commit === 'Committed')
        .sort((x, y) => y.submittedAt - x.submittedAt);
      const eff = all.find((h) => !VOID_STATUSES.has(h.status)) ?? null;
      const last = all[0] ?? null;
      let monitor = this.monitorOf(eff);
      if (!eff && last) monitor = 'Awaiting Resubmission';
      let totalRrp = eff?.totalRrp ?? 0;
      let totalQty = eff?.totalQty ?? 0;
      if (f.brand) {
        if (!eff) continue;
        const ls = d.lines.filter((l) => l.requestId === eff.requestId && l.brand === f.brand);
        if (!ls.length) continue;
        totalRrp = ls.reduce((a, l) => a + l.lineTotal, 0);
        totalQty = ls.reduce((a, l) => a + l.qty, 0);
      }
      if (f.status && (eff?.status ?? 'Not Submitted') !== f.status && monitor !== f.status) continue;
      if (f.verification && (eff?.verification ?? '') !== f.verification) continue;
      rows.push({
        baId: b.baId, name: b.name, retailer: b.retailer, store: b.store, monitor,
        requestId: eff?.requestId ?? last?.requestId ?? null, requestStatus: eff?.status ?? last?.status ?? null,
        totalRrp, totalQty, excess: eff?.excess ?? 0, submittedAt: eff ? new Date(eff.submittedAt).toISOString() : null,
      });
    }
    rows.sort((a, b) => a.retailer.localeCompare(b.retailer) || a.store.localeCompare(b.store) || a.name.localeCompare(b.name));

    const submittedRows = rows.filter((r) => r.monitor !== 'Not Submitted' && r.monitor !== 'Awaiting Resubmission');
    const eligible = bas.length;
    const counts = (m: MonitorStatus) => rows.filter((r) => r.monitor === m).length;
    return {
      kpis: {
        activeBAs: activeBAs.length,
        eligibleBAs: eligible,
        submitted: submittedRows.length,
        pending: eligible - submittedRows.length,
        completionPct: eligible ? Math.round((submittedRows.length / eligible) * 1000) / 10 : 0,
        accepted: counts('Accepted'),
        requiresVerification: counts('Requires Verification'),
        belowAllowance: counts('Below Allowance'),
        totalRrp: submittedRows.filter((r) => r.monitor !== 'Rejected').reduce((a, r) => a + r.totalRrp, 0),
        totalQty: submittedRows.filter((r) => r.monitor !== 'Rejected').reduce((a, r) => a + r.totalQty, 0),
      },
      rows,
      options: {
        retailers: [...new Set(activeBAs.map((b) => b.retailer).filter(Boolean))].sort(),
        stores: [...new Set(activeBAs.filter((b) => !f.retailer || b.retailer === f.retailer).map((b) => b.store).filter(Boolean))].sort(),
        brands: [...new Set(d.products.map((p) => p.brand).filter(Boolean))].sort(),
      },
      issues: this.integrity(d),
      loadedAt: new Date(d.loadedAt).toISOString(),
    };
  }

  private adminRow(h: HeaderRec): AdminRequestRow {
    return {
      requestId: h.requestId, month: h.month, year: h.year, submittedAt: new Date(h.submittedAt).toISOString(),
      baId: h.baId, baName: h.baName, retailer: h.retailer, store: h.store, allowance: h.allowance, totalQty: h.totalQty,
      totalRrp: h.totalRrp, excess: h.excess, unused: h.unused, verification: h.verification, status: h.status,
      baRemarks: h.baRemarks, misRemarks: h.misRemarks, verifiedBy: h.verifiedBy, verifiedDate: iso(h.verifiedDate),
    };
  }

  async requests(loginId: string, f: Partial<DashboardFilters>): Promise<AdminRequestRow[]> {
    const d = await this.data();
    this.requireAdmin(d, loginId);
    const q = (f.ba ?? '').trim().toLowerCase();
    return d.headers
      .filter((h) => h.commit === 'Committed' &&
        (!f.month || h.month === int(f.month)) && (!f.year || h.year === int(f.year)) &&
        (!f.retailer || h.retailer === f.retailer) && (!f.store || h.store === f.store) &&
        (!f.status || h.status === f.status) && (!f.verification || h.verification === f.verification) &&
        (!q || h.baName.toLowerCase().includes(q) || h.requestId.toLowerCase().includes(q)))
      .sort((a, b) => b.submittedAt - a.submittedAt)
      .slice(0, 2000)
      .map((h) => this.adminRow(h));
  }

  async adminRequest(loginId: string, requestId: string): Promise<AdminRequestDetail> {
    const d = await this.data();
    this.requireAdmin(d, loginId);
    const h = d.headers.find((x) => x.requestId === requestId);
    if (!h) throw new ApiError(404, 'Request not found.');
    return { ...this.adminRow(h), lines: this.linesOf(d, requestId) };
  }

  async verify(loginId: string, requestId: string, action: 'approve' | 'reject' | 'return' | 'reopen', remarksIn: string): Promise<AdminRequestRow> {
    return this.exclusive(async () => {
      const d = await this.data();
      const admin = this.requireAdmin(d, loginId, true);
      const h = d.headers.find((x) => x.requestId === requestId && x.commit === 'Committed');
      if (!h) throw new ApiError(404, 'Request not found.');
      const remarks = cleanText(remarksIn, 300);
      const next = { approve: 'Approved', reject: 'Rejected', return: 'Returned for Correction', reopen: 'Reopened' }[action];
      if (!next) throw new ApiError(400, 'Unknown action.');
      if ((action === 'reject' || action === 'return' || action === 'reopen') && !remarks) throw new ApiError(400, 'Please enter MIS remarks.');
      if (VOID_STATUSES.has(h.status) && action !== 'reopen') throw new ApiError(409, `This request is already "${h.status}".`);
      const now = this.now();
      const patch: Row = {
        'Request ID': h.requestId, 'Request Status': next, 'MIS Remarks': remarks || h.misRemarks,
        'Verified By': admin.name || admin.loginId, 'Verified Date': toExcelSerial(now), 'Last Updated': toExcelSerial(now),
      };
      await this.repo.upsert(T.headers, 'Request ID', [excelSafeRow(patch) as Row]);
      Object.assign(h, { status: next, misRemarks: remarks || h.misRemarks, verifiedBy: admin.name || admin.loginId, verifiedDate: now, lastUpdated: now });
      await this.audit({ userId: admin.loginId, role: admin.role, action: `REQUEST_${action.toUpperCase()}`, requestId, result: 'Success', description: remarks });
      return this.adminRow(h);
    });
  }

  // ----- Admin: BAs -----

  private adminBA(b: BARec): AdminBA {
    return { baId: b.baId, mobile: b.mobile || b.mobileRaw, name: b.name, retailer: b.retailer, store: b.store, active: b.active, allowance: b.allowance, hasPin: !!b.pinHash, lastLogin: iso(b.lastLogin) };
  }

  async listBAs(loginId: string): Promise<AdminBA[]> {
    const d = await this.data();
    this.requireAdmin(d, loginId);
    return d.bas.map((b) => this.adminBA(b)).sort((a, b) => a.baId.localeCompare(b.baId));
  }

  async saveBA(loginId: string, input: { baId?: string; mobile: string; name: string; retailer: string; store: string; active: boolean; allowance: number | null }): Promise<{ ba: AdminBA; pin?: string }> {
    return this.exclusive(async () => {
      const d = await this.data(true);
      const admin = this.requireAdmin(d, loginId, true);
      const mobile = normalizeMobile(input.mobile);
      if (!mobile) throw new ApiError(400, 'Enter a valid UAE mobile number (05X XXX XXXX).');
      const name = cleanText(input.name, 80);
      const retailer = cleanText(input.retailer, 80);
      const store = cleanText(input.store, 80);
      if (!name || !retailer || !store) throw new ApiError(400, 'Name, retailer and store are required.');
      const allowance = input.allowance === null || input.allowance === undefined || String(input.allowance) === '' ? null : Number(input.allowance);
      if (allowance !== null && (!Number.isFinite(allowance) || allowance < 0 || allowance > 10_000)) throw new ApiError(400, 'Invalid allowance.');

      const existing = input.baId ? d.bas.find((b) => b.baId === input.baId) : undefined;
      if (input.baId && !existing) throw new ApiError(404, 'BA not found.');
      if (d.bas.some((b) => b.mobile === mobile && b.baId !== existing?.baId)) throw new ApiError(409, 'This mobile number is already registered to another BA.');

      let pin: string | undefined;
      let baId = existing?.baId;
      const row: Row = {
        'Mobile Number': mobile, 'BA Name': name, Retailer: retailer, Store: store,
        Active: input.active ? 'Yes' : 'No', 'Monthly Allowance': allowance === null ? '' : allowance,
      };
      if (!existing) {
        const max = d.bas.reduce((m, b) => Math.max(m, int(b.baId.replace(/\D/g, ''))), 0);
        baId = `BA${String(max + 1).padStart(4, '0')}`;
        pin = randomPin(6);
        Object.assign(row, { 'PIN Hash': await hashSecret(pin, this.pepper), 'Failed Logins': 0, 'Created Date': this.today() });
      }
      row['BA ID'] = baId!;
      await this.repo.upsert(T.bas, 'BA ID', [excelSafeRow(row) as Row]);
      await this.data(true);
      await this.audit({ userId: admin.loginId, role: admin.role, action: existing ? 'BA_UPDATE' : 'BA_CREATE', result: 'Success', description: `${baId} ${name}${existing && existing.active !== input.active ? input.active ? ' activated' : ' deactivated' : ''}` });
      const saved = this.snap!.bas.find((b) => b.baId === baId)!;
      return { ba: this.adminBA(saved), pin };
    });
  }

  async resetPin(loginId: string, baId: string): Promise<{ pin: string }> {
    return this.exclusive(async () => {
      const d = await this.data();
      const admin = this.requireAdmin(d, loginId, true);
      const ba = d.bas.find((b) => b.baId === baId);
      if (!ba) throw new ApiError(404, 'BA not found.');
      const pin = randomPin(6);
      const pinHash = await hashSecret(pin, this.pepper);
      await this.repo.upsert(T.bas, 'BA ID', [{ 'BA ID': baId, 'PIN Hash': pinHash, 'Failed Logins': 0, 'Locked Until': '' }]);
      ba.pinHash = pinHash;
      if (ba.mobile) await this.store.delete(`lock:ba:${ba.mobile}`);
      await this.audit({ userId: admin.loginId, role: admin.role, action: 'BA_PIN_RESET', result: 'Success', description: baId });
      return { pin };
    });
  }

  // ----- Admin: products -----

  async listProducts(loginId: string): Promise<AdminProduct[]> {
    const d = await this.data();
    this.requireAdmin(d, loginId);
    return d.products.map((p) => ({ sku: p.sku, name: p.name, brand: p.brand, rrp: p.rrp, barcode: p.barcode, active: p.active }));
  }

  async saveProduct(loginId: string, input: { sku: string; name?: string; brand?: string; rrp?: number; barcode?: string; active?: boolean; isNew?: boolean }): Promise<AdminProduct> {
    return this.exclusive(async () => {
      const d = await this.data(true);
      const admin = this.requireAdmin(d, loginId, true);
      const sku = cleanText(input.sku, 40);
      if (!sku) throw new ApiError(400, 'SKU Code is required.');
      const existing = d.productBySku.get(sku.toUpperCase());
      if (input.isNew && existing) throw new ApiError(409, 'This SKU Code already exists.');
      if (!input.isNew && !existing) throw new ApiError(404, 'Product not found.');
      const row: Row = { 'SKU Code': existing?.sku ?? sku };
      if (input.name !== undefined) row['Product Name'] = cleanText(input.name, 150);
      if (input.brand !== undefined) row['Brand'] = cleanText(input.brand, 60);
      if (input.barcode !== undefined) {
        const bc = String(input.barcode).replace(/\s/g, '');
        if (bc && !/^\d{6,14}$/.test(bc)) throw new ApiError(400, 'Barcode must be 6–14 digits.');
        row['Barcode'] = bc;
      }
      if (input.rrp !== undefined) {
        const rrp = Number(input.rrp);
        if (!Number.isFinite(rrp) || rrp <= 0 || rrp > 100_000) throw new ApiError(400, 'RRP must be a positive amount.');
        row['RRP'] = toAed(toFils(rrp));
      }
      if (input.active !== undefined) row['Active'] = input.active ? 'Yes' : 'No';
      if (input.isNew && (!row['Product Name'] || !row['Brand'] || row['RRP'] === undefined)) throw new ApiError(400, 'Name, brand and RRP are required.');
      await this.repo.upsert(T.products, 'SKU Code', [excelSafeRow(row) as Row]);
      const fresh = await this.data(true);
      await this.audit({ userId: admin.loginId, role: admin.role, action: input.isNew ? 'PRODUCT_CREATE' : 'PRODUCT_UPDATE', result: 'Success', description: `${sku} ${Object.keys(row).filter((k) => k !== 'SKU Code').join(', ')}` });
      const p = fresh.productBySku.get(sku.toUpperCase())!;
      return { sku: p.sku, name: p.name, brand: p.brand, rrp: p.rrp, barcode: p.barcode, active: p.active };
    });
  }

  // ----- Admin: settings, periods, admins -----

  async getSettings(loginId: string): Promise<SettingRow[]> {
    const d = await this.data();
    this.requireAdmin(d, loginId, true); // MIS Admin only – contains the confidential tolerance
    return d.settingRows;
  }

  async saveSettings(loginId: string, rows: { setting: string; value: string }[]): Promise<SettingRow[]> {
    return this.exclusive(async () => {
      const d = await this.data(true);
      const admin = this.requireAdmin(d, loginId, true);
      const known = new Set(d.settingRows.map((r) => r.setting));
      const numeric = new Set(['Official Monthly Allowance', 'Internal Tolerance', 'Max Units Per SKU']);
      const fixed = new Set(['Display Internal Tolerance', 'Above Internal Limit Submission']);
      const updates: Row[] = [];
      for (const r of rows ?? []) {
        const setting = cleanText(r.setting, 80);
        const value = cleanText(r.value, 80);
        if (!known.has(setting)) throw new ApiError(400, `Unknown setting: ${setting}`);
        if (fixed.has(setting)) continue;
        if (numeric.has(setting) && (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) > 100_000)) throw new ApiError(400, `${setting} must be a positive number.`);
        updates.push({ Setting: setting, Value: value });
      }
      if (updates.length) {
        await this.repo.upsert(T.settings, 'Setting', updates.map((u) => excelSafeRow(u) as Row));
        await this.audit({ userId: admin.loginId, role: admin.role, action: 'SETTINGS_UPDATE', result: 'Success', description: `Changed: ${updates.map((u) => u.Setting).join(', ')}` });
      }
      return (await this.data(true)).settingRows;
    });
  }

  async listPeriods(loginId: string): Promise<AdminPeriod[]> {
    const d = await this.data();
    this.requireAdmin(d, loginId);
    const cur = this.currentPeriod(d);
    return [...d.periods]
      .sort((a, b) => b.year - a.year || b.month - a.month)
      .map((p) => ({ periodId: p.periodId, month: p.month, year: p.year, openingDate: p.opening, closingDate: p.closing, status: p.status, createdBy: p.createdBy, isCurrent: p === cur }));
  }

  async savePeriod(loginId: string, input: { month: number; year: number; openingDate: string; closingDate: string; status: 'Open' | 'Closed' }): Promise<AdminPeriod[]> {
    return this.exclusive(async () => {
      const d = await this.data(true);
      const admin = this.requireAdmin(d, loginId, true);
      const month = int(input.month);
      const year = int(input.year);
      if (month < 1 || month > 12 || year < 2024 || year > 2100) throw new ApiError(400, 'Invalid month or year.');
      const dateRe = /^\d{4}-\d{2}-\d{2}$/;
      if (!dateRe.test(input.openingDate) || !dateRe.test(input.closingDate) || input.openingDate > input.closingDate) {
        throw new ApiError(400, 'Opening and closing dates are required, and closing must be on/after opening.');
      }
      const periodId = `P-${year}${pad2(month)}`;
      const existing = d.periods.find((p) => p.periodId === periodId);
      const row: Row = {
        'Period ID': periodId, Month: month, Year: year,
        'Opening Date': Math.floor(toExcelSerial(Date.parse(`${input.openingDate}T00:00:00+04:00`))),
        'Closing Date': Math.floor(toExcelSerial(Date.parse(`${input.closingDate}T00:00:00+04:00`))),
        'Period Status': input.status === 'Open' ? 'Open' : 'Closed',
      };
      if (!existing) Object.assign(row, { 'Created By': admin.loginId, 'Created Date': Math.floor(toExcelSerial(this.now())) });
      await this.repo.upsert(T.periods, 'Period ID', [row]);
      await this.data(true);
      await this.audit({ userId: admin.loginId, role: admin.role, action: existing ? 'PERIOD_UPDATE' : 'PERIOD_CREATE', result: 'Success', description: `${periodId} ${row['Period Status']} ${input.openingDate}..${input.closingDate}` });
      return this.listPeriods(loginId);
    });
  }

  async listAdmins(loginId: string): Promise<AdminUserRow[]> {
    const d = await this.data();
    this.requireAdmin(d, loginId, true);
    return d.admins.map((a) => ({ loginId: a.loginId, name: a.name, role: a.role, active: a.active, lastLogin: iso(a.lastLogin) }));
  }

  async saveAdmin(loginId: string, input: { loginId: string; name: string; role: string; active: boolean; password?: string; isNew?: boolean }): Promise<AdminUserRow[]> {
    return this.exclusive(async () => {
      const d = await this.data(true);
      const me = this.requireAdmin(d, loginId, true);
      const id = cleanText(input.loginId, 60).toLowerCase();
      if (!/^[a-z0-9._@-]{3,60}$/.test(id)) throw new ApiError(400, 'Login ID: 3–60 letters, numbers, dot, dash, underscore or @.');
      const existing = d.admins.find((a) => a.loginId === id);
      if (input.isNew && existing) throw new ApiError(409, 'This login ID already exists.');
      if (!input.isNew && !existing) throw new ApiError(404, 'Admin not found.');
      if (id === me.loginId && (!input.active || input.role !== 'MIS Admin')) throw new ApiError(400, 'You cannot deactivate or downgrade your own account.');
      const row: Row = { 'Login ID': id, Name: cleanText(input.name, 80), Role: input.role === 'MIS Viewer' ? 'MIS Viewer' : 'MIS Admin', Active: input.active ? 'Yes' : 'No' };
      if (input.password) {
        if (String(input.password).length < 10) throw new ApiError(400, 'Password must be at least 10 characters.');
        row['Password Hash'] = await hashSecret(String(input.password), this.pepper);
        await this.store.delete(`lock:admin:${id}`);
      } else if (input.isNew) throw new ApiError(400, 'A password is required for a new admin.');
      if (input.isNew) row['Created Date'] = Math.floor(toExcelSerial(this.now()));
      await this.repo.upsert(T.admins, 'Login ID', [excelSafeRow(row) as Row]);
      await this.data(true);
      await this.audit({ userId: me.loginId, role: me.role, action: input.isNew ? 'ADMIN_CREATE' : 'ADMIN_UPDATE', result: 'Success', description: `${id}${input.password ? ' (password set)' : ''}` });
      return this.listAdmins(loginId);
    });
  }

  async auditLog(loginId: string): Promise<AuditRow[]> {
    const d = await this.data();
    this.requireAdmin(d, loginId);
    let rows: Row[] = [];
    try { rows = await this.repo.readLast(T.audit, 300); } catch { /* show buffered events only */ }
    const buf = (await this.store.get<Row[]>('auditbuf')) ?? [];
    return [...rows, ...buf]
      .map((r) => ({
        eventId: str(r['Event ID']), timestamp: typeof r['Timestamp'] === 'number' ? new Date((r['Timestamp'] - 25569) * 86_400_000 - 4 * HOUR).toISOString() : str(r['Timestamp']),
        userId: str(r['User ID']), userRole: str(r['User Role']), action: str(r['Action']), requestId: str(r['Request ID']),
        result: str(r['Result']), description: str(r['Description']),
      }))
      .reverse();
  }

  // ----- Reports -----

  async report(loginId: string, type: string, month: number, year: number): Promise<{ filename: string; csv: string }> {
    const d = await this.data();
    this.requireAdmin(d, loginId);
    month = int(month);
    year = int(year);
    const tag = `${year}-${pad2(month)}`;
    const headersInMonth = d.headers.filter((h) => h.commit === 'Committed' && h.month === month && h.year === year);
    const effective = headersInMonth.filter((h) => !VOID_STATUSES.has(h.status));
    const fulfilable = effective.filter((h) =>
      h.status !== 'Rejected' && (d.settings.verificationMode === 'ReportingOnly' || h.verification !== 'Requires Verification' || h.status === 'Approved'));
    const aed = (f: number) => toAed(f);
    let cols: string[] = [];
    let rows: (string | number)[][] = [];

    const groupLines = (reqs: HeaderRec[], key: (l: LineRec) => string, label: string[]) => {
      const ids = new Set(reqs.map((h) => h.requestId));
      const m = new Map<string, { parts: string[]; qty: number; rrp: number; reqs: Set<string> }>();
      for (const l of d.lines) {
        if (!ids.has(l.requestId)) continue;
        const k = key(l);
        const g = m.get(k) ?? { parts: k.split('\u0001'), qty: 0, rrp: 0, reqs: new Set<string>() };
        g.qty += l.qty; g.rrp += l.lineTotal; g.reqs.add(l.requestId);
        m.set(k, g);
      }
      cols = [...label, 'Requests', 'Total Quantity', 'Total RRP (AED)'];
      rows = [...m.values()].sort((a, b) => b.rrp - a.rrp).map((g) => [...g.parts, g.reqs.size, g.qty, aed(g.rrp)]);
    };

    switch (type) {
      case 'ba':
        cols = ['Request ID', 'BA ID', 'BA Name', 'Retailer', 'Store', 'Allowance (AED)', 'Total Qty', 'Total RRP (AED)', 'Unused (AED)', 'Excess (AED)', 'Submission Date', 'Verification Status', 'Request Status', 'BA Remarks', 'MIS Remarks'];
        rows = headersInMonth.map((h) => [h.requestId, h.baId, h.baName, h.retailer, h.store, aed(h.allowance), h.totalQty, aed(h.totalRrp), aed(h.unused), aed(h.excess), dubaiDate(h.submittedAt), h.verification, h.status, h.baRemarks, h.misRemarks]);
        break;
      case 'pending': {
        const done = new Set(effective.map((h) => h.baId));
        cols = ['BA ID', 'BA Name', 'Mobile Number', 'Retailer', 'Store'];
        rows = d.bas.filter((b) => b.active && !done.has(b.baId)).map((b) => [b.baId, b.name, b.mobile || b.mobileRaw, b.retailer, b.store]);
        break;
      }
      case 'sku': {
        const ids = new Set(fulfilable.map((h) => h.requestId));
        const m = new Map<string, { sku: string; name: string; brand: string; unit: number; qty: number; rrp: number }>();
        for (const l of d.lines) {
          if (!ids.has(l.requestId)) continue;
          const g = m.get(l.sku) ?? { sku: l.sku, name: l.name, brand: l.brand, unit: l.unitRrp, qty: 0, rrp: 0 };
          g.qty += l.qty; g.rrp += l.lineTotal;
          m.set(l.sku, g);
        }
        cols = ['SKU Code', 'Product Name', 'Brand', 'Total Requested Quantity', 'Unit RRP (AED)', 'Total RRP (AED)'];
        rows = [...m.values()].sort((a, b) => a.brand.localeCompare(b.brand) || a.sku.localeCompare(b.sku)).map((g) => [g.sku, g.name, g.brand, g.qty, aed(g.unit), aed(g.rrp)]);
        break;
      }
      case 'retailer': groupLines(effective, (l) => l.retailer, ['Retailer']); break;
      case 'store': groupLines(effective, (l) => `${l.retailer}\u0001${l.store}`, ['Retailer', 'Store']); break;
      case 'brand': groupLines(effective, (l) => l.brand, ['Brand']); break;
      case 'verification':
        cols = ['Request ID', 'BA Name', 'Retailer', 'Store', 'Allowance (AED)', 'Total RRP (AED)', 'Excess (AED)', 'Request Status', 'BA Remarks', 'MIS Remarks', 'Verified By', 'Verified Date'];
        rows = headersInMonth.filter((h) => h.verification === 'Requires Verification')
          .map((h) => [h.requestId, h.baName, h.retailer, h.store, aed(h.allowance), aed(h.totalRrp), aed(h.excess), h.status, h.baRemarks, h.misRemarks, h.verifiedBy, h.verifiedDate ? dubaiDate(h.verifiedDate) : '']);
        break;
      default:
        throw new ApiError(404, 'Unknown report.');
    }
    const esc = (v: string | number) => {
      if (typeof v === 'number') return String(v);
      const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = '\uFEFF' + [cols, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
    await this.audit({ userId: loginId, role: 'Admin', action: 'REPORT_EXPORT', result: 'Success', description: `${type} ${tag}` });
    return { filename: `MyFOC-${type}-${tag}.csv`, csv };
  }

  // ----- Data integrity (Flow 09 equivalent) -----

  private integrity(d: Snapshot): IntegrityIssue[] {
    const issues: IntegrityIssue[] = [];
    const now = this.now();
    const seen = new Map<string, number>();
    for (const h of d.headers) seen.set(h.requestId, (seen.get(h.requestId) ?? 0) + 1);
    for (const [id, n] of seen) if (n > 1) issues.push({ severity: 'error', code: 'DUPLICATE_ID', message: `Request ID appears ${n} times in FOC_Requests.`, requestId: id });

    const monthly = new Map<string, string[]>();
    for (const h of d.headers) {
      if (h.commit !== 'Committed' || VOID_STATUSES.has(h.status) || h.status === 'Rejected') continue;
      const k = `${h.baId}|${h.year}|${h.month}`;
      monthly.set(k, [...(monthly.get(k) ?? []), h.requestId]);
    }
    if (!d.settings.allowDuplicates) {
      for (const [k, ids] of monthly) if (ids.length > 1) issues.push({ severity: 'warning', code: 'DUPLICATE_MONTHLY', message: `${k.split('|')[0]} has ${ids.length} active requests for ${k.split('|')[2]}/${k.split('|')[1]}: ${ids.join(', ')}` });
    }

    const byReq = new Map<string, LineRec[]>();
    for (const l of d.lines) byReq.set(l.requestId, [...(byReq.get(l.requestId) ?? []), l]);
    for (const h of d.headers) {
      const ls = byReq.get(h.requestId) ?? [];
      if (h.commit === 'Pending' && now - h.submittedAt > 10 * MIN) issues.push({ severity: 'error', code: 'INCOMPLETE', message: 'Submission stuck in Pending state (partial write). Review and delete or complete it.', requestId: h.requestId });
      if (h.commit === 'Committed') {
        if (!ls.length) issues.push({ severity: 'error', code: 'MISSING_LINES', message: 'Request header has no product lines.', requestId: h.requestId });
        const sum = ls.reduce((a, l) => a + l.lineTotal, 0);
        if (ls.length && sum !== h.totalRrp) issues.push({ severity: 'error', code: 'TOTAL_MISMATCH', message: `Header total AED ${fmtAed(h.totalRrp)} ≠ lines AED ${fmtAed(sum)}.`, requestId: h.requestId });
        if (ls.length && h.lineCount && ls.length !== h.lineCount) issues.push({ severity: 'warning', code: 'LINE_COUNT', message: `Header says ${h.lineCount} lines, found ${ls.length}.`, requestId: h.requestId });
      }
    }
    const headerIds = new Set(d.headers.map((h) => h.requestId));
    const orphan = new Set(d.lines.filter((l) => !headerIds.has(l.requestId)).map((l) => l.requestId));
    for (const id of orphan) issues.push({ severity: 'warning', code: 'ORPHAN_LINES', message: 'Product lines without a request header.', requestId: id });
    const badSku = new Set(d.lines.filter((l) => !d.productBySku.has(l.sku.toUpperCase())).map((l) => l.sku));
    if (badSku.size) issues.push({ severity: 'warning', code: 'INVALID_SKU', message: `Lines reference SKUs not in ProductMaster: ${[...badSku].slice(0, 10).join(', ')}` });

    const mobiles = new Map<string, number>();
    for (const b of d.bas) if (b.mobile) mobiles.set(b.mobile, (mobiles.get(b.mobile) ?? 0) + 1);
    for (const [m, n] of mobiles) if (n > 1) issues.push({ severity: 'error', code: 'DUPLICATE_MOBILE', message: `Mobile ${maskMobile(m)} is used by ${n} BAs – they cannot log in until fixed.` });
    const badMobiles = d.bas.filter((b) => b.active && !b.mobile).length;
    if (badMobiles) issues.push({ severity: 'warning', code: 'INVALID_MOBILE', message: `${badMobiles} active BA(s) have an invalid mobile number.` });
    const noPin = d.bas.filter((b) => b.active && !b.pinHash).length;
    if (noPin) issues.push({ severity: 'warning', code: 'NO_PIN', message: `${noPin} active BA(s) have no PIN set – use Reset PIN.` });
    const skuSeen = new Map<string, number>();
    for (const p of d.products) skuSeen.set(p.sku.toUpperCase(), (skuSeen.get(p.sku.toUpperCase()) ?? 0) + 1);
    const dupSku = [...skuSeen].filter(([, n]) => n > 1).map(([s]) => s);
    if (dupSku.length) issues.push({ severity: 'error', code: 'DUPLICATE_SKU', message: `Duplicate SKU codes in ProductMaster: ${dupSku.slice(0, 10).join(', ')}` });
    if (!this.currentPeriod(d)) issues.push({ severity: 'warning', code: 'NO_OPEN_PERIOD', message: 'No submission period is open today. BAs cannot submit.' });
    return issues;
  }

  /** Scheduled maintenance: flush audit log, sweep sessions. */
  async maintenance(): Promise<void> {
    await this.flushAudit();
    await this.sweepSessions();
  }

  /** For the dashboard's "last updated" line in time-zone-neutral form. */
  nowInfo() {
    return { date: this.today(), time: dubaiTime(this.now()) };
  }
}

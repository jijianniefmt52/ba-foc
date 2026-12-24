import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  b64url, evaluateBasket, excelSafe, fromB64url, handle, hashSecret, hmacSha256, makeToken, normalizeMobile, pbkdf2,
  readToken, sha256, toFils, utf8, verifySecret, type Config, type Req,
} from '../powerautomate/src/core';
import { demoTables, MemoryTables } from '../powerautomate/src/memory';

// Test fixture tolerance – deliberately NOT the production value.
const TEST_TOLERANCE = '10'; // AED → internal max 160 in these tests
const NOW = Date.UTC(2027, 0, 5, 8); // 5 Jan 2027 12:00 Dubai
let clock = NOW;
let seq = 0;
const cfg = (): Config => ({ pepper: 'test-pepper', sessionSecret: 'test-session-secret', now: clock, random: Math.random });
let db: MemoryTables;
const call = (req: Req) => handle(req, db, cfg()) as Record<string, any>;
const L = (...a: (string | [string, number])[]) => a.map((x) => (typeof x === 'string' ? { sku: x, qty: 1 } : { sku: x[0], qty: x[1] }));
const key = () => `test-key-${++seq}-abcdef`;

async function loginAs(mobile = '0501234567', pin = '123456') {
  const r = call({ action: 'login', mobile, pin });
  if (!r.ok) throw new Error(r.error);
  return r.token as string;
}

beforeEach(() => {
  clock = NOW;
  db = new MemoryTables(demoTables(NOW, TEST_TOLERANCE));
});

describe('crypto (pure TypeScript, used inside the Office Script)', () => {
  it('SHA-256 matches Node', () => {
    for (const s of ['', 'abc', 'x'.repeat(55), 'y'.repeat(64), 'ﺍﻟﻌﺮﺑﻴﺔ ✓ 🙂'.repeat(9)]) {
      expect(Buffer.from(sha256(utf8(s))).toString('hex')).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });
  it('HMAC and PBKDF2 match Node', () => {
    expect(Buffer.from(hmacSha256(utf8('key'), utf8('msg'))).toString('hex')).toBe(createHmac('sha256', 'key').update('msg').digest('hex'));
    const salt = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(Buffer.from(pbkdf2(utf8('pw'), salt, 1000)).toString('hex')).toBe(pbkdf2Sync('pw', Buffer.from(salt), 1000, 32, 'sha256').toString('hex'));
  });
  it('base64url round-trips', () => {
    const bytes = [0, 1, 2, 250, 251, 252, 253, 254, 255, 9];
    expect(b64url(bytes)).toBe(Buffer.from(bytes).toString('base64url'));
    expect(fromB64url(b64url(bytes))).toEqual(bytes);
  });
  it('hashes and verifies PINs with the pepper', () => {
    const h = hashSecret('123456', cfg(), 1000);
    expect(verifySecret('123456', h, cfg())).toBe(true);
    expect(verifySecret('654321', h, cfg())).toBe(false);
    expect(verifySecret('123456', h, { ...cfg(), pepper: 'other' })).toBe(false);
  });
  it('session tokens are signed and expire', () => {
    const t = makeToken('BA0001', cfg());
    expect(readToken(t, cfg())).toBe('BA0001');
    expect(readToken(t.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), cfg())).toBeNull();
    expect(readToken(t, { ...cfg(), now: NOW + 9 * 3600_000 })).toBeNull();
    expect(readToken(t, { ...cfg(), sessionSecret: 'x' })).toBeNull();
  });
});

describe('rule table from the specification', () => {
  const A = 15000, TOL = 700;
  it.each([
    [0, 'EMPTY', false], [12000, 'BELOW', true], [14999, 'BELOW', true], [15000, 'READY', true],
    [15001, 'OVER_REVIEW', true], [A + TOL, 'OVER_REVIEW', true], [A + TOL + 1, 'OVER_BLOCK', false],
  ])('%i fils → %s', (total, status, can) => {
    const r = evaluateBasket(total as number, A, TOL);
    expect(r.status).toBe(status);
    expect(r.canSubmit).toBe(can);
  });
  it('money and mobiles', () => {
    expect(toFils(149.99)).toBe(14999);
    expect(normalizeMobile('+971 50 123 4567')).toBe('971501234567');
    expect(normalizeMobile('0411234567')).toBeNull();
    expect(excelSafe('=cmd')).toBe("'=cmd");
  });
});

describe('login', () => {
  it('hashes "Set PIN", clears it and assigns missing BA IDs', async () => {
    const token = await loginAs();
    expect(token).toBeTruthy();
    const bas = db.db.BA_Master;
    expect(bas.every((b) => b['Set PIN'] === '')).toBe(true);
    expect(String(bas[0]['PIN Hash'])).toMatch(/^pbkdf2\$/);
    expect(bas[2]['BA ID']).toBe('BA0005');
  });
  it('returns profile and active products only', () => {
    const r = call({ action: 'login', mobile: '050 123 4567', pin: '123456' });
    expect(r.me.ba.name).toBe('Aisha Demo');
    expect(r.me.allowance).toBe(15000);
    expect(r.products.find((p: { sku: string }) => p.sku === 'DEMO-OLD01')).toBeUndefined();
    expect(JSON.stringify(r).toLowerCase()).not.toContain('tolerance');
  });
  it('generic error for wrong PIN, inactive BA and unknown mobile', () => {
    for (const [m, p] of [['0501234567', '999999'], ['0564445566', '123456'], ['0509999999', '123456']]) {
      expect(call({ action: 'login', mobile: m, pin: p })).toEqual({ ok: false, error: 'Mobile number or PIN is incorrect.' });
    }
  });
  it('locks after 5 failures for 15 minutes', () => {
    for (let i = 0; i < 5; i++) call({ action: 'login', mobile: '0501234567', pin: '000000' });
    expect(call({ action: 'login', mobile: '0501234567', pin: '123456' }).ok).toBe(false);
    clock += 16 * 60_000;
    expect(call({ action: 'login', mobile: '0501234567', pin: '123456' }).ok).toBe(true);
  });
  it('refuses duplicated mobile numbers', () => {
    db.db.BA_Master.push({ ...db.db.BA_Master[0], 'BA ID': 'BA0099' });
    expect(call({ action: 'login', mobile: '0501234567', pin: '123456' }).ok).toBe(false);
  });
  it('rejects tampered or expired sessions', async () => {
    const token = await loginAs();
    expect(call({ action: 'me', token: token + 'x' }).auth).toBe(true);
    clock += 9 * 3600_000;
    expect(call({ action: 'me', token }).auth).toBe(true);
  });
});

describe('validation and submission (fixture internal max = 160)', () => {
  let token = '';
  beforeEach(async () => { token = await loginAs(); });
  const v = (lines: ReturnType<typeof L>) => call({ action: 'validate', token, lines }).validation;

  it('applies every boundary', () => {
    expect(v([]).status).toBe('EMPTY');
    expect(v(L('DEMO-LIP03', 'DEMO-BNZ01', ['DEMO-LIP01', 2])).status).toBe('BELOW'); // 149.99
    expect(v(L('DEMO-BNZ01', 'DEMO-BOC01', 'DEMO-LIP01', 'DEMO-NL01')).status).toBe('READY'); // 150
    expect(v(L('DEMO-MSC01', 'DEMO-BNZ01', 'DEMO-FND01')).status).toBe('OVER_REVIEW'); // 150.01
    expect(v(L('DEMO-BNZ01', 'DEMO-BNZ02', 'DEMO-LIP01', 'DEMO-NL01')).status).toBe('OVER_REVIEW'); // 160
    const blocked = v(L(['DEMO-FND01', 2], 'DEMO-MSC01')); // 160.01
    expect(blocked.status).toBe('OVER_BLOCK');
    expect(blocked.canSubmit).toBe(false);
    expect(Object.keys(blocked).sort()).toEqual(['allowance', 'canSubmit', 'lineErrors', 'lines', 'message', 'remaining', 'status', 'totalQty', 'totalRrp']);
  });

  it('flags inactive products and quantity limits', () => {
    expect(v(L('DEMO-OLD01')).status).toBe('UNAVAILABLE');
    expect(v([{ sku: 'DEMO-SHP01', qty: 4 }]).canSubmit).toBe(false);
  });

  it('saves header and lines with matching totals', () => {
    const r = call({ action: 'submit', token, lines: L('DEMO-BNZ01', 'DEMO-BOC01'), remarks: '=HYPERLINK("x")', idempotencyKey: key() });
    expect(r.ok).toBe(true);
    expect(r.request.requestId).toBe('FOC-202701-000001');
    const h = db.db.FOC_Requests[0];
    expect(h['Commit State']).toBe('Committed');
    expect(h['BA Remarks']).toBe(`'=HYPERLINK("x")`);
    const sum = db.db.tblRequests.reduce((a, l) => a + Number(l['Line Total RRP']), 0);
    expect(sum).toBe(h['Total RRP']);
  });

  it('blocks above the internal limit even if the page is bypassed', () => {
    const r = call({ action: 'submit', token, lines: L(['DEMO-FND01', 2], 'DEMO-MSC01'), idempotencyKey: key() });
    expect(r.ok).toBe(false);
    expect(db.db.FOC_Requests).toHaveLength(0);
  });

  it('over-allowance requests go to review with a neutral BA status', () => {
    const r = call({ action: 'submit', token, lines: L('DEMO-MSC01', 'DEMO-BNZ01', 'DEMO-FND01'), idempotencyKey: key() });
    expect(r.request.status).toBe('Submitted – Under Review');
    expect(db.db.FOC_Requests[0]['Request Status']).toBe('Under Review');
  });

  it('idempotent: the same key twice saves once', () => {
    const k = key();
    const a = call({ action: 'submit', token, lines: L('DEMO-BNZ01'), idempotencyKey: k });
    const b = call({ action: 'submit', token, lines: L('DEMO-BNZ01'), idempotencyKey: k });
    expect(b.request.requestId).toBe(a.request.requestId);
    expect(db.db.FOC_Requests).toHaveLength(1);
  });

  it('one request per month', () => {
    call({ action: 'submit', token, lines: L('DEMO-BNZ01'), idempotencyKey: key() });
    const r = call({ action: 'submit', token, lines: L('DEMO-LIP01'), idempotencyKey: key() });
    expect(r.ok).toBe(false);
    expect(r.validation.message).toMatch(/already submitted/);
  });

  it('recovers from a partial write on retry', () => {
    const k = key();
    db.failAppendsTo = 'tblRequests';
    const fail = call({ action: 'submit', token, lines: L('DEMO-BNZ01'), idempotencyKey: k });
    expect(fail.ok).toBe(false);
    expect(db.db.FOC_Requests[0]['Commit State']).toBe('Pending');
    db.failAppendsTo = null;
    const ok = call({ action: 'submit', token, lines: L('DEMO-BNZ01'), idempotencyKey: k });
    expect(ok.ok).toBe(true);
    expect(db.db.FOC_Requests).toHaveLength(1);
    expect(db.db.FOC_Requests[0]['Commit State']).toBe('Committed');
    expect(db.db.tblRequests).toHaveLength(1);
  });

  it('asks to re-confirm when prices changed', () => {
    const r = call({ action: 'submit', token, lines: L('DEMO-BNZ01'), idempotencyKey: key(), expectedTotal: 5000 });
    expect(r.priceChanged).toBe(true);
  });

  it('closed period blocks submission', () => {
    clock = Date.UTC(2027, 1, 3);
    const t2 = makeToken('BA0001', cfg());
    const r = call({ action: 'submit', token: t2, lines: L('DEMO-BNZ01'), idempotencyKey: key() });
    expect(r.validation.message).toMatch(/closed/);
  });

  it('a BA can only read their own requests', async () => {
    const r = call({ action: 'submit', token, lines: L('DEMO-BNZ01'), idempotencyKey: key() });
    const other = await loginAs('0559876543');
    expect(call({ action: 'request', token: other, requestId: r.request.requestId }).ok).toBe(false);
    expect(call({ action: 'request', token, requestId: r.request.requestId }).request.lines).toHaveLength(1);
    expect(call({ action: 'history', token: other }).requests).toHaveLength(0);
  });

  it('returned requests can be resubmitted', () => {
    const r = call({ action: 'submit', token, lines: L('DEMO-BNZ01'), idempotencyKey: key() });
    db.db.FOC_Requests[0]['Request Status'] = 'Returned for Correction';
    const again = call({ action: 'submit', token, lines: L('DEMO-BOC01'), idempotencyKey: key() });
    expect(again.ok).toBe(true);
    expect(again.request.requestId).not.toBe(r.request.requestId);
  });

  it('audit log never contains PINs', () => {
    call({ action: 'login', mobile: '0501234567', pin: '999999' });
    expect(JSON.stringify(db.db.Audit_Log)).not.toMatch(/999999|123456/);
    expect(db.db.Audit_Log.map((a) => a['Action'])).toContain('LOGIN_FAILED');
  });
});

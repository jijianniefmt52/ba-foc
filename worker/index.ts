// MyFOC Worker entry: /api/* routes. Static app files are served by Cloudflare assets directly.
import { z } from 'zod';
import type { Env } from './env';
import type { HubResult } from './hub';

export { Hub } from './hub';

const BA_COOKIE = '__Host-myfoc';
const ADMIN_COOKIE = '__Host-myfoc-adm';
const MAX_BODY = 64 * 1024;

const SECURITY_HEADERS: Record<string, string> = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...SECURITY_HEADERS, ...extra } });
}

const err = (status: number, error: string) => json({ error }, status);

function getCookie(req: Request, name: string): string {
  const header = req.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return '';
}

const setCookie = (name: string, value: string, maxAge: number) =>
  `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

function hubOf(env: Env) {
  return env.HUB.get(env.HUB.idFromName('global'));
}

async function call(env: Env, method: string, ...args: unknown[]): Promise<HubResult> {
  return (await hubOf(env).call(method, args)) as HubResult;
}

function fromHub(r: HubResult): Response {
  return r.ok ? json(r.data) : err(r.status, r.error);
}

async function readJson<T>(req: Request, schema: z.ZodType<T>): Promise<T | Response> {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > MAX_BODY) return err(413, 'Request too large.');
  const text = await req.text();
  if (text.length > MAX_BODY) return err(413, 'Request too large.');
  let body: unknown;
  try { body = text ? JSON.parse(text) : {}; } catch { return err(400, 'Invalid request.'); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return err(400, 'Invalid request.');
  return parsed.data;
}

// ---------- schemas ----------
const Lines = z.array(z.object({ sku: z.string().min(1).max(40), qty: z.number().int().min(0).max(1000) })).max(100);
const LoginBody = z.object({ mobile: z.string().max(30), pin: z.string().max(12) });
const AdminLoginBody = z.object({ loginId: z.string().max(80), password: z.string().max(200) });
const ValidateBody = z.object({ lines: Lines });
const SubmitBody = z.object({ lines: Lines, remarks: z.string().max(1000).optional(), idempotencyKey: z.string().min(8).max(64), expectedTotal: z.number().int().optional() });
const ActionBody = z.object({ action: z.enum(['approve', 'reject', 'return', 'reopen']), remarks: z.string().max(1000).default('') });
const BABody = z.object({
  baId: z.string().max(20).optional(), mobile: z.string().max(30), name: z.string().max(120), retailer: z.string().max(120),
  store: z.string().max(120), active: z.boolean(), allowance: z.number().nullable(),
});
const ProductBody = z.object({
  sku: z.string().max(40), name: z.string().max(200).optional(), brand: z.string().max(80).optional(), rrp: z.number().optional(),
  barcode: z.string().max(20).optional(), active: z.boolean().optional(), isNew: z.boolean().optional(),
});
const SettingsBody = z.object({ rows: z.array(z.object({ setting: z.string().max(80), value: z.string().max(80) })).max(50) });
const PeriodBody = z.object({ month: z.number().int(), year: z.number().int(), openingDate: z.string().max(10), closingDate: z.string().max(10), status: z.enum(['Open', 'Closed']) });
const AdminUserBody = z.object({ loginId: z.string().max(60), name: z.string().max(120), role: z.enum(['MIS Admin', 'MIS Viewer']), active: z.boolean(), password: z.string().max(200).optional(), isNew: z.boolean().optional() });

// ---------- router ----------

async function handle(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '');
  const method = req.method.toUpperCase();
  const ip = req.headers.get('cf-connecting-ip') ?? 'local';

  // CSRF: state-changing requests must carry our custom header and come from this origin.
  if (method !== 'GET' && method !== 'HEAD') {
    if (req.headers.get('x-myfoc') !== '1') return err(403, 'Forbidden.');
    const origin = req.headers.get('origin');
    if (origin && new URL(origin).host !== url.host) return err(403, 'Forbidden.');
  }

  // ----- BA auth -----
  if (path === '/api/auth/login' && method === 'POST') {
    const b = await readJson(req, LoginBody);
    if (b instanceof Response) return b;
    const r = await call(env, 'login', b.mobile, b.pin, ip);
    if (!r.ok) return fromHub(r);
    const res = r.data as { ok: boolean; sid?: string; maxAge?: number; error?: string };
    if (!res.ok) return err(401, res.error ?? 'Login failed.');
    return json({ ok: true }, 200, { 'set-cookie': setCookie(BA_COOKIE, res.sid!, res.maxAge!) });
  }
  if (path === '/api/auth/logout' && method === 'POST') {
    await call(env, 'logout', getCookie(req, BA_COOKIE));
    return json({ ok: true }, 200, { 'set-cookie': setCookie(BA_COOKIE, '', 0) });
  }

  // ----- Admin auth -----
  if (path === '/api/admin/login' && method === 'POST') {
    const b = await readJson(req, AdminLoginBody);
    if (b instanceof Response) return b;
    const r = await call(env, 'adminLogin', b.loginId, b.password, ip);
    if (!r.ok) return fromHub(r);
    const res = r.data as { ok: boolean; sid?: string; maxAge?: number; error?: string };
    if (!res.ok) return err(401, res.error ?? 'Login failed.');
    return json({ ok: true }, 200, { 'set-cookie': setCookie(ADMIN_COOKIE, res.sid!, res.maxAge!) });
  }
  if (path === '/api/admin/logout' && method === 'POST') {
    await call(env, 'logout', getCookie(req, ADMIN_COOKIE));
    return json({ ok: true }, 200, { 'set-cookie': setCookie(ADMIN_COOKIE, '', 0) });
  }

  // ----- Admin routes -----
  if (path.startsWith('/api/admin/')) {
    const s = await call(env, 'getSession', getCookie(req, ADMIN_COOKIE), 'admin');
    if (!s.ok) return fromHub(s);
    if (!s.data) return err(401, 'Please log in.');
    const admin = (s.data as { sub: string }).sub;
    const sub = path.slice('/api/admin'.length);
    const q = Object.fromEntries(url.searchParams);
    const num = (k: string) => (q[k] ? Number(q[k]) : undefined);
    let m: RegExpMatchArray | null;

    if (sub === '/me' && method === 'GET') return fromHub(await call(env, 'adminMe', admin));
    if (sub === '/reload' && method === 'POST') return fromHub(await call(env, 'reload', admin));
    if (sub === '/dashboard' && method === 'GET') return fromHub(await call(env, 'dashboard', admin, { ...q, month: num('month'), year: num('year') }));
    if (sub === '/requests' && method === 'GET') return fromHub(await call(env, 'requests', admin, { ...q, month: num('month'), year: num('year') }));
    if ((m = sub.match(/^\/requests\/([A-Za-z0-9-]{1,40})$/)) && method === 'GET') return fromHub(await call(env, 'adminRequest', admin, m[1]));
    if ((m = sub.match(/^\/requests\/([A-Za-z0-9-]{1,40})\/action$/)) && method === 'POST') {
      const b = await readJson(req, ActionBody);
      if (b instanceof Response) return b;
      return fromHub(await call(env, 'verify', admin, m[1], b.action, b.remarks));
    }
    if (sub === '/bas' && method === 'GET') return fromHub(await call(env, 'listBAs', admin));
    if (sub === '/bas' && method === 'POST') {
      const b = await readJson(req, BABody);
      if (b instanceof Response) return b;
      return fromHub(await call(env, 'saveBA', admin, b));
    }
    if ((m = sub.match(/^\/bas\/([A-Za-z0-9-]{1,20})\/reset-pin$/)) && method === 'POST') return fromHub(await call(env, 'resetPin', admin, m[1]));
    if (sub === '/products' && method === 'GET') return fromHub(await call(env, 'listProducts', admin));
    if (sub === '/products' && method === 'POST') {
      const b = await readJson(req, ProductBody);
      if (b instanceof Response) return b;
      return fromHub(await call(env, 'saveProduct', admin, b));
    }
    if (sub === '/settings' && method === 'GET') return fromHub(await call(env, 'getSettings', admin));
    if (sub === '/settings' && method === 'PUT') {
      const b = await readJson(req, SettingsBody);
      if (b instanceof Response) return b;
      return fromHub(await call(env, 'saveSettings', admin, b.rows));
    }
    if (sub === '/periods' && method === 'GET') return fromHub(await call(env, 'listPeriods', admin));
    if (sub === '/periods' && method === 'POST') {
      const b = await readJson(req, PeriodBody);
      if (b instanceof Response) return b;
      return fromHub(await call(env, 'savePeriod', admin, b));
    }
    if (sub === '/admins' && method === 'GET') return fromHub(await call(env, 'listAdmins', admin));
    if (sub === '/admins' && method === 'POST') {
      const b = await readJson(req, AdminUserBody);
      if (b instanceof Response) return b;
      return fromHub(await call(env, 'saveAdmin', admin, b));
    }
    if (sub === '/audit' && method === 'GET') return fromHub(await call(env, 'auditLog', admin));
    if ((m = sub.match(/^\/reports\/([a-z]{2,20})$/)) && method === 'GET') {
      const r = await call(env, 'report', admin, m[1], num('month'), num('year'));
      if (!r.ok) return fromHub(r);
      const { filename, csv } = r.data as { filename: string; csv: string };
      return new Response(csv, { headers: { ...SECURITY_HEADERS, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${filename}"` } });
    }
    return err(404, 'Not found.');
  }

  // ----- BA routes -----
  if (path.startsWith('/api/')) {
    const s = await call(env, 'getSession', getCookie(req, BA_COOKIE), 'ba');
    if (!s.ok) return fromHub(s);
    if (!s.data) return err(401, 'Please log in.');
    const baId = (s.data as { sub: string }).sub;
    let m: RegExpMatchArray | null;

    if (path === '/api/me' && method === 'GET') return fromHub(await call(env, 'me', baId));
    if (path === '/api/products' && method === 'GET') return fromHub(await call(env, 'catalogue', baId));
    if (path === '/api/basket/validate' && method === 'POST') {
      const b = await readJson(req, ValidateBody);
      if (b instanceof Response) return b;
      return fromHub(await call(env, 'validate', baId, b.lines));
    }
    if (path === '/api/requests' && method === 'POST') {
      const b = await readJson(req, SubmitBody);
      if (b instanceof Response) return b;
      return fromHub(await call(env, 'submit', baId, b, ip));
    }
    if (path === '/api/requests' && method === 'GET') return fromHub(await call(env, 'history', baId));
    if ((m = path.match(/^\/api\/requests\/([A-Za-z0-9-]{1,40})$/)) && method === 'GET') return fromHub(await call(env, 'requestDetail', baId, m[1]));
  }

  return err(404, 'Not found.');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return err(404, 'Not found.');
    try {
      return await handle(req, env, url);
    } catch (e) {
      console.error('Unhandled', e);
      return err(500, 'Something went wrong. Please try again.');
    }
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(call(env, 'maintenance'));
  },
} satisfies ExportedHandler<Env>;

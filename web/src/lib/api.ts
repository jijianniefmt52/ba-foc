// Calls the Power Automate flow "MyFOC API". The flow runs the Office Script in the Excel workbook,
// which holds all business rules (including the confidential limit) – nothing secret is in this app.
//
// The request is sent as text/plain with no custom headers, so the browser does not need a CORS
// pre-flight; the flow's Response action returns Access-Control-Allow-Origin.

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const FLOW_URL = (import.meta.env.VITE_FLOW_URL as string | undefined)?.trim() ?? '';
export const DEMO_MODE = !FLOW_URL && import.meta.env.DEV;
const TOKEN_KEY = 'myfoc.token';

export const session = {
  get: () => sessionStorage.getItem(TOKEN_KEY) ?? '',
  set: (t: string) => sessionStorage.setItem(TOKEN_KEY, t),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

type FlowResult = { ok: boolean; error?: string; auth?: boolean } & Record<string, unknown>;

async function send(body: Record<string, unknown>): Promise<FlowResult> {
  if (DEMO_MODE) {
    const demo = await import('./demo');
    await new Promise((r) => setTimeout(r, 350));
    return demo.demoCall(body) as FlowResult;
  }
  if (!FLOW_URL) throw new ApiError(500, 'The app is not configured (flow URL missing).');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 110_000);
  try {
    const res = await fetch(FLOW_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
      credentials: 'omit',
      cache: 'no-store',
    });
    if (res.status === 429) throw new ApiError(429, 'The service is busy. Please wait a moment and try again.');
    if (!res.ok) throw new ApiError(res.status, 'The FOC service is temporarily unavailable. Please try again shortly.');
    const text = await res.text();
    const parsed = JSON.parse(text);
    return (typeof parsed === 'string' ? JSON.parse(parsed) : parsed) as FlowResult;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Call an action. Network failures are retried (safe: submissions are idempotent).
 * Returns the raw result; `ok:false` results with business data (validation) are returned, not thrown.
 */
export async function flow<T extends FlowResult>(action: string, payload: Record<string, unknown> = {}, retries = 2): Promise<T> {
  const body = { action, token: session.get(), ...payload };
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await send(body);
      if (r.auth) {
        session.clear();
        window.dispatchEvent(new Event('myfoc:unauthorized'));
        throw new ApiError(401, r.error ?? 'Please log in again.');
      }
      return r as T;
    } catch (e) {
      if (e instanceof ApiError && e.status < 500 && e.status !== 429) throw e;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      if (e instanceof ApiError) throw e;
      throw new ApiError(0, 'No connection to the FOC service. Please check your internet and try again.');
    }
  }
}

/** Like flow() but throws when ok is false. */
export async function flowOk<T extends object>(action: string, payload: Record<string, unknown> = {}): Promise<T & FlowResult> {
  const r = await flow<T & FlowResult>(action, payload);
  if (!r.ok) throw new ApiError(400, r.error ?? 'Something went wrong. Please try again.');
  return r;
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

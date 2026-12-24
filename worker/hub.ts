// Single Durable Object instance that owns the cached Excel snapshot, sessions, rate limits,
// request-ID sequence, idempotency journal and the serialised write queue.
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { MemoryRepository } from './data/memory';
import { PowerAutomateRepository } from './data/powerautomate';
import type { Repository } from './data/repo';
import { RepositoryError } from './data/repo';
import { buildSeed } from './data/seed';
import { ApiError, FocService, type Store } from './service';

export type HubResult = { ok: true; data: unknown } | { ok: false; status: number; error: string };

const METHODS = new Set([
  'login', 'logout', 'getSession', 'me', 'catalogue', 'validate', 'submit', 'history', 'requestDetail',
  'adminLogin', 'adminMe', 'reload', 'dashboard', 'requests', 'adminRequest', 'verify', 'listBAs', 'saveBA',
  'resetPin', 'listProducts', 'saveProduct', 'getSettings', 'saveSettings', 'listPeriods', 'savePeriod',
  'listAdmins', 'saveAdmin', 'auditLog', 'report', 'maintenance',
]);

class UnconfiguredRepository implements Repository {
  constructor(private readonly reason: string) {}
  private fail(): never { throw new RepositoryError(this.reason, false); }
  readAll() { return this.fail(); }
  readLast() { return this.fail(); }
  submit() { return this.fail(); }
  upsert() { return this.fail(); }
  append() { return this.fail(); }
}

export class Hub extends DurableObject<Env> {
  private readonly svc: FocService;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    let repo: Repository;
    if (env.DATA_SOURCE === 'memory') {
      repo = new MemoryRepository(() => buildSeed(env.PIN_PEPPER), ctx.storage);
    } else {
      try {
        repo = new PowerAutomateRepository({ url: env.PA_FLOW_URL ?? '', key: env.PA_FLOW_KEY ?? '' });
      } catch (e) {
        repo = new UnconfiguredRepository((e as Error).message);
      }
    }
    this.svc = new FocService(repo, ctx.storage as unknown as Store, env.PIN_PEPPER ?? '');
  }

  async call(method: string, args: unknown[]): Promise<HubResult> {
    if (!METHODS.has(method)) return { ok: false, status: 404, error: 'Not found.' };
    try {
      const fn = (this.svc as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method];
      const data = await fn.apply(this.svc, args);
      await this.scheduleFlush();
      return { ok: true, data: data ?? null };
    } catch (e) {
      await this.scheduleFlush().catch(() => undefined);
      if (e instanceof ApiError) return { ok: false, status: e.status, error: e.message };
      console.error('MyFOC error', method, e);
      return { ok: false, status: 500, error: 'Something went wrong. Please try again.' };
    }
  }

  private async scheduleFlush() {
    if (await this.svc.hasPendingAudit()) {
      if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 30_000);
    }
  }

  async alarm() {
    await this.svc.maintenance();
    if (await this.svc.hasPendingAudit()) await this.ctx.storage.setAlarm(Date.now() + 60_000);
  }
}

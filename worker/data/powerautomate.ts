// Production repository: calls ONE Power Automate flow ("MyFOC API") that runs the Office Script
// `MyFOC` against BA FOC Request.xlsx. The flow URL and key are Worker secrets — never in the browser.
import type { Repository } from './repo';
import { RepositoryError } from './repo';
import type { RawTables, Row } from './tables';

interface FlowConfig {
  url: string;
  key: string;
  timeoutMs?: number;
}

export class PowerAutomateRepository implements Repository {
  constructor(private readonly cfg: FlowConfig) {
    if (!cfg.url || !cfg.key) throw new RepositoryError('Power Automate flow is not configured (PA_FLOW_URL / PA_FLOW_KEY).', false);
  }

  private async call<T>(payload: Record<string, unknown>, attempts = 3): Promise<T> {
    let lastError: unknown;
    for (let i = 0; i < attempts; i++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 90_000);
      try {
        const res = await fetch(this.cfg.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-myfoc-key': this.cfg.key },
          body: JSON.stringify(payload),
          signal: ctrl.signal,
        });
        const text = await res.text();
        if (res.status === 429 || res.status >= 500) {
          const wait = Number(res.headers.get('retry-after')) || 2 ** i;
          lastError = new RepositoryError(`Flow returned ${res.status}`);
          await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
          continue;
        }
        if (!res.ok) throw new RepositoryError(`Flow returned ${res.status}: ${text.slice(0, 200)}`, false);
        const body = text ? JSON.parse(text) : {};
        const parsed = typeof body === 'string' ? JSON.parse(body) : body; // Run script may return a JSON string
        if (parsed && parsed.ok === false) throw new RepositoryError(`Script error: ${parsed.error ?? 'unknown'}`, false);
        return parsed as T;
      } catch (e) {
        lastError = e;
        if (e instanceof RepositoryError && !e.retryable) throw e;
        if (i < attempts - 1) await new Promise((r) => setTimeout(r, 2 ** i * 1000));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError instanceof Error ? lastError : new RepositoryError('Flow call failed');
  }

  async readAll(tables: readonly string[]): Promise<RawTables> {
    const r = await this.call<{ tables: RawTables }>({ action: 'readAll', tables });
    return r.tables ?? {};
  }

  async readLast(table: string, count: number): Promise<Row[]> {
    const r = await this.call<{ rows: Row[] }>({ action: 'readLast', table, count });
    return r.rows ?? [];
  }

  async submit(header: Row, lines: Row[]): Promise<void> {
    // Safe to retry: the script is idempotent on Request ID.
    await this.call({ action: 'submit', header, lines });
  }

  async upsert(table: string, keyColumn: string, rows: Row[]): Promise<void> {
    await this.call({ action: 'upsert', table, keyColumn, rows });
  }

  async append(table: string, rows: Row[]): Promise<void> {
    await this.call({ action: 'append', table, rows }, 2);
  }
}

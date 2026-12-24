// In-memory repository for local development and tests. Persists to Durable Object storage when given.
import type { Repository } from './repo';
import { str, type RawTables, type Row } from './tables';

export interface KVStore {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
}

export class MemoryRepository implements Repository {
  private db: RawTables | null = null;
  /** Test hook: make the next N write calls fail. */
  failNextWrites = 0;

  constructor(private readonly seed: () => Promise<RawTables>, private readonly store?: KVStore) {}

  private async load(): Promise<RawTables> {
    if (this.db) return this.db;
    const saved = this.store ? await this.store.get<RawTables>('memdb') : undefined;
    this.db = saved ?? (await this.seed());
    if (!saved) await this.persist();
    return this.db;
  }

  private async persist() {
    if (this.store && this.db) await this.store.put('memdb', this.db);
  }

  private maybeFail() {
    if (this.failNextWrites > 0) {
      this.failNextWrites--;
      throw new Error('Simulated Excel write failure');
    }
  }

  async readAll(tables: readonly string[]): Promise<RawTables> {
    const db = await this.load();
    const out: RawTables = {};
    for (const t of tables) out[t] = structuredClone(db[t] ?? []);
    return out;
  }

  async readLast(table: string, count: number): Promise<Row[]> {
    const db = await this.load();
    return structuredClone((db[table] ?? []).slice(-count));
  }

  async submit(header: Row, lines: Row[]): Promise<void> {
    const db = await this.load();
    this.maybeFail();
    const id = str(header['Request ID']);
    db.FOC_Requests ??= [];
    db.tblRequests ??= [];
    const existing = db.FOC_Requests.find((r) => str(r['Request ID']) === id);
    if (existing && str(existing['Commit State']) === 'Committed') return;
    db.FOC_Requests = db.FOC_Requests.filter((r) => str(r['Request ID']) !== id);
    db.tblRequests = db.tblRequests.filter((r) => str(r['Request ID']) !== id);
    db.FOC_Requests.push({ ...header, 'Commit State': 'Pending' });
    db.tblRequests.push(...lines.map((l) => ({ ...l })));
    const h = db.FOC_Requests.find((r) => str(r['Request ID']) === id)!;
    h['Commit State'] = 'Committed';
    await this.persist();
  }

  async upsert(table: string, keyColumn: string, rows: Row[]): Promise<void> {
    const db = await this.load();
    this.maybeFail();
    db[table] ??= [];
    for (const row of rows) {
      const key = str(row[keyColumn]);
      const found = db[table].find((r) => str(r[keyColumn]).toLowerCase() === key.toLowerCase());
      if (found) Object.assign(found, row);
      else db[table].push({ ...row });
    }
    await this.persist();
  }

  async append(table: string, rows: Row[]): Promise<void> {
    const db = await this.load();
    this.maybeFail();
    (db[table] ??= []).push(...rows.map((r) => ({ ...r })));
    await this.persist();
  }
}

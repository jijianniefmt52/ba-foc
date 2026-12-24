import type { RawTables, Row } from './tables';

/**
 * Storage abstraction. Production uses Power Automate + Office Script against the Excel workbook;
 * local development and tests use an in-memory copy seeded with sample data.
 */
export interface Repository {
  /** Read every row of the given tables. */
  readAll(tables: readonly string[]): Promise<RawTables>;
  /** Read the last `count` rows of a table (used for the audit log). */
  readLast(table: string, count: number): Promise<Row[]>;
  /**
   * Save a request: header (Commit State = Pending) → all lines → header Committed.
   * Must be idempotent on header['Request ID']: a Committed request is left unchanged,
   * a Pending (partial) one is removed and rewritten.
   */
  submit(header: Row, lines: Row[]): Promise<void>;
  /** Update rows whose keyColumn matches; append rows that do not exist. Only provided columns are changed. */
  upsert(table: string, keyColumn: string, rows: Row[]): Promise<void>;
  append(table: string, rows: Row[]): Promise<void>;
}

export class RepositoryError extends Error {
  constructor(message: string, readonly retryable = true) {
    super(message);
  }
}

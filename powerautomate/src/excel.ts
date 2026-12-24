import { handle, type Cell, type Req, type RowObj, type Tables } from './core';

// ============================ CONFIGURE ONCE ============================
// Replace both values with long random text (e.g. 40+ characters) before saving the script.
// Keep a copy in the company password manager. NEVER change PIN_PEPPER afterwards -
// changing it makes every existing PIN invalid. Changing SESSION_SECRET logs everyone out.
const PIN_PEPPER = 'REPLACE-WITH-LONG-RANDOM-TEXT-1';
const SESSION_SECRET = 'REPLACE-WITH-LONG-RANDOM-TEXT-2';
// ========================================================================

function main(workbook: ExcelScript.Workbook, payload: string): string {
  if (PIN_PEPPER.indexOf('REPLACE-') === 0 || SESSION_SECRET.indexOf('REPLACE-') === 0) {
    return JSON.stringify({ ok: false, error: 'The MyFOC script is not configured yet (PIN_PEPPER / SESSION_SECRET).' });
  }
  let req: Req;
  try {
    req = JSON.parse(payload) as Req;
  } catch (e) {
    return JSON.stringify({ ok: false, error: 'Invalid request.' });
  }
  const tables = new ExcelTables(workbook);
  return JSON.stringify(handle(req, tables, { pepper: PIN_PEPPER, sessionSecret: SESSION_SECRET, now: Date.now(), random: Math.random }));
}

/** Excel table access with a per-run cache. Columns are matched by header name. */
class ExcelTables implements Tables {
  private data: { [name: string]: { headers: string[]; rows: Cell[][] } } = {};
  private workbook: ExcelScript.Workbook;

  constructor(workbook: ExcelScript.Workbook) {
    this.workbook = workbook;
  }

  private table(name: string): ExcelScript.Table {
    const t = this.workbook.getTable(name);
    if (!t) throw new Error(`Excel table "${name}" was not found.`);
    return t;
  }

  private load(name: string): { headers: string[]; rows: Cell[][] } {
    if (!this.data[name]) {
      const t = this.table(name);
      const headers = t.getHeaderRowRange().getValues()[0].map((v) => String(v).trim());
      const rows = t.getRowCount() > 0 ? (t.getRangeBetweenHeaderAndTotal().getValues() as Cell[][]) : [];
      this.data[name] = { headers, rows };
    }
    return this.data[name];
  }

  read(name: string): RowObj[] {
    const d = this.load(name);
    return d.rows.map((r) => {
      const o: RowObj = {};
      d.headers.forEach((h, i) => { o[h] = r[i]; });
      return o;
    });
  }

  private toValues(headers: string[], row: RowObj): Cell[] {
    return headers.map((h) => (row[h] === undefined || row[h] === null ? '' : row[h]));
  }

  append(name: string, rows: RowObj[]): void {
    if (!rows.length) return;
    const d = this.load(name);
    const t = this.table(name);
    const values = rows.map((r) => this.toValues(d.headers, r));
    // Re-use empty rows at the end of the table (e.g. the blank first row of a new table).
    let start = d.rows.length;
    while (start > 0 && d.rows[start - 1].every((v) => v === '' || v === null)) start--;
    let v = 0;
    for (let r = start; r < d.rows.length && v < values.length; r++, v++) {
      t.getRangeBetweenHeaderAndTotal().getRow(r).setValues([values[v]]);
      d.rows[r] = values[v];
    }
    const rest = values.slice(v);
    if (rest.length) {
      t.addRows(-1, rest);
      for (const r of rest) d.rows.push(r);
    }
  }

  updateRow(name: string, index: number, patch: RowObj): void {
    const d = this.load(name);
    const merged = d.rows[index].slice();
    for (const k of Object.keys(patch)) {
      const ci = d.headers.indexOf(k);
      if (ci >= 0) merged[ci] = patch[k] === null ? '' : patch[k];
    }
    this.table(name).getRangeBetweenHeaderAndTotal().getRow(index).setValues([merged]);
    d.rows[index] = merged;
  }

  removeRows(name: string, indexes: number[]): void {
    const d = this.load(name);
    const t = this.table(name);
    const sorted = indexes.slice().sort((a, b) => b - a);
    for (const i of sorted) {
      t.deleteRowsAt(i, 1);
      d.rows.splice(i, 1);
    }
  }
}

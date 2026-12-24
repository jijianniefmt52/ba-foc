// UAE time (UTC+4, no daylight saving) and Excel serial-date conversion.

const DUBAI_OFFSET_MS = 4 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const EXCEL_EPOCH_OFFSET = 25569; // days between 1899-12-30 and 1970-01-01

/** Excel serial number (UAE local time) for an instant. */
export function toExcelSerial(ms: number): number {
  return (ms + DUBAI_OFFSET_MS) / DAY_MS + EXCEL_EPOCH_OFFSET;
}

export function fromExcelSerial(serial: number): number {
  return (serial - EXCEL_EPOCH_OFFSET) * DAY_MS - DUBAI_OFFSET_MS;
}

/** Parse a cell value (Excel serial, ISO string, or dd/mm/yyyy) into epoch ms. */
export function parseCellDate(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value > 1e11 ? value : fromExcelSerial(value);
  const s = String(value).trim();
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (dmy) return Date.UTC(+dmy[3], +dmy[2] - 1, +dmy[1]) - DUBAI_OFFSET_MS;
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (ymd) return Date.UTC(+ymd[1], +ymd[2] - 1, +ymd[3]) - DUBAI_OFFSET_MS;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

/** YYYY-MM-DD in UAE time. */
export function dubaiDate(ms: number = Date.now()): string {
  return new Date(ms + DUBAI_OFFSET_MS).toISOString().slice(0, 10);
}

export function dubaiTime(ms: number = Date.now()): string {
  return new Date(ms + DUBAI_OFFSET_MS).toISOString().slice(11, 19);
}

export function dateCellToIso(value: unknown): string {
  const ms = parseCellDate(value);
  return ms === null ? '' : dubaiDate(ms);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function periodLabel(month: number, year: number): string {
  return `${MONTHS[month - 1] ?? 'Month ' + month} ${year}`;
}

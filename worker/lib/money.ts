// Money is handled as integer fils (AED × 100) to avoid floating-point errors.

export function toFils(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[^0-9.\-]/g, ''));
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function toAed(fils: number): number {
  return Math.round(fils) / 100;
}

export function fmtAed(fils: number): string {
  return (fils / 100).toFixed(2);
}
